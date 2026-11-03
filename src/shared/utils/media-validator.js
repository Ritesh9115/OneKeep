// =========================================================================
// ONE KEEP — Media Content & Signature Validator
// Magic-byte signature checking, dimension/size constraints, EXIF GPS stripping
// =========================================================================

const AppError = require('../errors/AppError');
const { ErrorCodes } = require('../errors/constants');

const FILE_SIZE_LIMITS = {
  IMAGE_MAX_BYTES: 10 * 1024 * 1024,      // 10 MB for images
  DOCUMENT_MAX_BYTES: 25 * 1024 * 1024,   // 25 MB for compliance/PDF documents
};

const DIMENSION_LIMITS = {
  MIN_WIDTH: 100,
  MIN_HEIGHT: 100,
  MAX_WIDTH: 8000,
  MAX_HEIGHT: 8000,
};

/**
 * Validates file buffer magic bytes against claimed MIME type.
 *
 * @param {Buffer|Uint8Array} buffer
 * @param {string} declaredMimeType
 * @returns {{ isValid: boolean, detectedMimeType: string | null }}
 */
function validateMagicBytes(buffer, declaredMimeType) {
  if (!buffer || buffer.length < 4) {
    return { isValid: false, detectedMimeType: null };
  }

  const b0 = buffer[0];
  const b1 = buffer[1];
  const b2 = buffer[2];
  const b3 = buffer[3];

  let detected = null;

  // JPEG: FF D8 FF
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) {
    detected = 'image/jpeg';
  }
  // PNG: 89 50 4E 47
  else if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) {
    detected = 'image/png';
  }
  // WebP: RIFF .... WEBP
  else if (
    b0 === 0x52 && b1 === 0x49 && b2 === 0x46 && b3 === 0x46 &&
    buffer.length >= 12 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
  ) {
    detected = 'image/webp';
  }
  // GIF: GIF8 (47 49 46 38)
  else if (b0 === 0x47 && b1 === 0x49 && b2 === 0x46 && b3 === 0x38) {
    detected = 'image/gif';
  }
  // PDF: %PDF (25 50 44 46)
  else if (b0 === 0x25 && b1 === 0x50 && b2 === 0x44 && b3 === 0x46) {
    detected = 'application/pdf';
  }

  const normalizedDeclared = (declaredMimeType || '').toLowerCase().trim();
  const isValid = detected !== null && (
    detected === normalizedDeclared ||
    (detected === 'image/jpeg' && (normalizedDeclared === 'image/jpg' || normalizedDeclared === 'image/pjpeg'))
  );

  return {
    isValid,
    detectedMimeType: detected,
  };
}

/**
 * Validates file size limits based on media type.
 */
function validateFileSize(fileSizeBytes, isDocument = false) {
  const bytes = Number(fileSizeBytes);
  const maxBytes = isDocument ? FILE_SIZE_LIMITS.DOCUMENT_MAX_BYTES : FILE_SIZE_LIMITS.IMAGE_MAX_BYTES;

  if (bytes <= 0) {
    throw new AppError('File size must be greater than zero bytes', 400, ErrorCodes.VALIDATION_ERROR);
  }
  if (bytes > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new AppError(
      `File size (${Math.round(bytes / 1024)} KB) exceeds maximum allowed limit of ${maxMb} MB`,
      400,
      ErrorCodes.VALIDATION_ERROR
    );
  }
  return true;
}

/**
 * Validates image dimensions.
 */
function validateImageDimensions(width, height) {
  if (width == null || height == null) return true; // Optional if not yet probed
  const w = parseInt(width, 10);
  const h = parseInt(height, 10);

  if (w < DIMENSION_LIMITS.MIN_WIDTH || h < DIMENSION_LIMITS.MIN_HEIGHT) {
    throw new AppError(
      `Image dimensions (${w}x${h}) are too small. Minimum required is ${DIMENSION_LIMITS.MIN_WIDTH}x${DIMENSION_LIMITS.MIN_HEIGHT}`,
      400,
      ErrorCodes.VALIDATION_ERROR
    );
  }
  if (w > DIMENSION_LIMITS.MAX_WIDTH || h > DIMENSION_LIMITS.MAX_HEIGHT) {
    throw new AppError(
      `Image dimensions (${w}x${h}) exceed maximum allowed limit of ${DIMENSION_LIMITS.MAX_WIDTH}x${DIMENSION_LIMITS.MAX_HEIGHT}`,
      400,
      ErrorCodes.VALIDATION_ERROR
    );
  }
  return true;
}

/**
 * Strips GPS metadata IFD from JPEG EXIF buffer to protect user and business location privacy.
 *
 * @param {Buffer} buffer
 * @returns {Buffer} Sanitized buffer with GPS IFD tag removed/cleared
 */
function stripExifGps(buffer) {
  if (!buffer || buffer.length < 4) return buffer;

  // Clone buffer to avoid mutating input in place
  const sanitized = Buffer.from(buffer);

  // Check for JPEG marker FF D8
  if (sanitized[0] !== 0xff || sanitized[1] !== 0xd8) {
    return sanitized; // Non-JPEG buffers returned unmodified
  }

  let offset = 2;
  while (offset < sanitized.length - 4) {
    if (sanitized[offset] !== 0xff) {
      break;
    }
    const marker = sanitized[offset + 1];

    // End of image or SOS marker
    if (marker === 0xda || marker === 0xd9) {
      break;
    }

    const length = sanitized.readUInt16BE(offset + 2);

    // APP1 marker (EXIF) is 0xFFE1
    if (marker === 0xe1 && offset + 4 + 6 <= sanitized.length) {
      const header = sanitized.slice(offset + 4, offset + 10).toString('ascii');
      if (header.startsWith('Exif\0\0')) {
        // Look for GPS tag 0x8825 within the APP1 payload and zero it out
        const app1End = offset + 2 + length;
        for (let i = offset + 10; i < app1End - 4; i++) {
          // GPS IFD tag marker in big-endian (0x88, 0x25) or little-endian (0x25, 0x88)
          if ((sanitized[i] === 0x88 && sanitized[i + 1] === 0x25) || (sanitized[i] === 0x25 && sanitized[i + 1] === 0x88)) {
            // Null out tag and pointer to prevent GPS leakage
            sanitized[i] = 0x00;
            sanitized[i + 1] = 0x00;
            sanitized[i + 2] = 0x00;
            sanitized[i + 3] = 0x00;
          }
        }
      }
    }

    offset += 2 + length;
  }

  return sanitized;
}

module.exports = {
  FILE_SIZE_LIMITS,
  DIMENSION_LIMITS,
  validateMagicBytes,
  validateFileSize,
  validateImageDimensions,
  stripExifGps,
};

