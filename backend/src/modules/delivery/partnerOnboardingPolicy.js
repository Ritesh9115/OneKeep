// =========================================================================
// WYNKIE Smart Delivery — Phase 2 Partner Onboarding & KYC Policy
// Centralized authoritative rules for vehicle-dependent KYC documents,
// server-graded road-safety training, masking, and 7-gate activation checks.
// =========================================================================

const VEHICLE_CATEGORIES = Object.freeze([
  'BICYCLE',
  'NONE',
  'EV_TWO_WHEELER',
  'SCOOTER',
  'MOTORCYCLE',
  'VAN',
]);

const MOTORIZED_VEHICLE_CATEGORIES = new Set(['SCOOTER', 'MOTORCYCLE', 'VAN']);

const DOCUMENT_TYPES = Object.freeze([
  'PROFILE_PHOTO',
  'IDENTITY_PROOF',
  'ADDRESS_PROOF',
  'PAN_CARD',
  'BANK_PROOF',
  'DRIVING_LICENSE',
  'VEHICLE_RC',
  'VEHICLE_INSURANCE',
  'VEHICLE_PUC',
  'RENTAL_AUTHORIZATION',
]);

const BASE_REQUIRED_DOCUMENTS = Object.freeze([
  'PROFILE_PHOTO',
  'IDENTITY_PROOF',
  'ADDRESS_PROOF',
  'PAN_CARD',
  'BANK_PROOF',
]);

const MOTORIZED_VEHICLE_DOCUMENTS = Object.freeze([
  'DRIVING_LICENSE',
  'VEHICLE_RC',
  'VEHICLE_INSURANCE',
  'VEHICLE_PUC',
]);

const OPTIONAL_DOCUMENTS = Object.freeze(['RENTAL_AUTHORIZATION']);

const APPLICATION_STATUSES = Object.freeze([
  'DRAFT',
  'PENDING',
  'SUBMITTED',
  'UNDER_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
]);

const EDITABLE_APPLICATION_STATUSES = new Set(['DRAFT', 'CHANGES_REQUESTED']);
const REVIEWABLE_APPLICATION_STATUSES = new Set(['PENDING', 'SUBMITTED', 'UNDER_REVIEW']);
const FINALIZED_APPLICATION_STATUSES = new Set(['APPROVED', 'REJECTED']);

const DOCUMENT_REVIEW_STATUSES = Object.freeze([
  'PENDING',
  'VERIFIED',
  'REJECTED',
  'CHANGES_REQUESTED',
]);

const ACTIVATION_STATUSES = Object.freeze([
  'PENDING_ACTIVATION',
  'ACTIVE',
  'PAUSED',
  'SUSPENDED',
  'TERMINATED',
]);

const AGREEMENT_VERSION = '2026-12-v1';
const TRAINING_PASS_SCORE = 80;

const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_KYC_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB

// Authoritative server-side road-safety & Digital POD assessment (answer keys NEVER sent to clients)
const TRAINING_QUESTIONS = Object.freeze([
  {
    id: 'q1_cash_prohibition',
    prompt: 'On a WYNKIE Digital POD order, may a partner collect physical cash from the customer?',
    options: [
      { id: 'a', label: 'No — Digital POD accepts verified dynamic UPI QR payment only.' },
      { id: 'b', label: 'Yes, if the customer asks to pay in cash.' },
      { id: 'c', label: 'Yes, for orders below ₹500.' },
    ],
    correctOptionId: 'a',
  },
  {
    id: 'q2_otp_handover',
    prompt: 'When should a delivery partner enter the customer handover OTP?',
    options: [
      { id: 'a', label: 'Before picking up the order from the store.' },
      { id: 'b', label: 'Only after arriving at the customer doorstep and handing over the parcel.' },
      { id: 'c', label: 'Over the phone while still in transit.' },
    ],
    correctOptionId: 'b',
  },
  {
    id: 'q3_road_safety',
    prompt: 'What is mandatory while riding a two-wheeler on WYNKIE deliveries?',
    options: [
      { id: 'a', label: 'Using a helmet, following traffic signals, and keeping phone mounted safely.' },
      { id: 'b', label: 'Checking the phone while riding through intersections.' },
      { id: 'c', label: 'Riding without a helmet on short neighbourhood trips.' },
    ],
    correctOptionId: 'a',
  },
  {
    id: 'q4_pickup_readiness',
    prompt: 'When may you mark an order as picked up from the vendor branch?',
    options: [
      { id: 'a', label: 'As soon as the task appears on your app.' },
      { id: 'b', label: 'Only after the vendor marks the order READY_FOR_PICKUP and hands over the sealed parcel.' },
      { id: 'c', label: 'Whenever you arrive outside the shop.' },
    ],
    correctOptionId: 'b',
  },
  {
    id: 'q5_customer_privacy',
    prompt: 'How should you handle customer contact details and addresses?',
    options: [
      { id: 'a', label: 'Save customer phone numbers for future direct deliveries.' },
      { id: 'b', label: 'Share delivery addresses in public chat groups for help.' },
      { id: 'c', label: 'Use masked in-app contact strictly for the active delivery; never retain or share PII.' },
    ],
    correctOptionId: 'c',
  },
]);

