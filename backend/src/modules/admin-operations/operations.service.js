// =========================================================================
// WYNKIE Admin Phase 2 — Business Operations & Customer Care Service
// =========================================================================

const AdminOperationsRepository = require('../../repositories/AdminOperationsRepository');
const SupportTicketRepository = require('../../repositories/SupportTicketRepository');
const VendorRepository = require('../../repositories/VendorRepository');
const AdminWorkforceService = require('../admin-workforce/workforce.service');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const { EMPLOYEE_ROLES } = require('../admin-workforce/workforce.constants');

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

class AdminOperationsService {
  constructor({ opsRepo = null, ticketRepo = null, vendorRepo = null, workforceService = null } = {}) {
    this.opsRepo = opsRepo || new AdminOperationsRepository(dynamicPrisma);
    this.ticketRepo = ticketRepo || new SupportTicketRepository(dynamicPrisma);
    this.vendorRepo = vendorRepo || new VendorRepository(dynamicPrisma);
    this.workforceService = workforceService || new AdminWorkforceService();
  }

  async _actor(auth) {
    return this.workforceService.resolveActorContext(auth);
  }

  _assertKycAuthority(actorContext, vendor) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized: Role does not have KYC decision authority.', 403, ErrorCodes.FORBIDDEN);
    }
    this.opsRepo._assertActorVendorGeoScope(actorContext, vendor);
  }

  // Badges & KYC Hierarchy
  async getBadges(auth) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.getNotificationBadges({ actorContext });
  }

  async getKycHierarchy(auth) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.getKycHierarchy({ actorContext });
  }

  // Vendor Management
  async listVendors(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.listVendors({ actorContext, ...query });
  }

  async getVendorDetail(auth, vendorId) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.getVendorDetail(vendorId, { actorContext });
  }

  async suspendOrRestoreVendor(auth, vendorId, data) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.suspendOrRestoreVendor(vendorId, { actorContext, ...data });
  }

  // Hierarchical KYC Decisions
  async startKycReview(auth, vendorId) {
    const actorContext = await this._actor(auth);
    const vendor = await this.opsRepo.getVendorDetail(vendorId, { actorContext });
    this._assertKycAuthority(actorContext, vendor);
    return this.vendorRepo.startAdminApplicationReview(vendorId, { actorUserId: actorContext.userId });
  }

  async approveKycApplication(auth, vendorId, { notes = null } = {}) {
    const actorContext = await this._actor(auth);
    const vendor = await this.opsRepo.getVendorDetail(vendorId, { actorContext });
    this._assertKycAuthority(actorContext, vendor);
    return this.vendorRepo.approveVendorApplication(vendorId, { actorUserId: actorContext.userId, notes });
  }

  async requestKycChanges(auth, vendorId, data) {
    const actorContext = await this._actor(auth);
    const vendor = await this.opsRepo.getVendorDetail(vendorId, { actorContext });
    this._assertKycAuthority(actorContext, vendor);
    return this.vendorRepo.requestVendorApplicationChanges(vendorId, { actorUserId: actorContext.userId, ...data });
  }

  async rejectKycApplication(auth, vendorId, data) {
    const actorContext = await this._actor(auth);
    const vendor = await this._actor(auth).then(() => this.opsRepo.getVendorDetail(vendorId, { actorContext }));
    this._assertKycAuthority(actorContext, vendor);
    return this.vendorRepo.rejectVendorApplication(vendorId, { actorUserId: actorContext.userId, ...data });
  }

  // Users & Customers
  async listUsers(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.listUsers({ actorContext, ...query });
  }

  async getUserDetail(auth, userId) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.getUserDetail(userId, { actorContext });
  }

  async updateUserStatus(auth, userId, data) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.updateUserAccountStatus(userId, { actorContext, ...data });
  }

  // Orders & Disputes
  async listOrders(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.listOrders({ actorContext, ...query });
  }

  async getOrderDetail(auth, orderId) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.getOrderDetail(orderId, { actorContext });
  }

  async listDisputes(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.listDisputes({ actorContext, ...query });
  }

  async createDispute(auth, data) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.createDispute({ actorContext, ...data });
  }

  async updateDispute(auth, disputeId, data) {
    const actorContext = await this._actor(auth);
    return this.opsRepo.updateDispute({ actorContext, disputeId, ...data });
  }

  // Customer Care Tickets
  async getSupportSupervisorDashboard(auth) {
    const actorContext = await this._actor(auth);
    return this.ticketRepo.getSupervisorDashboard({ actorContext });
  }

  async listTickets(auth, query = {}) {
    const actorContext = await this._actor(auth);
    return this.ticketRepo.listTickets({ actorContext, ...query });
  }

  async createTicket(auth, data) {
    const actorContext = await this._actor(auth);
    return this.ticketRepo.createTicket({ actorContext, ...data });
  }

  async getTicketDetail(auth, ticketId) {
    const actorContext = await this._actor(auth);
    return this.ticketRepo.getTicketDetail(ticketId, { actorContext });
  }

  async assignTicket(auth, ticketId, data) {
    const actorContext = await this._actor(auth);
    return this.ticketRepo.assignTicket(ticketId, { actorContext, ...data });
  }

  async replyToTicket(auth, ticketId, data) {
    const actorContext = await this._actor(auth);
    return this.ticketRepo.replyToTicket(ticketId, { actorContext, ...data });
  }

  async addTicketNote(auth, ticketId, data) {
    const actorContext = await this._actor(auth);
    return this.ticketRepo.addInternalNote(ticketId, { actorContext, ...data });
  }

  async escalateTicket(auth, ticketId, data) {
    const actorContext = await this._actor(auth);
    return this.ticketRepo.escalateTicket(ticketId, { actorContext, ...data });
  }

  async transitionTicketStatus(auth, ticketId, data) {
    const actorContext = await this._actor(auth);
    return this.ticketRepo.transitionTicketStatus(ticketId, { actorContext, ...data });
  }
}

module.exports = AdminOperationsService;
