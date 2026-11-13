// =========================================================================
// ONE KEEP — CORS Configuration
// Multi-tenant web and mobile client origin policy with credential safety
// =========================================================================

const cors = require('cors');
const config = require('./env');

const corsOptions = {
  origin: (origin, callback) => {
    // 1. Allow non-browser clients (React Native mobile apps, cURL, server-to-server)
    // Mobile clients send native HTTP requests without an Origin header
    if (!origin) {
      return callback(null, true);
    }

    // 2. Production Origin Security: strict allowlist matching + authoritative wynkie.in domain matching
    if (config.isProduction) {
      const isWynkieOrigin = /^https:\/\/(.*\.)?wynkie\.in$/i.test(origin);
      if (isWynkieOrigin || config.allowedOrigins.includes(origin)) {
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
    'X-Internal-System-Key',
    'X-Monitoring-Secret',
    'X-Internal-Monitoring',
    'Last-Event-ID',
    'Cache-Control',
  ],
  exposedHeaders: ['X-Request-ID', 'Content-Disposition', 'Server-Timing'],
  credentials: true,
  maxAge: 86400, // 24 hours
};

module.exports = cors(corsOptions);
