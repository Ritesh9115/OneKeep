// =========================================================================
// WYNKIE Admin — RFC 6238 TOTP & AES-256-GCM Secret Protection Helper
// Pure Node.js standard crypto implementation (zero external dependencies)
// =========================================================================

const crypto = require('crypto');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function computeHotp(secretBuffer, counter) {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', secretBuffer).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1_000_000).padStart(6, '0');
}

function verifyTotpCode(secretBase32, code, { windowSteps = 1, nowMs = Date.now(), lastUsedStep = null } = {}) {
  const normalizedCode = String(code || '').trim();
  if (!/^\d{6}$/.test(normalizedCode)) {
    return { valid: false, step: null };
  }
  const secretBuf = base32Decode(secretBase32);
  if (!secretBuf.length) {
    return { valid: false, step: null };
  }

  const currentStep = Math.floor(nowMs / 1000 / 30);
  const codeBuf = Buffer.from(normalizedCode, 'utf8');

  for (let offset = -windowSteps; offset <= windowSteps; offset += 1) {
    const candidateStep = currentStep + offset;
    if (lastUsedStep !== null && candidateStep <= Number(lastUsedStep)) {
      continue; // Replay defense for TOTP step
    }
    const expected = computeHotp(secretBuf, candidateStep);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (crypto.timingSafeEqual(codeBuf, expectedBuf)) {
      return { valid: true, step: candidateStep };
    }
  }

  return { valid: false, step: null };
}

function getTotpSeedCandidates() {
  const candidates = [
    process.env.MFA_TOTP_ENCRYPTION_KEY,
    process.env.COOKIE_SECRET,
    process.env.JWT_SECRET,
    process.env.SUPABASE_JWT_SECRET,
    process.env.SESSION_COOKIE_SECRET,
    process.env.FIRST_PARTY_JWT_SECRET,
  ].filter(Boolean);

  if (candidates.length === 0 && process.env.NODE_ENV === 'production') {
    throw new Error('Configuration error: MFA_TOTP_ENCRYPTION_KEY, COOKIE_SECRET, or SUPABASE_JWT_SECRET is required in production.');
  }
  if (process.env.NODE_ENV !== 'production') {
    candidates.push('dev-fallback-totp-key');
  }
  return Array.from(new Set(candidates));
}

function deriveAesKey(seed) {
  return crypto.createHash('sha256').update(`wynkie-admin-totp:${seed}`).digest();
}

function resolveTotpEncryptionKey() {
  const [primarySeed] = getTotpSeedCandidates();
  return deriveAesKey(primarySeed);
}

function encryptTotpSecret(secretBase32, employeeId) {
  const key = resolveTotpEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(String(employeeId || ''), 'utf8'));
  const encrypted = Buffer.concat([cipher.update(String(secretBase32), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

function decryptTotpSecret(payload, employeeId) {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split('.');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, dataHex] = parts;

  for (const seed of getTotpSeedCandidates()) {
    try {
      const key = deriveAesKey(seed);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
      decipher.setAAD(Buffer.from(String(employeeId || ''), 'utf8'));
      decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
      const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      // Try next configured key candidate
    }
  }
  return null;
}

module.exports = {
  generateTotpSecret,
  computeHotp,
  verifyTotpCode,
  encryptTotpSecret,
  decryptTotpSecret,
};
