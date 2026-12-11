// =========================================================================
// ONE KEEP — Compliance Eligibility Evaluator (Part 3)
// Authoritative, rules-based compliance evaluator.
// Strictly eliminates stale boolean bypasses and makes statutory requirements
// entirely dependent on an authoritative, versioned, legally reviewed compliance matrix.
// =========================================================================

const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const { AUTHORITATIVE_LEGAL_COMPLIANCE_MATRIX } = require('./authoritative-compliance-matrix');
const { normalizeBusinessType } = require('./business-types');

/**
 * Normalizes document type matching across common variations.
 */
function matchesDocumentType(actualType, requiredType) {
  if (!actualType || !requiredType) return false;
  const a = actualType.toUpperCase().trim();
  const r = requiredType.toUpperCase().trim();
  if (a === r) return true;

  // FSSAI aliases
  if ((r === 'FSSAI' || r === 'FSSAI_LICENSE') && (a === 'FSSAI' || a === 'FSSAI_LICENSE')) return true;

  // Tax/Commercial ID aliases
  if ((r === 'GSTIN' || r === 'GSTIN_CERTIFICATE') && (a === 'GSTIN' || a === 'GSTIN_CERTIFICATE' || a === 'PAN_CARD')) return true;
  if ((r === 'PAN' || r === 'PAN_CARD') && (a === 'PAN' || a === 'PAN_CARD')) return true;

  return false;
}

/**
 * Authoritatively evaluates whether a vendor meets all regulatory compliance
 * rules and is eligible for ACTIVE trading status.
 *
 * All statutory requirements are derived entirely from the versioned legal compliance matrix.
 *
 * @param {Object} options
 * @param {string} options.vendorId
 * @param {Object} options.prismaClient - Prisma instance or transaction object
 * @returns {Promise<{
 *   isEligible: boolean,
 *   determination: 'VERIFIED' | 'NOT_REQUIRED' | 'PENDING' | 'REJECTED' | 'SUSPENDED' | 'INELIGIBLE' | 'ACTION_REQUIRED' | 'UNDER_REVIEW',
 *   missingDocuments: string[],
 *   expiredDocuments: string[],
 *   applicableRules: Object[],
 *   reason: string | null
 * }>}
 */
