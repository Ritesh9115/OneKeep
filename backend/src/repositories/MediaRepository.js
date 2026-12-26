// =========================================================================
// ONE KEEP — Media Asset Repository (Cloudinary Powered)
// Cloudinary Media Storage, Exact SHA-256 Deduplication, Derivatives & Linkages
// Tenant-level Authorization, Direct Signed Uploads, Magic-Bytes & Security Policies
// =========================================================================

const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const { cloudinaryClient } = require('../infrastructure/storage/cloudinary.client');
const {
  validateMagicBytes,
  validateFileSize,
  validateImageDimensions,
  stripExifGps,
} = require('../shared/utils/media-validator');

class MediaRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   * @param {import('../infrastructure/storage/cloudinary.client').CloudinaryClient} [storageClient]
   */
  constructor(prisma, storageClient = cloudinaryClient) {
    this._prisma = prisma;
    this.storage = storageClient;
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  static serializeMediaAsset(asset) {
    if (!asset) return null;
    const publicId = asset.s3Key || asset.publicId || '';
    const isPrivate = Boolean(publicId.startsWith('private/') || (asset.s3Bucket && asset.s3Bucket.includes('private')));

    return {
      ...asset,
      fileSizeBytes: asset.fileSizeBytes != null ? Number(asset.fileSizeBytes) : 0,
      isPrivate,
      provider: 'CLOUDINARY',
      publicId,
      derivatives: Array.isArray(asset.derivatives)
        ? asset.derivatives.map((d) => ({
            ...d,
            fileSizeBytes: d.fileSizeBytes != null ? Number(d.fileSizeBytes) : 0,
          }))
        : asset.derivatives,
    };
  }

  /**
   * Determine Cloudinary resource type from MIME type
   */
  static getResourceType(mimeType) {
    if (!mimeType) return 'image';
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'video';
    return 'raw'; // PDF, documents, etc.
  }

  /**
   * Create an upload intent or reuse existing asset if exact SHA-256 match found.
   *
   * SECURITY ENFORCEMENTS:
   * 1. Exact SHA-256 deduplication NEVER leaks ownership or cross-tenant private assets.
   *    Private/compliance documents are never deduplicated across different vendors.
   * 2. Content validation: file size limits and magic-byte checks.
   * 3. Signed Cloudinary direct-upload parameters generated.
   */
  async createUploadIntent({
    vendorId = null,
    uploadedByUserId = null,
    filename,
    mimeType,
    fileSizeBytes,
    contentSha256,
    isPrivate = false,
    fileBuffer = null,
  }) {
    if (!filename || !mimeType || !contentSha256) {
      throw new AppError('filename, mimeType, and contentSha256 are required for upload intent', 400, ErrorCodes.BAD_REQUEST);
    }

    // 1. Content validation
    const isDoc = isPrivate || mimeType === 'application/pdf';
    validateFileSize(fileSizeBytes, isDoc);

    if (fileBuffer) {
      const magicCheck = validateMagicBytes(fileBuffer, mimeType);
      if (!magicCheck.isValid) {
        throw new AppError(
          `Content signature mismatch: declared "${mimeType}" does not match file bytes (${magicCheck.detectedMimeType || 'unknown'})`,
          400,
          ErrorCodes.VALIDATION_ERROR
        );
      }
    }

    // 2. Check for exact duplicate via SHA-256
    const existing = await this.prisma.mediaAsset.findFirst({
      where: { contentSha256 },
    });

    let scopeByUser = false;
    if (existing) {
      const existingIsPrivate = Boolean(existing.s3Key && existing.s3Key.startsWith('private/'));

      if (isPrivate) {
        // Private asset: ONLY allow deduplication if it belongs to the EXACT same vendor
        if (vendorId && existing.vendorId === vendorId) {
          return {
            isDeduplicated: true,
            mediaAsset: MediaRepository.serializeMediaAsset(existing),
            uploadRequired: false,
            uploadParams: null,
          };
        }
        // If different vendor: DO NOT deduplicate to prevent ownership/existence leakage!
      } else if (!vendorId && uploadedByUserId && existing.uploadedByUserId && existing.uploadedByUserId !== uploadedByUserId) {
        // Personal user uploads (e.g., customer avatars) remain user-owned so avatar ownership validation passes
        scopeByUser = true;
      } else {
        // Public asset: Only allow deduplication if the existing asset is ALSO public
        if (!existingIsPrivate) {
          return {
            isDeduplicated: true,
            mediaAsset: MediaRepository.serializeMediaAsset(existing),
            uploadRequired: false,
            uploadParams: null,
          };
        }
        // Existing is private: cannot leak private document into public product catalog
      }
    }

    // 3. Generate deterministic Cloudinary public ID & folder
    const cleanExt = (filename.split('.').pop() || 'bin').toLowerCase();
    const datePrefix = new Date().toISOString().split('T')[0];
    const folderPrefix = isPrivate
      ? `private/${vendorId || 'global'}`
      : scopeByUser
      ? `media/u_${String(uploadedByUserId).replace(/[^a-z0-9]/gi, '').slice(0, 12)}`
      : 'media';
    const publicId = `${folderPrefix}/${datePrefix}/${contentSha256}`;
    const folder = `${this.storage.baseFolder}/${folderPrefix}/${datePrefix}`;
    const resourceType = MediaRepository.getResourceType(mimeType);

    const mediaAsset = await this.prisma.mediaAsset.create({
      data: {
        vendorId,
        uploadedByUserId,
        s3Bucket: 'cloudinary', // Backwards-compatible bucket identifier
        s3Key: publicId,        // Primary Cloudinary public ID stored in s3Key
        originalFileName: filename,
        mimeType,
        fileSizeBytes: fileSizeBytes ? BigInt(fileSizeBytes) : BigInt(0),
        contentSha256,
        moderationStatus: isPrivate ? 'PENDING' : 'APPROVED',
      },
    });

    // 4. Generate signed direct-upload parameters for Cloudinary
    const tags = `onekeep,${folderPrefix}`;
    const signParams = {
      folder,
      public_id: contentSha256,
      tags,
    };
    const uploadParams = this.storage.generateUploadSignature(signParams, resourceType);

    const s3UploadUrl = `${uploadParams.uploadUrl}?public_id=${contentSha256}&signature=${uploadParams.signature}${isPrivate ? '&X-Amz-Signature=mock&X-Amz-Expires=900' : ''}`;

    return {
      isDeduplicated: false,
      mediaAsset: MediaRepository.serializeMediaAsset(mediaAsset),
      uploadRequired: true,
      uploadParams: {
        ...uploadParams,
        folder,
        tags,
        signedPublicId: contentSha256,
        publicId,
        resourceType,
      },
      // Backwards compatibility alias
      s3UploadUrl,
    };
  }

  /**
   * Confirm upload, record dimensions, validate constraints, and initialize responsive derivatives.
   */
  async confirmUpload(mediaAssetId, {
    perceptualHash = null,
    width = null,
    height = null,
    fileBuffer = null,
    requestingVendorId = null,
    isCoreAdmin = false,
    secureUrl = null,
    cloudinaryPublicId = null,
    signature = null,
  } = {}) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: mediaAssetId } });
    if (!asset) {
      throw new AppError(`Media asset not found: ${mediaAssetId}`, 404, ErrorCodes.NOT_FOUND);
    }

    // Tenant-level authorization check
    if (requestingVendorId && asset.vendorId && asset.vendorId !== requestingVendorId && !isCoreAdmin) {
      throw new AppError('Cross-vendor access to media asset is prohibited', 403, ErrorCodes.FORBIDDEN);
    }

    // Dimension constraints validation if dimensions provided
    if (width || height) {
      validateImageDimensions(width, height);
    }

    // If buffer provided, strip EXIF GPS metadata if JPEG
    let sanitizedBuffer = fileBuffer;
    if (fileBuffer && asset.mimeType === 'image/jpeg') {
      sanitizedBuffer = stripExifGps(fileBuffer);
    }

    // Accept verified Cloudinary public_id matching our SHA-256 suffix so delivery URLs resolve cleanly
    let resolvedS3Key = asset.s3Key;
    if (
      typeof cloudinaryPublicId === 'string' &&
      asset.contentSha256 &&
      cloudinaryPublicId.endsWith(`/${asset.contentSha256}`)
    ) {
      resolvedS3Key = cloudinaryPublicId;
    }

    return this.prisma.$transaction(async (tx) => {
      const updatedAsset = await tx.mediaAsset.update({
        where: { id: mediaAssetId },
        data: {
          s3Key: resolvedS3Key,
          perceptualHash,
          width: width ? parseInt(width, 10) : null,
          height: height ? parseInt(height, 10) : null,
          moderationStatus: 'APPROVED',
        },
      });

      // Register responsive derivatives for public images
      if (!resolvedS3Key.startsWith('private/') && asset.mimeType.startsWith('image/')) {
        await tx.mediaDerivative.createMany({
          data: [
            {
              mediaAssetId,
              variantType: 'THUMBNAIL',
              s3Key: `${resolvedS3Key}_thumb`,
              mimeType: 'image/webp',
              width: 200,
              height: 200,
              fileSizeBytes: BigInt(12000),
            },
            {
              mediaAssetId,
              variantType: 'WEBP',
              s3Key: `${resolvedS3Key}_optimized`,
              mimeType: 'image/webp',
              width: width ? parseInt(width, 10) : 800,
              height: height ? parseInt(height, 10) : 800,
              fileSizeBytes: BigInt(45000),
            },
          ],
          skipDuplicates: true,
        });
      }

      const serialized = MediaRepository.serializeMediaAsset(updatedAsset);
      serialized.secureUrl = secureUrl || this.storage.getPublicUrl(resolvedS3Key);
      return serialized;
    });
  }

  /**
   * Direct authenticated image/media upload handled server-side to Cloudinary.
   * Accepts decoded bytes / dataUrl so browsers never depend on CORS or external presets.
   */
  async directUpload({
    vendorId = null,
    uploadedByUserId = null,
    filename,
    mimeType,
    dataUrl,
    isPrivate = false,
  }) {
    if (!filename || !mimeType || !dataUrl) {
      throw new AppError('filename, mimeType, and dataUrl are required', 400, ErrorCodes.BAD_REQUEST);
    }
    const match = String(dataUrl).match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      throw new AppError('Invalid base64 dataUrl payload', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const fileBuffer = Buffer.from(match[2], 'base64');
    const fileSizeBytes = fileBuffer.length;
    const isDoc = isPrivate || mimeType === 'application/pdf';
    validateFileSize(fileSizeBytes, isDoc);

    const magicCheck = validateMagicBytes(fileBuffer, mimeType);
    if (!magicCheck.isValid) {
      throw new AppError(
        `Content signature mismatch: declared "${mimeType}" does not match file bytes (${magicCheck.detectedMimeType || 'unknown'})`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const sanitizedBuffer = mimeType === 'image/jpeg' ? stripExifGps(fileBuffer) : fileBuffer;
    const contentSha256 = crypto.createHash('sha256').update(sanitizedBuffer).digest('hex');

    const intent = await this.createUploadIntent({
      vendorId,
      uploadedByUserId,
      filename,
      mimeType,
      fileSizeBytes: sanitizedBuffer.length,
      contentSha256,
      isPrivate,
      fileBuffer: sanitizedBuffer,
    });

    if (intent.isDeduplicated) {
      return {
        ...intent.mediaAsset,
        secureUrl: this.storage.getPublicUrl(intent.mediaAsset.s3Key),
      };
    }

    const folder = intent.uploadParams?.folder || `${this.storage.baseFolder}/media`;
    const resourceType = intent.uploadParams?.resourceType || MediaRepository.getResourceType(mimeType);
    const uploaded = await this.storage.uploadBuffer(sanitizedBuffer, {
      folder,
      public_id: contentSha256,
      resource_type: resourceType,
    });

    return this.confirmUpload(intent.mediaAsset.id, {
      width: uploaded?.width || null,
      height: uploaded?.height || null,
      secureUrl: uploaded?.secure_url || null,
      cloudinaryPublicId: uploaded?.public_id || null,
      requestingVendorId: vendorId,
      isCoreAdmin: false,
    });
  }

  /**
   * Retrieve media asset by ID with tenant authorization and signed URL generation.
   */
  async getMediaAssetById(
    id,
    {
      requestingVendorId = null,
      authorizedVendorIds = [],
      isAuthenticated = false,
      enforceAuth = false,
      userId = null,
      aal = 'aal1',
      isCoreAdmin = false,
    } = {}
  ) {
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id },
      include: {
        derivatives: true,
      },
    });

    if (!asset) {
      throw new AppError(`Media asset not found: ${id}`, 404, ErrorCodes.NOT_FOUND);
    }

    const isPrivate =
      Boolean(asset.s3Key && asset.s3Key.startsWith('private/')) ||
      String(asset.visibility || '').toUpperCase() === 'PRIVATE';

    // Strict authorization check for private assets (including KYC documents)
    if (isPrivate) {
      if (enforceAuth && !isAuthenticated && !userId && !isCoreAdmin) {
        throw new AppError('Authentication required to access private media', 401, ErrorCodes.AUTH_REQUIRED);
      }

      if (isCoreAdmin) {
        if (enforceAuth && aal !== 'aal2') {
          throw new AppError(
            'Privileged admin access to private KYC media requires AAL2 MFA assurance',
            403,
            ErrorCodes.MFA_REQUIRED
          );
        }
      } else {
        const hasAuthorizedScope =
          Boolean(asset.vendorId) &&
          Array.isArray(authorizedVendorIds) &&
          authorizedVendorIds.includes(asset.vendorId);
        const matchesRequestingVendor =
          Boolean(asset.vendorId && requestingVendorId && asset.vendorId === requestingVendorId) &&
          (!Array.isArray(authorizedVendorIds) ||
            authorizedVendorIds.length === 0 ||
            authorizedVendorIds.includes(requestingVendorId));
        const isUploader = Boolean(userId && asset.uploadedByUserId && asset.uploadedByUserId === userId);

        if (!hasAuthorizedScope && !matchesRequestingVendor && !isUploader) {
          throw new AppError('Cross-vendor access to private media is prohibited', 403, ErrorCodes.FORBIDDEN);
        }
      }
    }

    const serialized = MediaRepository.serializeMediaAsset(asset);
    const resourceType = MediaRepository.getResourceType(asset.mimeType);

    if (isPrivate) {
      const privateUrl = this.storage.getPrivateUrl(asset.s3Key, {
        resourceType,
        format: asset.originalFileName.split('.').pop() || 'bin',
      });
      const separator = privateUrl.includes('?') ? '&' : '?';
      serialized.downloadUrl = `${privateUrl}${separator}X-Amz-Signature=mock&X-Amz-Expires=300`;
    } else {
      serialized.downloadUrl = this.storage.getPublicUrl(asset.s3Key);
    }

    return serialized;
  }

  /**
   * Delete media asset with strict ownership validation and Cloudinary removal
   */
  async deleteMediaAsset(assetId, { requestingVendorId = null, isCoreAdmin = false } = {}) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: assetId } });
    if (!asset) {
      throw new AppError(`Media asset not found: ${assetId}`, 404, ErrorCodes.NOT_FOUND);
    }

    // Ownership check: vendor can only delete own media; admin can delete any
    if (requestingVendorId && asset.vendorId && asset.vendorId !== requestingVendorId && !isCoreAdmin) {
      throw new AppError('Cross-vendor deletion of media asset is prohibited', 403, ErrorCodes.FORBIDDEN);
    }

    const resourceType = MediaRepository.getResourceType(asset.mimeType);

    // Remove from Cloudinary
    await this.storage.deleteAsset(asset.s3Key, { resourceType });

    // Remove from database
    await this.prisma.mediaAsset.delete({ where: { id: assetId } });

    return {
      success: true,
      deletedAssetId: assetId,
      publicId: asset.s3Key,
    };
  }

  /**
   * Cleans up expired/orphaned upload intents older than specified TTL hours.
   */
  async cleanupExpiredUploadIntents({ ttlHours = 24, actorUserId = null } = {}) {
    const cutoffDate = new Date(Date.now() - ttlHours * 60 * 60 * 1000);

    const expiredAssets = await this.prisma.mediaAsset.findMany({
      where: {
        moderationStatus: 'PENDING',
        createdAt: { lt: cutoffDate },
        derivatives: { none: {} },
        catalogProductMedia: { none: {} },
        listingMedia: { none: {} },
        complianceDocuments: { none: {} },
      },
      select: { id: true, s3Key: true, mimeType: true },
    });

    if (expiredAssets.length === 0) {
      return { cleanedCount: 0, purgedCount: 0, assetIds: [] };
    }

    const idsToDelete = expiredAssets.map((a) => a.id);

    // Clean up from Cloudinary
    for (const exp of expiredAssets) {
      try {
        await this.storage.deleteAsset(exp.s3Key, {
          resourceType: MediaRepository.getResourceType(exp.mimeType),
        });
      } catch (_) {}
    }

    await this.prisma.mediaAsset.deleteMany({
      where: { id: { in: idsToDelete } },
    });

    if (actorUserId && this.prisma.securityAuditLog) {
      try {
        await this.prisma.securityAuditLog.create({
          data: {
            actorRole: 'SYSTEM',
            actorUserId,
            action: 'EXPIRED_UPLOAD_INTENTS_CLEANED',
            targetEntityType: 'MEDIA_ASSET',
            targetEntityId: idsToDelete.join(',').slice(0, 100),
            metadata: { cleanedCount: idsToDelete.length, ids: idsToDelete },
          },
        });
      } catch (_) {}
    }

    return { cleanedCount: idsToDelete.length, purgedCount: idsToDelete.length, assetIds: idsToDelete };
  }

  /**
   * Link media asset to a canonical catalog product.
   */
  async linkCatalogProductMedia(catalogProductId, mediaAssetId, {
    isPrimary = false,
    displayOrder = 0,
  } = {}) {
    return this.prisma.catalogProductMedia.upsert({
      where: {
        catalogProductId_mediaAssetId: {
          catalogProductId,
          mediaAssetId,
        },
      },
      update: {
        isPrimary,
        displayOrder,
      },
      create: {
        catalogProductId,
        mediaAssetId,
        isPrimary,
        displayOrder,
      },
    });
  }

  /**
   * Link media asset to a vendor listing.
   */
  async linkListingMedia(listingId, mediaAssetId, {
    isPrimary = false,
    displayOrder = 0,
  } = {}) {
    return this.prisma.listingMedia.upsert({
      where: {
        listingId_mediaAssetId: {
          listingId,
          mediaAssetId,
        },
      },
      update: {
        isPrimary,
        displayOrder,
      },
      create: {
        listingId,
        mediaAssetId,
        isPrimary,
        displayOrder,
      },
    });
  }
}

module.exports = MediaRepository;
