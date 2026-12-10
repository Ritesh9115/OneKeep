// =========================================================================
// WYNKIE Admin Phase 1 — Workforce & Geography Controller
// =========================================================================

const AdminWorkforceService = require('./workforce.service');

class AdminWorkforceController {
  constructor(service = null) {
    this.service = service || new AdminWorkforceService();
    this.getMyWorkspace = this.getMyWorkspace.bind(this);
    this.listRegions = this.listRegions.bind(this);
    this.getRegion = this.getRegion.bind(this);
    this.createRegion = this.createRegion.bind(this);
    this.updateRegion = this.updateRegion.bind(this);
    this.listDistricts = this.listDistricts.bind(this);
    this.getDistrict = this.getDistrict.bind(this);
    this.createDistrict = this.createDistrict.bind(this);
    this.transferDistrict = this.transferDistrict.bind(this);
    this.listEmployees = this.listEmployees.bind(this);
    this.getEmployee = this.getEmployee.bind(this);
    this.createEmployeeDirect = this.createEmployeeDirect.bind(this);
    this.updateEmployeeStatus = this.updateEmployeeStatus.bind(this);
    this.transferEmployee = this.transferEmployee.bind(this);
    this.createHiringRequest = this.createHiringRequest.bind(this);
    this.listHiringRequests = this.listHiringRequests.bind(this);
    this.approveHiringRequest = this.approveHiringRequest.bind(this);
    this.rejectHiringRequest = this.rejectHiringRequest.bind(this);
    this.listAuditLogs = this.listAuditLogs.bind(this);
    this.getMfaStatus = this.getMfaStatus.bind(this);
    this.enrollTotpMfa = this.enrollTotpMfa.bind(this);
    this.verifyTotpMfa = this.verifyTotpMfa.bind(this);
  }

  async getMyWorkspace(req, res, next) {
    try {
      const workspace = await this.service.getMyWorkspace(req.auth);
      return res.status(200).json({ status: 'success', data: workspace });
    } catch (err) {
      return next(err);
    }
  }

  async listRegions(req, res, next) {
    try {
      const regions = await this.service.listRegions(req.auth, {
        includeInactive: req.query.includeInactive === 'true',
      });
      return res.status(200).json({ status: 'success', data: regions });
    } catch (err) {
      return next(err);
    }
  }

  async getRegion(req, res, next) {
    try {
      const region = await this.service.getRegion(req.auth, req.params.regionId);
      return res.status(200).json({ status: 'success', data: region });
    } catch (err) {
      return next(err);
    }
  }

  async createRegion(req, res, next) {
    try {
      const region = await this.service.createRegion(req.auth, req.body);
      return res.status(201).json({ status: 'success', data: region });
    } catch (err) {
      return next(err);
    }
  }

  async updateRegion(req, res, next) {
    try {
      const region = await this.service.updateRegion(req.auth, req.params.regionId, req.body);
      return res.status(200).json({ status: 'success', data: region });
    } catch (err) {
      return next(err);
    }
  }

  async listDistricts(req, res, next) {
    try {
      const districts = await this.service.listDistricts(req.auth, {
        regionId: req.query.regionId || null,
        includeInactive: req.query.includeInactive === 'true',
      });
      return res.status(200).json({ status: 'success', data: districts });
    } catch (err) {
      return next(err);
    }
  }

  async getDistrict(req, res, next) {
    try {
      const district = await this.service.getDistrict(req.auth, req.params.districtId);
      return res.status(200).json({ status: 'success', data: district });
    } catch (err) {
      return next(err);
    }
  }

  async createDistrict(req, res, next) {
    try {
      const district = await this.service.createDistrict(req.auth, req.body);
      return res.status(201).json({ status: 'success', data: district });
    } catch (err) {
      return next(err);
    }
  }

  async transferDistrict(req, res, next) {
    try {
      const district = await this.service.transferDistrict(req.auth, req.params.districtId, req.body);
      return res.status(200).json({ status: 'success', data: district });
    } catch (err) {
      return next(err);
    }
  }

  async listEmployees(req, res, next) {
    try {
      const { search, role, status, regionId, districtId, limit, offset } = req.query;
      const result = await this.service.listEmployees(req.auth, {
        search,
        role,
        status,
        regionId,
        districtId,
        limit,
        offset,
      });
      return res.status(200).json({
        status: 'success',
        data: result.employees,
        meta: { total: result.total },
      });
    } catch (err) {
      return next(err);
    }
  }

  async getEmployee(req, res, next) {
    try {
      const employee = await this.service.getEmployee(req.auth, req.params.employeeId);
      return res.status(200).json({ status: 'success', data: employee });
    } catch (err) {
      return next(err);
    }
  }

  async createEmployeeDirect(req, res, next) {
    try {
      const created = await this.service.createEmployeeDirect(req.auth, req.body);
      return res.status(201).json({ status: 'success', data: created });
    } catch (err) {
      return next(err);
    }
  }

  async updateEmployeeStatus(req, res, next) {
    try {
      const updated = await this.service.updateEmployeeStatus(req.auth, req.params.employeeId, req.body);
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async transferEmployee(req, res, next) {
    try {
      const updated = await this.service.transferEmployee(req.auth, req.params.employeeId, req.body);
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async createHiringRequest(req, res, next) {
    try {
      const created = await this.service.createHiringRequest(req.auth, req.body);
      return res.status(201).json({ status: 'success', data: created });
    } catch (err) {
      return next(err);
    }
  }

  async listHiringRequests(req, res, next) {
    try {
      const { status, limit, offset } = req.query;
      const result = await this.service.listHiringRequests(req.auth, { status, limit, offset });
      return res.status(200).json({
        status: 'success',
        data: result.requests,
        meta: { total: result.total },
      });
    } catch (err) {
      return next(err);
    }
  }

  async approveHiringRequest(req, res, next) {
    try {
      const result = await this.service.approveHiringRequest(req.auth, req.params.requestId, req.body);
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async rejectHiringRequest(req, res, next) {
    try {
      const result = await this.service.rejectHiringRequest(req.auth, req.params.requestId, req.body);
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async listAuditLogs(req, res, next) {
    try {
      const { action, limit, offset } = req.query;
      const result = await this.service.listAuditLogs(req.auth, { action, limit, offset });
      return res.status(200).json({
        status: 'success',
        data: result.logs,
        meta: { total: result.total },
      });
    } catch (err) {
      return next(err);
    }
  }

  async getMfaStatus(req, res, next) {
    try {
      const result = await this.service.getMfaStatus(req.auth);
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async enrollTotpMfa(req, res, next) {
    try {
      const result = await this.service.enrollTotpMfa(req.auth);
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async verifyTotpMfa(req, res, next) {
    try {
      const { setRefreshCookie } = require('../auth/sessionCookie');
      const result = await this.service.verifyTotpMfa(req.auth, { code: req.body?.code });
      const { refreshToken, ...safeResult } = result || {};
      if (refreshToken && safeResult.sessionId && safeResult.userId) {
        setRefreshCookie(req, res, {
          sessionId: safeResult.sessionId,
          refreshToken,
          userId: safeResult.userId,
          expiresAt: safeResult.expiresAt,
        });
      }
      return res.status(200).json({ status: 'success', data: safeResult });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = AdminWorkforceController;
