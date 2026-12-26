// =========================================================================
// ONE KEEP — CORS Configuration
// Multi-tenant web and mobile client origin policy with credential safety
// =========================================================================

const cors = require('cors');
const config = require('./env');

const TRUSTED_PRODUCTION_ORIGINS = new Set([
  'https://wynkie.in',
  'https://www.wynkie.in',
  'https://shop.wynkie.in',
  'https://vendor.wynkie.in',
  'https://admin.wynkie.in',
  'https://partner.wynkie.in',
  'https://delivery.wynkie.in',
  'https://api.wynkie.in',
]);

const corsOptions = {
  origin: (origin, callback) => {
    // 1. Allow non-browser clients (React Native mobile apps, cURL, server-to-server)
    // Mobile clients send native HTTP requests without an Origin header
    if (!origin) {
      return callback(null, true);
    }

    // 2. Production Origin Security: strictly explicit trusted origins and configured allowed origins (no wildcard or arbitrary subdomain matching)
    if (config.isProduction) {
      const normalizedOrigin = String(origin).trim().replace(/\/+$/, '');
      const isExplicitAllowed = config.allowedOrigins
        .filter((o) => o !== '*')
        .includes(normalizedOrigin);
      const isTrustedOrigin = TRUSTED_PRODUCTION_ORIGINS.has(normalizedOrigin);

      if (isExplicitAllowed || isTrustedOrigin) {
        return callback(null, true);
      }
      return callback(null, false);
    }

    // 3. Development/Test: Allow configured origins, localhost, or wildcard
    if (
      config.allowedOrigins.includes('*') ||
      config.allowedOrigins.includes(origin) ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    ) {
      return callback(null, true);
    }

    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Request-ID',
    'X-Tenant-Vendor-ID',
    'X-Branch-ID',
    'X-Guest-Cart-Token',
    'Idempotency-Key',
    'X-Idempotency-Key',
    'X-Vendor-ID',
    'X-Wynkie-Portal',
    'X-Internal-System-Key',
    'X-Monitoring-Secret',
    'X-Internal-Monitoring',
    'Last-Event-ID',
    'Cache-Control',
  ],
  exposedHeaders: ['X-Request-ID', 'X-Guest-Cart-Token', 'Content-Disposition', 'Server-Timing'],
  credentials: true,
  maxAge: 86400, // 24 hours
};

const middleware = cors(corsOptions);
middleware.corsOptions = corsOptions;
middleware.TRUSTED_PRODUCTION_ORIGINS = TRUSTED_PRODUCTION_ORIGINS;

module.exports = middleware;
