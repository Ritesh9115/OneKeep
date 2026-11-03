// =========================================================================
// ONE KEEP — Structured Application Logger
// JSON/formatted logging with automatic secret redaction and correlation ID
// =========================================================================

const config = require('../../config/env');

// Sensitive keys to redact automatically from logs
const SENSITIVE_KEYS = new Set([
  'password',
  'token',
  'refreshtoken',
  'access_token',
  'refresh_token',
  'secret',
  'authorization',
  'cookie',
  'otp',
  'otpcode',
  'otp_code',
  'connectionstring',
  'database_url',
  'apikey',
  'api_key',
  'privatekey',
  'private_key',
  'cvv',
  'cardnumber',
]);

/**
 * Recursively sanitize objects to redact sensitive fields
 * 
 * @param {any} item
 * @param {number} depth
 * @returns {any}
 */
function sanitize(item, depth = 0) {
  if (depth > 6) return '[Max Depth Exceeded]';
  if (!item || typeof item !== 'object') {
    return item;
  }

  if (item instanceof Error) {
    return {
      message: item.message,
      name: item.name,
      stack: item.stack,
      ...(item.errorCode ? { errorCode: item.errorCode } : {}),
      ...(item.statusCode ? { statusCode: item.statusCode } : {}),
      ...(item.details ? { details: sanitize(item.details, depth + 1) } : {}),
    };
  }

  if (Array.isArray(item)) {
    return item.map(i => sanitize(i, depth + 1));
  }

  const clean = {};
  for (const [key, value] of Object.entries(item)) {
    const lowerKey = key.toLowerCase();
    if (SENSITIVE_KEYS.has(lowerKey)) {
      clean[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      clean[key] = sanitize(value, depth + 1);
    } else if (typeof value === 'string' && (value.startsWith('postgresql://') || value.startsWith('postgres://'))) {
      clean[key] = '[REDACTED_DB_URL]';
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

class Logger {
  constructor(context = 'App') {
    this.context = context;
  }

  _format(level, message, meta = null) {
    const timestamp = new Date().toISOString();
    const payload = {
      timestamp,
      level,
      context: this.context,
      message,
    };

    if (meta !== null && meta !== undefined) {
      payload.meta = sanitize(meta);
    }

    if (config.isTest) {
      // In tests, format concisely or silent if needed
      return JSON.stringify(payload);
    }

    return JSON.stringify(payload);
  }

  info(message, meta = null) {
    console.log(this._format('INFO', message, meta));
  }

  warn(message, meta = null) {
    console.warn(this._format('WARN', message, meta));
  }

  error(message, meta = null) {
    console.error(this._format('ERROR', message, meta));
  }

  debug(message, meta = null) {
    if (!config.isProduction) {
      console.log(this._format('DEBUG', message, meta));
    }
  }

  child(context) {
    return new Logger(`${this.context}:${context}`);
  }
}

const defaultLogger = new Logger('OneKeep');

module.exports = {
  Logger,
  logger: defaultLogger,
  sanitize,
};

