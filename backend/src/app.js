// =========================================================================
// ONE KEEP — Core Express Application
// Configures middleware, security policies, routes, and error handling
// =========================================================================

const express = require('express');
const helmet = require('helmet');
const hpp = require('hpp');
const corsMiddleware = require('./config/cors');
const requestIdMiddleware = require('./middleware/request-id/requestId');
const { serverTimingMiddleware } = require('./middleware/timing/serverTiming');
const { responseCompressionMiddleware } = require('./middleware/http/responseCompression');
const { generalRateLimiter } = require('./middleware/rate-limit/rateLimiter');
const { attachRateLimitIdentity } = require('./middleware/rate-limit/clientIdentity');
const { errorHandler, notFoundHandler } = require('./middleware/error-handler/errorHandler');
const AppError = require('./shared/errors/AppError');
const { ErrorCodes } = require('./shared/errors/constants');
const EmbeddingProvider = require('./infrastructure/ai/embedding-provider');
const { healthRouter } = require('./modules/health/health.routes');
const authRouter = require('./modules/auth/auth.routes');
const adminWorkforceRouter = require('./modules/admin-workforce/workforce.routes');
const adminOperationsRouter = require('./modules/admin-operations/operations.routes');
const adminIntelligenceRouter = require('./modules/admin-intelligence/intelligence.routes');
const userRouter = require('./modules/users/user.routes');
const rbacRouter = require('./modules/rbac/rbac.routes');
const vendorRouter = require('./modules/vendors/vendor.routes');
const branchRouter = require('./modules/branches/branch.routes');
const complianceRouter = require('./modules/compliance/compliance.routes');
const categoryRouter = require('./modules/catalog/category.routes');
const catalogRouter = require('./modules/catalog/catalog.routes');
const listingRouter = require('./modules/catalog/listing.routes');
const mediaRouter = require('./modules/media/media.routes');
const discoveryRouter = require('./modules/search/discovery.routes');
const aiSearchRouter = require('./modules/search/ai-search.routes');
const inventoryRouter = require('./modules/inventory/inventory.routes');
const cartRouter = require('./modules/cart/cart.routes');
const couponRouter = require('./modules/coupons/coupon.routes');
const checkoutRouter = require('./modules/checkout/checkout.routes');
const orderRouter = require('./modules/orders/order.routes');
const paymentRouter = require('./modules/payments/payment.routes');
const returnRouter = require('./modules/returns/return.routes');
const invoiceRouter = require('./modules/invoices/invoice.routes');
const financeRouter = require('./modules/finance/finance.routes');
const shipmentRouter = require('./modules/delivery/shipment.routes');
const deliveryRouter = require('./modules/delivery/delivery.routes');
const restaurantRouter = require('./modules/restaurant/restaurant.routes');
const serviceRouter = require('./modules/services/service.routes');
const rentalRouter = require('./modules/rentals/rental.routes');
const subscriptionRouter = require('./modules/subscriptions/subscription.routes');
const { leadRouter, advertisingRouter } = require('./modules/monetization/monetization.routes');
const communityRouter = require('./modules/community/community.routes');
const { storyRouter } = require('./modules/stories/story.routes');
const reviewRouter = require('./modules/reviews/reviews.routes');
const messagingRouter = require('./modules/messaging/messaging.routes');
const moderationRouter = require('./modules/moderation/moderation.routes');
const notificationsRouter = require('./modules/notifications/notifications.routes');
const partnerRouter = require('./modules/partners/partner.routes');
const outboxRouter = require('./modules/notifications/outbox.routes');
const posRouter = require('./modules/pos/pos.routes');
const groupCommerceRouter = require('./modules/group-commerce/groupCommerce.routes');
const authEmailWebhookRouter = require('./modules/webhooks/supabase-auth-email.routes');
const emailPreviewRouter = require('./modules/system/email-preview.routes');
const { logger } = require('./infrastructure/logger/logger');
const packageJson = require('../package.json');

// Polyfill JSON serialization for BigInt database fields
if (typeof BigInt !== 'undefined' && !BigInt.prototype.toJSON) {
  BigInt.prototype.toJSON = function () {
    return Number(this);
  };
}