function getPublicTrainingQuestions() {
  return TRAINING_QUESTIONS.map(({ id, prompt, options }) => ({ id, prompt, options }));
}

function gradeTrainingAssessment(submittedAnswers = {}) {
  if (!submittedAnswers || typeof submittedAnswers !== 'object' || Array.isArray(submittedAnswers)) {
    return { score: 0, passed: false, correctCount: 0, totalQuestions: TRAINING_QUESTIONS.length };
  }
  let correctCount = 0;
  for (const question of TRAINING_QUESTIONS) {
    const picked = String(submittedAnswers[question.id] || '').trim().toLowerCase();
    if (picked === question.correctOptionId) {
      correctCount += 1;
    }
  }
  const score = Math.round((correctCount / TRAINING_QUESTIONS.length) * 100);
  return {
    score,
    passed: score >= TRAINING_PASS_SCORE,
    correctCount,
    totalQuestions: TRAINING_QUESTIONS.length,
    passScore: TRAINING_PASS_SCORE,
  };
}

function normalizeVehicleCategory(rawCategory) {
  const clean = String(rawCategory || '').trim().toUpperCase();
  return VEHICLE_CATEGORIES.includes(clean) ? clean : null;
}

function isMotorizedVehicle(vehicleCategory) {
  const clean = normalizeVehicleCategory(vehicleCategory);
  return Boolean(clean && MOTORIZED_VEHICLE_CATEGORIES.has(clean));
}

function getRequiredDocumentTypes(vehicleCategory) {
  const clean = normalizeVehicleCategory(vehicleCategory);
  if (!clean) {
    return [...BASE_REQUIRED_DOCUMENTS];
  }
  if (MOTORIZED_VEHICLE_CATEGORIES.has(clean)) {
    return [...BASE_REQUIRED_DOCUMENTS, ...MOTORIZED_VEHICLE_DOCUMENTS];
  }
  return [...BASE_REQUIRED_DOCUMENTS];
}

function getVehicleRequirementMatrix() {
  return Object.fromEntries(
    VEHICLE_CATEGORIES.map((cat) => [
      cat,
      {
        motorized: MOTORIZED_VEHICLE_CATEGORIES.has(cat),
        registrationRequired: MOTORIZED_VEHICLE_CATEGORIES.has(cat),
        requiredDocuments: getRequiredDocumentTypes(cat),
        optionalDocuments: [...OPTIONAL_DOCUMENTS],
      },
    ])
  );
}

function extractLast4(rawValue) {
  if (!rawValue) return null;
  const cleaned = String(rawValue).replace(/\s+/g, '').toUpperCase();
  if (cleaned.length < 4) return null;
  return cleaned.slice(-4);
}

function maskPan(panLast4) {
  return panLast4 ? `XXXXXX${String(panLast4).slice(-4).toUpperCase()}` : null;
}

function maskBankAccount(bankAccountLast4) {
  return bankAccountLast4 ? `XXXX${String(bankAccountLast4).slice(-4)}` : null;
}

