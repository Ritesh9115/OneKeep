// =========================================================================
// ONE KEEP — Health & Readiness Controller
// Handles HTTP request mapping and response dispatch for health endpoints
// Differentiates minimal public responses from detailed internal monitoring
// =========================================================================

const HealthService = require('./health.service');
const { sendSuccess, sendError } = require('../../shared/utils/response');
const { ERROR_CODES } = require('../../shared/errors/AppError');

class HealthController {
  /**
   * @param {HealthService} [healthService]
   */
  constructor(healthService = new HealthService()) {
    this.healthService = healthService;
  }

  /**
   * Checks whether the request carries authorized internal monitoring credentials
   * 
   * @param {import('express').Request} req
   * @returns {boolean}
   */
  isAuthorizedMonitoring(req) {
    const monitoringSecret = process.env.INTERNAL_MONITORING_SECRET;
    const incoming = req.headers['x-monitoring-secret'] || req.headers['x-internal-monitoring-token'];

    if (monitoringSecret) {
      return typeof incoming === 'string' && incoming.trim() === monitoringSecret.trim();
    }

    // In development or test environments without an explicit secret configured,
    // evaluate the explicit header flag
    return Boolean(req.headers['x-monitoring-secret'] || req.headers['x-internal-monitoring']);
  }

  /**
   * GET /health or GET /api/v1/health
   */
  getHealth = (req, res) => {
    const isInternal = this.isAuthorizedMonitoring(req);
    const data = isInternal
      ? this.healthService.getDetailedLiveness()
      : this.healthService.getPublicLiveness();

    return sendSuccess(res, data, 200);
  };

  /**
   * GET /api/v1/health/liveness
   */
  getLiveness = (req, res) => {
    const isInternal = this.isAuthorizedMonitoring(req);
    const data = isInternal
      ? this.healthService.getDetailedLiveness()
      : this.healthService.getPublicLiveness();

    return sendSuccess(res, data, 200);
  };

  /**
   * GET /api/v1/health/readiness
   */
  getReadiness = async (req, res, next) => {
    try {
      const dbPing = await this.healthService.checkDatabase();
      const isReady = dbPing.ok;
      const isInternal = this.isAuthorizedMonitoring(req);
      const statusCode = isReady ? 200 : 503;

      if (!isReady) {
        if (!isInternal) {
          // Public minimal error response without leaking internal database errors
          return res.status(503).json({
            success: false,
            error: {
              code: ERROR_CODES.SERVICE_UNAVAILABLE,
              message: 'Service is currently not ready to handle traffic',
            },
          });
        }

        // Privileged monitoring receives detailed diagnostic breakdown
        const detailedData = this.healthService.getDetailedReadiness(isReady, dbPing);
        return res.status(503).json({
          success: false,
          error: {
            code: ERROR_CODES.DATABASE_UNAVAILABLE,
            message: 'Database readiness check failed',
            details: detailedData,
          },
        });
      }

      const data = isInternal
        ? this.healthService.getDetailedReadiness(isReady, dbPing)
        : this.healthService.getPublicReadiness(isReady);

      return sendSuccess(res, data, statusCode);
    } catch (err) {
      next(err);
    }
  };
}

module.exports = HealthController;
