// =========================================================================
// ONE KEEP — Monetization (Verified Leads & Advertising) Express Routes (MOD-11)
// =========================================================================

const express = require('express');
const MonetizationController = require('./monetization.controller');
const { authenticate } = require('../../middleware/auth/authenticate');
const { requireActiveUser, requireRole } = require('../../middleware/auth/authorize');
const { sensitiveActionRateLimiter, generalRateLimiter } = require('../../middleware/rate-limit/rateLimiter');

const controller = new MonetizationController();

const VENDOR_MANAGEMENT_ROLES = [
  'VENDOR_OWNER',
  'VENDOR_MANAGER',
  'ADMIN',
  'SUPER_ADMIN',
  'DISTRICT_ADMIN',
];
const VENDOR_STAFF_ROLES = [
  'VENDOR_OWNER',
  'VENDOR_MANAGER',
  'BRANCH_STAFF',
  'ADMIN',
  'SUPER_ADMIN',
  'DISTRICT_ADMIN',
];

// =========================================================================
// 1. VERIFIED LEADS ROUTER (/api/v1/leads)
// =========================================================================
const leadRouter = express.Router();

// Customer submits verified inquiry (authenticated or verified guest)
leadRouter.post(
  '/',
  authenticate,
  requireActiveUser,
  sensitiveActionRateLimiter,
  controller.createLead
); // API-LED-01

// Vendor/staff queries received inquiries
leadRouter.get(
  '/',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_STAFF_ROLES),
  generalRateLimiter,
  controller.listLeads
); // API-LED-02

// Update lead status (e.g. CONTACTED, QUOTED, WON, LOST, SPAM)
leadRouter.patch(
  '/:id/status',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_STAFF_ROLES),
  sensitiveActionRateLimiter,
  controller.updateLeadStatus
); // API-LED-03

// Charge vendor for verified qualified lead (1-to-1 single charge idempotency)
leadRouter.post(
  '/:id/charge',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.chargeLead
); // API-LED-04

// =========================================================================
// 2. ADVERTISING & CAMPAIGNS ROUTER (/api/v1/advertising)
// =========================================================================
const advertisingRouter = express.Router();

// Create campaign with budget pacing
advertisingRouter.post(
  '/campaigns',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.createCampaign
); // API-ADV-01

// List campaigns for vendor with aggregated metrics
advertisingRouter.get(
  '/campaigns',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_STAFF_ROLES),
  generalRateLimiter,
  controller.listCampaigns
); // API-ADV-02

// Get single campaign details
advertisingRouter.get(
  '/campaigns/:id',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_STAFF_ROLES),
  generalRateLimiter,
  controller.getCampaign
); // API-ADV-02 sub

// Update campaign status or budget
advertisingRouter.patch(
  '/campaigns/:id',
  authenticate,
  requireActiveUser,
  requireRole(...VENDOR_MANAGEMENT_ROLES),
  sensitiveActionRateLimiter,
  controller.updateCampaign
); // API-ADV-03

// Record qualified ad spend event with MRC viewability qualification & budget capping
advertisingRouter.post(
  '/campaigns/:id/spend',
  sensitiveActionRateLimiter,
  controller.recordSpend
); // API-ADV-04

module.exports = {
  leadRouter,
  advertisingRouter,
  MonetizationController,
};

