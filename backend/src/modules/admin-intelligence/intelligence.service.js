// =========================================================================
// WYNKIE Admin Phase 3 — Platform Intelligence, Finance, Delivery,
// Workforce Performance & Platform Control Center Service
// =========================================================================

const AdminAnalyticsRepository = require('../../repositories/AdminAnalyticsRepository');
const AdminFinanceRepository = require('../../repositories/AdminFinanceRepository');
const AdminDeliveryControlRepository = require('../../repositories/AdminDeliveryControlRepository');
const AdminWorkforceService = require('../admin-workforce/workforce.service');
const { getPrismaClient } = require('../../infrastructure/prisma/client');

const dynamicPrisma = new Proxy(
  {},
  {
    get(target, prop) {
      const client = getPrismaClient();
      const val = client[prop];
      if (typeof val === 'function') return val.bind(client);
      return val;
    },
  }
);

class AdminIntelligenceService {
  constructor({ analyticsRepo = null, financeRepo = null, controlRepo = null, workforceService = null } = {}) {
    this.analyticsRepo = analyticsRepo || new AdminAnalyticsRepository(dynamicPrisma);
    this.financeRepo = financeRepo || new AdminFinanceRepository(dynamicPrisma);
    this.controlRepo = controlRepo || new AdminDeliveryControlRepository(dynamicPrisma);
    this.workforceService = workforceService || new AdminWorkforceService();
  }

  async _actor(auth) {
    return this.workforceService.resolveActorContext(auth);
  }

  // 1. Analytics
  async getAnalyticsOverview(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.analyticsRepo.getPlatformAnalyticsOverview({ actorContext, ...query });
  }

  async getGeographicAnalytics(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.analyticsRepo.getGeographicAnalytics({ actorContext, ...query });
  }

  // 2. Finance & Commission Policies & Settlements
  async getFinanceDashboard(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.financeRepo.getFinanceDashboard({ actorContext, ...query });
  }

  async listLedgerTransactions(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.financeRepo.listLedgerTransactions({ actorContext, ...query });
  }

  async listCommissionPolicies(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.financeRepo.listCommissionPolicies({ actorContext, ...query });
  }

  async createCommissionPolicy(auth, data = {}) {
    const actorContext = await this._actor(auth);
    return this.financeRepo.createCommissionPolicy({ actorContext, ...data });
  }

  async approveCommissionPolicy(auth, policyId) {
    const actorContext = await this._actor(auth);
    return this.financeRepo.approveCommissionPolicy(policyId, { actorContext });
  }

  async listPayoutRequests(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.financeRepo.listPayoutRequests({ actorContext, ...query });
  }

  async processPayoutAction(auth, payoutId, data = {}) {
    const actorContext = await this._actor(auth);
    return this.financeRepo.processPayoutAction(payoutId, { actorContext, ...data });
  }

  // 3. Delivery Workforce & Operations
  async listDeliveryApplications(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.listDeliveryApplications({ actorContext, ...query });
  }

