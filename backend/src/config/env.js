// =========================================================================
// ONE KEEP — Environment Configuration & Validation
// Validates process.env variables and masks sensitive secrets
// =========================================================================

const fs = require('fs');
const dotenv = require('dotenv');
const path = require('path');
const { validateStagingIsolation } = require('./stagingGuards');

// Load environment variables from .env if present (supports backend/, monorepo root, or custom cwd)
const cwdEnv = path.resolve(process.cwd(), '.env');
const backendEnv = path.resolve(__dirname, '../../.env');
const rootEnv = path.resolve(__dirname, '../../../.env');
const envPath = fs.existsSync(cwdEnv) ? cwdEnv : (fs.existsSync(backendEnv) ? backendEnv : rootEnv);
dotenv.config({ path: envPath });

const NODE_ENV = process.env.NODE_ENV || 'development';
const PORT = parseInt(process.env.PORT || '4000', 10);
const DATABASE_URL = process.env.DATABASE_URL || '';
const rawOrigins = process.env.ALLOWED_ORIGINS || process.env.CORS_ALLOWED_ORIGINS;
const ALLOWED_ORIGINS = rawOrigins
  ? rawOrigins.split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean)
  : [
      'https://wynkie.in',
      'https://www.wynkie.in',
      'https://shop.wynkie.in',
      'https://vendor.wynkie.in',
      'https://admin.wynkie.in',
      'https://partner.wynkie.in',
      'https://delivery.wynkie.in',
      'https://api.wynkie.in',
      '*',
    ];

/**
 * Validate that mandatory environment variables exist
 */
function validateEnv(env = process.env) {
  const activeEnv = env.NODE_ENV || NODE_ENV || 'development';
  const missing = [];
  if (!(env.DATABASE_URL || DATABASE_URL)) {
    missing.push('DATABASE_URL');
  }

  if (activeEnv === 'staging') {
    validateStagingIsolation(env);
  }

  if (activeEnv === 'production') {
    if (!env.SUPABASE_URL && !env.SUPABASE_ISSUER) {
      missing.push('SUPABASE_URL or SUPABASE_ISSUER');
    } else {
      const url = env.SUPABASE_ISSUER || env.SUPABASE_URL;
      if (url.includes('wvsytgquphupjitscwoe.supabase.co')) {
        throw new Error('[EnvConfig] Production environment cannot use development Supabase project URL');
      }
    }
    if (env.DEMO_MODE === 'true') {
      throw new Error('[EnvConfig] DEMO_MODE is strictly prohibited in production runtime');
    }
    const otpSecret = String(env.DELIVERY_OTP_SECRET || '').trim();
    if (!otpSecret || otpSecret.length < 32 || otpSecret === 'wynkie_delivery_otp_handover_secret_key') {
      missing.push('DELIVERY_OTP_SECRET (min 32 chars)');
    }
    if (env.REDIS_URL && !String(env.REDIS_URL).trim().startsWith('rediss://')) {
      throw new Error('[EnvConfig] Production REDIS_URL must use TLS (rediss://)');
    }
    if (env.OSRM_BASE_URL && /project-osrm\.org/i.test(String(env.OSRM_BASE_URL))) {
      throw new Error('[EnvConfig] Public OSRM demo server (project-osrm.org) is prohibited in production');
    }
  }

  if (activeEnv === 'staging') {
    const otpSecret = String(env.DELIVERY_OTP_SECRET || '').trim();
    if (!otpSecret || otpSecret.length < 32 || otpSecret === 'wynkie_delivery_otp_handover_secret_key') {
      throw new Error('[EnvConfig] DELIVERY_OTP_SECRET (min 32 chars, non-default) is required in staging');
    }
  }

  if (activeEnv === 'production' && missing.length > 0) {
    throw new Error(`[EnvConfig] Missing mandatory environment variables in production: ${missing.join(', ')}`);
  }

  return {
    valid: missing.length === 0,
    missing,
  };
}

/**
 * Redact secret strings (e.g. database credentials, api keys)
 * 
 * @param {string} val
 * @returns {string}
 */
function maskSecret(val) {
  if (!val || typeof val !== 'string') return '';
  if (val.length <= 8) return '********';
  return `${val.substring(0, 4)}...${val.substring(val.length - 4)}`;
}

const config = {
  env: NODE_ENV,
  isProduction: NODE_ENV === 'production',
  isDevelopment: NODE_ENV === 'development',
  isTest: NODE_ENV === 'test',
  port: isNaN(PORT) ? 4000 : PORT,
  databaseUrl: DATABASE_URL,
  allowedOrigins: ALLOWED_ORIGINS,
  validateEnv,
  validateStagingIsolation,
  getSafeSummary() {
    return {
      NODE_ENV,
      PORT,
      DATABASE_CONFIGURED: Boolean(DATABASE_URL),
      DATABASE_URL_MASKED: maskSecret(DATABASE_URL),
      ALLOWED_ORIGINS,
    };
  },
};

module.exports = config;