function maskPhone(phone) {
  if (!phone) return null;
  const s = String(phone).trim();
  if (s.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`;
}

function getDocReviewStatus(doc) {
  return doc?.reviewStatus || doc?.status || 'PENDING';
}

function isDocExpired(doc, now = new Date()) {
  if (!doc?.expiresAt) return false;
  return new Date(doc.expiresAt) <= now;
}

function evaluateDocumentCompleteness(vehicleCategory, documents = [], { requireVerified = false, now = new Date() } = {}) {
  const required = getRequiredDocumentTypes(vehicleCategory);
  const byType = new Map();
  for (const doc of documents || []) {
    if (doc?.documentType) {
      byType.set(doc.documentType, doc);
    }
  }

  const missing = [];
  const unverified = [];
  const rejected = [];
  const expired = [];

  for (const docType of required) {
    const doc = byType.get(docType);
    if (!doc) {
      missing.push(docType);
      continue;
    }
    const status = getDocReviewStatus(doc);
    if (isDocExpired(doc, now)) {
      expired.push(docType);
    }
    if (status === 'REJECTED' || status === 'CHANGES_REQUESTED') {
      rejected.push(docType);
    } else if (requireVerified && status !== 'VERIFIED') {
      unverified.push(docType);
    }
  }

  const ok = missing.length === 0 && rejected.length === 0 && expired.length === 0 && (!requireVerified || unverified.length === 0);
  return { ok, required, missing, unverified, rejected, expired };
}

function evaluateActivationReadiness({ application, profile = null, documents = [], now = new Date() } = {}) {
  const vehicleCategory = normalizeVehicleCategory(application?.vehicleCategory || application?.vehicleType || profile?.vehicleCategory);
  const docCheck = evaluateDocumentCompleteness(vehicleCategory, documents, { requireVerified: true, now });

  const byType = new Map((documents || []).map((d) => [d.documentType, d]));
  const docIsVerifiedAndValid = (t) => {
    const d = byType.get(t);
    return Boolean(d && getDocReviewStatus(d) === 'VERIFIED' && !isDocExpired(d, now));
  };

  const identityKycVerified =
    docIsVerifiedAndValid('IDENTITY_PROOF') &&
    docIsVerifiedAndValid('ADDRESS_PROOF') &&
    docIsVerifiedAndValid('PAN_CARD') &&
    docIsVerifiedAndValid('PROFILE_PHOTO');

  const bankProofValid = docIsVerifiedAndValid('BANK_PROOF');
  const bankStatus = String(application?.bankVerificationStatus || 'PENDING').toUpperCase();
  const bankKycVerified = bankProofValid && bankStatus === 'VERIFIED';

  const vehicleDocsValid = MOTORIZED_VEHICLE_CATEGORIES.has(vehicleCategory)
    ? MOTORIZED_VEHICLE_DOCUMENTS.every((t) => docIsVerifiedAndValid(t))
    : true;
  const vehicleKycVerified = Boolean(vehicleCategory) && vehicleDocsValid;

  const backgroundStatus = String(application?.backgroundCheckStatus || 'PENDING').toUpperCase();
  const backgroundVerified = backgroundStatus === 'PASSED' || backgroundStatus === 'VERIFIED';

  const trainingCompleted = Boolean(application?.trainingCompletedAt && application?.assessmentPassed === true);
  const agreementSigned = Boolean(application?.agreementAcceptedAt && application?.agreementVersion);
  const hasDistrict = Boolean(application?.districtId || profile?.primaryDistrictId);
  const appApproved = String(application?.status || '').toUpperCase() === 'APPROVED';

  const gates = {
    applicationApproved: appApproved,
    identityKycVerified,
    vehicleKycVerified,
    bankKycVerified,
    documentsVerified: docCheck.ok,
    backgroundVerified,
    trainingCompleted,
    agreementSigned,
    districtAssigned: hasDistrict,
  };

  const failedGates = Object.entries(gates)
    .filter(([, passed]) => !passed)
    .map(([gate]) => gate);

  // Explicit bank contradiction guard
  const bankContradiction =
    (bankStatus === 'VERIFIED' && !bankProofValid) ||
    (profile?.bankKycVerified === true && (!bankProofValid || bankStatus !== 'VERIFIED'));

  if (bankContradiction && !failedGates.includes('bankKycVerified')) {
    failedGates.push('bankKycVerified');
  }

  return {
    ready: failedGates.length === 0 && !bankContradiction,
    vehicleCategory,
    gates,
    failedGates,
    documentCheck: docCheck,
    bankContradiction,
  };
}

function buildChecklist(application, documents = [], now = new Date()) {
  const vehicleCategory = normalizeVehicleCategory(application?.vehicleCategory || application?.vehicleType);
  const personalComplete = Boolean(
    application?.fullName &&
      application?.phoneNumber &&
      application?.dateOfBirth &&
      application?.emergencyContactName &&
      application?.emergencyContactPhone
  );
  const addressComplete = Boolean(
    application?.addressLine1 && application?.city && application?.postalCode && application?.districtId
  );
  const vehicleComplete = Boolean(
    vehicleCategory &&
      (!isMotorizedVehicle(vehicleCategory) || application?.vehicleRegistrationNumber)
  );
  const bankingComplete = Boolean(
    application?.panLast4 && application?.bankAccountLast4 && application?.ifscCode && application?.accountHolderName
  );
  const docCheck = evaluateDocumentCompleteness(vehicleCategory, documents, { requireVerified: false, now });
  const trainingComplete = Boolean(application?.trainingCompletedAt && application?.assessmentPassed === true);
  const agreementComplete = Boolean(application?.agreementAcceptedAt && application?.agreementVersion);

  return {
    personalComplete,
    addressComplete,
    vehicleComplete,
    bankingComplete,
    documentsComplete: docCheck.ok,
    missingDocuments: docCheck.missing,
    rejectedDocuments: docCheck.rejected,
    expiredDocuments: docCheck.expired,
    requiredDocuments: docCheck.required,
    trainingComplete,
    agreementComplete,
    allSubmissionRequirementsMet:
      personalComplete &&
      addressComplete &&
      vehicleComplete &&
      bankingComplete &&
      docCheck.ok &&
      trainingComplete &&
      agreementComplete,
  };
}

function sanitizeDocumentDto(doc) {
  if (!doc) return null;
  return {
    id: doc.id,
    applicationId: doc.applicationId,
    partnerProfileId: doc.partnerProfileId || null,
    mediaAssetId: doc.mediaAssetId,
    documentType: doc.documentType,
    reviewStatus: getDocReviewStatus(doc),
    expiresAt: doc.expiresAt || null,
    reviewedAt: doc.reviewedAt || null,
    reviewNotes: doc.reviewNotes || null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function sanitizeApplicationDto(app, { includeContact = true } = {}) {
  if (!app) return null;
  return {
    id: app.id,
    userId: app.userId,
    applicationNumber: app.applicationNumber,
    fullName: app.fullName,
    phoneNumber: includeContact ? app.phoneNumber : maskPhone(app.phoneNumber),
    email: app.email || null,
    dateOfBirth: app.dateOfBirth || null,
    addressLine1: includeContact ? app.addressLine1 || null : null,
    city: app.city,
    postalCode: app.postalCode || null,
    districtId: app.districtId || null,
    district: app.district || null,
    vehicleType: app.vehicleType,
    vehicleCategory: app.vehicleCategory || app.vehicleType,
    vehicleRegistrationNumber: app.vehicleRegistrationNumber || null,
    drivingLicenseNumberMasked: app.drivingLicenseNumber ? `XXXX${String(app.drivingLicenseNumber).slice(-4)}` : null,
    emergencyContactName: app.emergencyContactName || null,
    emergencyContactPhone: includeContact ? app.emergencyContactPhone || null : maskPhone(app.emergencyContactPhone),
    panMasked: maskPan(app.panLast4),
    panLast4: app.panLast4 || null,
    bankAccountMasked: maskBankAccount(app.bankAccountLast4),
    bankAccountLast4: app.bankAccountLast4 || null,
    ifscCode: app.ifscCode || null,
    accountHolderName: app.accountHolderName || null,
    bankVerificationStatus: app.bankVerificationStatus || 'PENDING',
    agreementAcceptedAt: app.agreementAcceptedAt || null,
    agreementVersion: app.agreementVersion || null,
    trainingCompletedAt: app.trainingCompletedAt || null,
    assessmentScore: app.assessmentScore ?? null,
    assessmentPassed: Boolean(app.assessmentPassed),
    backgroundCheckStatus: app.backgroundCheckStatus || 'PENDING',
    backgroundCheckRef: app.backgroundCheckRef || null,
    serviceArea: app.serviceArea || null,
    availabilityType: app.availabilityType || 'FULL_TIME',
    status: app.status,
    submittedAt: app.submittedAt || null,
    reviewNotes: app.reviewNotes || null,
    reviewedAt: app.reviewedAt || null,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
    documents: Array.isArray(app.documents) ? app.documents.map(sanitizeDocumentDto) : undefined,
  };
}

module.exports = {
  VEHICLE_CATEGORIES,
  MOTORIZED_VEHICLE_CATEGORIES,
  DOCUMENT_TYPES,
  BASE_REQUIRED_DOCUMENTS,
  MOTORIZED_VEHICLE_DOCUMENTS,
  OPTIONAL_DOCUMENTS,
  APPLICATION_STATUSES,
  EDITABLE_APPLICATION_STATUSES,
  REVIEWABLE_APPLICATION_STATUSES,
  FINALIZED_APPLICATION_STATUSES,
  DOCUMENT_REVIEW_STATUSES,
  ACTIVATION_STATUSES,
  AGREEMENT_VERSION,
  TRAINING_PASS_SCORE,
  ALLOWED_DOCUMENT_MIME_TYPES,
  MAX_KYC_DOCUMENT_BYTES,
  TRAINING_QUESTIONS,
  getPublicTrainingQuestions,
  gradeTrainingAssessment,
  normalizeVehicleCategory,
  isMotorizedVehicle,
  getRequiredDocumentTypes,
  getVehicleRequirementMatrix,
  extractLast4,
  maskPan,
  maskBankAccount,
  maskPhone,
  getDocReviewStatus,
  isDocExpired,
  evaluateDocumentCompleteness,
  evaluateActivationReadiness,
  buildChecklist,
  sanitizeDocumentDto,
  sanitizeApplicationDto,
};