  async getDeliveryApplicationDetail(auth, applicationId) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.getDeliveryApplicationDetail(applicationId, { actorContext });
  }

  async reviewDeliveryDocument(auth, applicationId, documentId, data = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.reviewDeliveryDocument(applicationId, documentId, { actorContext, ...data });
  }

  async updateDeliveryVerification(auth, applicationId, data = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.updateDeliveryVerification(applicationId, { actorContext, ...data });
  }

  async reviewDeliveryApplication(auth, applicationId, data = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.reviewDeliveryApplication(applicationId, { actorContext, ...data });
  }

  async activateDeliveryPartner(auth, applicationId) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.activateDeliveryPartner(applicationId, { actorContext });
  }

  async updatePartnerActivationStatus(auth, userId, data = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.updatePartnerActivationStatus(userId, { actorContext, ...data });
  }

  async getDeliveryOperationsDashboard(auth) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.getDeliveryOperationsDashboard({ actorContext });
  }

  async getDeliveryFleetTelemetry(auth) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.getDeliveryFleetTelemetry({ actorContext });
  }

  async upsertDeliveryEarningPolicy(auth, body = {}) {
    const actorContext = await this._actor(auth);
    const PartnerEarningsRepository = require('../../repositories/PartnerEarningsRepository');
    return new PartnerEarningsRepository().upsertEarningPolicy({ actorContext, ...body });
  }

  async adjudicatePartnerPayout(auth, requestId, body = {}) {
    const actorContext = await this._actor(auth);
    const PartnerEarningsRepository = require('../../repositories/PartnerEarningsRepository');
    return new PartnerEarningsRepository().adjudicatePayoutRequest({ actorContext, requestId, ...body });
  }

  async recordPartnerLedgerAdjustment(auth, body = {}) {
    const actorContext = await this._actor(auth);
    const PartnerEarningsRepository = require('../../repositories/PartnerEarningsRepository');
    return new PartnerEarningsRepository().recordLedgerAdjustment({ actorContext, ...body });
  }

  async listSafetyIncidents(auth, query = {}) {
    const actorContext = await this._actor(auth);
    const DeliverySafetyRepository = require('../../repositories/DeliverySafetyRepository');
    return new DeliverySafetyRepository().listIncidentsForAdmin({ actorContext, ...query });
  }

  async updateSafetyIncidentStatus(auth, incidentId, body = {}) {
    const actorContext = await this._actor(auth);
    const DeliverySafetyRepository = require('../../repositories/DeliverySafetyRepository');
    return new DeliverySafetyRepository().updateIncidentStatus({ actorContext, incidentId, ...body });
  }

  async moderateDeliveryRating(auth, ratingId, body = {}) {
    const actorContext = await this._actor(auth);
    const DeliverySafetyRepository = require('../../repositories/DeliverySafetyRepository');
    return new DeliverySafetyRepository().moderateRating({ actorContext, ratingId, ...body });
  }

  async listDeliverySupportTickets(auth, query = {}) {
    const actorContext = await this._actor(auth);
    const DeliverySafetyRepository = require('../../repositories/DeliverySafetyRepository');
    return new DeliverySafetyRepository().listTicketsForStaff({ actorContext, ...query });
  }

  async getDeliverySupportTicket(auth, ticketId) {
    const actorContext = await this._actor(auth);
    const DeliverySafetyRepository = require('../../repositories/DeliverySafetyRepository');
    return new DeliverySafetyRepository().getTicket({ actorContext, ticketId });
  }

  async addDeliverySupportTicketMessage(auth, ticketId, body = {}) {
    const actorContext = await this._actor(auth);
    const DeliverySafetyRepository = require('../../repositories/DeliverySafetyRepository');
    return new DeliverySafetyRepository().addTicketMessage({ actorContext, ticketId, ...body });
  }

  async updateDeliverySupportTicketStatus(auth, ticketId, body = {}) {
    const actorContext = await this._actor(auth);
    const DeliverySafetyRepository = require('../../repositories/DeliverySafetyRepository');
    return new DeliverySafetyRepository().updateTicketStatus({ actorContext, ticketId, ...body });
  }

  // 4. Workforce Performance
  async listEmployeePerformance(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.listEmployeePerformance({ actorContext, ...query });
  }

  async createPerformanceReview(auth, data = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.createPerformanceReview({ actorContext, ...data });
  }

  // 5. Platform Control Center
  async listCategoryProposals(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.listCategoryProposals({ actorContext, ...query });
  }

  async createCategoryProposal(auth, data = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.createCategoryProposal({ actorContext, ...data });
  }

  async reviewCategoryProposal(auth, proposalId, data = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.reviewCategoryProposal(proposalId, { actorContext, ...data });
  }

  async listPlatformConfigs(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.listPlatformConfigs({ actorContext, ...query });
  }

  async upsertPlatformConfig(auth, data = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.upsertPlatformConfig({ actorContext, ...data });
  }

  async listCouponsAndCampaigns(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.controlRepo.listCouponsAndCampaigns({
      actorContext,
      includeDisabled: query.includeDisabled === true || query.includeDisabled === 'true',
      search: query.search || '',
      verticalType: query.verticalType || '',
    });
  }
}

module.exports = AdminIntelligenceService;
