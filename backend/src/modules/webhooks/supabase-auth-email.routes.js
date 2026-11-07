// =========================================================================
// WYNKIE — Supabase Auth Email Webhook Express Routes
// POST /webhooks/supabase/auth-email
// =========================================================================

const express = require('express');
const { SupabaseAuthEmailController } = require('./supabase-auth-email.controller');
const { prisma } = require('../../infrastructure/prisma/client');

function createAuthEmailWebhookRouter(controller = new SupabaseAuthEmailController({ prisma })) {
  const router = express.Router();

  // POST /webhooks/supabase/auth-email (and mounted paths)
  router.post('/auth-email', controller.handleAuthEmailHook);

  return router;
}

const defaultRouter = createAuthEmailWebhookRouter();
defaultRouter.createAuthEmailWebhookRouter = createAuthEmailWebhookRouter;

module.exports = defaultRouter;