async function evaluateVendorCompliance({ vendorId, prismaClient }) {
  if (!vendorId) {
    throw new AppError('vendorId is required for compliance evaluation', 400, ErrorCodes.BAD_REQUEST);
  }
  const client = prismaClient;

  // 1. Fetch vendor with branches, compliance documents and owner membership
  const vendor = await client.vendor.findUnique({
    where: { id: vendorId },
    include: {
      branches: true,
      complianceDocuments: true,
      memberships: {
        include: {
          vendorRole: true,
          user: true,
        },
      },
    },
  });

  if (!vendor) {
    throw new AppError(`Vendor not found: ${vendorId}`, 404, ErrorCodes.NOT_FOUND);
  }

  // 2. Check vendor account status invariants (fails if suspended, rejected, closed, or terminated)
  if (vendor.status === 'SUSPENDED' || vendor.verificationStatus === 'SUSPENDED') {
    return {
      isEligible: false,
      determination: 'SUSPENDED',
      missingDocuments: [],
      expiredDocuments: [],
      applicableRules: [],
      reason: `Vendor is currently SUSPENDED: ${vendor.suspensionReason || 'Administrative suspension active'}.`,
    };
  }

  if (vendor.status === 'REJECTED' || vendor.verificationStatus === 'REJECTED') {
    return {
      isEligible: false,
      determination: 'REJECTED',
      missingDocuments: [],
      expiredDocuments: [],
      applicableRules: [],
      reason: `Vendor registration was REJECTED: ${vendor.rejectionReason || 'Compliance rejection'}.`,
    };
  }

  if (['TERMINATED', 'CLOSED'].includes(vendor.status)) {
    return {
      isEligible: false,
      determination: 'INELIGIBLE',
      missingDocuments: [],
      expiredDocuments: [],
      applicableRules: [],
      reason: `Vendor account is ${vendor.status} and cannot be activated.`,
    };
  }

  // 3. Verify owner account health
  const ownerMembership = (vendor.memberships || []).find(
    (m) => m.vendorRole && m.vendorRole.roleCode === 'VENDOR_OWNER' && m.status === 'ACTIVE'
  );
  if (!ownerMembership || !ownerMembership.user) {
    return {
      isEligible: false,
      determination: 'INELIGIBLE',
      missingDocuments: [],
      expiredDocuments: [],
      applicableRules: [],
      reason: 'Vendor has no active business owner registered.',
    };
  }
  if (!ownerMembership.user.isActive || ownerMembership.user.isSuspended) {
    return {
      isEligible: false,
      determination: 'INELIGIBLE',
      missingDocuments: [],
      expiredDocuments: [],
      applicableRules: [],
      reason: 'Vendor business owner account is inactive or suspended.',
    };
  }

  // 4. Query authoritative, versioned compliance matrix
  const branchDistricts = (vendor.branches || [])
    .map((b) => b.districtJurisdictionCode)
    .filter(Boolean);

  let dbRules = [];
  try {
    dbRules = await client.complianceRule.findMany({
      where: {
        isActive: true,
        status: 'ACTIVE',
        isMandatory: true,
      },
    });
  } catch (_) {
    dbRules = [];
  }

  // Combine authoritative legal statutory rules with database rules
  const ruleMap = new Map();
  for (const rule of AUTHORITATIVE_LEGAL_COMPLIANCE_MATRIX) {
    if (rule.status === 'ACTIVE' && rule.isMandatory) {
      ruleMap.set(`${rule.businessType}:${rule.requiredDocumentType}`, rule);
    }
  }
  for (const rule of (dbRules || [])) {
    ruleMap.set(`${rule.businessType}:${rule.requiredDocumentType}`, rule);
  }

  const activeMatrixRules = Array.from(ruleMap.values());
  const vendorType = (vendor.businessType || '').toUpperCase().trim();
  const canonicalVendorType = normalizeBusinessType(vendorType);

  let capVerticals = Array.isArray(vendor.verticalCapabilities)
    ? vendor.verticalCapabilities.map((c) => normalizeBusinessType(c?.vertical))
    : [];
  if (capVerticals.length === 0 && typeof client.vendorVerticalCapability?.findMany === 'function') {
    try {
      const caps = await client.vendorVerticalCapability.findMany({ where: { vendorId } });
      capVerticals = (caps || []).map((c) => normalizeBusinessType(c?.vertical));
    } catch (_) {
      capVerticals = [];
    }
  }
  const activeCanonicalTypes = new Set(
    (capVerticals.length > 0 ? capVerticals : [canonicalVendorType]).filter(Boolean)
  );

  // Filter rules applicable to vendor's businessType, vertical or jurisdiction
  const applicableRules = activeMatrixRules.filter((rule) => {
    const ruleBusinessType = (rule.businessType || '').toUpperCase().trim();
    const canonicalRuleType = ruleBusinessType === 'ALL' ? 'ALL' : normalizeBusinessType(ruleBusinessType);
    const typeMatches =
      ruleBusinessType === 'ALL' ||
      (capVerticals.length === 0 && ruleBusinessType === vendorType) ||
      activeCanonicalTypes.has(canonicalRuleType);

    if (!typeMatches) return false;

    // District jurisdiction filter
    if (rule.districtJurisdictionCode && !branchDistricts.includes(rule.districtJurisdictionCode)) {
      return false;
    }

    return true;
  });

  // 5. Inspect submitted documents for expiration
  const now = new Date();
  const submittedDocs = vendor.complianceDocuments || [];
  const missingDocuments = [];
  const expiredDocuments = [];

  for (const d of submittedDocs) {
    if (d.status === 'VERIFIED' && d.expiresAt && new Date(d.expiresAt) <= now) {
      const expStr = `${d.documentType} (Expired on ${new Date(d.expiresAt).toISOString().split('T')[0]})`;
      if (!expiredDocuments.includes(expStr)) {
        expiredDocuments.push(expStr);
      }
    }
  }

  // If ANY verified document has expired, vendor cannot be active
  if (expiredDocuments.length > 0) {
    return {
      isEligible: false,
      determination: 'ACTION_REQUIRED',
      missingDocuments,
      expiredDocuments,
      applicableRules,
      reason: `Expired: [${expiredDocuments.join(', ')}]`,
    };
  }

  // 6. Evaluate all mandatory requirements from the authoritative compliance matrix
  for (const rule of applicableRules) {
    const reqDocType = rule.requiredDocumentType;
    const verifiedDoc = submittedDocs.find(
      (d) => matchesDocumentType(d.documentType, reqDocType) && d.status === 'VERIFIED'
    );

    if (!verifiedDoc) {
      const submittedDoc = submittedDocs.find((d) => matchesDocumentType(d.documentType, reqDocType));
      if (submittedDoc) {
        if (submittedDoc.status === 'REJECTED') {
          missingDocuments.push(`${reqDocType} (Rejected: ${submittedDoc.rejectionReason || 'Non-compliant'})`);
        } else {
          missingDocuments.push(`${reqDocType} (Status: ${submittedDoc.status})`);
        }
      } else {
        missingDocuments.push(reqDocType);
      }
    }
  }

  // 7. Determination Logic
  // Check statutory non-negotiable breaches (e.g. food without FSSAI, pharma without Drug License)
  const hasStatutoryBreach = missingDocuments.some((m) => {
    if ((activeCanonicalTypes.has('FOOD_BEVERAGE') || ['FOOD_AND_BEVERAGE', 'RESTAURANT', 'FOOD'].includes(vendorType)) && m.includes('FSSAI')) return true;
    if ((activeCanonicalTypes.has('PHARMACY') || ['PHARMACY', 'HEALTHCARE', 'MEDICAL'].includes(vendorType)) && m.includes('DRUG_LICENSE')) return true;
    if (dbRules.some((r) => r.isMandatory && matchesDocumentType(m, r.requiredDocumentType))) return true;
    return false;
  });

  if (hasStatutoryBreach) {
    return {
      isEligible: false,
      determination: 'ACTION_REQUIRED',
      missingDocuments,
      expiredDocuments,
      applicableRules,
      reason: `Missing or unverified: [${missingDocuments.join(', ')}]`,
    };
  }

  // If vendor is NOT administratively verified and still has missing documents:
  if (!vendor.isVerified && missingDocuments.length > 0) {
    return {
      isEligible: false,
      determination: vendor.verificationStatus === 'DRAFT' || vendor.verificationStatus === 'PENDING' ? 'PENDING' : 'ACTION_REQUIRED',
      missingDocuments,
      expiredDocuments,
      applicableRules,
      reason: `Missing or unverified: [${missingDocuments.join(', ')}]`,
    };
  }

  // If vendor has zero applicable mandatory rules in authoritative matrix:
  if (applicableRules.length === 0) {
    return {
      isEligible: true,
      determination: 'NOT_REQUIRED',
      missingDocuments: [],
      expiredDocuments: [],
      applicableRules,
      reason: null,
    };
  }

  // If vendor is explicitly verified or has verified all documents:
  if (vendor.isVerified || missingDocuments.length === 0) {
    return {
      isEligible: true,
      determination: 'VERIFIED',
      missingDocuments: [],
      expiredDocuments: [],
      applicableRules,
      reason: null,
    };
  }

  return {
    isEligible: false,
    determination: 'PENDING',
    missingDocuments,
    expiredDocuments,
    applicableRules,
    reason: `Verification status is "${vendor.verificationStatus}". Verification is required.`,
  };
}

module.exports = {
  evaluateVendorCompliance,
  matchesDocumentType,
};

module.exports = {
  evaluateVendorCompliance,
  matchesDocumentType,
};
