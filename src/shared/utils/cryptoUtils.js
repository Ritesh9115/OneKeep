// =========================================================================
// WYNKIE — Financial & Banking Cryptographic Utilities
// AES-256-GCM authenticated encryption with key versioning, decryption, masking and IFSC verification
// Note: This is direct symmetric AES-256-GCM authenticated encryption with key versioning,
// NOT hierarchical envelope encryption (which requires KMS KEK/DEK wrapping).
// =========================================================================

const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit IV recommended for GCM
const AUTH_TAG_LENGTH = 16;
const DEFAULT_KEY_VERSION = 'v1';

/**
 * Derives a consistent 32-byte key from the environment secret for a given version.
 * @param {string} [version='v1']
 * @returns {Buffer}
 */
function getEncryptionKey(version = DEFAULT_KEY_VERSION) {
  if (process.env.NODE_ENV === 'production' && !process.env.FINANCIAL_ENCRYPTION_KEY) {
    throw new Error('FINANCIAL_ENCRYPTION_KEY must be configured in production environment');
  }

  const versionKey = process.env[`FINANCIAL_ENCRYPTION_KEY_${version.toUpperCase()}`];
  const secret = versionKey || process.env.FINANCIAL_ENCRYPTION_KEY || process.env.JWT_SECRET || 'wynkie-financial-default-secret-key-32b';
  return crypto.createHash('sha256').update(secret).digest();
}

/**
 * Encrypt sensitive plaintext string (e.g. bank account number) using AES-256-GCM.
 * Output format: "version:iv_hex:auth_tag_hex:ciphertext_hex"
 * 
 * @param {string} plaintext
 * @param {string} [version='v1']
 * @returns {string}
 */
function encryptFinancialData(plaintext, version = DEFAULT_KEY_VERSION) {
  if (!plaintext || typeof plaintext !== 'string') {
    throw new Error('Plaintext string is required for encryption');
  }

  const key = getEncryptionKey(version);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag();

  return `${version}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

/**
 * Decrypt AES-256-GCM encrypted ciphertext string.
 * Supports versioned format "version:iv_hex:auth_tag_hex:ciphertext_hex"
 * and backward-compatible legacy format "iv_hex:auth_tag_hex:ciphertext_hex".
 * 
 * @param {string} encryptedString
 * @returns {string}
 */
function decryptFinancialData(encryptedString) {
  if (!encryptedString || typeof encryptedString !== 'string') {
    throw new Error('Encrypted string is required for decryption');
  }

  const parts = encryptedString.split(':');
  let version = DEFAULT_KEY_VERSION;
  let ivHex, authTagHex, ciphertextHex;

  if (parts.length === 4) {
    // Versioned format: v1:iv:authTag:ciphertext
    [version, ivHex, authTagHex, ciphertextHex] = parts;
  } else if (parts.length === 3) {
    // Legacy unversioned format: iv:authTag:ciphertext
    [ivHex, authTagHex, ciphertextHex] = parts;
  } else {
    throw new Error('Invalid encrypted data format: expected [version:]iv:authTag:ciphertext');
  }

  const key = getEncryptionKey(version);
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

/**
 * Re-encrypts ciphertext with a newer target key version (key rotation support).
 * 
 * @param {string} encryptedString
 * @param {string} targetVersion
 * @returns {string}
 */
function rotateFinancialCiphertext(encryptedString, targetVersion) {
  const decrypted = decryptFinancialData(encryptedString);
  return encryptFinancialData(decrypted, targetVersion);
}

/**
 * Mask sensitive account number for display/logging (e.g. ••••••••1234).
 * 
 * @param {string} accountNumber
 * @returns {string}
 */
function maskAccountNumber(accountNumber) {
  if (!accountNumber || typeof accountNumber !== 'string') {
    return '••••••••';
  }
  const clean = accountNumber.trim();
  if (clean.length <= 4) {
    return '••••' + clean;
  }
  const visible = clean.slice(-4);
  const maskedPrefix = '•'.repeat(Math.max(4, clean.length - 4));
  return `${maskedPrefix}${visible}`;
}

/**
 * Validate Indian Financial System Code (IFSC) format.
 * Structure: 4 alphabetic characters, followed by '0', followed by 6 alphanumeric characters.
 * Example: SBIN0001234, HDFC0000456
 * 
 * @param {string} ifsc
 * @returns {boolean}
 */
function isValidIfsc(ifsc) {
  if (!ifsc || typeof ifsc !== 'string') return false;
  const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
  return ifscRegex.test(ifsc.trim().toUpperCase());
}

module.exports = {
  encryptFinancialData,
  decryptFinancialData,
  rotateFinancialCiphertext,
  maskAccountNumber,
  isValidIfsc,
};

