// =========================================================================
// WYNKIE — Media Upload & Asset Lifecycle Service
// Supports authenticated image uploads via server-side Cloudinary streaming
// (/media/direct-upload) and large/video uploads via signed Cloudinary intent.
// =========================================================================

import { apiRequest } from './apiClient';

const MAX_INLINE_IMAGE_BYTES = 1100 * 1024; // ~1.1 MB raw -> safely < 2 MB JSON payload as base64

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(blob);
  });
}

async function compressImageDataUrl(file, maxDimension = 1600, quality = 0.85) {
  const originalDataUrl = await readBlobAsDataUrl(file);
  if (typeof document === 'undefined' || !originalDataUrl) {
    return { dataUrl: originalDataUrl, mimeType: file.type || 'image/jpeg' };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: originalDataUrl, mimeType: file.type || 'image/jpeg' });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outputMime = file.type === 'image/png' && file.size <= MAX_INLINE_IMAGE_BYTES
          ? 'image/png'
          : 'image/jpeg';
        let compressed = canvas.toDataURL(outputMime, quality);
        if (compressed.length > MAX_INLINE_IMAGE_BYTES * 1.4 && quality > 0.65) {
          compressed = canvas.toDataURL('image/jpeg', 0.68);
        }
        resolve({ dataUrl: compressed, mimeType: outputMime });
      } catch {
        resolve({ dataUrl: originalDataUrl, mimeType: file.type || 'image/jpeg' });
      }
    };
    img.onerror = () => resolve({ dataUrl: originalDataUrl, mimeType: file.type || 'image/jpeg' });
    img.src = originalDataUrl;
  });
}

async function computeSha256Hex(file) {
  const buffer = await file.arrayBuffer();
  if (globalThis.crypto?.subtle) {
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('Secure browser hashing (WebCrypto) is unavailable for large media upload');
}

function normalizeUploadedAsset(asset) {
  if (!asset) return null;
  const resolvedUrl = asset.secureUrl || asset.url || asset.downloadUrl || null;
  return {
    ...asset,
    id: asset.id,
    url: resolvedUrl,
    secureUrl: resolvedUrl,
  };
}

export const mediaService = {
  /**
   * Upload an image or video File object and return the confirmed MediaAsset record.
   */
  async uploadFile(file, { vendorId = null, isPrivate = false, maxDimension = 1600 } = {}) {
    if (!file) {
      throw new Error('No file selected for upload');
    }

    const mimeType = file.type || 'image/jpeg';

    // Route standard images through server-side Cloudinary upload (handles magic-byte check,
    // EXIF GPS stripping, SHA-256 deduplication, and zero external browser CORS issues).
    if (mimeType.startsWith('image/') && file.size <= 12 * 1024 * 1024) {
      let dataUrl;
      let resolvedMime = mimeType;

      if (file.size > MAX_INLINE_IMAGE_BYTES) {
        const compressed = await compressImageDataUrl(file, maxDimension, 0.84);
        dataUrl = compressed.dataUrl;
        resolvedMime = compressed.mimeType;
      } else {
        dataUrl = await readBlobAsDataUrl(file);
      }

      const filename = file.name || `upload-${Date.now()}.${resolvedMime.split('/')[1] || 'jpg'}`;
      const res = await apiRequest('/media/direct-upload', {
        method: 'POST',
        timeoutMs: 30000,
        body: JSON.stringify({
          filename,
          mimeType: resolvedMime,
          dataUrl,
          isPrivate,
          ...(vendorId ? { vendorId } : {}),
        }),
      });
      return normalizeUploadedAsset(res.data);
    }

    // For larger videos or non-image media, execute signed Cloudinary upload-intent -> upload -> confirm
    const contentSha256 = await computeSha256Hex(file);
    const intentRes = await apiRequest('/media/upload-intent', {
      method: 'POST',
      body: JSON.stringify({
        filename: file.name || `media-${Date.now()}`,
        mimeType,
        fileSizeBytes: file.size,
        contentSha256,
        isPrivate,
        ...(vendorId ? { vendorId } : {}),
      }),
    });

    const intent = intentRes.data;
    if (intent?.isDeduplicated && intent?.mediaAsset) {
      return normalizeUploadedAsset(intent.mediaAsset);
    }

    const params = intent?.uploadParams;
    if (!params?.uploadUrl || !intent?.mediaAsset?.id) {
      throw new Error('Failed to initialize media upload');
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', params.apiKey);
    formData.append('timestamp', String(params.timestamp));
    formData.append('signature', params.signature);
    if (params.folder) formData.append('folder', params.folder);
    if (params.tags) formData.append('tags', params.tags);
    if (params.signedPublicId) formData.append('public_id', params.signedPublicId);

    const cldResponse = await fetch(params.uploadUrl, {
      method: 'POST',
      body: formData,
    });

    if (!cldResponse.ok) {
      throw new Error(`Media storage upload failed (${cldResponse.status})`);
    }

    const cldData = await cldResponse.json();
    const confirmRes = await apiRequest(`/media/${intent.mediaAsset.id}/confirm`, {
      method: 'POST',
      body: JSON.stringify({
        width: cldData.width || null,
        height: cldData.height || null,
        secureUrl: cldData.secure_url || null,
        cloudinaryPublicId: cldData.public_id || null,
        signature: cldData.signature || null,
      }),
    });

    return normalizeUploadedAsset(confirmRes.data);
  },
};

export default mediaService;
