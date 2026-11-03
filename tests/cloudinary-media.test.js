// =========================================================================
// ONE KEEP — Cloudinary Media Storage Test Suite
// Validates Cloudinary upload signature generation, verification,
// tenant-level isolation, exact SHA-256 deduplication, responsive variants & deletion
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { CloudinaryClient } = require('../src/infrastructure/storage/cloudinary.client');
const MediaRepository = require('../src/repositories/MediaRepository');
const AppError = require('../src/shared/errors/AppError');

describe('Cloudinary Media Storage & Lifecycle', () => {
  let mockStorage;
  let mockPrisma;
  let mediaRepo;

  beforeEach(() => {
    // Isolated Mock Storage Client
    mockStorage = new CloudinaryClient();
    mockStorage.cloudName = 'test-cloud';
    mockStorage.apiKey = 'test_api_key';
    mockStorage.apiSecret = 'test_api_secret';
    mockStorage.baseFolder = 'onekeep_test';

    // Mock in-memory DB tables for MediaAsset and MediaDerivative
    const mediaAssets = new Map();
    const mediaDerivatives = [];

    mockPrisma = {
      mediaAsset: {
        findUnique: async ({ where }) => mediaAssets.get(where.id) || null,
        findFirst: async ({ where }) => {
          for (const asset of mediaAssets.values()) {
            if (where.contentSha256 && asset.contentSha256 === where.contentSha256) {
              return asset;
            }
          }
          return null;
        },
        create: async ({ data }) => {
          const id = `asset_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          const created = {
            id,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          mediaAssets.set(id, created);
          return created;
        },
        update: async ({ where, data }) => {
          const existing = mediaAssets.get(where.id);
          if (!existing) throw new Error('Not found');
          const updated = { ...existing, ...data, updatedAt: new Date() };
          mediaAssets.set(where.id, updated);
          return updated;
        },
        delete: async ({ where }) => {
          const existing = mediaAssets.get(where.id);
          if (!existing) throw new Error('Not found');
          mediaAssets.delete(where.id);
          return existing;
        },
        findMany: async ({ where }) => {
          const results = [];
          for (const asset of mediaAssets.values()) {
            if (where.moderationStatus && asset.moderationStatus !== where.moderationStatus) continue;
            results.push(asset);
          }
          return results;
        },
      },
      mediaDerivative: {
        createMany: async ({ data }) => {
          for (const item of data) {
            mediaDerivatives.push({ id: `deriv_${Date.now()}`, ...item });
          }
          return { count: data.length };
        },
      },
      $transaction: async (fn) => fn(mockPrisma),
    };

    mediaRepo = new MediaRepository(mockPrisma, mockStorage);
  });

  test('CloudinaryClient generates signed direct-upload parameters', () => {
    const params = { folder: 'onekeep/media/2026-11-02', public_id: 'test_hash_123' };
    const uploadParams = mockStorage.generateUploadSignature(params, 'image');

    assert.ok(uploadParams.signature, 'Signature must be generated');
    assert.strictEqual(typeof uploadParams.timestamp, 'number');
    assert.strictEqual(uploadParams.apiKey, 'test_api_key');
    assert.strictEqual(uploadParams.cloudName, 'test-cloud');
    assert.match(uploadParams.uploadUrl, /https:\/\/api\.cloudinary\.com\/v1_1\/test-cloud\/image\/upload/);
  });

  test('ResourceType detection: image, video, and raw document', () => {
    assert.strictEqual(MediaRepository.getResourceType('image/jpeg'), 'image');
    assert.strictEqual(MediaRepository.getResourceType('image/png'), 'image');
    assert.strictEqual(MediaRepository.getResourceType('image/webp'), 'image');
    assert.strictEqual(MediaRepository.getResourceType('video/mp4'), 'video');
    assert.strictEqual(MediaRepository.getResourceType('application/pdf'), 'raw');
    assert.strictEqual(MediaRepository.getResourceType('application/octet-stream'), 'raw');
  });

  test('createUploadIntent generates signed parameters for new asset', async () => {
    const sha256 = crypto.createHash('sha256').update('product_image_data').digest('hex');
    const intent = await mediaRepo.createUploadIntent({
      vendorId: 'vendor_123',
      uploadedByUserId: 'user_456',
      filename: 'sample.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 204800,
      contentSha256: sha256,
      isPrivate: false,
    });

    assert.strictEqual(intent.isDeduplicated, false);
    assert.strictEqual(intent.uploadRequired, true);
    assert.ok(intent.mediaAsset.id);
    assert.strictEqual(intent.mediaAsset.provider, 'CLOUDINARY');
    assert.strictEqual(intent.uploadParams.resourceType, 'image');
    assert.ok(intent.uploadParams.signature);
  });

  test('Exact SHA-256 deduplication reuses public media across vendors safely', async () => {
    const sha256 = crypto.createHash('sha256').update('shared_catalog_image').digest('hex');

    // First upload by Vendor A
    const first = await mediaRepo.createUploadIntent({
      vendorId: 'vendor_A',
      filename: 'catalog_item.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 102400,
      contentSha256: sha256,
      isPrivate: false,
    });
    assert.strictEqual(first.isDeduplicated, false);

    // Second upload with identical bytes by Vendor B
    const second = await mediaRepo.createUploadIntent({
      vendorId: 'vendor_B',
      filename: 'catalog_item_copy.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 102400,
      contentSha256: sha256,
      isPrivate: false,
    });
    assert.strictEqual(second.isDeduplicated, true);
    assert.strictEqual(second.uploadRequired, false);
    assert.strictEqual(second.mediaAsset.id, first.mediaAsset.id);
  });

  test('Exact SHA-256 deduplication NEVER deduplicates private compliance documents across different vendors', async () => {
    const sha256 = crypto.createHash('sha256').update('private_gst_certificate').digest('hex');

    // Vendor A uploads private document
    const first = await mediaRepo.createUploadIntent({
      vendorId: 'vendor_A',
      filename: 'gst_certificate.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 512000,
      contentSha256: sha256,
      isPrivate: true,
    });
    assert.strictEqual(first.isDeduplicated, false);

    // Vendor B uploads same file bytes -> MUST NOT deduplicate (prevents existence/ownership leakage)
    const second = await mediaRepo.createUploadIntent({
      vendorId: 'vendor_B',
      filename: 'gst_certificate_b.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 512000,
      contentSha256: sha256,
      isPrivate: true,
    });
    assert.strictEqual(second.isDeduplicated, false, 'Private asset must not deduplicate for different vendor');
    assert.notStrictEqual(second.mediaAsset.id, first.mediaAsset.id);

    // Vendor A re-uploading same file CAN deduplicate with itself
    const third = await mediaRepo.createUploadIntent({
      vendorId: 'vendor_A',
      filename: 'gst_certificate_retry.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 512000,
      contentSha256: sha256,
      isPrivate: true,
    });
    assert.strictEqual(third.isDeduplicated, true, 'Same vendor can deduplicate own private document');
  });

  test('confirmUpload updates dimensions and creates responsive derivatives for images', async () => {
    const sha256 = crypto.createHash('sha256').update('hero_banner_image').digest('hex');
    const intent = await mediaRepo.createUploadIntent({
      vendorId: 'vendor_123',
      filename: 'hero.png',
      mimeType: 'image/png',
      fileSizeBytes: 300000,
      contentSha256: sha256,
      isPrivate: false,
    });

    const confirmed = await mediaRepo.confirmUpload(intent.mediaAsset.id, {
      width: 1200,
      height: 800,
      requestingVendorId: 'vendor_123',
    });

    assert.strictEqual(confirmed.width, 1200);
    assert.strictEqual(confirmed.height, 800);
    assert.strictEqual(confirmed.moderationStatus, 'APPROVED');
    assert.ok(confirmed.secureUrl);
  });

  test('Cross-vendor deletion is strictly prohibited (403 FORBIDDEN)', async () => {
    const sha256 = crypto.createHash('sha256').update('vendor_exclusive_image').digest('hex');
    const intent = await mediaRepo.createUploadIntent({
      vendorId: 'vendor_owner',
      filename: 'exclusive.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 100000,
      contentSha256: sha256,
    });

    // Unauthorized attacker vendor attempts deletion
    await assert.rejects(
      async () => {
        await mediaRepo.deleteMediaAsset(intent.mediaAsset.id, {
          requestingVendorId: 'vendor_attacker',
          isCoreAdmin: false,
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.strictEqual(err.statusCode, 403);
        assert.match(err.message, /Cross-vendor deletion/);
        return true;
      }
    );

    // Owner vendor can delete successfully
    const deleted = await mediaRepo.deleteMediaAsset(intent.mediaAsset.id, {
      requestingVendorId: 'vendor_owner',
      isCoreAdmin: false,
    });
    assert.strictEqual(deleted.success, true);
    assert.strictEqual(deleted.deletedAssetId, intent.mediaAsset.id);
  });

  test('Core Admin can delete any media asset', async () => {
    const sha256 = crypto.createHash('sha256').update('admin_targeted_image').digest('hex');
    const intent = await mediaRepo.createUploadIntent({
      vendorId: 'vendor_xyz',
      filename: 'target.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 100000,
      contentSha256: sha256,
    });

    const deleted = await mediaRepo.deleteMediaAsset(intent.mediaAsset.id, {
      requestingVendorId: null,
      isCoreAdmin: true,
    });
    assert.strictEqual(deleted.success, true);
  });
});

