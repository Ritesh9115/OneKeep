// =========================================================================
// ONE KEEP — Cloudinary Media Storage Infrastructure
// Official Cloudinary Node.js SDK integration for secure media lifecycle
// =========================================================================

const cloudinary = require('cloudinary').v2;
const crypto = require('crypto');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || '';
const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY || '';
const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET || '';
const CLOUDINARY_UPLOAD_FOLDER = process.env.CLOUDINARY_UPLOAD_FOLDER || 'onekeep';
const CLOUDINARY_SECURE = process.env.CLOUDINARY_SECURE !== 'false';

// Configure official Cloudinary SDK if credentials exist
if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET) {
  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
    secure: CLOUDINARY_SECURE,
  });
}

class CloudinaryClient {
  constructor() {
    this.cloudName = CLOUDINARY_CLOUD_NAME;
    this.apiKey = CLOUDINARY_API_KEY;
    this.apiSecret = CLOUDINARY_API_SECRET;
    this.baseFolder = CLOUDINARY_UPLOAD_FOLDER;
    this.secure = CLOUDINARY_SECURE;
  }

  /**
   * Check if live Cloudinary credentials are fully configured
   */
  isConfigured() {
    return Boolean(
      this.cloudName &&
      this.apiKey &&
      this.apiSecret &&
      !this.apiKey.startsWith('test_') &&
      !this.apiKey.startsWith('mock_')
    );
  }

  /**
   * Generates a signed upload signature for direct client upload
   * 
   * @param {Object} params - Parameters to sign (folder, public_id, timestamp, tags, etc.)
   * @returns {{ signature: string, timestamp: number, apiKey: string, cloudName: string, uploadUrl: string }}
   */
  generateUploadSignature(params = {}, resourceType = 'image') {
    const timestamp = Math.floor(Date.now() / 1000);
    const paramsToSign = {
      ...params,
      timestamp,
    };

    let signature;
    if (this.isConfigured()) {
      signature = cloudinary.utils.api_sign_request(paramsToSign, this.apiSecret);
    } else {
      // Deterministic mock signature for test environments without throwing 500
      const serialized = Object.keys(paramsToSign)
        .sort()
        .map((k) => `${k}=${paramsToSign[k]}`)
        .join('&');
      signature = crypto.createHash('sha256').update(`${serialized}:mock_secret`).digest('hex');
    }

    const cloud = this.cloudName || 'mock-cloud';
    const uploadUrl = `https://api.cloudinary.com/v1_1/${cloud}/${resourceType}/upload`;

    return {
      signature,
      timestamp,
      apiKey: this.apiKey || 'mock_api_key',
      cloudName: cloud,
      uploadUrl,
    };
  }

  /**
   * Verifies an incoming Cloudinary confirmation signature
   */
  verifyConfirmationSignature(publicId, version, signature) {
    if (!this.isConfigured()) {
      return true; // Pass through in unconfigured/test environments
    }
    const expected = cloudinary.utils.api_sign_request(
      { public_id: publicId, version },
      this.apiSecret
    );
    return expected === signature;
  }

  /**
   * Upload a buffer directly to Cloudinary (server-side streaming)
   */
  async uploadBuffer(buffer, options = {}) {
    if (!this.isConfigured()) {
      // Return synthetic successful response for testing environments
      const publicId = options.public_id || `${this.baseFolder}/test_${Date.now()}`;
      return {
        public_id: publicId,
        asset_id: `asset_${Date.now()}`,
        version: 1,
        format: options.format || 'jpg',
        resource_type: options.resource_type || 'image',
        bytes: buffer.length,
        width: options.width || 800,
        height: options.height || 600,
        secure_url: `https://res.cloudinary.com/mock-cloud/${options.resource_type || 'image'}/upload/v1/${publicId}.${options.format || 'jpg'}`,
      };
    }

    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: this.baseFolder,
          ...options,
        },
        (error, result) => {
          if (error) {
            return reject(new AppError(`Cloudinary upload failed: ${error.message}`, 502, ErrorCodes.BAD_GATEWAY));
          }
          resolve(result);
        }
      );
      uploadStream.end(buffer);
    });
  }

  /**
   * Delete an asset from Cloudinary by public ID
   */
  async deleteAsset(publicId, options = {}) {
    if (!this.isConfigured()) {
      return { result: 'ok', mock: true };
    }

    try {
      return await cloudinary.uploader.destroy(publicId, {
        cloud_name: this.cloudName,
        api_key: this.apiKey,
        api_secret: this.apiSecret,
        resource_type: options.resourceType || 'image',
        invalidate: true,
      });
    } catch (err) {
      throw new AppError(`Failed to delete media from Cloudinary: ${err.message}`, 502, ErrorCodes.BAD_GATEWAY);
    }
  }

  /**
   * Generate an optimized public delivery URL
   */
  getPublicUrl(publicId, options = {}) {
    const cloud = this.cloudName || 'onekeep';
    if (!this.isConfigured()) {
      return `https://res.cloudinary.com/${cloud}/image/upload/${publicId}`;
    }
    return cloudinary.url(publicId, {
      cloud_name: this.cloudName,
      secure: true,
      quality: 'auto',
      fetch_format: 'auto',
      ...options,
    });
  }

  /**
   * Generate a time-limited signed URL for private documents
   */
  getPrivateUrl(publicId, options = {}) {
    if (!this.isConfigured()) {
      return `https://res.cloudinary.com/${this.cloudName || 'onekeep'}/image/authenticated/${publicId}`;
    }
    const expiresInSeconds = options.expiresInSeconds || 300;
    const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
    return cloudinary.utils.private_download_url(publicId, options.format || 'pdf', {
      cloud_name: this.cloudName,
      api_key: this.apiKey,
      api_secret: this.apiSecret,
      expires_at: expiresAt,
      resource_type: options.resourceType || 'raw',
      type: 'authenticated',
    });
  }
}

const defaultClient = new CloudinaryClient();

module.exports = {
  CloudinaryClient,
  cloudinaryClient: defaultClient,
};
