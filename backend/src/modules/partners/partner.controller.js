const PartnerApplicationService = require('./partner.service');

class PartnerController {
  constructor(service = null) {
    this.service = service || new PartnerApplicationService();
    this.getSummary = this.getSummary.bind(this);
    this.listDeliveryApplications = this.listDeliveryApplications.bind(this);
    this.getDeliveryOnboardingState = this.getDeliveryOnboardingState.bind(this);
    this.saveDeliveryDraft = this.saveDeliveryDraft.bind(this);
    this.attachDeliveryDocument = this.attachDeliveryDocument.bind(this);
    this.completeDeliveryTraining = this.completeDeliveryTraining.bind(this);
    this.submitDeliveryOnboarding = this.submitDeliveryOnboarding.bind(this);
    this.submitDeliveryApplication = this.submitDeliveryApplication.bind(this);
    this.listAdvertisingInquiries = this.listAdvertisingInquiries.bind(this);
    this.submitAdvertisingInquiry = this.submitAdvertisingInquiry.bind(this);
  }

  async getSummary(req, res, next) {
    try {
      const data = await this.service.getSummary(req.auth.userId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listDeliveryApplications(req, res, next) {
    try {
      const data = await this.service.listDeliveryApplications(req.auth.userId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async getDeliveryOnboardingState(req, res, next) {
    try {
      const data = await this.service.getDeliveryOnboardingState(req.auth.userId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async saveDeliveryDraft(req, res, next) {
    try {
      const data = await this.service.saveDeliveryDraft(req.auth.userId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async attachDeliveryDocument(req, res, next) {
    try {
      const data = await this.service.attachDeliveryDocument(req.auth.userId, req.body);
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async completeDeliveryTraining(req, res, next) {
    try {
      const data = await this.service.completeDeliveryTraining(req.auth.userId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async submitDeliveryOnboarding(req, res, next) {
    try {
      const data = await this.service.submitDeliveryOnboarding(req.auth.userId, req.body);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async submitDeliveryApplication(req, res, next) {
    try {
      const data = await this.service.submitDeliveryApplication(req.auth.userId, req.body);
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async listAdvertisingInquiries(req, res, next) {
    try {
      const data = await this.service.listAdvertisingInquiries(req.auth.userId);
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }

  async submitAdvertisingInquiry(req, res, next) {
    try {
      const data = await this.service.submitAdvertisingInquiry(req.auth.userId, req.body);
      return res.status(201).json({ status: 'success', data });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = PartnerController;
