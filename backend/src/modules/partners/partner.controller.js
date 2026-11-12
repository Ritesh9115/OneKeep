const PartnerApplicationService = require('./partner.service');

class PartnerController {
  constructor(service = null) {
    this.service = service || new PartnerApplicationService();
    this.getSummary = this.getSummary.bind(this);
    this.listDeliveryApplications = this.listDeliveryApplications.bind(this);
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
