// =========================================================================
// ONE KEEP — Media Asset URL Resolution Helper
// Converts MediaAsset / MediaDerivative records & raw keys to browser-usable URLs
// =========================================================================

const { cloudinaryClient } = require('../../infrastructure/storage/cloudinary.client');

/**
 * Resolve a storage key or pre-signed URL into an HTTP/S or relative browser URL.
 * If key is already an absolute URL, data URI, or app-relative asset path, returns as-is.
 *
 * @param {string|null|undefined} keyOrUrl
 * @param {Object} [options]
 * @param {string} [options.resourceType='image']
 * @param {number} [options.width]
 * @param {number} [options.height]
 * @returns {string|null}
 */
function resolveMediaUrl(keyOrUrl, options = {}) {
  if (!keyOrUrl || typeof keyOrUrl !== 'string') return null;
  const trimmed = keyOrUrl.trim();
  if (!trimmed) return null;

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('/')
  ) {
    if (options.resourceType === 'video' && trimmed.includes('res.cloudinary.com') && trimmed.includes('/image/upload/')) {
      return trimmed.replace('/image/upload/', '/video/upload/');
    }
    return trimmed;
  }

  try {
    const cldOpts = {};
    if (options.resourceType) cldOpts.resource_type = options.resourceType;
    if (options.width) cldOpts.width = options.width;
    if (options.height) cldOpts.height = options.height;
    return cloudinaryClient.getPublicUrl(trimmed, cldOpts);
  } catch {
    return null;
  }
}

/**
 * Resolve the best display URL from a MediaAsset object (with optional derivatives).
 *
 * @param {Object|null|undefined} asset
 * @param {Object} [options]
 * @param {boolean} [options.preferThumbnail=false]
 * @returns {string|null}
 */
function resolveMediaAssetUrl(asset, { preferThumbnail = false } = {}) {
  if (!asset) return null;
  if (typeof asset === 'string') return resolveMediaUrl(asset);

  const isVideo =
    (typeof asset.mimeType === 'string' && asset.mimeType.startsWith('video/')) ||
    asset.resourceType === 'video' ||
    /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(asset.s3Key || asset.filename || asset.url || '');
  const resourceType = isVideo ? 'video' : 'image';

  if (preferThumbnail && asset.thumbnailUrl) {
    return resolveMediaUrl(asset.thumbnailUrl);
  }
  if (asset.url) {
    return resolveMediaUrl(asset.url, { resourceType });
  }

  const derivatives = Array.isArray(asset.derivatives) ? asset.derivatives : [];
  if (preferThumbnail && derivatives.length > 0) {
    const thumbDeriv = derivatives.find(
      (d) =>
        d &&
        typeof d.variantType === 'string' &&
        (d.variantType.toUpperCase().includes('THUMB') || d.variantType.toUpperCase().includes('SMALL'))
    );
    if (thumbDeriv?.s3Key) {
      const resolved = resolveMediaUrl(thumbDeriv.s3Key);
      if (resolved) return resolved;
    }
  }

  if (asset.s3Key) {
    return resolveMediaUrl(asset.s3Key, { resourceType });
  }

  if (derivatives[0]?.s3Key) {
    return resolveMediaUrl(derivatives[0].s3Key, { resourceType });
  }

  const rawKey = asset.cloudinaryPublicId || asset.storageKey || null;
  if (rawKey) {
    return resolveMediaUrl(rawKey, { resourceType });
  }

  return null;
}

/**
 * Extract the best thumbnail/image URL for a VendorListing object safely (including mock objects).
 *
 * @param {Object|null|undefined} listing
 * @returns {string|null}
 */
function resolveListingThumbnail(listing) {
  if (!listing) return null;
  if (listing.thumbnailUrl) return resolveMediaUrl(listing.thumbnailUrl);
  if (listing.imageUrl) return resolveMediaUrl(listing.imageUrl);

  const listingMedia = Array.isArray(listing.media)
    ? listing.media
    : Array.isArray(listing.listingMedia)
    ? listing.listingMedia
    : [];

  if (listingMedia.length > 0) {
    const sorted = [...listingMedia].sort((a, b) => {
      if (a.isPrimary && !b.isPrimary) return -1;
      if (!a.isPrimary && b.isPrimary) return 1;
      return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
    });
    for (const item of sorted) {
      const resolved = resolveMediaAssetUrl(item?.mediaAsset || item, { preferThumbnail: true });
      if (resolved) return resolved;
    }
  }

  if (listing.catalogProduct) {
    if (listing.catalogProduct.primaryMedia) {
      const resolved = resolveMediaAssetUrl(listing.catalogProduct.primaryMedia, { preferThumbnail: true });
      if (resolved) return resolved;
    }
    const productMedia = Array.isArray(listing.catalogProduct.productMedia)
      ? listing.catalogProduct.productMedia
      : [];
    for (const item of productMedia) {
      const resolved = resolveMediaAssetUrl(item?.mediaAsset || item, { preferThumbnail: true });
      if (resolved) return resolved;
    }
  }

  return null;
}

module.exports = {
  resolveMediaUrl,
  resolveMediaAssetUrl,
  resolveListingThumbnail,
};
