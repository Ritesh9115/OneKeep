// =========================================================================
// ONE KEEP — Compliance Controller (Part 3)
// HTTP endpoints for compliance document submissions, adjudications & rules
// =========================================================================

const ComplianceService = require('./compliance.service');

class ComplianceController {
  /**
   * @param {ComplianceService} [complianceService]
   */
  constructor(complianceService = null) {
    this.service = complianceService || new ComplianceService();
    this.submitDocument = this.submitDocument.bind(this);
    this.listVendorDocuments = this.listVendorDocuments.bind(this);
    this.reviewDocument = this.reviewDocument.bind(this);
    this.listRules = this.listRules.bind(this);
    this.proposeRule = this.proposeRule.bind(this);
    this.approveRule = this.approveRule.bind(this);
    this.evaluateVendor = this.evaluateVendor.bind(this);
  }

  async submitDocument(req, res, next) {
    try {
      const doc = await this.service.submitDocument(
        req.params.vendorId,
        req.body,
        req.auth.userId
      );
      return res.status(201).json({ status: 'success', data: doc });
    } catch (err) {
      return next(err);
    }
  }

  async listVendorDocuments(req, res, next) {
    try {
      const docs = await this.service.listVendorDocuments(req.params.vendorId);
      return res.status(200).json({ status: 'success', data: docs });
    } catch (err) {
      return next(err);
    }
  }

  async reviewDocument(req, res, next) {
    try {
      const doc = await this.service.reviewDocument(
        req.params.documentId,
        req.body,
        req.auth.userId
      );
      return res.status(200).json({ status: 'success', data: doc });
    } catch (err) {
      return next(err);
    }
  }

  async listRules(req, res, next) {
    try {
      const rules = await this.service.listRules(req.query);
      return res.status(200).json({ status: 'success', data: rules });
    } catch (err) {
      return next(err);
    }
  }

  async proposeRule(req, res, next) {
    try {
      const rule = await this.service.proposeRule(req.body, req.auth.userId);
      return res.status(201).json({ status: 'success', data: rule });
    } catch (err) {
      return next(err);
    }
  }

  async approveRule(req, res, next) {
    try {
      const result = await this.service.approveRule(
        req.params.ruleId,
        req.auth.userId,
        req.body?.notes
      );
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async evaluateVendor(req, res, next) {
    try {
      const result = await this.service.evaluateVendor(req.params.vendorId);
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = ComplianceController;