function createApp() {
  const app = express();

  // 1. Trust proxy for upstream reverse proxies (AWS ALB / Cloudflare)
  const trustProxySetting = process.env.TRUST_PROXY || 1;
  app.set('trust proxy', isNaN(trustProxySetting) ? trustProxySetting : parseInt(trustProxySetting, 10));

  // 2. Security Headers Middleware (Helmet)
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    hsts: process.env.NODE_ENV === 'production' ? {
      maxAge: 31536000,
      includeSubDomains: true,
      preload: true,
    } : false,
    frameguard: { action: 'deny' },
    noSniff: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));

  // Legacy header compatibility
  app.use((req, res, next) => {
    res.setHeader('X-XSS-Protection', '0');
    next();
  });

  // 3. CORS Policy
  app.use(corsMiddleware);

  // 4. Request Correlation ID, Sanitized Server-Timing & Response Compression
  app.use(requestIdMiddleware);
  app.use(serverTimingMiddleware);
  app.use(responseCompressionMiddleware);

  // 5. Body Parsers with limits & raw body capture for webhook signature verification
  const maxJsonLimit = process.env.MAX_JSON_BODY_SIZE || '2mb';
  app.use(express.json({
    limit: maxJsonLimit,
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  }));
  app.use(express.urlencoded({ extended: true, limit: maxJsonLimit }));

  // 6. HTTP Parameter Pollution Protection:
  // Detects duplicate query parameters and rejects duplicate scalar parameters with HTTP 400
  app.use(hpp());
  app.use((req, res, next) => {
    if (req.queryPolluted && Object.keys(req.queryPolluted).length > 0) {
      const allowedArrayParams = new Set(['tags', 'categories', 'categoryIds', 'status', 'statuses', 'brands', 'brandIds']);
      for (const key of Object.keys(req.queryPolluted)) {
        if (!allowedArrayParams.has(key)) {
          return next(new AppError(
            `Validation failed: duplicate scalar query parameter '${key}' is not allowed`,
            400,
            ErrorCodes.VALIDATION_ERROR,
            [{ field: key, message: `Duplicate scalar query parameter '${key}' is not allowed`, rule: 'duplicate_parameter' }]
          ));
        }
      }
    }
    next();
  });

  // 7. Request Logging with Sensitive Secret Redaction
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      const durationMs = Date.now() - start;
      const sanitizedUrl = EmbeddingProvider.redactSecret(req.originalUrl);
      logger.info(`${req.method} ${sanitizedUrl} ${res.statusCode} - ${durationMs}ms`, {
        requestId: req.id,
        method: req.method,
        path: sanitizedUrl,
        statusCode: res.statusCode,
        durationMs,
        ip: req.ip,
      });
    });
    next();
  });

  // 7. Base and Health Routes
  app.get('/', (req, res) => {
    return res.status(200).json({
      name: 'ONE KEEP API',
      description: 'Unified local commerce, vertical discovery, and multi-tenant operations backend',
      version: packageJson.version,
      status: 'ONLINE',
      health: '/api/v1/health',
      docs: '/api/v1/health/readiness',
    });
  });

  // Compatibility health endpoint
  app.use('/health', healthRouter);

  // 8. Dedicated Webhooks Namespace (e.g. POST /webhooks/supabase/auth-email)
  app.use('/webhooks/supabase', authEmailWebhookRouter);

  // Development Email Previews
  app.use('/dev/email-previews', emailPreviewRouter);

  // API v1 Namespace
  const apiV1Router = express.Router();
  apiV1Router.use(attachRateLimitIdentity);
  apiV1Router.use(generalRateLimiter);
  apiV1Router.use('/health', healthRouter);
  apiV1Router.use('/auth', authRouter);
  apiV1Router.use('/users', userRouter);
  apiV1Router.use('/rbac', rbacRouter);
  apiV1Router.use('/vendors', vendorRouter);
  apiV1Router.use('/branches', branchRouter);
  apiV1Router.use('/compliance', complianceRouter);
  apiV1Router.use('/categories', categoryRouter);
  apiV1Router.use('/catalog', catalogRouter);
  apiV1Router.use('/listings', listingRouter);
  apiV1Router.use('/media', mediaRouter);
  apiV1Router.use('/discovery', discoveryRouter);
  apiV1Router.use('/search', aiSearchRouter);
  apiV1Router.use('/inventory', inventoryRouter);
  apiV1Router.use('/cart', cartRouter);
  apiV1Router.use('/coupons', couponRouter);
  apiV1Router.use('/checkout', checkoutRouter);
  apiV1Router.use('/orders', orderRouter);
  apiV1Router.use('/payments', paymentRouter);
  apiV1Router.use('/returns', returnRouter);
  apiV1Router.use('/invoices', invoiceRouter);
  apiV1Router.use('/finance', financeRouter);
  apiV1Router.use('/shipments', shipmentRouter);
  apiV1Router.use('/delivery', deliveryRouter);
  apiV1Router.use('/restaurants', restaurantRouter);
  apiV1Router.use('/services', serviceRouter);
  apiV1Router.use('/rentals', rentalRouter);
  apiV1Router.use('/subscriptions', subscriptionRouter);
  apiV1Router.use('/leads', leadRouter);
  apiV1Router.use('/advertising', advertisingRouter);
  apiV1Router.use('/community', communityRouter);
  apiV1Router.use('/stories', storyRouter);
  apiV1Router.use('/reviews', reviewRouter);
  apiV1Router.use('/messaging', messagingRouter);
  apiV1Router.use('/moderation', moderationRouter);
  apiV1Router.use('/notifications', notificationsRouter);
  apiV1Router.use('/partner-applications', partnerRouter);
  apiV1Router.use('/outbox', outboxRouter);
  apiV1Router.use('/admin/workforce', adminWorkforceRouter);
  apiV1Router.use('/admin/ops', adminOperationsRouter);
  apiV1Router.use('/admin/intelligence', adminIntelligenceRouter);
  apiV1Router.use('/pos', posRouter);
  apiV1Router.use('/group-carts', groupCommerceRouter);
  apiV1Router.use('/system/outbox', outboxRouter);
  apiV1Router.use('/system/email-previews', emailPreviewRouter);
  apiV1Router.use('/webhooks/supabase', authEmailWebhookRouter);

  app.use('/api/v1', apiV1Router);

  // 8. 404 Route Not Found
  app.use(notFoundHandler);

  // 9. Central Error Handler
  app.use(errorHandler);

  return app;
}

const app = createApp();

module.exports = {
  createApp,
  app,
};

