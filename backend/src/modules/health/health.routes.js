// =========================================================================
// ONE KEEP — Health & Readiness HTTP Routes
// =========================================================================

const { Router } = require('express');
const HealthController = require('./health.controller');

function createHealthRouter(controller = new HealthController()) {
  const router = Router();

  router.get('/', controller.getHealth);
  router.get('/liveness', controller.getLiveness);
  router.get('/readiness', controller.getReadiness);

  return router;
}

module.exports = {
  createHealthRouter,
  healthRouter: createHealthRouter(),
};

