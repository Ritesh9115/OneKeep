const crypto = require('crypto');

const INSECURE_FALLBACK_OTP_SECRET = 'wynkie_delivery_otp_handover_secret_key';

function resolveConfiguredOtpSecret(overrideSecret = null) {
  const secret = String(overrideSecret || process.env.DELIVERY_OTP_SECRET || '').trim();
  if (!secret || secret.length < 32 || secret === INSECURE_FALLBACK_OTP_SECRET) {
    return null;
  }
  return secret;
}

function deriveHandoverOtp(secret, taskNumber) {
  if (!secret || !taskNumber) return null;
  const digest = crypto.createHmac('sha256', secret).update(`handover-otp:${taskNumber}`).digest();
  return String(100000 + (digest.readUInt32BE(0) % 900000));
}

function hashHandoverOtp(secret, rawOtp) {
  return crypto.createHmac('sha256', secret).update(String(rawOtp)).digest('hex');
}

module.exports = {
  INSECURE_FALLBACK_OTP_SECRET,
  resolveConfiguredOtpSecret,
  deriveHandoverOtp,
  hashHandoverOtp,
};
