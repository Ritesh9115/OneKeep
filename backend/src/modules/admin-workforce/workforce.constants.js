// =========================================================================
// WYNKIE Admin Phase 1 — Workforce Roles, ID Ranges & Hiring Authority Matrix
// =========================================================================

const EMPLOYEE_ROLES = Object.freeze({
  CORE_ADMIN: 'CORE_ADMIN',
  REGIONAL_ADMIN: 'REGIONAL_ADMIN',
  DISTRICT_ADMIN: 'DISTRICT_ADMIN',
  CUSTOMER_CARE_SUPERVISOR: 'CUSTOMER_CARE_SUPERVISOR',
  CUSTOMER_CARE_AGENT: 'CUSTOMER_CARE_AGENT',
  DELIVERY_PARTNER: 'DELIVERY_PARTNER',
});

const ALL_EMPLOYEE_ROLES = Object.freeze(Object.values(EMPLOYEE_ROLES));

const ADMIN_WORKSPACE_ROLES = Object.freeze([
  EMPLOYEE_ROLES.CORE_ADMIN,
  EMPLOYEE_ROLES.REGIONAL_ADMIN,
  EMPLOYEE_ROLES.DISTRICT_ADMIN,
  EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR,
  EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT,
]);

const EMPLOYEE_STATUSES = Object.freeze({
  INVITED: 'INVITED',
  PENDING_ACTIVATION: 'PENDING_ACTIVATION',
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  TERMINATED: 'TERMINATED',
});

const LOGIN_ELIGIBLE_STATUSES = new Set([
  EMPLOYEE_STATUSES.INVITED,
  EMPLOYEE_STATUSES.PENDING_ACTIVATION,
  EMPLOYEE_STATUSES.ACTIVE,
]);

const WORKSPACE_ROUTE_BY_ROLE = Object.freeze({
  CORE_ADMIN: '/core/dashboard',
  REGIONAL_ADMIN: '/regional/dashboard',
  DISTRICT_ADMIN: '/district/dashboard',
  CUSTOMER_CARE_SUPERVISOR: '/support/supervisor',
  CUSTOMER_CARE_AGENT: '/support/agent',
  DELIVERY_PARTNER: '/delivery/dashboard',
});

const DEFAULT_DEPARTMENT_BY_ROLE = Object.freeze({
  CORE_ADMIN: 'EXECUTIVE_GOVERNANCE',
  REGIONAL_ADMIN: 'REGIONAL_OPERATIONS',
  DISTRICT_ADMIN: 'DISTRICT_OPERATIONS',
  CUSTOMER_CARE_SUPERVISOR: 'CUSTOMER_CARE',
  CUSTOMER_CARE_AGENT: 'CUSTOMER_CARE',
  DELIVERY_PARTNER: 'DELIVERY_FLEET',
});

const DIRECT_HIRE_AUTHORITY = Object.freeze({
  CORE_ADMIN: new Set([
    EMPLOYEE_ROLES.CORE_ADMIN,
    EMPLOYEE_ROLES.REGIONAL_ADMIN,
    EMPLOYEE_ROLES.DISTRICT_ADMIN,
    EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR,
    EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT,
    EMPLOYEE_ROLES.DELIVERY_PARTNER,
  ]),
  REGIONAL_ADMIN: new Set([
    EMPLOYEE_ROLES.DISTRICT_ADMIN,
    EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR,
    EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT,
    EMPLOYEE_ROLES.DELIVERY_PARTNER,
  ]),
  DISTRICT_ADMIN: new Set([
    EMPLOYEE_ROLES.DELIVERY_PARTNER,
  ]),
  CUSTOMER_CARE_SUPERVISOR: new Set(),
  CUSTOMER_CARE_AGENT: new Set(),
});

// Roles an actor may request via the Hiring Request approval queue
const REQUEST_HIRE_AUTHORITY = Object.freeze({
  REGIONAL_ADMIN: {
    [EMPLOYEE_ROLES.REGIONAL_ADMIN]: EMPLOYEE_ROLES.CORE_ADMIN,
  },
  DISTRICT_ADMIN: {
    [EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT]: EMPLOYEE_ROLES.REGIONAL_ADMIN,
    [EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR]: EMPLOYEE_ROLES.REGIONAL_ADMIN,
    [EMPLOYEE_ROLES.DELIVERY_PARTNER]: EMPLOYEE_ROLES.REGIONAL_ADMIN,
  },
  CUSTOMER_CARE_SUPERVISOR: {
    [EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT]: EMPLOYEE_ROLES.REGIONAL_ADMIN,
  },
});

function getIdRangeForRole(roleCode) {
  return String(roleCode || '').toUpperCase() === EMPLOYEE_ROLES.CORE_ADMIN ? 'CORE' : 'WORKFORCE';
}

function formatEmployeeIdNumber(num, idRange) {
  const n = Number(num);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`Invalid employee sequence number: ${num}`);
  }
  return idRange === 'CORE' ? String(n).padStart(2, '0') : String(n).padStart(5, '0');
}

function normalizeEmployeeIdInput(raw) {
  const cleaned = String(raw || '').trim();
  if (!/^\d{1,16}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function canDirectHire(actorRole, targetRole) {
  const allowed = DIRECT_HIRE_AUTHORITY[String(actorRole || '').toUpperCase()];
  return Boolean(allowed && allowed.has(String(targetRole || '').toUpperCase()));
}

function getRequiredApproverRole(actorRole, targetRole) {
  const map = REQUEST_HIRE_AUTHORITY[String(actorRole || '').toUpperCase()];
  return map ? map[String(targetRole || '').toUpperCase()] || null : null;
}

function resolveWorkspaceRoute(roleCode) {
  return WORKSPACE_ROUTE_BY_ROLE[String(roleCode || '').toUpperCase()] || '/core/dashboard';
}

module.exports = {
  EMPLOYEE_ROLES,
  ALL_EMPLOYEE_ROLES,
  ADMIN_WORKSPACE_ROLES,
  EMPLOYEE_STATUSES,
  LOGIN_ELIGIBLE_STATUSES,
  WORKSPACE_ROUTE_BY_ROLE,
  DEFAULT_DEPARTMENT_BY_ROLE,
  DIRECT_HIRE_AUTHORITY,
  REQUEST_HIRE_AUTHORITY,
  getIdRangeForRole,
  formatEmployeeIdNumber,
  normalizeEmployeeIdInput,
  canDirectHire,
  getRequiredApproverRole,
  resolveWorkspaceRoute,
};
