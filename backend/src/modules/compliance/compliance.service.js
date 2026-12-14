// =========================================================================
// ONE KEEP — Compliance Service (Part 3)
// Vendor compliance document submissions, reviews & audit logging
// =========================================================================

const VendorRepository = require('../../repositories/VendorRepository');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const dynamicPrisma = new Proxy({}, {
  get(target, prop) {
    const client = getPrismaClient();
    const val = client[prop];
    if (typeof val === 'function') return val.bind(client);
    return val;
  },
});

class ComplianceService {
  /**
   * @param {Object|VendorRepository} [vendorRepositoryOrOptions]
   */
  constructor(vendorRepositoryOrOptions = null) {
    if (vendorRepositoryOrOptions && vendorRepositoryOrOptions.vendorRepository) {
      this.vendorRepo = vendorRepositoryOrOptions.vendorRepository;
    } else if (vendorRepositoryOrOptions instanceof VendorRepository) {
      this.vendorRepo = vendorRepositoryOrOptions;
    } else {
      this.vendorRepo = new VendorRepository(dynamicPrisma);
    }
  }

  /**
   * Submit compliance document for verification
   */
  async submitDocument(vendorId, data, actorUserId) {
    return this.vendorRepo.submitComplianceDocument({
      vendorId,
      ...data,
      actorUserId,
    });
  }

  /**
   * List compliance documents for a vendor
   */
  async listVendorDocuments(vendorId) {
    return this.vendorRepo.listVendorComplianceDocuments(vendorId);
  }

  /**
   * Core Admin: Review and adjudicate compliance document
   */
  async reviewDocument(documentId, data = {}, verifiedByUserId) {
    const rawStatus = data?.status || data?.decision;
    const normalizedStatus = typeof rawStatus === 'string'
      ? (rawStatus.toUpperCase() === 'APPROVED' ? 'VERIFIED' : rawStatus.toUpperCase())
      : rawStatus;

    return this.vendorRepo.reviewComplianceDocument({
      documentId,
      status: normalizedStatus,
      rejectionReason: data?.rejectionReason ?? data?.reason ?? null,
      correctionNotes: data?.correctionNotes ?? data?.notes ?? null,
      verifiedByUserId,
    });
  }

  /**
   * List system compliance rules
   */
  async listRules(filter = {}) {
    return this.vendorRepo.listComplianceRules(filter);
  }

  /**
   * Propose a new compliance rule (District Admin or Core Admin)
   */
  async proposeRule(data, proposedByUserId) {
    return this.vendorRepo.proposeComplianceRule({
      ...data,
      proposedByUserId,
    });
  }

  /**
   * Approve a proposed compliance rule with MFA (Core Admin only)
   */
  async approveRule(ruleId, approvedByUserId, notes) {
    return this.vendorRepo.approveComplianceRule({
      ruleId,
      approvedByUserId,
      notes,
    });
  }

  /**
   * Authoritatively evaluate vendor compliance
   */
  async evaluateVendor(vendorId) {
    return this.vendorRepo.evaluateCompliance(vendorId);
  }
}

module.exports = ComplianceService;
