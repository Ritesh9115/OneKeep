const PartnerApplicationRepository = require('../../repositories/PartnerApplicationRepository');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const {
  createDeliveryApplicationSchema,
  createAdvertisingInquirySchema,
} = require('./partner.validation');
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

class PartnerApplicationService {
  constructor({ partnerRepository = null } = {}) {
    this.repo = partnerRepository || new PartnerApplicationRepository(dynamicPrisma);
  }

  async getSummary(userId) {
    return this.repo.getUserPartnerSummary(userId);
  }

  async listDeliveryApplications(userId) {
    return this.repo.listDeliveryApplications(userId);
  }

  async submitDeliveryApplication(userId, rawBody) {
    const parsed = createDeliveryApplicationSchema.safeParse(rawBody || {});
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues?.[0]?.message || 'Validation failed',
        422,
        ErrorCodes.VALIDATION_ERROR,
        parsed.error.issues
      );
    }
    return this.repo.createDeliveryApplication(userId, parsed.data);
  }

  async listAdvertisingInquiries(userId) {
    return this.repo.listAdvertisingInquiries(userId);
  }

  async submitAdvertisingInquiry(userId, rawBody) {
    const parsed = createAdvertisingInquirySchema.safeParse(rawBody || {});
    if (!parsed.success) {
      throw new AppError(
        parsed.error.issues?.[0]?.message || 'Validation failed',
        422,
        ErrorCodes.VALIDATION_ERROR,
        parsed.error.issues
      );
    }
    return this.repo.createAdvertisingInquiry(userId, parsed.data);
  }
}

module.exports = PartnerApplicationService;
