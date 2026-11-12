// =========================================================================
// WYNKIE — Standard Webhooks Signature Verifier
// Compliant with Standard Webhooks specification used by Supabase Auth Hooks
// =========================================================================

const crypto = require('crypto');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const TOLERANCE_SECONDS = 300; // 5 minutes

/**
 * Decodes Supabase / Standard Webhooks signing secrets.
 * Supports `v1,whsec_<base64>`, `whsec_<base64>`, and raw UTF-8 strings.
 */
function decodeSigningSecret(secret) {
  let normalized = String(secret || '').trim();
  if (normalized.startsWith('v1,')) {
    normalized = normalized.slice(3).trim();
  }
  if (normalized.startsWith('whsec_')) {
    return Buffer.from(normalized.slice(6), 'base64');
  }
  return Buffer.from(normalized, 'utf-8');
}

/**
 * Verifies standard webhook headers against raw body buffer
 * 
 * @param {Buffer|string} rawBody - Raw unmodified request body
 * @param {Object} headers - Express req.headers
 * @param {string} secret - Webhook signing secret (e.g. v1,whsec_... or whsec_...)
 * @returns {boolean}
 */
function verifyStandardWebhookSignature(rawBody, headers, secret) {
  if (!secret || typeof secret !== 'string' || secret.trim().length === 0) {
    return false;
  }

  const webhookId = headers['webhook-id'] || headers['Webhook-Id'];
  const webhookTimestamp = headers['webhook-timestamp'] || headers['Webhook-Timestamp'];
  const webhookSignature = headers['webhook-signature'] || headers['Webhook-Signature'];

  if (!webhookId || !webhookTimestamp || !webhookSignature) {
    return false;
  }

  // 1. Verify timestamp within 5-minute tolerance
  const timestampNum = parseInt(webhookTimestamp, 10);
  if (isNaN(timestampNum)) {
    return false;
  }

  const currentSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(currentSeconds - timestampNum) > TOLERANCE_SECONDS) {
    return false;
  }

  // 2. Decode signing secret
  const secretBytes = decodeSigningSecret(secret);

  // 3. Format payload to sign: "${webhook_id}.${webhook_timestamp}.${body}"
  const bodyString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf-8') : (rawBody || '');
  const toSign = `${webhookId}.${webhookTimestamp}.${bodyString}`;

  // 4. Compute expected base64 signature
  const expectedSignature = crypto
    .createHmac('sha256', secretBytes)
    .update(toSign)
    .digest('base64');

  // 5. Compare with space-delimited signatures (e.g. "v1,abc v1,def")
  const candidates = webhookSignature.split(' ');
  for (const candidate of candidates) {
    const parts = candidate.split(',');
    if (parts.length === 2 && parts[0] === 'v1') {
      const sig = parts[1];
      if (sig.length === expectedSignature.length) {
        try {
          if (crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSignature))) {
            return true;
          }
        } catch (_) {
          // Fall through to next candidate if buffer length differs
        }
      }
    }
  }

  return false;
}

/**
 * Helper to generate a valid Standard Webhook signature (for testing)
 * 
 * @param {string} msgId
 * @param {number} timestamp
 * @param {string} bodyString
 * @param {string} secret
 * @returns {string}
 */
function generateTestWebhookSignature(msgId, timestamp, bodyString, secret) {
  const secretBytes = decodeSigningSecret(secret);

  const toSign = `${msgId}.${timestamp}.${bodyString}`;
  const sig = crypto.createHmac('sha256', secretBytes).update(toSign).digest('base64');
  return `v1,${sig}`;
}

module.exports = {
  decodeSigningSecret,
  verifyStandardWebhookSignature,
  generateTestWebhookSignature,
  TOLERANCE_SECONDS,
};

