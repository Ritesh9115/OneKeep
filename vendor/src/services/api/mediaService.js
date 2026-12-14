import { apiRequest } from './apiClient';

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

async function computeSha256Hex(file) {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof file.arrayBuffer === 'function') {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `fallback-${file.name}-${file.size}-${Date.now()}`;
}

async function uploadMediaAsset({ vendorId, file, fallbackName, isPrivate }) {
  const contentSha256 = await computeSha256Hex(file);
  const mimeType = file.type || (isPrivate ? 'application/pdf' : 'image/jpeg');
  const filename = file.name || fallbackName;

  const intentRes = await apiRequest('/media/upload-intent', {
    method: 'POST',
    headers: { 'x-vendor-id': vendorId },
    body: {
      vendorId,
      filename,
      mimeType,
      fileSizeBytes: file.size,
      contentSha256,
      isPrivate,
    },
  });

  const intent = intentRes?.data || intentRes;
  const asset = intent?.mediaAsset || intent;
  const assetId = asset?.id || intent?.assetId;

  if (intent?.isDeduplicated && assetId) {
    return { ...asset, id: assetId, assetId };
  }

  const params = intent?.uploadParams;
  if (params?.uploadUrl && params?.signature && params?.apiKey && !String(params.uploadUrl).includes('mock')) {
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('api_key', params.apiKey);
      formData.append('timestamp', String(params.timestamp));
      formData.append('signature', params.signature);
      if (params.folder) formData.append('folder', params.folder);
      if (params.signedPublicId) formData.append('public_id', params.signedPublicId);
      if (params.tags) formData.append('tags', params.tags);

      const uploadRes = await fetch(params.uploadUrl, {
        method: 'POST',
        body: formData,
      });
      if (uploadRes.ok) {
        const cloudJson = await uploadRes.json().catch(() => ({}));
        const confirmRes = await apiRequest(`/media/${assetId}/confirm`, {
          method: 'POST',
          headers: { 'x-vendor-id': vendorId },
          body: {
            cloudinaryPublicId: cloudJson?.public_id || null,
            width: cloudJson?.width || null,
            height: cloudJson?.height || null,
          },
        });
        const confirmed = confirmRes?.data || confirmRes;
        const finalId = confirmed?.id || assetId;
        return { ...confirmed, id: finalId, assetId: finalId };
      }
    } catch {
      // Fall back to direct backend upload below
    }
  }

  // Direct-upload fallback
  const dataUrl = await readFileAsDataUrl(file);
  const directRes = await apiRequest('/media/direct-upload', {
    method: 'POST',
    headers: { 'x-vendor-id': vendorId },
    body: {
      vendorId,
      filename,
      mimeType,
      dataUrl,
      isPrivate,
    },
  });
  const directAsset = directRes?.data || directRes;
  const directId = directAsset?.id || directAsset?.assetId;
  return { ...directAsset, id: directId, assetId: directId };
}

export const mediaService = {
  /**
   * Private compliance document upload workflow:
   * 1. Request upload-intent (filename, mimeType, fileSizeBytes, contentSha256, isPrivate: true)
   * 2. Upload bytes to signed Cloudinary uploadParams URL (or direct-upload fallback)
   * 3. Confirm asset upload
   */
  async uploadPrivateComplianceDocument({ vendorId, file, documentType }) {
    return uploadMediaAsset({
      vendorId,
      file,
      fallbackName: `${documentType || 'compliance-doc'}.pdf`,
      isPrivate: true,
    });
  },

  async uploadPublicProductImage({ vendorId, file }) {
    return uploadMediaAsset({
      vendorId,
      file,
      fallbackName: 'product-image.jpg',
      isPrivate: false,
    });
  },

  async linkListingMedia({ vendorId, listingId, mediaAssetId, isPrimary = true, displayOrder = 0 }) {
    const res = await apiRequest('/media/link', {
      method: 'POST',
      headers: vendorId ? { 'x-vendor-id': vendorId } : {},
      body: { listingId, mediaAssetId, isPrimary, displayOrder },
    });
    return res?.data || res;
  },

  async getSignedAssetUrl(assetId, { vendorId, signal } = {}) {
    const res = await apiRequest(`/media/${assetId}`, {
      method: 'GET',
      signal,
      headers: vendorId ? { 'x-vendor-id': vendorId } : {},
    });
    return res?.data || res;
  },
};
