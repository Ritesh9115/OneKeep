const PartnerApplicationRepository = require('../../repositories/PartnerApplicationRepository');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const {
  createDeliveryApplicationSchema,
  saveDeliveryDraftSchema,
  attachDeliveryDocumentSchema,
  completeDeliveryTrainingSchema,
  submitDeliveryApplicationSchema,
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

function validateOrThrow(schema, payload) {
  const parsed = schema.safeParse(payload || {});
  if (!parsed.success) {
    throw new AppError(
      parsed.error.issues?.[0]?.message || 'Validation failed',
      422,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.issues
    );
  }
  return parsed.data;
}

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

  async getDeliveryOnboardingState(userId) {
    return this.repo.getDeliveryOnboardingState(userId);
  }

  async saveDeliveryDraft(userId, rawBody) {
    const data = validateOrThrow(saveDeliveryDraftSchema, rawBody);
    return this.repo.upsertDeliveryDraft(userId, data);
  }

  async attachDeliveryDocument(userId, rawBody) {
    const data = validateOrThrow(attachDeliveryDocumentSchema, rawBody);
    return this.repo.attachDeliveryDocument(userId, data);
  }

  async completeDeliveryTraining(userId, rawBody) {
    const data = validateOrThrow(completeDeliveryTrainingSchema, rawBody);
    return this.repo.completeDeliveryTraining(userId, data.answers);
  }

  async submitDeliveryOnboarding(userId, rawBody) {
    const data = validateOrThrow(submitDeliveryApplicationSchema, rawBody);
    return this.repo.submitDeliveryApplication(userId, data);
  }

  async submitDeliveryApplication(userId, rawBody) {
    const data = validateOrThrow(createDeliveryApplicationSchema, rawBody);
    return this.repo.createDeliveryApplication(userId, data);
  }

  async listAdvertisingInquiries(userId) {
    return this.repo.listAdvertisingInquiries(userId);
  }

  async submitAdvertisingInquiry(userId, rawBody) {
    const data = validateOrThrow(createAdvertisingInquirySchema, rawBody);
    return this.repo.createAdvertisingInquiry(userId, data);
  }
}

module.exports = PartnerApplicationService;
