// =========================================================================
// ONE KEEP — Authoritative Legally Reviewed Compliance Matrix
// Master versioned statutory matrix defining mandatory compliance rules
// across commercial sectors and statutory jurisdictions.
// =========================================================================

const COMPLIANCE_MATRIX_VERSION = 1;

/**
 * Authoritative, versioned, legally reviewed compliance rule definitions.
 * Each rule corresponds to an enforced statutory requirement under Indian law.
 */
const AUTHORITATIVE_LEGAL_COMPLIANCE_MATRIX = [
  {
    ruleCode: 'FSSAI_FOOD_SAFETY_2006',
    businessType: 'RESTAURANT',
    requiredDocumentType: 'FSSAI_LICENSE',
    isMandatory: true,
    verificationLevel: 'CORE_ADMIN',
    version: COMPLIANCE_MATRIX_VERSION,
    status: 'ACTIVE',
    validationRegex: '^[0-9]{14}$',
    legalReference: 'Food Safety and Standards Act, 2006 (Section 31)',
    description: 'Mandatory 14-digit FSSAI food business registration or state/central license.',
  },
  {
    ruleCode: 'FSSAI_GROCERY_FOOD_2006',
    businessType: 'GROCERY',
    requiredDocumentType: 'FSSAI_LICENSE',
    isMandatory: true,
    verificationLevel: 'CORE_ADMIN',
    version: COMPLIANCE_MATRIX_VERSION,
    status: 'ACTIVE',
    validationRegex: '^[0-9]{14}$',
    legalReference: 'Food Safety and Standards Act, 2006 (Section 31)',
    description: 'Mandatory 14-digit FSSAI license for packaged and fresh food retail.',
  },
  {
    ruleCode: 'DRUG_COSMETICS_PHARMACY_1940',
    businessType: 'PHARMACY',
    requiredDocumentType: 'DRUG_LICENSE',
    isMandatory: true,
    verificationLevel: 'CORE_ADMIN',
    version: COMPLIANCE_MATRIX_VERSION,
    status: 'ACTIVE',
    validationRegex: '^[A-Z0-9/-]{5,30}$',
    legalReference: 'Drugs and Cosmetics Act, 1940 (Rules 59-70, Form 20/21)',
    description: 'Mandatory retail drug license issued by State Drugs Control Authority.',
  },
  {
    ruleCode: 'CGST_COMMERCIAL_RETAIL_2017',
    businessType: 'RETAIL',
    requiredDocumentType: 'GSTIN_CERTIFICATE',
    isMandatory: true,
    verificationLevel: 'CORE_ADMIN',
    version: COMPLIANCE_MATRIX_VERSION,
    status: 'ACTIVE',
    validationRegex: '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$',
    legalReference: 'Central Goods and Services Tax Act, 2017 (Section 22 & 24)',
    description: 'Mandatory 15-character Goods and Services Tax Identification Number (GSTIN).',
  },
  {
    ruleCode: 'INCOME_TAX_PAN_1961',
    businessType: 'ALL',
    requiredDocumentType: 'PAN_CARD',
    isMandatory: false, // Supplementary identity where GSTIN is present
    verificationLevel: 'CORE_ADMIN',
    version: COMPLIANCE_MATRIX_VERSION,
    status: 'ACTIVE',
    validationRegex: '^[A-Z]{5}[0-9]{4}[A-Z]{1}$',
    legalReference: 'Income Tax Act, 1961 (Section 139A)',
    description: '10-character Permanent Account Number of registered business or proprietor.',
  },
];

module.exports = {
  COMPLIANCE_MATRIX_VERSION,
  AUTHORITATIVE_LEGAL_COMPLIANCE_MATRIX,
};

