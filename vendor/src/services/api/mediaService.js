import { apiRequest } from './apiClient';

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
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

export const mediaService = {
  /**
   * Private compliance document upload workflow:
   * 1. Request upload-intent (visibility: PRIVATE, entityType: VENDOR_COMPLIANCE)
   * 2. Upload bytes to signed URL (or direct-upload fallback when local storage mode is active)
   * 3. Confirm asset upload
   */
  async uploadPrivateComplianceDocument({ vendorId, file, documentType }) {
    const checksumSha256 = await computeSha256Hex(file);
    const mimeType = file.type || 'application/pdf';

    const intentRes = await apiRequest('/media/upload-intent', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: {
        vendorId,
        entityType: 'VENDOR_COMPLIANCE',
        visibility: 'PRIVATE',
        mimeType,
        fileSizeBytes: file.size,
        checksumSha256,
        originalFilename: file.name,
        metadata: { documentType },
      },
    });

    const intent = intentRes?.data || intentRes;
    const assetId = intent?.assetId || intent?.id;

    if (intent?.isDeduplicated && assetId) {
      return intent;
    }

    if (intent?.uploadUrl && !intent.uploadUrl.includes('/media/direct-upload')) {
      const uploadRes = await fetch(intent.uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': mimeType,
        },
        body: file,
      });
      if (!uploadRes.ok) {
        throw new Error(`Upload to storage failed (${uploadRes.status})`);
      }

      const confirmRes = await apiRequest(`/media/${assetId}/confirm`, {
        method: 'POST',
        headers: { 'x-vendor-id': vendorId },
        body: {
          fileSizeBytes: file.size,
          checksumSha256,
        },
      });
      return confirmRes?.data || confirmRes;
    }

    // Local / direct-upload fallback
    const base64Data = await readFileAsBase64(file);
    const directRes = await apiRequest('/media/direct-upload', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: {
        vendorId,
        entityType: 'VENDOR_COMPLIANCE',
        visibility: 'PRIVATE',
        mimeType,
        fileSizeBytes: file.size,
        checksumSha256,
        originalFilename: file.name,
        contentBase64: base64Data,
      },
    });
    return directRes?.data || directRes;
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
