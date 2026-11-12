// =========================================================================
// WYNKIE — Media Transformation & Playback Helper Utilities
// Optimizes trusted CDN image URLs (Unsplash, Cloudinary) without modifying
// external identity or fabricating placeholder media.
// =========================================================================

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)(\?|$)/i;

export function isVideoMediaUrl(url) {
  return typeof url === 'string' && VIDEO_EXT_RE.test(url.trim());
}

/**
 * Extracts a safe image poster URL from a post/reel payload across
 * `mediaMetadata.thumbnailUrl`, `mediaAsset.thumbnailUrl`, or image fields,
 * skipping raw video `.mp4/.webm` URLs.
 */
export function extractPostPosterUrl(post) {
  if (!post) return null;
  const mediaItems = Array.isArray(post.mediaItems) ? post.mediaItems : [];

  for (const item of mediaItems) {
    const metaThumb = item?.mediaMetadata?.thumbnailUrl;
    if (typeof metaThumb === 'string' && metaThumb.trim() && !isVideoMediaUrl(metaThumb)) {
      return metaThumb.trim();
    }
    const asset = item?.mediaAsset || item;
    const assetThumb = asset?.thumbnailUrl;
    if (typeof assetThumb === 'string' && assetThumb.trim() && !isVideoMediaUrl(assetThumb)) {
      return assetThumb.trim();
    }
    const assetUrl = asset?.url;
    const mime = String(asset?.mimeType || '');
    if (
      typeof assetUrl === 'string' &&
      assetUrl.trim() &&
      (mime.startsWith('image/') || !isVideoMediaUrl(assetUrl))
    ) {
      return assetUrl.trim();
    }
  }

  const candidates = [
    post.posterUrl,
    post.thumbnailUrl,
    post.thumbnail,
    post.imageUrl,
    post.image,
  ];
  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim() && !isVideoMediaUrl(cand)) {
      return cand.trim();
    }
  }
  return null;
}

/**
 * Optimizes trusted CDN image URLs (Unsplash / Cloudinary) for target display
 * width and modern formats (`webp` / `f_auto`), preserving all other origins untouched.
 */
export function optimizeImageUrl(rawUrl, { width, quality = 78 } = {}) {
  if (typeof rawUrl !== 'string') return rawUrl;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  const parsedWidth = Number(width);
  const safeWidth = Number.isFinite(parsedWidth) && parsedWidth > 0 ? Math.round(parsedWidth) : null;
  const safeQuality = Math.min(95, Math.max(45, Math.round(Number(quality) || 78)));

  // 1. Unsplash CDN (images.unsplash.com)
  if (/^https?:\/\/images\.unsplash\.com\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (safeWidth) {
        parsed.searchParams.set('w', String(safeWidth));
      }
      parsed.searchParams.set('auto', 'format');
      parsed.searchParams.set('fm', 'webp');
      parsed.searchParams.set('fit', parsed.searchParams.get('fit') || 'crop');
      parsed.searchParams.set('q', String(safeQuality));
      return parsed.toString();
    } catch {
      return trimmed;
    }
  }

  // 2. Cloudinary image CDN (res.cloudinary.com/.../image/upload/...)
  if (/^https?:\/\/res\.cloudinary\.com\/.+\/image\/upload\//i.test(trimmed)) {
    const marker = '/image/upload/';
    const idx = trimmed.indexOf(marker);
    if (idx !== -1) {
      const prefix = trimmed.slice(0, idx + marker.length);
      const rest = trimmed.slice(idx + marker.length);
      // Skip if caller already passed an explicit format/width transform
      if (!/(^|,|\/)(f_auto|w_\d+)/.test(rest.split('/')[0] || '')) {
        const transforms = ['f_auto', `q_${safeQuality}`];
        if (safeWidth) transforms.push(`w_${safeWidth}`, 'c_limit');
        return `${prefix}${transforms.join(',')}/${rest}`;
      }
    }
  }

  return trimmed;
}

/**
 * Builds responsive `srcSet` candidates for supported CDNs (Unsplash / Cloudinary).
 */
export function buildImageSrcSet(rawUrl, widths = [320, 640, 960], quality = 78) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return undefined;
  const trimmed = rawUrl.trim();
  const isOptimizable =
    /^https?:\/\/images\.unsplash\.com\//i.test(trimmed) ||
    /^https?:\/\/res\.cloudinary\.com\/.+\/image\/upload\//i.test(trimmed);

  if (!isOptimizable || !Array.isArray(widths) || widths.length === 0) {
    return undefined;
  }

  return widths
    .map((w) => Math.round(Number(w)))
    .filter((w) => Number.isFinite(w) && w > 0)
    .map((w) => `${optimizeImageUrl(trimmed, { width: w, quality })} ${w}w`)
    .join(', ');
}

export function shouldConserveNetworkData() {
  if (typeof navigator === 'undefined') return false;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!conn) return false;
  if (conn.saveData) return true;
  const eff = String(conn.effectiveType || '').toLowerCase();
  return eff === 'slow-2g' || eff === '2g';
}

/**
 * Optimizes trusted CDN video URLs (Cloudinary) with automatic format/codec (`f_auto`)
 * and adaptive quality (`q_auto:good`), preserving all other origins untouched.
 */
export function optimizeVideoUrl(rawUrl, { width = 720, quality = 'auto:good' } = {}) {
  if (typeof rawUrl !== 'string') return rawUrl;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  if (/^https?:\/\/res\.cloudinary\.com\/.+\/video\/upload\//i.test(trimmed)) {
    const marker = '/video/upload/';
    const idx = trimmed.indexOf(marker);
    if (idx !== -1) {
      const prefix = trimmed.slice(0, idx + marker.length);
      const rest = trimmed.slice(idx + marker.length);
      if (!/(^|,|\/)(f_auto|q_|w_\d+)/.test(rest.split('/')[0] || '')) {
        const transforms = ['f_auto', `q_${quality}`];
        const parsedWidth = Number(width);
        if (Number.isFinite(parsedWidth) && parsedWidth > 0) {
          transforms.push(`w_${Math.round(parsedWidth)}`, 'c_limit');
        }
        return `${prefix}${transforms.join(',')}/${rest}`;
      }
    }
  }

  return trimmed;
}

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

