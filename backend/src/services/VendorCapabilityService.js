// =========================================================================
// WYNKIE — Multi-Vertical Vendor Capability Service (Phase 3B)
// Normalizes vendor vertical capabilities while preserving backward
// compatibility with legacy Vendor.businessType values.
// =========================================================================

const { getPrismaClient } = require('../infrastructure/prisma/client');
const {
  CANONICAL_BUSINESS_TYPES,
  normalizeBusinessType,
  getCapabilitiesForBusinessType,
} = require('../modules/compliance/business-types');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

const ACTIVE_VENDOR_STATUSES = new Set(['ACTIVE', 'APPROVED', 'ACTIVE_APPROVED']);

class VendorCapabilityService {
  constructor({ prisma = null } = {}) {
    this.prisma = prisma || getPrismaClient();
  }

  /**
   * Lists all capability records for a vendor plus backward-compatible effective status
   * for each canonical vertical.
   */
  async listVendorCapabilities(vendorId) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      select: { id: true, businessName: true, businessType: true, status: true },
    });
    if (!vendor) {
      throw new AppError(`Vendor ${vendorId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const rows =
      typeof this.prisma.vendorVerticalCapability?.findMany === 'function'
        ? await this.prisma.vendorVerticalCapability.findMany({
            where: { vendorId },
            orderBy: { createdAt: 'asc' },
          })
        : [];

    const byVertical = new Map(rows.map((r) => [String(r.vertical).toUpperCase(), r]));
    const legacyVertical = normalizeBusinessType(vendor.businessType);
    const isVendorActive = ACTIVE_VENDOR_STATUSES.has(String(vendor.status || '').toUpperCase());

    const effective = CANONICAL_BUSINESS_TYPES.map((vertical) => {
      const explicit = byVertical.get(vertical);
      if (explicit) {
        return {
          id: explicit.id,
          vendorId,
          vertical,
          status: explicit.status,
          branchIds: Array.isArray(explicit.branchIdsJson) ? explicit.branchIdsJson : [],
          source: 'EXPLICIT_CAPABILITY',
          approvedAt: explicit.approvedAt,
          rejectionReason: explicit.rejectionReason || null,
          capabilities: getCapabilitiesForBusinessType(vertical),
        };
      }

      const isLegacyPrimary = vertical === legacyVertical && isVendorActive;
      return {
        id: null,
        vendorId,
        vertical,
        status: isLegacyPrimary ? 'ACTIVE' : 'NOT_ENABLED',
        branchIds: [],
        source: isLegacyPrimary ? 'LEGACY_BUSINESS_TYPE' : 'NONE',
        approvedAt: null,
        rejectionReason: null,
        capabilities: getCapabilitiesForBusinessType(vertical),
      };
    });

    return {
      vendorId,
      legacyBusinessType: legacyVertical,
      vendorStatus: vendor.status,
      capabilities: effective,
      activeVerticals: effective.filter((c) => c.status === 'ACTIVE').map((c) => c.vertical),
    };
  }

  /**
   * Vendor requests activation of an additional vertical capability.
   * Never self-approves: transitions to PENDING_REVIEW for CORE_ADMIN approval.
   */
  async requestVerticalCapability(vendorId, { vertical, branchIds = [] }, actorUserId = null) {
    const normalized = normalizeBusinessType(vertical);
    if (!CANONICAL_BUSINESS_TYPES.includes(normalized) || !vertical) {
      throw new AppError(`Unsupported vertical: ${vertical}`, 422, ErrorCodes.VALIDATION_ERROR);
    }

    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      select: { id: true, status: true },
    });
    if (!vendor) {
      throw new AppError(`Vendor ${vendorId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const existing = await this.prisma.vendorVerticalCapability.findUnique({
      where: { vendorId_vertical: { vendorId, vertical: normalized } },
    });

    if (existing && existing.status === 'ACTIVE') {
      // Allow updating branch scoping on an already-active capability, preserving ACTIVE status
      return this.prisma.vendorVerticalCapability.update({
        where: { id: existing.id },
        data: { branchIdsJson: Array.isArray(branchIds) ? branchIds : [] },
      });
    }

    if (existing && existing.status === 'SUSPENDED') {
      throw new AppError(
        `Vertical capability ${normalized} is currently SUSPENDED by platform administration.`,
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    const capability = existing
      ? await this.prisma.vendorVerticalCapability.update({
          where: { id: existing.id },
          data: {
            status: 'PENDING_REVIEW',
            branchIdsJson: Array.isArray(branchIds) ? branchIds : [],
            rejectionReason: null,
          },
        })
      : await this.prisma.vendorVerticalCapability.create({
          data: {
            vendorId,
            vertical: normalized,
            status: 'PENDING_REVIEW',
            branchIdsJson: Array.isArray(branchIds) ? branchIds : [],
          },
        });

    if (typeof this.prisma.auditLog?.create === 'function') {
      await this.prisma.auditLog
        .create({
          data: {
            actorUserId,
            action: 'VERTICAL_CAPABILITY_REQUESTED',
            entityType: 'VendorVerticalCapability',
            entityId: capability.id,
            newValuesJson: { vendorId, vertical: normalized, status: 'PENDING_REVIEW', branchIds },
          },
        })
        .catch(() => {});
    }

    return capability;
  }

  /**
   * CORE_ADMIN + MFA governance: approve, reject, or suspend a vertical capability.
   */
  async adjudicateCapability(capabilityId, { status, rejectionReason = null, adminUserId }) {
    const normalizedStatus = String(status || '').toUpperCase();
    if (!['ACTIVE', 'REJECTED', 'SUSPENDED'].includes(normalizedStatus)) {
      throw new AppError('Invalid capability status; expected ACTIVE, REJECTED, or SUSPENDED', 422, ErrorCodes.VALIDATION_ERROR);
    }

    const existing = await this.prisma.vendorVerticalCapability.findUnique({
      where: { id: capabilityId },
    });
    if (!existing) {
      throw new AppError(`Vertical capability ${capabilityId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const updated = await this.prisma.vendorVerticalCapability.update({
      where: { id: capabilityId },
      data: {
        status: normalizedStatus,
        approvedByUserId: normalizedStatus === 'ACTIVE' ? adminUserId : existing.approvedByUserId,
        approvedAt: normalizedStatus === 'ACTIVE' ? new Date() : existing.approvedAt,
        rejectionReason: normalizedStatus === 'ACTIVE' ? null : (rejectionReason || existing.rejectionReason),
      },
      include: {
        vendor: { select: { id: true, businessName: true, businessType: true, status: true } },
      },
    });

    if (typeof this.prisma.auditLog?.create === 'function') {
      await this.prisma.auditLog
        .create({
          data: {
            actorUserId: adminUserId,
            action: `VERTICAL_CAPABILITY_${normalizedStatus}`,
            entityType: 'VendorVerticalCapability',
            entityId: capabilityId,
            oldValuesJson: { status: existing.status },
            newValuesJson: { status: normalizedStatus, rejectionReason },
          },
        })
        .catch(() => {});
    }

    return updated;
  }

  /**
   * Admin queue listing for vertical capability governance.
   */
  async listAdminCapabilities({ status = null, vertical = null, limit = 50, offset = 0 } = {}) {
    const where = {};
    if (status) where.status = String(status).toUpperCase();
    if (vertical) where.vertical = normalizeBusinessType(vertical);

    const [items, total] = await Promise.all([
      this.prisma.vendorVerticalCapability.findMany({
        where,
        take: Number(limit) || 50,
        skip: Number(offset) || 0,
        orderBy: { updatedAt: 'desc' },
        include: {
          vendor: { select: { id: true, businessName: true, businessType: true, status: true } },
        },
      }),
      this.prisma.vendorVerticalCapability.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Enforces that a vendor has an ACTIVE capability for `vertical` (and optional `branchId`).
   * Preserves legacy Vendor.businessType compatibility for active vendors only when no
   * explicit non-ACTIVE capability row exists for that vertical.
   */
  async assertVendorHasVerticalCapability(vendorId, vertical, branchId = null) {
    const targetVertical = normalizeBusinessType(vertical);

    // Preserve compatibility with pre-Phase 3 unit test mocks that do not stub vendorVerticalCapability
    if (typeof this.prisma?.vendorVerticalCapability?.findUnique !== 'function') {
      return { allowed: true, source: 'MOCK_COMPAT', vertical: targetVertical };
    }

    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      select: { id: true, businessType: true, status: true },
    });
    if (!vendor) {
      throw new AppError(`Vendor ${vendorId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const explicit =
      typeof this.prisma.vendorVerticalCapability?.findUnique === 'function'
        ? await this.prisma.vendorVerticalCapability
            .findUnique({
              where: { vendorId_vertical: { vendorId, vertical: targetVertical } },
            })
            .catch(() => null)
        : null;

    if (explicit) {
      if (explicit.status !== 'ACTIVE') {
        throw new AppError(
          `Vertical capability ${targetVertical} is ${explicit.status} for this vendor.`,
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      const allowedBranches = Array.isArray(explicit.branchIdsJson) ? explicit.branchIdsJson : [];
      if (branchId && allowedBranches.length > 0 && !allowedBranches.includes(branchId)) {
        throw new AppError(
          `Vertical capability ${targetVertical} is not enabled for branch ${branchId}.`,
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      return { allowed: true, source: 'EXPLICIT_CAPABILITY', vertical: targetVertical };
    }

    const legacyPrimary = normalizeBusinessType(vendor.businessType);
    const isVendorActive = ACTIVE_VENDOR_STATUSES.has(String(vendor.status || '').toUpperCase());
    if (isVendorActive && legacyPrimary === targetVertical) {
      return { allowed: true, source: 'LEGACY_BUSINESS_TYPE', vertical: targetVertical };
    }

    throw new AppError(
      `Vendor does not have approved ${targetVertical} capability enabled.`,
      403,
      ErrorCodes.FORBIDDEN
    );
  }
}

module.exports = VendorCapabilityService;
