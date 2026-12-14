// =========================================================================
// WYNKIE Admin Phase 3 — Platform Intelligence & Control Center Controller
// =========================================================================

const AdminIntelligenceService = require('./intelligence.service');

class AdminIntelligenceController {
  constructor(service = null) {
    this.service = service || new AdminIntelligenceService();
    for (const method of Object.getOwnPropertyNames(AdminIntelligenceController.prototype)) {
      if (method !== 'constructor' && typeof this[method] === 'function') {
        this[method] = this[method].bind(this);
      }
    }
  }

  async getAnalyticsOverview(req, res, next) {
    try {
      const data = await this.service.getAnalyticsOverview(req.auth, req.query);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async getGeographicAnalytics(req, res, next) {
    try {
      const data = await this.service.getGeographicAnalytics(req.auth, req.query);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async getFinanceDashboard(req, res, next) {
    try {
      const data = await this.service.getFinanceDashboard(req.auth, req.query);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listLedgerTransactions(req, res, next) {
    try {
      const result = await this.service.listLedgerTransactions(req.auth, req.query);
      return res.status(200).json({ status: 'success', data: result.entries, meta: { total: result.total } });
    } catch (err) {
      return next(err);
    }
  }

  async listCommissionPolicies(req, res, next) {
    try {
      const data = await this.service.listCommissionPolicies(req.auth, req.query);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async createCommissionPolicy(req, res, next) {
    try {
      const data = await this.service.createCommissionPolicy(req.auth, req.body);
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async approveCommissionPolicy(req, res, next) {
    try {
      const data = await this.service.approveCommissionPolicy(req.auth, req.params.policyId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listPayoutRequests(req, res, next) {
    try {
      const result = await this.service.listPayoutRequests(req.auth, req.query);
      return res.status(200).json({ status: 'success', data: result.payouts, meta: { total: result.total } });
    } catch (err) {
      return next(err);
    }
  }

  async processPayoutAction(req, res, next) {
    try {
      const idempotencyKey = req.headers['x-idempotency-key'] || req.body?.idempotencyKey || null;
      const data = await this.service.processPayoutAction(req.auth, req.params.payoutId, {
        ...req.body,
        idempotencyKey,
      });
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listDeliveryApplications(req, res, next) {
    try {
      const result = await this.service.listDeliveryApplications(req.auth, req.query);
      return res.status(200).json({ status: 'success', data: result.applications, meta: { total: result.total } });
    } catch (err) {
      return next(err);
    }
  }

  async getDeliveryApplicationDetail(req, res, next) {
    try {
      const data = await this.service.getDeliveryApplicationDetail(req.auth, req.params.applicationId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async reviewDeliveryDocument(req, res, next) {
    try {
      const data = await this.service.reviewDeliveryDocument(
        req.auth,
        req.params.applicationId,
        req.params.documentId,
        req.body
      );
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async updateDeliveryVerification(req, res, next) {
    try {
      const data = await this.service.updateDeliveryVerification(req.auth, req.params.applicationId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async reviewDeliveryApplication(req, res, next) {
    try {
      const data = await this.service.reviewDeliveryApplication(req.auth, req.params.applicationId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async activateDeliveryPartner(req, res, next) {
    try {
      const data = await this.service.activateDeliveryPartner(req.auth, req.params.applicationId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async updatePartnerActivationStatus(req, res, next) {
    try {
      const data = await this.service.updatePartnerActivationStatus(req.auth, req.params.userId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async getDeliveryOperationsDashboard(req, res, next) {
    try {
      const data = await this.service.getDeliveryOperationsDashboard(req.auth);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async getDeliveryFleetTelemetry(req, res, next) {
    try {
      const data = await this.service.getDeliveryFleetTelemetry(req.auth);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async upsertDeliveryEarningPolicy(req, res, next) {
    try {
      const data = await this.service.upsertDeliveryEarningPolicy(req.auth, req.body || {});
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async adjudicatePartnerPayout(req, res, next) {
    try {
      const data = await this.service.adjudicatePartnerPayout(req.auth, req.params.requestId, req.body || {});
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async recordPartnerLedgerAdjustment(req, res, next) {
    try {
      const data = await this.service.recordPartnerLedgerAdjustment(req.auth, req.body || {});
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listSafetyIncidents(req, res, next) {
    try {
      const data = await this.service.listSafetyIncidents(req.auth, req.query || {});
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async updateSafetyIncidentStatus(req, res, next) {
    try {
      const data = await this.service.updateSafetyIncidentStatus(req.auth, req.params.incidentId, req.body || {});
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async moderateDeliveryRating(req, res, next) {
    try {
      const data = await this.service.moderateDeliveryRating(req.auth, req.params.ratingId, req.body || {});
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listDeliverySupportTickets(req, res, next) {
    try {
      const data = await this.service.listDeliverySupportTickets(req.auth, req.query || {});
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async getDeliverySupportTicket(req, res, next) {
    try {
      const data = await this.service.getDeliverySupportTicket(req.auth, req.params.ticketId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async addDeliverySupportTicketMessage(req, res, next) {
    try {
      const data = await this.service.addDeliverySupportTicketMessage(req.auth, req.params.ticketId, req.body || {});
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async updateDeliverySupportTicketStatus(req, res, next) {
    try {
      const data = await this.service.updateDeliverySupportTicketStatus(req.auth, req.params.ticketId, req.body || {});
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listEmployeePerformance(req, res, next) {
    try {
      const result = await this.service.listEmployeePerformance(req.auth, req.query);
      return res.status(200).json({ status: 'success', data: result.employees, meta: { total: result.total } });
    } catch (err) {
      return next(err);
    }
  }

  async createPerformanceReview(req, res, next) {
    try {
      const data = await this.service.createPerformanceReview(req.auth, req.body);
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listCategoryProposals(req, res, next) {
    try {
      const data = await this.service.listCategoryProposals(req.auth, req.query);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async createCategoryProposal(req, res, next) {
    try {
      const data = await this.service.createCategoryProposal(req.auth, req.body);
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async reviewCategoryProposal(req, res, next) {
    try {
      const data = await this.service.reviewCategoryProposal(req.auth, req.params.proposalId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listPlatformConfigs(req, res, next) {
    try {
      const data = await this.service.listPlatformConfigs(req.auth, req.query);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async upsertPlatformConfig(req, res, next) {
    try {
      const data = await this.service.upsertPlatformConfig(req.auth, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listCouponsAndCampaigns(req, res, next) {
    try {
      const data = await this.service.listCouponsAndCampaigns(req.auth, req.query || {});
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = AdminIntelligenceController;
