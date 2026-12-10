// =========================================================================
// WYNKIE Admin Phase 2 — Business Operations & Customer Care Controller
// =========================================================================

const AdminOperationsService = require('./operations.service');

class AdminOperationsController {
  constructor(service = null) {
    this.service = service || new AdminOperationsService();
    for (const method of Object.getOwnPropertyNames(AdminOperationsController.prototype)) {
      if (method !== 'constructor' && typeof this[method] === 'function') {
        this[method] = this[method].bind(this);
      }
    }
  }

  async getBadges(req, res, next) {
    try {
      const data = await this.service.getBadges(req.auth);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async getKycHierarchy(req, res, next) {
    try {
      const data = await this.service.getKycHierarchy(req.auth);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listVendors(req, res, next) {
    try {
      const result = await this.service.listVendors(req.auth, {
        search: req.query.search,
        businessType: req.query.businessType,
        status: req.query.status,
        verificationStatus: req.query.verificationStatus,
        regionId: req.query.regionId,
        districtId: req.query.districtId,
        unassignedGeoOnly: req.query.unassignedGeoOnly === 'true',
        limit: req.query.limit,
        offset: req.query.offset,
      });
      return res.status(200).json({ status: 'success', data: result.vendors, meta: { total: result.total } });
    } catch (err) {
      return next(err);
    }
  }

  async getVendorDetail(req, res, next) {
    try {
      const data = await this.service.getVendorDetail(req.auth, req.params.vendorId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async suspendOrRestoreVendor(req, res, next) {
    try {
      const data = await this.service.suspendOrRestoreVendor(req.auth, req.params.vendorId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async startKycReview(req, res, next) {
    try {
      const data = await this.service.startKycReview(req.auth, req.params.vendorId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async approveKycApplication(req, res, next) {
    try {
      const data = await this.service.approveKycApplication(req.auth, req.params.vendorId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async requestKycChanges(req, res, next) {
    try {
      const data = await this.service.requestKycChanges(req.auth, req.params.vendorId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async rejectKycApplication(req, res, next) {
    try {
      const data = await this.service.rejectKycApplication(req.auth, req.params.vendorId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listUsers(req, res, next) {
    try {
      const result = await this.service.listUsers(req.auth, req.query);
      return res.status(200).json({ status: 'success', data: result.users, meta: { total: result.total } });
    } catch (err) {
      return next(err);
    }
  }

  async getUserDetail(req, res, next) {
    try {
      const data = await this.service.getUserDetail(req.auth, req.params.userId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async updateUserStatus(req, res, next) {
    try {
      const data = await this.service.updateUserStatus(req.auth, req.params.userId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listOrders(req, res, next) {
    try {
      const result = await this.service.listOrders(req.auth, req.query);
      return res.status(200).json({ status: 'success', data: result.orders, meta: { total: result.total } });
    } catch (err) {
      return next(err);
    }
  }

  async getOrderDetail(req, res, next) {
    try {
      const data = await this.service.getOrderDetail(req.auth, req.params.orderId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listDisputes(req, res, next) {
    try {
      const result = await this.service.listDisputes(req.auth, req.query);
      return res.status(200).json({ status: 'success', data: result.disputes, meta: { total: result.total } });
    } catch (err) {
      return next(err);
    }
  }

  async createDispute(req, res, next) {
    try {
      const data = await this.service.createDispute(req.auth, req.body);
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async updateDispute(req, res, next) {
    try {
      const data = await this.service.updateDispute(req.auth, req.params.disputeId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async getSupportSupervisorDashboard(req, res, next) {
    try {
      const data = await this.service.getSupportSupervisorDashboard(req.auth);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listTickets(req, res, next) {
    try {
      const result = await this.service.listTickets(req.auth, req.query);
      return res.status(200).json({ status: 'success', data: result.tickets, meta: { total: result.total } });
    } catch (err) {
      return next(err);
    }
  }

  async createTicket(req, res, next) {
    try {
      const data = await this.service.createTicket(req.auth, req.body);
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async getTicketDetail(req, res, next) {
    try {
      const data = await this.service.getTicketDetail(req.auth, req.params.ticketId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async assignTicket(req, res, next) {
    try {
      const data = await this.service.assignTicket(req.auth, req.params.ticketId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async replyToTicket(req, res, next) {
    try {
      const data = await this.service.replyToTicket(req.auth, req.params.ticketId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async addTicketNote(req, res, next) {
    try {
      const data = await this.service.addTicketNote(req.auth, req.params.ticketId, req.body);
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async escalateTicket(req, res, next) {
    try {
      const data = await this.service.escalateTicket(req.auth, req.params.ticketId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async transitionTicketStatus(req, res, next) {
    try {
      const data = await this.service.transitionTicketStatus(req.auth, req.params.ticketId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = AdminOperationsController;
