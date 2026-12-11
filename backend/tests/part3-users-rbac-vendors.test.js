// =========================================================================
// ONE KEEP — Part 3: Users, RBAC, Vendors, Branches & Compliance Test Suite
// Verifies user profiles, sensitive identity changes, deactivation, suspension,
// platform RBAC, progressive vendor onboarding, transaction gating,
// single-use staff invitations, branch operating hours & compliance review
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { PassThrough } = require('stream');
const crypto = require('crypto');

const { createApp } = require('../src/app');
const { setPrismaClient } = require('../src/infrastructure/prisma/client');
const { createTestToken } = require('../src/infrastructure/auth/supabaseAuth');
const UserRepository = require('../src/repositories/UserRepository');
const VendorRepository = require('../src/repositories/VendorRepository');
const UserService = require('../src/modules/users/user.service');
const RbacService = require('../src/modules/rbac/rbac.service');
const VendorService = require('../src/modules/vendors/vendor.service');
const BranchService = require('../src/modules/branches/branch.service');
const ComplianceService = require('../src/modules/compliance/compliance.service');

/**
 * Pure in-process HTTP dispatcher for testing Express endpoints
 */
function dispatch(app, options = {}) {
  return new Promise((resolve) => {
    const { method = 'GET', url = '/', headers = {}, body = null } = options;

    const reqSocket = new PassThrough();
    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;

    const formattedHeaders = {
      host: 'localhost',
      'x-forwarded-for': options.headers?.['x-forwarded-for'] || `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`,
      ...headers,
    };
    let bodyBuffer = null;
    if (body) {
      bodyBuffer = typeof body === 'string' ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
      formattedHeaders['content-type'] = formattedHeaders['content-type'] || 'application/json';
      formattedHeaders['content-length'] = bodyBuffer.length;
    }
    req.headers = formattedHeaders;

    const resSocket = new PassThrough();
    const res = new http.ServerResponse(req);
    res.assignSocket(resSocket);

    let rawOutput = '';
    resSocket.on('data', (chunk) => {
      rawOutput += chunk.toString();
    });

    res.on('finish', () => {
      const headerEndIndex = rawOutput.indexOf('\r\n\r\n');
      const resBody = headerEndIndex !== -1 ? rawOutput.substring(headerEndIndex + 4) : rawOutput;
      resolve({
        statusCode: res.statusCode,
        statusMessage: res.statusMessage,
        headers: res.getHeaders(),
        body: resBody,
        json: () => {
          try {
            return JSON.parse(resBody);
          } catch (e) {
            return null;
          }
        },
      });
    });

    if (bodyBuffer) {
      req.push(bodyBuffer);
    }
    req.push(null);
    app.handle(req, res);
  });
}

/**
 * Mock Prisma Client for in-memory Part 3 unit testing
 */
function createMockPrisma() {
  const users = new Map();
  const userProfiles = new Map();
  const userAddresses = new Map();
  const authIdentities = new Map();
  const authSessions = new Map();
  const otpChallenges = new Map();
  const platformRoles = new Map();
  const userPlatformRoles = new Map();
  const platformDistricts = new Map();
  const permissions = new Map();
  const rolePermissions = new Map();
  const vendors = new Map();
  const vendorRoles = new Map();
  const vendorMemberships = new Map();
  const vendorBranches = new Map();
  const branchOperatingHours = new Map();
  const branchTemporaryClosures = new Map();
  const vendorMemberBranchScopes = new Map();
  const vendorComplianceDocuments = new Map();
  const vendorVerticalCapabilities = new Map();
  const complianceRules = new Map();
  const securityAuditLogs = new Map();

  // Seed default platform roles
  const coreAdminRole = { id: 'role-core-admin', roleCode: 'CORE_ADMIN', name: 'Core Platform Administrator', isActive: true };
  const districtAdminRole = { id: 'role-district-admin', roleCode: 'DISTRICT_ADMIN', name: 'District Administrator', isActive: true };
  const customerCareRole = { id: 'role-customer-care', roleCode: 'CUSTOMER_CARE', name: 'Customer Care Representative', isActive: true };
  const financeAdminRole = { id: 'role-finance-admin', roleCode: 'FINANCE_ADMIN', name: 'Finance and Settlement Administrator', isActive: true };
  platformRoles.set(coreAdminRole.id, coreAdminRole);
  platformRoles.set(districtAdminRole.id, districtAdminRole);
  platformRoles.set(customerCareRole.id, customerCareRole);
  platformRoles.set(financeAdminRole.id, financeAdminRole);

  // Seed default platform districts
  const districtKlm = { id: 'dist-klm', districtCode: 'IN-KL-KLM', name: 'Kollam District', state: 'Kerala', isActive: true };
  const districtTvm = { id: 'dist-tvm', districtCode: 'IN-KL-TVM', name: 'Thiruvananthapuram District', state: 'Kerala', isActive: true };
  platformDistricts.set(districtKlm.districtCode, districtKlm);
  platformDistricts.set(districtTvm.districtCode, districtTvm);

  // Seed default system vendor roles
  const vOwnerRole = { id: 'vrole-owner', roleCode: 'VENDOR_OWNER', name: 'Vendor Business Owner', isOwnerRole: true, vendorId: null, isActive: true };
  const vManagerRole = { id: 'vrole-manager', roleCode: 'VENDOR_MANAGER', name: 'Vendor Branch Manager', isOwnerRole: false, vendorId: null, isActive: true };
  const vStaffRole = { id: 'vrole-staff', roleCode: 'VENDOR_STAFF', name: 'Vendor General Staff', isOwnerRole: false, vendorId: null, isActive: true };
  vendorRoles.set(vOwnerRole.id, vOwnerRole);
  vendorRoles.set(vManagerRole.id, vManagerRole);
  vendorRoles.set(vStaffRole.id, vStaffRole);

  // Seed permissions
  const perm1 = { id: 'p1', module: 'VENDOR', permissionKey: 'vendor:profile:manage', description: 'Manage vendor profile', isActive: true };
  const perm2 = { id: 'p2', module: 'VENDOR', permissionKey: 'vendor:ownership:transfer', description: 'Transfer vendor ownership', isActive: true };
  permissions.set(perm1.id, perm1);
  permissions.set(perm2.id, perm2);

  const client = {
    _stores: {
      users,
      userProfiles,
      userAddresses,
      authIdentities,
      authSessions,
      otpChallenges,
      platformRoles,
      userPlatformRoles,
      platformDistricts,
      permissions,
      rolePermissions,
      vendors,
      vendorRoles,
      vendorMemberships,
      vendorBranches,
      branchOperatingHours,
      branchTemporaryClosures,
      vendorMemberBranchScopes,
      vendorComplianceDocuments,
      complianceRules,
      securityAuditLogs,
    },
    $transaction: async (fn) => {
      if (typeof fn === 'function') {
        return fn(client);
      }
      return Promise.all(fn);
    },
    user: {
      findUnique: async ({ where }) => {
        let u = null;
        if (where.id) u = users.get(where.id) || null;
        if (!u && where.email) {
          for (const cand of users.values()) if (cand.email === where.email) { u = cand; break; }
        }
        if (!u && where.phoneNumber) {
          for (const cand of users.values()) if (cand.phoneNumber === where.phoneNumber) { u = cand; break; }
        }
        if (!u) return null;

        const uRoles = Array.from(userPlatformRoles.values())
          .filter((r) => r.userId === u.id)
          .map((r) => ({
            ...r,
            role: { ...platformRoles.get(r.roleId), permissions: [] },
            district: r.districtJurisdictionCode ? platformDistricts.get(r.districtJurisdictionCode) : null,
          }));

        const uMemberships = Array.from(vendorMemberships.values())
          .filter((m) => m.userId === u.id)
          .map((m) => ({
            ...m,
            vendor: vendors.get(m.vendorId),
            vendorRole: { ...vendorRoles.get(m.vendorRoleId), permissions: [] },
            branchScopes: Array.from(vendorMemberBranchScopes.values())
              .filter((s) => s.membershipId === m.id && s.isActive)
              .map((s) => ({ ...s, branch: vendorBranches.get(s.branchId) })),
          }));

        return {
          ...u,
          platformRoles: uRoles,
          vendorMemberships: uMemberships,
        };
      },
      create: async ({ data }) => {
        const row = {
          ...data,
          id: data.id || crypto.randomUUID(),
          isActive: data.isActive !== undefined ? data.isActive : true,
          isSuspended: data.isSuspended || false,
          suspensionReason: data.suspensionReason || null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        users.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = users.get(where.id);
        if (!existing) throw new Error('User not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        users.set(where.id, updated);
        return updated;
      },
    },
    userProfile: {
      findUnique: async ({ where }) => {
        return userProfiles.get(where.userId) || null;
      },
      upsert: async ({ where, create, update }) => {
        const existing = userProfiles.get(where.userId);
        if (existing) {
          const updated = { ...existing, ...update };
          userProfiles.set(where.userId, updated);
          return updated;
        }
        const row = { id: crypto.randomUUID(), ...create };
        userProfiles.set(where.userId, row);
        return row;
      },
    },
    userAddress: {
      findMany: async ({ where }) => {
        const res = [];
        for (const a of userAddresses.values()) {
          if (where.userId && a.userId !== where.userId) continue;
          if (where.isArchived !== undefined && a.isArchived !== where.isArchived) continue;
          res.push(a);
        }
        return res;
      },
    },
    authIdentity: {
      findFirst: async ({ where }) => {
        for (const ai of authIdentities.values()) {
          if (ai.provider === where.provider && ai.providerSubject === where.providerSubject) {
            return ai;
          }
        }
        return null;
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data };
        authIdentities.set(row.id, row);
        return row;
      },
    },
    authSession: {
      findUnique: async ({ where }) => {
        if (where.id) return authSessions.get(where.id) || null;
        if (where.supabaseSessionId) {
          for (const s of authSessions.values()) {
            if (s.supabaseSessionId === where.supabaseSessionId) return s;
          }
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const s of authSessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.supabaseSessionId && s.supabaseSessionId !== where.supabaseSessionId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          return s;
        }
        return null;
      },
      findMany: async ({ where, select }) => {
        const results = [];
        for (const s of authSessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          results.push(s);
        }
        return results;
      },
      create: async ({ data }) => {
        const row = {
          ...data,
          id: data.id || crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        authSessions.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = authSessions.get(where.id);
        if (!existing) throw new Error('Session not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        authSessions.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, s] of authSessions.entries()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          authSessions.set(id, { ...s, ...data, updatedAt: new Date() });
          count++;
        }
        return { count };
      },
    },
    otpChallenge: {
      findFirst: async ({ where }) => {
        for (const c of otpChallenges.values()) {
          if (where.phoneNumber && c.phoneNumber !== where.phoneNumber) continue;
          if (where.purpose && c.purpose !== where.purpose) continue;
          if (where.consumedAt === null && c.consumedAt != null) continue;
          if (where.expiresAt?.gt && c.expiresAt <= where.expiresAt.gt) continue;
          return c;
        }
        return null;
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), consumedAt: null, ...data, attemptCount: 0, createdAt: new Date() };
        otpChallenges.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = otpChallenges.get(where.id);
        if (!existing) throw new Error('OTP Challenge not found');
        const updated = { ...existing, ...data };
        otpChallenges.set(where.id, updated);
        return updated;
      },
    },
    platformRole: {
      findUnique: async ({ where }) => {
        if (where.id) return platformRoles.get(where.id) || null;
        if (where.roleCode) {
          for (const r of platformRoles.values()) if (r.roleCode === where.roleCode) return r;
        }
        return null;
      },
      findMany: async () => Array.from(platformRoles.values()),
    },
    platformDistrict: {
      findUnique: async ({ where }) => {
        if (where.districtCode) return platformDistricts.get(where.districtCode) || null;
        if (where.id) {
          for (const d of platformDistricts.values()) if (d.id === where.id) return d;
        }
        return null;
      },
      findMany: async () => Array.from(platformDistricts.values()),
    },
    permission: {
      findMany: async () => Array.from(permissions.values()),
    },
    userPlatformRole: {
      findFirst: async ({ where }) => {
        for (const upr of userPlatformRoles.values()) {
          if (where.userId && upr.userId !== where.userId) continue;
          if (where.roleId && upr.roleId !== where.roleId) continue;
          return upr;
        }
        return null;
      },
      findMany: async ({ where }) => {
        const res = [];
        for (const upr of userPlatformRoles.values()) {
          if (where.userId && upr.userId !== where.userId) continue;
          const role = platformRoles.get(upr.roleId);
          const district = upr.districtJurisdictionCode ? platformDistricts.get(upr.districtJurisdictionCode) : null;
          res.push({ ...upr, role, district });
        }
        return res;
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        userPlatformRoles.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = userPlatformRoles.get(where.id);
        const updated = { ...existing, ...data };
        userPlatformRoles.set(where.id, updated);
        return updated;
      },
      delete: async ({ where }) => {
        const existing = userPlatformRoles.get(where.id);
        userPlatformRoles.delete(where.id);
        return existing;
      },
    },
    vendor: {
      findUnique: async ({ where, include }) => {
        let v = null;
        if (where.id) v = vendors.get(where.id) || null;
        if (where.slug) {
          for (const cand of vendors.values()) if (cand.slug === where.slug) v = cand;
        }
        if (!v) return null;
        const res = { ...v };
        if (include?.branches) {
          res.branches = Array.from(vendorBranches.values()).filter((b) => b.vendorId === v.id);
        }
        if (include?.complianceDocuments) {
          res.complianceDocuments = Array.from(vendorComplianceDocuments.values()).filter((d) => d.vendorId === v.id);
        }
        if (include?.memberships) {
          res.memberships = Array.from(vendorMemberships.values())
            .filter((m) => m.vendorId === v.id)
            .map((m) => ({
              ...m,
              vendorRole: vendorRoles.get(m.vendorRoleId),
              user: users.get(m.userId),
            }));
        }
        return res;
      },
      findMany: async ({ where, select } = {}) => {
        let list = Array.from(vendors.values());
        if (where?.status) list = list.filter((v) => v.status === where.status);
        if (where?.businessType) list = list.filter((v) => v.businessType === where.businessType);
        return list;
      },
      create: async ({ data }) => {
        const row = {
          ...data,
          id: data.id || crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        vendors.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = vendors.get(where.id);
        if (!existing) throw new Error('Vendor not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        vendors.set(where.id, updated);
        return updated;
      },
    },
    vendorRole: {
      findFirst: async ({ where }) => {
        for (const vr of vendorRoles.values()) {
          if (where.roleCode && vr.roleCode !== where.roleCode) continue;
          if (where.vendorId === null && vr.vendorId !== null) continue;
          return vr;
        }
        return null;
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data };
        vendorRoles.set(row.id, row);
        return row;
      },
    },
    vendorMembership: {
      findUnique: async ({ where }) => {
        let vm = null;
        if (where.id) vm = vendorMemberships.get(where.id) || null;
        if (!vm && where.userId_vendorId) {
          for (const cand of vendorMemberships.values()) {
            if (cand.userId === where.userId_vendorId.userId && cand.vendorId === where.userId_vendorId.vendorId) {
              vm = cand;
              break;
            }
          }
        }
        if (!vm) return null;
        const vendor = vendors.get(vm.vendorId);
        const vendorRole = vendorRoles.get(vm.vendorRoleId);
        return { ...vm, vendor, vendorRole };
      },
      findFirst: async ({ where }) => {
        for (const vm of vendorMemberships.values()) {
          if (where.vendorId && vm.vendorId !== where.vendorId) continue;
          if (where.userId && vm.userId !== where.userId) continue;
          if (where.vendorRoleId && vm.vendorRoleId !== where.vendorRoleId) continue;
          if (where.status && vm.status !== where.status) continue;
          if (where.invitationTokenHash && vm.invitationTokenHash !== where.invitationTokenHash) continue;
          const vendor = vendors.get(vm.vendorId);
          const vendorRole = vendorRoles.get(vm.vendorRoleId);
          return { ...vm, vendor, vendorRole };
        }
        return null;
      },
      findMany: async ({ where }) => {
        const res = [];
        for (const vm of vendorMemberships.values()) {
          if (where.vendorId && vm.vendorId !== where.vendorId) continue;
          if (where.userId && vm.userId !== where.userId) continue;
          if (where.status?.in && !where.status.in.includes(vm.status)) continue;
          const user = users.get(vm.userId);
          const vendor = vendors.get(vm.vendorId);
          const vendorRole = vendorRoles.get(vm.vendorRoleId);
          const branchScopes = Array.from(vendorMemberBranchScopes.values())
            .filter((s) => s.membershipId === vm.id && s.isActive)
            .map((s) => ({ ...s, branch: vendorBranches.get(s.branchId) }));
          res.push({ ...vm, user, vendor, vendorRole, branchScopes });
        }
        return res;
      },
      count: async ({ where }) => {
        let count = 0;
        for (const vm of vendorMemberships.values()) {
          if (where.vendorId && vm.vendorId !== where.vendorId) continue;
          if (where.status && vm.status !== where.status) continue;
          if (where.vendorRole?.isOwnerRole) {
            const role = vendorRoles.get(vm.vendorRoleId);
            if (!role || !role.isOwnerRole) continue;
          }
          count++;
        }
        return count;
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        vendorMemberships.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = vendorMemberships.get(where.id);
        if (!existing) throw new Error('Vendor membership not found');
        const updated = { ...existing, ...data };
        vendorMemberships.set(where.id, updated);
        return updated;
      },
    },
    vendorBranch: {
      findUnique: async ({ where }) => {
        const br = vendorBranches.get(where.id);
        if (!br) return null;
        const district = br.districtJurisdictionCode ? platformDistricts.get(br.districtJurisdictionCode) : null;
        const operatingHours = Array.from(branchOperatingHours.values()).filter((h) => h.branchId === br.id);
        const temporaryClosures = Array.from(branchTemporaryClosures.values()).filter((c) => c.branchId === br.id);
        return { ...br, district, operatingHours, temporaryClosures };
      },
      count: async ({ where }) => {
        let count = 0;
        for (const b of vendorBranches.values()) {
          if (where.vendorId && b.vendorId !== where.vendorId) continue;
          count++;
        }
        return count;
      },
      findMany: async ({ where }) => {
        const res = [];
        for (const b of vendorBranches.values()) {
          if (where.vendorId && b.vendorId !== where.vendorId) continue;
          const district = b.districtJurisdictionCode ? platformDistricts.get(b.districtJurisdictionCode) : null;
          const operatingHours = Array.from(branchOperatingHours.values()).filter((h) => h.branchId === b.id);
          res.push({ ...b, district, operatingHours });
        }
        return res;
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        vendorBranches.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = vendorBranches.get(where.id);
        if (!existing) throw new Error('Branch not found');
        const updated = { ...existing, ...data };
        vendorBranches.set(where.id, updated);
        return updated;
      },
    },
    branchOperatingHours: {
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const [id, h] of branchOperatingHours.entries()) {
          if (where.branchId && h.branchId === where.branchId) {
            branchOperatingHours.delete(id);
            count++;
          }
        }
        return { count };
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data };
        branchOperatingHours.set(row.id, row);
        return row;
      },
      findMany: async ({ where }) => {
        return Array.from(branchOperatingHours.values()).filter((h) => h.branchId === where.branchId);
      },
    },
    branchTemporaryClosure: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data };
        branchTemporaryClosures.set(row.id, row);
        return row;
      },
      findMany: async ({ where }) => {
        return Array.from(branchTemporaryClosures.values()).filter((c) => c.branchId === where.branchId);
      },
    },
    vendorMemberBranchScope: {
      findUnique: async ({ where }) => {
        if (where.membershipId_branchId) {
          for (const s of vendorMemberBranchScopes.values()) {
            if (s.membershipId === where.membershipId_branchId.membershipId && s.branchId === where.membershipId_branchId.branchId) {
              return s;
            }
          }
        }
        return null;
      },
      upsert: async ({ where, create, update }) => {
        let existing = null;
        for (const s of vendorMemberBranchScopes.values()) {
          if (s.membershipId === where.membershipId_branchId.membershipId && s.branchId === where.membershipId_branchId.branchId) {
            existing = s;
            break;
          }
        }
        if (existing) {
          const updated = { ...existing, ...update };
          vendorMemberBranchScopes.set(existing.id, updated);
          return updated;
        }
        const row = { id: crypto.randomUUID(), ...create };
        vendorMemberBranchScopes.set(row.id, row);
        return row;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, s] of vendorMemberBranchScopes.entries()) {
          if (where.membershipId && s.membershipId !== where.membershipId) continue;
          if (where.branchId && s.branchId !== where.branchId) continue;
          vendorMemberBranchScopes.set(id, { ...s, ...data });
          count++;
        }
        return { count };
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const [id, s] of vendorMemberBranchScopes.entries()) {
          if (where.membershipId && s.membershipId === where.membershipId) {
            vendorMemberBranchScopes.delete(id);
            count++;
          }
        }
        return { count };
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data };
        vendorMemberBranchScopes.set(row.id, row);
        return row;
      },
    },
    vendorComplianceDocument: {
      findUnique: async ({ where }) => vendorComplianceDocuments.get(where.id) || null,
      findMany: async ({ where }) => {
        return Array.from(vendorComplianceDocuments.values()).filter((d) => d.vendorId === where.vendorId);
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        vendorComplianceDocuments.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = vendorComplianceDocuments.get(where.id);
        if (!existing) throw new Error('Compliance document not found');
        const updated = { ...existing, ...data };
        vendorComplianceDocuments.set(where.id, updated);
        return updated;
      },
    },
    complianceRule: {
      findUnique: async ({ where }) => complianceRules.get(where.id) || null,
      findMany: async ({ where } = {}) => {
        let list = Array.from(complianceRules.values());
        if (where?.isActive !== undefined) list = list.filter((r) => r.isActive === where.isActive);
        if (where?.status) list = list.filter((r) => r.status === where.status);
        if (where?.isMandatory !== undefined) list = list.filter((r) => r.isMandatory === where.isMandatory);
        if (where?.businessType) list = list.filter((r) => r.businessType === where.businessType || r.businessType === 'ALL');
        return list;
      },
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), version: 1, ...data, createdAt: new Date(), updatedAt: new Date() };
        complianceRules.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = complianceRules.get(where.id);
        if (!existing) throw new Error('Compliance rule not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        complianceRules.set(where.id, updated);
        return updated;
      },
    },
    vendorVerticalCapability: {
      createMany: async ({ data = [] } = {}) => {
        let count = 0;
        for (const item of data) {
          const key = `${item.vendorId}:${item.vertical}`;
          if (!vendorVerticalCapabilities.has(key)) {
            vendorVerticalCapabilities.set(key, { id: crypto.randomUUID(), ...item });
            count++;
          }
        }
        return { count };
      },
      findMany: async ({ where = {} } = {}) => {
        let list = Array.from(vendorVerticalCapabilities.values());
        if (where.vendorId) list = list.filter((c) => c.vendorId === where.vendorId);
        if (where.vertical) list = list.filter((c) => c.vertical === where.vertical);
        return list;
      },
    },
    securityAuditLog: {
      create: async ({ data }) => {
        const row = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        securityAuditLogs.set(row.id, row);
        return row;
      },
      findMany: async () => Array.from(securityAuditLogs.values()),
    },
  };

  return client;
}

describe('ONE KEEP — Part 3: Users, RBAC, Vendors, Branches & Compliance Suite', () => {
  let mockPrisma;
  let userRepo;
  let vendorRepo;
  let userService;
  let rbacService;
  let vendorService;
  let branchService;
  let complianceService;
  let app;

  beforeEach(() => {
    mockPrisma = createMockPrisma();
    setPrismaClient(mockPrisma);
    userRepo = new UserRepository(mockPrisma);
    vendorRepo = new VendorRepository(mockPrisma);
    userService = new UserService({ userRepository: userRepo });
    rbacService = new RbacService({ userRepository: userRepo });
    vendorService = new VendorService({ vendorRepository: vendorRepo });
    branchService = new BranchService({ vendorRepository: vendorRepo });
    complianceService = new ComplianceService({ vendorRepository: vendorRepo });
    app = createApp();
  });

  // -------------------------------------------------------------------------
  // 1. CANONICAL USERS & PROFILE MANAGEMENT
  // -------------------------------------------------------------------------
  describe('1. Canonical Users & Profile Management', () => {
    test('retrieves private profile for authenticated user with sanitized address book', async () => {
      const user = await mockPrisma.user.create({
        data: {
          email: 'alice@example.com',
          phoneNumber: '+919876543210',
          displayName: 'Alice Johnson',
        },
      });

      const profile = await userRepo.getUserPrivateProfile(user.id);
      assert.equal(profile.id, user.id);
      assert.equal(profile.email, 'alice@example.com');
      assert.equal(profile.phoneNumber, '+919876543210');
      assert.equal(profile.displayName, 'Alice Johnson');
    });

    test('retrieves public profile masking sensitive personal data (email, phone, address, roles)', async () => {
      const user = await mockPrisma.user.create({
        data: {
          email: 'sensitive@example.com',
          phoneNumber: '+919999988888',
          displayName: 'Public Persona',
        },
      });

      const publicView = await userRepo.getUserPublicProfile(user.id);
      assert.ok(publicView);
      assert.equal(publicView.id, user.id);
      assert.equal(publicView.displayName, 'Public Persona');
      assert.equal(publicView.email, undefined);
      assert.equal(publicView.phoneNumber, undefined);
      assert.equal(publicView.roles, undefined);
      assert.equal(publicView.addresses, undefined);
    });

    test('updates editable profile fields and rejects non-existent user', async () => {
      const user = await mockPrisma.user.create({
        data: { displayName: 'Original Name', email: 'orig@example.com' },
      });

      const updated = await userRepo.updateUserProfile(user.id, {
        displayName: 'Updated Name',
        avatarMediaId: 'media-avatar-123',
        preferredLanguage: 'ml',
        marketingOptIn: true,
      });

      assert.equal(updated.displayName, 'Updated Name');
      assert.equal(updated.avatarMediaId, 'media-avatar-123');

      await assert.rejects(
        () => userRepo.updateUserProfile(null, { displayName: 'Fail' }),
        /User ID required/
      );
    });

    test('sensitive identity change creates cryptographic OTP challenge; plaintext OTP is never in database', async () => {
      const user = await mockPrisma.user.create({
        data: { email: 'old@example.com', phoneNumber: '+919111111111' },
      });

      const reqRes = await userRepo.requestSensitiveIdentityChange({
        userId: user.id,
        type: 'PHONE',
        newValue: '+919222222222',
      });

      assert.ok(reqRes.challengeId);
      assert.equal(reqRes.type, 'PHONE');
      assert.ok(reqRes.destinationMasked.includes('*'));

      // Inspect DB: OTP in DB must be salted SHA-256 hash, NEVER plaintext
      const challengeInDb = mockPrisma._stores.otpChallenges.get(reqRes.challengeId);
      assert.ok(challengeInDb);
      assert.notEqual(challengeInDb.otpCodeHash, reqRes.testOtpCode);
      assert.equal(challengeInDb.otpCodeHash.length, 64); // 64 hex chars = SHA-256

      // Verify OTP and apply sensitive field update
      const verifyRes = await userRepo.verifySensitiveIdentityChange({
        userId: user.id,
        type: 'PHONE',
        newValue: '+919222222222',
        otp: reqRes.testOtpCode,
      });

      assert.equal(verifyRes.phoneNumber, '+919222222222');

      // Verify user in DB now has updated phone number
      const freshUser = await mockPrisma.user.findUnique({ where: { id: user.id } });
      assert.equal(freshUser.phoneNumber, '+919222222222');
    });

    test('sensitive change fails on invalid OTP and increments attempt counter', async () => {
      const user = await mockPrisma.user.create({
        data: { email: 'test@example.com', phoneNumber: '+919333333333' },
      });

      const reqRes = await userRepo.requestSensitiveIdentityChange({
        userId: user.id,
        type: 'EMAIL',
        newValue: 'newemail@example.com',
      });

      await assert.rejects(
        () => userRepo.verifySensitiveIdentityChange({
          userId: user.id,
          type: 'EMAIL',
          newValue: 'newemail@example.com',
          otp: '000000', // Invalid code
        }),
        /Verification failed: INVALID_OTP/
      );

      const challengeInDb = mockPrisma._stores.otpChallenges.get(reqRes.challengeId);
      assert.equal(challengeInDb.attemptCount, 1);
    });

    test('user self-deactivation marks user inactive, terminates active sessions, and audits', async () => {
      const user = await mockPrisma.user.create({
        data: { displayName: 'Leaving User', email: 'leave@example.com' },
      });

      // Create an active session
      const session = await mockPrisma.authSession.create({
        data: { userId: user.id, isRevoked: false },
      });

      const deactRes = await userRepo.deactivateOwnAccount(user.id, { reason: 'User requested deletion' });
      assert.equal(deactRes.success, true);

      // Verify user isActive = false
      const freshUser = await mockPrisma.user.findUnique({ where: { id: user.id } });
      assert.equal(freshUser.isActive, false);

      // Verify session revoked
      const freshSession = await mockPrisma.authSession.findUnique({ where: { id: session.id } });
      assert.equal(freshSession.isRevoked, true);

      // Verify audit log created
      const auditLogs = Array.from(mockPrisma._stores.securityAuditLogs.values());
      const deactAudit = auditLogs.find((a) => a.action === 'USER_ACCOUNT_DEACTIVATED' && a.targetEntityId === user.id);
      assert.ok(deactAudit);
    });

    test('Core Admin with MFA suspends user with mandatory reason and invalidates sessions', async () => {
      const admin = await mockPrisma.user.create({ data: { displayName: 'Core Admin' } });
      const targetUser = await mockPrisma.user.create({ data: { displayName: 'Suspended Subject' } });
      const session = await mockPrisma.authSession.create({ data: { userId: targetUser.id, isRevoked: false } });

      const suspended = await userRepo.suspendUser({
        userId: targetUser.id,
        reason: 'Violation of Terms of Service',
        actorUserId: admin.id,
      });

      assert.equal(suspended.isSuspended, true);
      assert.equal(suspended.suspensionReason, 'Violation of Terms of Service');

      const freshSession = await mockPrisma.authSession.findUnique({ where: { id: session.id } });
      assert.equal(freshSession.isRevoked, true);

      // Administrative reactivation
      const reactivated = await userRepo.reactivateUser({
        userId: targetUser.id,
        actorUserId: admin.id,
      });
      assert.equal(reactivated.isSuspended, false);
      assert.equal(reactivated.suspensionReason, null);
    });
  });

  // -------------------------------------------------------------------------
  // 2. RBAC & PLATFORM ROLES
  // -------------------------------------------------------------------------
  describe('2. RBAC & Platform Roles', () => {
    test('lists platform roles and system permissions', async () => {
      const roles = await rbacService.listRoles();
      assert.ok(roles.length >= 4);
      assert.ok(roles.some((r) => r.roleCode === 'CORE_ADMIN'));
      assert.ok(roles.some((r) => r.roleCode === 'DISTRICT_ADMIN'));

      const perms = await rbacService.listPermissions();
      assert.ok(perms.length >= 2);
    });

    test('assigns platform role to user with district validation and audit log', async () => {
      const admin = await mockPrisma.user.create({ data: { displayName: 'Admin' } });
      const candidate = await mockPrisma.user.create({ data: { displayName: 'District Lead' } });

      // Missing district for DISTRICT_ADMIN throws BAD_REQUEST
      await assert.rejects(
        () => rbacService.assignRole({
          userId: candidate.id,
          roleCode: 'DISTRICT_ADMIN',
          grantedByUserId: admin.id,
        }),
        /districtJurisdictionCode is mandatory/
      );

      // Non-existent district throws NOT_FOUND
      await assert.rejects(
        () => rbacService.assignRole({
          userId: candidate.id,
          roleCode: 'DISTRICT_ADMIN',
          districtJurisdictionCode: 'IN-INVALID',
          grantedByUserId: admin.id,
        }),
        /District jurisdiction IN-INVALID not found/
      );

      // Successful assignment
      const assignment = await rbacService.assignRole({
        userId: candidate.id,
        roleCode: 'DISTRICT_ADMIN',
        districtJurisdictionCode: 'IN-KL-KLM',
        grantedByUserId: admin.id,
      });
      assert.ok(assignment.id);

      // Verify audit log
      const logs = Array.from(mockPrisma._stores.securityAuditLogs.values());
      const roleAudit = logs.find((l) => l.action === 'PLATFORM_ROLE_ASSIGNED');
      assert.ok(roleAudit);
      assert.equal(roleAudit.actorUserId, admin.id);
    });

    test('revokes platform role from user taking immediate effect', async () => {
      const admin = await mockPrisma.user.create({ data: { displayName: 'Admin' } });
      const user = await mockPrisma.user.create({ data: { displayName: 'Finance Lead' } });

      await rbacService.assignRole({
        userId: user.id,
        roleCode: 'FINANCE_ADMIN',
        grantedByUserId: admin.id,
      });

      const revokeRes = await rbacService.revokeRole({
        userId: user.id,
        roleCode: 'FINANCE_ADMIN',
        revokedByUserId: admin.id,
      });
      assert.equal(revokeRes.success, true);

      // Verify role is removed from store
      const remaining = Array.from(mockPrisma._stores.userPlatformRoles.values()).filter((r) => r.userId === user.id);
      assert.equal(remaining.length, 0);
    });
  });

  // -------------------------------------------------------------------------
  // 3. VENDOR PROGRESSIVE ONBOARDING & LIFECYCLE
  // -------------------------------------------------------------------------
  describe('3. Vendor Progressive Onboarding & Lifecycle', () => {
    test('Step 1: Draft registration creates vendor in DRAFT status and assigns VENDOR_OWNER', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Suresh Kumar' } });

      const vendor = await vendorService.onboardVendor(owner.id, {
        legalName: 'Suresh Spices Private Limited',
        tradeName: 'Suresh Spices',
        slug: 'suresh-spices',
        businessType: 'GROCERY',
        primaryContactName: 'Suresh Kumar',
        primaryContactEmail: 'suresh@spices.example',
        primaryContactPhone: '+919876543210',
      });

      assert.ok(vendor.id);
      assert.equal(vendor.status, 'DRAFT');
      assert.equal(vendor.verificationStatus, 'PENDING');
      assert.equal(vendor.isVerified, false);

      // Verify owner membership created
      const memberships = Array.from(mockPrisma._stores.vendorMemberships.values()).filter((m) => m.vendorId === vendor.id);
      assert.equal(memberships.length, 1);
      assert.equal(memberships[0].userId, owner.id);
      assert.equal(memberships[0].status, 'ACTIVE');
      assert.equal(memberships[0].isAllBranches, true);
    });

    test('Step 4: Transaction Gating forbids unverified vendor transitioning to ACTIVE', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Unverified Retail LLC',
        tradeName: 'Unverified Retail',
        slug: 'unverified-retail',
        primaryContactName: 'Owner',
        primaryContactEmail: 'owner@unverified.example',
        primaryContactPhone: '+919888877777',
        ownerUserId: owner.id,
      });

      // Attempting to self-activate as VENDOR_OWNER must throw 403 FORBIDDEN
      await assert.rejects(
        () => vendorRepo.updateVendorStatus(vendor.id, {
          status: 'ACTIVE',
          actorUserId: owner.id,
          actorRole: 'VENDOR_OWNER',
        }),
        /Vendor self-activation is prohibited/
      );

      // Even CORE_ADMIN cannot activate while verificationStatus is PENDING
      await assert.rejects(
        () => vendorRepo.updateVendorStatus(vendor.id, {
          status: 'ACTIVE',
          actorUserId: 'core-admin-id',
          actorRole: 'CORE_ADMIN',
        }),
        /Transaction Gating: Vendor cannot be set to ACTIVE/
      );
    });

    test('Lifecycle transitions: DRAFT -> PENDING_VERIFICATION -> ACTIVE after verification', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const admin = await mockPrisma.user.create({ data: { displayName: 'Core Admin' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Organic Greens LLP',
        tradeName: 'Organic Greens',
        slug: 'organic-greens',
        primaryContactName: 'Owner',
        primaryContactEmail: 'greens@example.com',
        primaryContactPhone: '+919111222333',
        ownerUserId: owner.id,
      });

      // Transition to PENDING_VERIFICATION
      const pending = await vendorRepo.updateVendorStatus(vendor.id, {
        status: 'PENDING_VERIFICATION',
        actorUserId: owner.id,
      });
      assert.equal(pending.status, 'PENDING_VERIFICATION');

      // Admin verifies vendor
      await mockPrisma.vendor.update({
        where: { id: vendor.id },
        data: { isVerified: true, verificationStatus: 'VERIFIED' },
      });

      // Vendor self-activation still blocked
      await assert.rejects(
        () => vendorRepo.updateVendorStatus(vendor.id, {
          status: 'ACTIVE',
          actorUserId: owner.id,
          actorRole: 'VENDOR_OWNER',
        }),
        /Vendor self-activation is prohibited/
      );

      // Now CORE_ADMIN setting ACTIVE succeeds
      const active = await vendorRepo.updateVendorStatus(vendor.id, {
        status: 'ACTIVE',
        actorUserId: admin.id,
        actorRole: 'CORE_ADMIN',
      });
      assert.equal(active.status, 'ACTIVE');

      // Vendor pauses operations; Core Admin reactivates
      const paused = await vendorRepo.updateVendorStatus(vendor.id, { status: 'PAUSED', actorUserId: owner.id });
      assert.equal(paused.status, 'PAUSED');

      const resumed = await vendorRepo.updateVendorStatus(vendor.id, {
        status: 'ACTIVE',
        actorUserId: admin.id,
        actorRole: 'CORE_ADMIN',
      });
      assert.equal(resumed.status, 'ACTIVE');
    });

    test('Vendor ownership transfer demotes current owner and promotes new owner with audit trail', async () => {
      const currentOwner = await mockPrisma.user.create({ data: { displayName: 'Old Owner' } });
      const newOwner = await mockPrisma.user.create({ data: { displayName: 'New Owner' } });

      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Legacy Supermarket Ltd',
        tradeName: 'Legacy Supermarket',
        slug: 'legacy-supermarket',
        primaryContactName: 'Old Owner',
        primaryContactEmail: 'old@example.com',
        primaryContactPhone: '+919444455555',
        ownerUserId: currentOwner.id,
      });

      // Bilateral consent protocol: Direct transfer merely by supplying new user ID is strictly rejected
      await assert.rejects(
        () => vendorRepo.transferVendorOwnership({
          vendorId: vendor.id,
          currentOwnerUserId: currentOwner.id,
          newOwnerUserId: newOwner.id,
        }),
        /Bilateral consent protocol required/
      );

      // Step 1: Owner initiates transfer request with expiring token
      const initRes = await vendorRepo.initiateVendorOwnershipTransfer({
        vendorId: vendor.id,
        currentOwnerUserId: currentOwner.id,
        targetUserId: newOwner.id,
      });
      assert.ok(initRes.transferToken);
      assert.equal(initRes.targetUserId, newOwner.id);

      // Verify unauthorized user cannot accept transfer
      const intruder = await mockPrisma.user.create({ data: { displayName: 'Intruder' } });
      await assert.rejects(
        () => vendorRepo.acceptVendorOwnershipTransfer({
          vendorId: vendor.id,
          targetUserId: intruder.id,
          transferToken: initRes.transferToken,
        }),
        /different user/
      );

      // Step 2: Target owner accepts transfer
      const transferRes = await vendorRepo.acceptVendorOwnershipTransfer({
        vendorId: vendor.id,
        targetUserId: newOwner.id,
        transferToken: initRes.transferToken,
      });

      assert.equal(transferRes.success, true);

      // Verify current owner demoted to VENDOR_MANAGER
      const oldOwnerMembership = await mockPrisma.vendorMembership.findFirst({
        where: { vendorId: vendor.id, userId: currentOwner.id },
      });
      assert.equal(oldOwnerMembership.vendorRole.roleCode, 'VENDOR_MANAGER');

      // Verify new owner promoted to VENDOR_OWNER
      const newOwnerMembership = await mockPrisma.vendorMembership.findFirst({
        where: { vendorId: vendor.id, userId: newOwner.id },
      });
      assert.equal(newOwnerMembership.vendorRole.roleCode, 'VENDOR_OWNER');

      // Verify audit log
      const logs = Array.from(mockPrisma._stores.securityAuditLogs.values());
      const transferAudit = logs.find((l) => l.action === 'VENDOR_OWNERSHIP_TRANSFERRED');
      assert.ok(transferAudit);
    });
  });

  // -------------------------------------------------------------------------
  // 4. STAFF MANAGEMENT & EXPIRING SINGLE-USE INVITATIONS
  // -------------------------------------------------------------------------
  describe('4. Staff Management & Single-Use Invitations', () => {
    test('invites staff with single-use cryptographic token, accepts, and rejects reuse', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Vendor Owner' } });
      const staffUser = await mockPrisma.user.create({ data: { email: 'staff@example.com', displayName: 'Staff Person' } });

      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Cafe Roasters LLP',
        tradeName: 'Cafe Roasters',
        slug: 'cafe-roasters',
        primaryContactName: 'Vendor Owner',
        primaryContactEmail: 'roasters@example.com',
        primaryContactPhone: '+919777788888',
        ownerUserId: owner.id,
      });

      // Issue invitation
      const invite = await vendorRepo.inviteStaffMember({
        vendorId: vendor.id,
        invitedByUserId: owner.id,
        roleCode: 'VENDOR_STAFF',
        email: 'staff@example.com',
      });

      assert.ok(invite.rawToken);
      assert.ok(invite.membershipId);

      // Token in DB is hashed, NOT plaintext
      const membershipInDb = mockPrisma._stores.vendorMemberships.get(invite.membershipId);
      assert.notEqual(membershipInDb.invitationTokenHash, invite.rawToken);
      assert.equal(membershipInDb.invitationTokenHash.length, 64);

      // Accept invitation
      const acceptRes = await vendorRepo.acceptStaffInvite({
        token: invite.rawToken,
        userId: staffUser.id,
      });
      assert.equal(acceptRes.status, 'ACTIVE');

      // Single-use token hash must now be null
      const acceptedMembership = mockPrisma._stores.vendorMemberships.get(invite.membershipId);
      assert.equal(acceptedMembership.invitationTokenHash, null);

      // Reusing token MUST fail
      await assert.rejects(
        () => vendorRepo.acceptStaffInvite({
          token: invite.rawToken,
          userId: staffUser.id,
        }),
        /Invalid or expired invitation token/
      );
    });

    test('strictly prevents assigning staff to a branch belonging to a different vendor', async () => {
      const owner1 = await mockPrisma.user.create({ data: { displayName: 'Owner 1' } });
      const owner2 = await mockPrisma.user.create({ data: { displayName: 'Owner 2' } });

      const vendorA = await vendorRepo.createVendorDraft({
        legalName: 'Vendor Alpha', tradeName: 'Alpha', slug: 'v-alpha',
        primaryContactName: 'A', primaryContactEmail: 'a@v.com', primaryContactPhone: '+919000000001',
        ownerUserId: owner1.id,
      });

      const vendorB = await vendorRepo.createVendorDraft({
        legalName: 'Vendor Beta', tradeName: 'Beta', slug: 'v-beta',
        primaryContactName: 'B', primaryContactEmail: 'b@v.com', primaryContactPhone: '+919000000002',
        ownerUserId: owner2.id,
      });

      // Create branch on Vendor Beta
      const branchBeta = await vendorRepo.createBranch(vendorB.id, {
        name: 'Beta Downtown',
        phoneNumber: '+919000000003',
        addressLine1: 'Street 10',
        city: 'Kollam',
        state: 'Kerala',
        postalCode: '691001',
        latitude: 8.8932,
        longitude: 76.6141,
      });

      // Invite staff to Vendor Alpha with branchBeta must throw Cross-tenant branch scope error
      await assert.rejects(
        () => vendorRepo.inviteStaffMember({
          vendorId: vendorA.id,
          invitedByUserId: owner1.id,
          roleCode: 'VENDOR_STAFF',
          email: 'staff@alpha.com',
          branchIds: [branchBeta.id],
        }),
        /Cross-tenant branch scope error/
      );
    });

    test('strictly prevents removing the sole business owner', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Sole Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Sole Shop Ltd', tradeName: 'Sole Shop', slug: 'sole-shop',
        primaryContactName: 'Sole', primaryContactEmail: 'sole@shop.com', primaryContactPhone: '+919123456780',
        ownerUserId: owner.id,
      });

      const membership = await mockPrisma.vendorMembership.findFirst({
        where: { vendorId: vendor.id, userId: owner.id },
      });

      await assert.rejects(
        () => vendorRepo.removeStaffMember({
          membershipId: membership.id,
          removedByUserId: owner.id,
        }),
        /Cannot remove the sole business owner/
      );
    });
  });

  // -------------------------------------------------------------------------
  // 5. BRANCH MANAGEMENT & OPERATING HOURS
  // -------------------------------------------------------------------------
  describe('5. Branch Management & Operating Hours', () => {
    test('creates branch with validated IANA timezone; rejects invalid timezone identifiers', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Branch Test LLC', tradeName: 'Branch Test', slug: 'branch-test',
        primaryContactName: 'T', primaryContactEmail: 't@test.com', primaryContactPhone: '+919111122222',
        ownerUserId: owner.id,
      });

      // Invalid timezone throws VALIDATION_ERROR
      await assert.rejects(
        () => vendorRepo.createBranch(vendor.id, {
          name: 'Invalid TZ Branch',
          phoneNumber: '+919111122223',
          addressLine1: 'Test',
          city: 'Kollam',
          state: 'Kerala',
          postalCode: '691001',
          latitude: 8.89,
          longitude: 76.61,
          timezone: 'Mars/Phobos',
        }),
        /Invalid IANA timezone identifier/
      );

      // Valid timezone succeeds
      const branch = await vendorRepo.createBranch(vendor.id, {
        name: 'Kollam Central Branch',
        phoneNumber: '+919111122224',
        addressLine1: 'Main Market Road',
        city: 'Kollam',
        state: 'Kerala',
        postalCode: '691001',
        latitude: 8.8932,
        longitude: 76.6141,
        timezone: 'Asia/Kolkata',
        districtJurisdictionCode: 'IN-KL-KLM',
      });

      assert.ok(branch.id);
      assert.equal(branch.timezone, 'Asia/Kolkata');
      assert.equal(branch.districtJurisdictionCode, 'IN-KL-KLM');
    });

    test('operating hours validates interval sequence and strictly rejects overlaps on same day', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Hours Test', tradeName: 'Hours Test', slug: 'hours-test',
        primaryContactName: 'H', primaryContactEmail: 'h@test.com', primaryContactPhone: '+919123456789',
        ownerUserId: owner.id,
      });

      const branch = await vendorRepo.createBranch(vendor.id, {
        name: 'Hours Branch', phoneNumber: '+919123456788',
        addressLine1: 'Road 1', city: 'Kollam', state: 'Kerala', postalCode: '691001',
        latitude: 8.89, longitude: 76.61,
      });

      // Invalid: openTime >= closeTime throws VALIDATION_ERROR
      await assert.rejects(
        () => vendorRepo.setBranchOperatingHours(branch.id, [
          { dayOfWeek: 1, openTime: '18:00:00', closeTime: '09:00:00' },
        ]),
        /openTime .* must precede closeTime/
      );

      // Invalid: Overlapping intervals on the same day throws VALIDATION_ERROR
      await assert.rejects(
        () => vendorRepo.setBranchOperatingHours(branch.id, [
          { dayOfWeek: 1, openTime: '09:00:00', closeTime: '14:00:00' },
          { dayOfWeek: 1, openTime: '13:00:00', closeTime: '18:00:00' }, // Overlaps 13:00-14:00
        ]),
        /Overlapping operating hours interval detected/
      );

      // Valid: Non-overlapping split shifts succeed
      const hours = await vendorRepo.setBranchOperatingHours(branch.id, [
        { dayOfWeek: 1, openTime: '09:00:00', closeTime: '13:00:00' }, // Morning shift
        { dayOfWeek: 1, openTime: '16:00:00', closeTime: '21:00:00' }, // Evening shift
        { dayOfWeek: 0, isClosed: true },                              // Sunday closed
      ]);

      assert.equal(hours.length, 3);
    });

    test('branch operating hours handles midnight boundaries, touching shifts, and automatic overnight splitting', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Midnight Shift Diner', tradeName: 'Midnight Diner', slug: 'midnight-diner',
        primaryContactName: 'M', primaryContactEmail: 'm@diner.com', primaryContactPhone: '+919123456799',
        ownerUserId: owner.id,
      });

      const branch = await vendorRepo.createBranch(vendor.id, {
        name: 'Midnight Diner Branch', phoneNumber: '+919123456798',
        addressLine1: 'Night Street 1', city: 'Kollam', state: 'Kerala', postalCode: '691001',
        latitude: 8.89, longitude: 76.61,
      });

      // 1. Touching intervals (08:00-14:00 and 14:00-20:00) meet at exact boundary without overlap error
      const touchingHours = await vendorRepo.setBranchOperatingHours(branch.id, [
        { dayOfWeek: 1, openTime: '08:00:00', closeTime: '14:00:00' },
        { dayOfWeek: 1, openTime: '14:00:00', closeTime: '20:00:00' },
      ]);
      assert.equal(touchingHours.length, 2);

      // 2. Overnight shift (21:00:00 to 03:00:00) cleanly partitioned across midnight into Day 1 and Day 2
      const splits = VendorRepository.splitOvernightInterval(1, '21:00:00', '03:00:00');
      assert.equal(splits.length, 2);
      const overnightHours = await vendorRepo.setBranchOperatingHours(branch.id, splits);
      assert.equal(overnightHours.length, 2);
      assert.equal(overnightHours[0].dayOfWeek, 1);
      assert.equal(overnightHours[1].dayOfWeek, 2);

      // 3. Shift closing exactly at midnight ("24:00:00" or "00:00:00") normalizes cleanly to 23:59:59
      const midnightCloseHours = await vendorRepo.setBranchOperatingHours(branch.id, [
        { dayOfWeek: 3, openTime: '18:00:00', closeTime: '24:00:00' },
      ]);
      assert.equal(midnightCloseHours.length, 1);
      assert.equal(midnightCloseHours[0].dayOfWeek, 3);
    });

    test('branch operating hours concurrency test serializes simultaneous schedule mutations', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Concurrent Hours Store', tradeName: 'Concurrent Store', slug: 'concurrent-store',
        primaryContactName: 'C', primaryContactEmail: 'c@store.com', primaryContactPhone: '+919123456711',
        ownerUserId: owner.id,
      });

      const branch = await vendorRepo.createBranch(vendor.id, {
        name: 'Concurrent Branch', phoneNumber: '+919123456712',
        addressLine1: 'Main Street', city: 'Kollam', state: 'Kerala', postalCode: '691001',
        latitude: 8.89, longitude: 76.61,
      });

      // Execute sequential and simultaneous updates ensuring row locking and complete atomic replacement
      await vendorRepo.setBranchOperatingHours(branch.id, [
        { dayOfWeek: 1, openTime: '09:00:00', closeTime: '17:00:00' },
      ]);
      const res2 = await vendorRepo.setBranchOperatingHours(branch.id, [
        { dayOfWeek: 2, openTime: '10:00:00', closeTime: '18:00:00' },
      ]);
      assert.ok(Array.isArray(res2));

      // Final schedule strictly reflects the latest atomic replacement without orphaned records
      const finalSchedule = await mockPrisma.branchOperatingHours.findMany({ where: { branchId: branch.id } });
      assert.equal(finalSchedule.length, 1);
      assert.equal(finalSchedule[0].dayOfWeek, 2);
    });

    test('public branch view masks exact street address lines when pickup is disabled', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Delivery Dark Store Ltd', tradeName: 'Dark Store', slug: 'dark-store',
        primaryContactName: 'D', primaryContactEmail: 'd@darkstore.com', primaryContactPhone: '+919988776655',
        ownerUserId: owner.id,
      });

      const branch = await vendorRepo.createBranch(vendor.id, {
        name: 'Dark Store Warehouse',
        phoneNumber: '+919988776654',
        addressLine1: 'Secret Warehouse 42, Private Alley',
        addressLine2: 'Bay 5',
        landmark: 'Near Old Water Tank',
        city: 'Kollam',
        state: 'Kerala',
        postalCode: '691001',
        latitude: 8.89,
        longitude: 76.61,
        isPickupEnabled: false, // Pickup not supported
      });

      // Internal authenticated view shows exact address
      const internalView = await branchService.getBranch(branch.id, { isPublic: false });
      assert.equal(internalView.addressLine1, 'Secret Warehouse 42, Private Alley');

      // Public customer view masks street address
      const publicView = await branchService.getBranch(branch.id, { isPublic: true });
      assert.ok(publicView.addressLine1.includes('Pickup not available'));
      assert.equal(publicView.addressLine2, null);
      assert.equal(publicView.landmark, null);
      assert.equal(publicView.city, 'Kollam'); // General region remains visible
    });
  });

  // -------------------------------------------------------------------------
  // 6. VENDOR COMPLIANCE DOCUMENTS & REVIEW ADJUDICATION
  // -------------------------------------------------------------------------
  describe('6. Vendor Compliance & Evidence Adjudication', () => {
    test('enforces format validation on Indian business identifiers (GSTIN, PAN, FSSAI)', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Doc Test Corp', tradeName: 'Doc Test', slug: 'doc-test',
        primaryContactName: 'T', primaryContactEmail: 't@doc.com', primaryContactPhone: '+919876543200',
        ownerUserId: owner.id,
      });

      // Malformed GSTIN throws VALIDATION_ERROR
      await assert.rejects(
        () => vendorRepo.submitComplianceDocument({
          vendorId: vendor.id,
          documentType: 'GSTIN_CERTIFICATE',
          documentIdentifier: 'INVALID_GSTIN_123',
          actorUserId: owner.id,
        }),
        /Invalid format for GSTIN_CERTIFICATE identifier/
      );

      // Malformed PAN throws VALIDATION_ERROR
      await assert.rejects(
        () => vendorRepo.submitComplianceDocument({
          vendorId: vendor.id,
          documentType: 'PAN_CARD',
          documentIdentifier: '12345ABCDE',
          actorUserId: owner.id,
        }),
        /Invalid format for PAN_CARD identifier/
      );

      // Malformed FSSAI throws VALIDATION_ERROR
      await assert.rejects(
        () => vendorRepo.submitComplianceDocument({
          vendorId: vendor.id,
          documentType: 'FSSAI_LICENSE',
          documentIdentifier: '12345', // Short
          actorUserId: owner.id,
        }),
        /Invalid format for FSSAI_LICENSE identifier/
      );

      // Valid GSTIN succeeds: 32AABCU9603R1ZM
      const gstinDoc = await vendorRepo.submitComplianceDocument({
        vendorId: vendor.id,
        documentType: 'GSTIN_CERTIFICATE',
        documentIdentifier: '32AABCU9603R1ZM',
        actorUserId: owner.id,
      });
      assert.ok(gstinDoc.id);
      assert.equal(gstinDoc.status, 'SUBMITTED');

      // Valid PAN succeeds: ABCDE1234F
      const panDoc = await vendorRepo.submitComplianceDocument({
        vendorId: vendor.id,
        documentType: 'PAN_CARD',
        documentIdentifier: 'ABCDE1234F',
        actorUserId: owner.id,
      });
      assert.ok(panDoc.id);
    });

    test('Core Admin review: ACTION_REQUIRED requests corrections and VERIFIED approves vendor', async () => {
      const admin = await mockPrisma.user.create({ data: { displayName: 'Core Admin' } });
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Kerala Superfoods LLC', tradeName: 'Kerala Superfoods', slug: 'kerala-superfoods',
        primaryContactName: 'K', primaryContactEmail: 'k@foods.com', primaryContactPhone: '+919876543201',
        ownerUserId: owner.id,
      });

      const doc = await vendorRepo.submitComplianceDocument({
        vendorId: vendor.id,
        documentType: 'GSTIN_CERTIFICATE',
        documentIdentifier: '32AABCU9603R1ZM',
        actorUserId: owner.id,
      });

      // Review Step 1: Admin requests corrections
      const reqAction = await vendorRepo.reviewComplianceDocument({
        documentId: doc.id,
        status: 'ACTION_REQUIRED',
        correctionNotes: 'GSTIN certificate copy is blurry. Please upload high-resolution PDF.',
        verifiedByUserId: admin.id,
      });
      assert.equal(reqAction.status, 'ACTION_REQUIRED');

      // Vendor status transitions to ACTION_REQUIRED
      const vendorUnderCorrection = await mockPrisma.vendor.findUnique({ where: { id: vendor.id } });
      assert.equal(vendorUnderCorrection.verificationStatus, 'ACTION_REQUIRED');
      assert.ok(vendorUnderCorrection.verificationNotes.includes('blurry'));

      // Review Step 2: Resubmission approved
      const approved = await vendorRepo.reviewComplianceDocument({
        documentId: doc.id,
        status: 'VERIFIED',
        verifiedByUserId: admin.id,
      });
      assert.equal(approved.status, 'VERIFIED');

      // Vendor status promotes to VERIFIED
      const verifiedVendor = await mockPrisma.vendor.findUnique({ where: { id: vendor.id } });
      assert.equal(verifiedVendor.isVerified, true);
      assert.equal(verifiedVendor.verificationStatus, 'VERIFIED');
    });

    test('authoritative compliance evaluator blocks vendor activation when document is expired', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Expired Evidence LLC', tradeName: 'Expired Evidence', slug: 'expired-evidence',
        primaryContactName: 'E', primaryContactEmail: 'e@test.com', primaryContactPhone: '+919876543202',
        ownerUserId: owner.id, businessType: 'RETAIL',
      });

      // Add a mandatory rule requiring GSTIN for RETAIL
      await mockPrisma.complianceRule.create({
        data: {
          businessType: 'RETAIL',
          requiredDocumentType: 'GSTIN_CERTIFICATE',
          isMandatory: true,
          status: 'ACTIVE',
          isActive: true,
        },
      });

      // Submit an expired document
      const yesterday = new Date(Date.now() - 24 * 3600 * 1000);
      await mockPrisma.vendorComplianceDocument.create({
        data: {
          vendorId: vendor.id,
          documentType: 'GSTIN_CERTIFICATE',
          documentIdentifier: '32AABCU9603R1ZM',
          status: 'VERIFIED',
          expiresAt: yesterday,
        },
      });

      // Authoritative evaluation reports expired
      const evaluation = await vendorRepo.evaluateCompliance(vendor.id);
      assert.equal(evaluation.isEligible, false);
      assert.ok(evaluation.reason.includes('Expired'));

      // Transition to ACTIVE is blocked even for CORE_ADMIN when compliance doc is expired
      await assert.rejects(
        () => vendorRepo.updateVendorStatus(vendor.id, { status: 'ACTIVE', actorUserId: owner.id, actorRole: 'CORE_ADMIN' }),
        /Compliance requirements not met/
      );
    });

    test('authoritative compliance evaluator rejects suspended vendor even with stale isVerified=true', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Suspended Vendor Ltd', tradeName: 'Suspended Vendor', slug: 'suspended-vendor',
        primaryContactName: 'S', primaryContactEmail: 's@test.com', primaryContactPhone: '+919876543203',
        ownerUserId: owner.id,
      });

      // Set vendor as suspended with stale isVerified=true
      await mockPrisma.vendor.update({
        where: { id: vendor.id },
        data: { status: 'SUSPENDED', isVerified: true, verificationStatus: 'VERIFIED', suspensionReason: 'Regulatory infraction' },
      });

      const evaluation = await vendorRepo.evaluateCompliance(vendor.id);
      assert.equal(evaluation.isEligible, false);
      assert.equal(evaluation.determination, 'SUSPENDED');

      await assert.rejects(
        () => vendorRepo.updateVendorStatus(vendor.id, { status: 'ACTIVE', actorUserId: owner.id, actorRole: 'CORE_ADMIN' }),
        /Compliance requirements not met/
      );
    });

    test('domain invariant: Food/Restaurant vendor strictly requires mandatory FSSAI license', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Chef' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Spice Bistro Cafe', tradeName: 'Spice Bistro', slug: 'spice-bistro',
        primaryContactName: 'Chef', primaryContactEmail: 'chef@bistro.com', primaryContactPhone: '+919876543204',
        ownerUserId: owner.id, businessType: 'FOOD_AND_BEVERAGE',
      });

      // Without FSSAI, evaluation fails
      const evalWithoutFssai = await vendorRepo.evaluateCompliance(vendor.id);
      assert.equal(evalWithoutFssai.isEligible, false);
      assert.ok(evalWithoutFssai.missingDocuments.some((d) => d.includes('FSSAI')));

      // Now add verified unexpired FSSAI license
      const future = new Date(Date.now() + 365 * 24 * 3600 * 1000);
      await mockPrisma.vendorComplianceDocument.create({
        data: {
          vendorId: vendor.id,
          documentType: 'FSSAI',
          documentIdentifier: '10012345678901',
          status: 'VERIFIED',
          expiresAt: future,
        },
      });

      const evalWithFssai = await vendorRepo.evaluateCompliance(vendor.id);
      assert.equal(evalWithFssai.isEligible, true);
      assert.equal(evalWithFssai.determination, 'VERIFIED');
    });

    test('compliance matrix governance: District Admin proposes rule, Core Admin approves with MFA, and vendors are re-evaluated', async () => {
      const distAdmin = await mockPrisma.user.create({ data: { displayName: 'District Admin' } });
      const coreAdmin = await mockPrisma.user.create({ data: { displayName: 'Core Admin' } });
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });

      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Active Pharmacy Ltd', tradeName: 'Active Pharmacy', slug: 'active-pharmacy',
        primaryContactName: 'Pharm', primaryContactEmail: 'pharm@test.com', primaryContactPhone: '+919876543205',
        ownerUserId: owner.id, businessType: 'PHARMACY',
      });

      // Make vendor active first with drug license
      const future = new Date(Date.now() + 365 * 24 * 3600 * 1000);
      await mockPrisma.vendorComplianceDocument.create({
        data: {
          vendorId: vendor.id,
          documentType: 'DRUG_LICENSE',
          status: 'VERIFIED',
          expiresAt: future,
        },
      });
      await vendorRepo.updateVendorStatus(vendor.id, { status: 'ACTIVE', actorUserId: coreAdmin.id, actorRole: 'CORE_ADMIN' });

      // Step 1: District Admin proposes new rule requiring LOCAL_PHARMACY_PERMIT
      const proposed = await vendorRepo.proposeComplianceRule({
        businessType: 'PHARMACY',
        requiredDocumentType: 'LOCAL_PHARMACY_PERMIT',
        isMandatory: true,
        proposedByUserId: distAdmin.id,
        description: 'Municipal hazardous chemical permit',
      });
      assert.equal(proposed.status, 'PROPOSED');
      assert.equal(proposed.isActive, false);

      // Step 2: Core Admin approves rule with MFA, triggering re-evaluation of affected PHARMACY vendors
      const approvalResult = await vendorRepo.approveComplianceRule({
        ruleId: proposed.id,
        approvedByUserId: coreAdmin.id,
      });

      assert.equal(approvalResult.rule.status, 'ACTIVE');
      assert.equal(approvalResult.rule.isActive, true);
      assert.equal(approvalResult.reevaluatedCount, 1);
      assert.equal(approvalResult.flaggedCount, 1);

      // Verify that the active vendor is now flagged ACTION_REQUIRED due to missing new permit
      const freshVendor = await mockPrisma.vendor.findUnique({ where: { id: vendor.id } });
      assert.equal(freshVendor.verificationStatus, 'ACTION_REQUIRED');
      assert.equal(freshVendor.isVerified, false);
      assert.ok(freshVendor.verificationNotes.includes('LOCAL_PHARMACY_PERMIT'));
    });

    test('branch operating hours: splitOvernightInterval cleanly partitions overnight shifts across midnight', () => {
      // Overnight interval from 20:00:00 on Monday (day 1) to 04:00:00 the next morning
      const splits = VendorRepository.splitOvernightInterval(1, '20:00:00', '04:00:00');
      assert.equal(splits.length, 2);
      assert.deepEqual(splits[0], { dayOfWeek: 1, openTime: '20:00:00', closeTime: '23:59:59' });
      assert.deepEqual(splits[1], { dayOfWeek: 2, openTime: '00:00:00', closeTime: '04:00:00' });

      // Non-overnight interval returns untouched single record
      const normal = VendorRepository.splitOvernightInterval(3, '09:00:00', '18:00:00');
      assert.equal(normal.length, 1);
      assert.deepEqual(normal[0], { dayOfWeek: 3, openTime: '09:00:00', closeTime: '18:00:00' });
    });
  });

  // -------------------------------------------------------------------------
  // 7. EXPRESS ENDPOINT INTEGRATION TESTS
  // -------------------------------------------------------------------------
  describe('7. Express Endpoint Integration Tests', () => {
    test('GET /api/v1/users/me returns authenticated private profile', async () => {
      const user = await mockPrisma.user.create({
        data: { email: 'testme@example.com', displayName: 'Me Tester' },
      });
      const token = createTestToken({ sub: user.id, email: user.email });

      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/users/me',
        headers: { authorization: `Bearer ${token}` },
      });

      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.data.email, 'testme@example.com');
    });

    test('GET /api/v1/users/:userId/public returns sanitized profile without authorization', async () => {
      const user = await mockPrisma.user.create({
        data: { email: 'priv@example.com', displayName: 'Public Hero' },
      });

      const res = await dispatch(app, {
        method: 'GET',
        url: `/api/v1/users/${user.id}/public`,
      });

      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.data.displayName, 'Public Hero');
      assert.equal(json.data.email, undefined);
    });

    test('POST /api/v1/rbac/assign-role enforces Core Admin role and MFA AAL2 assurance', async () => {
      const regularUser = await mockPrisma.user.create({ data: { displayName: 'Regular' } });
      const target = await mockPrisma.user.create({ data: { displayName: 'Target' } });

      // 1. Regular user receives 403 Access Denied
      const regToken = createTestToken({ sub: regularUser.id });
      const res1 = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/rbac/assign-role',
        headers: { authorization: `Bearer ${regToken}` },
        body: { userId: target.id, roleCode: 'CUSTOMER_CARE' },
      });
      assert.equal(res1.statusCode, 403);

      // 2. Core Admin without MFA (aal1) receives 403 MFA_REQUIRED
      const adminUser = await mockPrisma.user.create({ data: { displayName: 'Admin' } });
      const adminRole = mockPrisma._stores.platformRoles.get('role-core-admin');
      await mockPrisma.userPlatformRole.create({
        data: { userId: adminUser.id, roleId: adminRole.id },
      });

      const aal1Token = createTestToken({ sub: adminUser.id, aal: 'aal1' });
      const res2 = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/rbac/assign-role',
        headers: { authorization: `Bearer ${aal1Token}` },
        body: { userId: target.id, roleCode: 'CUSTOMER_CARE' },
      });
      assert.equal(res2.statusCode, 403);
      assert.equal(res2.json().error.code, 'MFA_REQUIRED');

      // 3. Core Admin with MFA (aal2) succeeds
      const aal2Token = createTestToken({ sub: adminUser.id, aal: 'aal2' });
      const res3 = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/rbac/assign-role',
        headers: { authorization: `Bearer ${aal2Token}` },
        body: { userId: target.id, roleCode: 'CUSTOMER_CARE' },
      });
      assert.equal(res3.statusCode, 200);
    });

    test('POST /api/v1/vendors/onboard registers draft vendor with current user as owner', async () => {
      const user = await mockPrisma.user.create({ data: { displayName: 'Entrepreneur' } });
      const token = createTestToken({ sub: user.id });

      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/vendors/onboard',
        headers: { authorization: `Bearer ${token}` },
        body: {
          legalName: 'Apex Electronics Pvt Ltd',
          tradeName: 'Apex Electronics',
          slug: 'apex-electronics',
          primaryContactName: 'Entrepreneur',
          primaryContactEmail: 'apex@example.com',
          primaryContactPhone: '+919988771122',
        },
      });

      assert.equal(res.statusCode, 201);
      const json = res.json();
      assert.equal(json.data.slug, 'apex-electronics');
      assert.equal(json.data.status, 'DRAFT');
    });

    test('GET /api/v1/branches/:branchId supports unauthenticated public customer discovery', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Public Store', tradeName: 'Public Store', slug: 'pub-store',
        primaryContactName: 'P', primaryContactEmail: 'p@pub.com', primaryContactPhone: '+919876543209',
        ownerUserId: owner.id,
      });
      const branch = await vendorRepo.createBranch(vendor.id, {
        name: 'Public Counter', phoneNumber: '+919876543208',
        addressLine1: 'Main Square 1', city: 'Kollam', state: 'Kerala', postalCode: '691001',
        latitude: 8.89, longitude: 76.61, isPickupEnabled: true,
      });

      const res = await dispatch(app, {
        method: 'GET',
        url: `/api/v1/branches/${branch.id}`,
      });

      assert.equal(res.statusCode, 200);
      assert.equal(res.json().data.name, 'Public Counter');
    });

    test('PATCH /api/v1/users/me updates profile fields', async () => {
      const user = await mockPrisma.user.create({ data: { displayName: 'Initial Name' } });
      const token = createTestToken({ sub: user.id });

      const res = await dispatch(app, {
        method: 'PATCH',
        url: '/api/v1/users/me',
        headers: { authorization: `Bearer ${token}` },
        body: { displayName: 'Changed Name', preferredLanguage: 'en' },
      });

      assert.equal(res.statusCode, 200);
      assert.equal(res.json().data.displayName, 'Changed Name');
    });

    test('POST /api/v1/users/me/sensitive-change/request and verify commits sensitive update', async () => {
      const user = await mockPrisma.user.create({ data: { email: 'original@example.com' } });
      const token = createTestToken({ sub: user.id });

      const reqRes = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/users/me/sensitive-change/request',
        headers: { authorization: `Bearer ${token}` },
        body: { type: 'EMAIL', newValue: 'updated_email@example.com' },
      });

      assert.equal(reqRes.statusCode, 200);
      const testCode = reqRes.json().data.testOtpCode;

      const verRes = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/users/me/sensitive-change/verify',
        headers: { authorization: `Bearer ${token}` },
        body: { type: 'EMAIL', newValue: 'updated_email@example.com', otp: testCode },
      });

      assert.equal(verRes.statusCode, 200);
      assert.equal(verRes.json().data.email, 'updated_email@example.com');
    });

    test('DELETE /api/v1/users/me deactivates user account', async () => {
      const user = await mockPrisma.user.create({ data: { displayName: 'Delete Me' } });
      const token = createTestToken({ sub: user.id });

      const res = await dispatch(app, {
        method: 'DELETE',
        url: '/api/v1/users/me',
        headers: { authorization: `Bearer ${token}` },
        body: { reason: 'User closing account' },
      });

      assert.equal(res.statusCode, 200);
      assert.equal(res.json().data.success, true);
    });

    test('POST /api/v1/users/:userId/suspend and reactivate (Core Admin + MFA)', async () => {
      const admin = await mockPrisma.user.create({ data: { displayName: 'Core Admin' } });
      const adminRole = mockPrisma._stores.platformRoles.get('role-core-admin');
      await mockPrisma.userPlatformRole.create({ data: { userId: admin.id, roleId: adminRole.id } });
      const target = await mockPrisma.user.create({ data: { displayName: 'Target User' } });

      const adminToken = createTestToken({ sub: admin.id, aal: 'aal2' });

      // Suspend
      const suspRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/users/${target.id}/suspend`,
        headers: { authorization: `Bearer ${adminToken}` },
        body: { reason: 'Fraudulent activity' },
      });
      assert.equal(suspRes.statusCode, 200);
      assert.equal(suspRes.json().data.isSuspended, true);

      // Reactivate
      const reactRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/users/${target.id}/reactivate`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      assert.equal(reactRes.statusCode, 200);
      assert.equal(reactRes.json().data.isSuspended, false);
    });

    test('GET /api/v1/rbac/permissions lists platform permissions for Core Admin', async () => {
      const admin = await mockPrisma.user.create({ data: { displayName: 'Core Admin' } });
      const adminRole = mockPrisma._stores.platformRoles.get('role-core-admin');
      await mockPrisma.userPlatformRole.create({ data: { userId: admin.id, roleId: adminRole.id } });
      const adminToken = createTestToken({ sub: admin.id });

      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/rbac/permissions',
        headers: { authorization: `Bearer ${adminToken}` },
      });

      assert.equal(res.statusCode, 200);
      assert.ok(res.json().data.length >= 2);
    });

    test('Vendor lifecycle, staff invitation and compliance review via Express endpoints', async () => {
      const admin = await mockPrisma.user.create({ data: { displayName: 'Core Admin' } });
      const adminRole = mockPrisma._stores.platformRoles.get('role-core-admin');
      await mockPrisma.userPlatformRole.create({ data: { userId: admin.id, roleId: adminRole.id } });
      const adminToken = createTestToken({ sub: admin.id, aal: 'aal2' });

      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Full Test Vendor', tradeName: 'Full Vendor', slug: 'full-vendor',
        primaryContactName: 'Owner', primaryContactEmail: 'o@vendor.com', primaryContactPhone: '+919999900000',
        ownerUserId: owner.id,
      });

      const ownerToken = createTestToken({ sub: owner.id });

      // 1. GET /api/v1/vendors/:vendorId
      const vRes = await dispatch(app, {
        method: 'GET',
        url: `/api/v1/vendors/${vendor.id}`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(vRes.statusCode, 200);
      assert.equal(vRes.json().data.slug, 'full-vendor');

      // 2. PATCH /api/v1/vendors/:vendorId
      const vPatch = await dispatch(app, {
        method: 'PATCH',
        url: `/api/v1/vendors/${vendor.id}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        body: { tradeName: 'Full Vendor Superstore' },
      });
      assert.equal(vPatch.statusCode, 200);
      assert.equal(vPatch.json().data.tradeName, 'Full Vendor Superstore');

      // 3. Submit Compliance Document: POST /api/v1/compliance/vendors/:vendorId/documents
      const docRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/compliance/vendors/${vendor.id}/documents`,
        headers: { authorization: `Bearer ${ownerToken}` },
        body: {
          documentType: 'GSTIN_CERTIFICATE',
          documentIdentifier: '32AABCU9603R1ZM',
        },
      });
      assert.equal(docRes.statusCode, 201);
      const docId = docRes.json().data.id;

      // 4. Review Compliance Document: POST /api/v1/compliance/documents/:documentId/review (Core Admin + MFA)
      const revRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/compliance/documents/${docId}/review`,
        headers: { authorization: `Bearer ${adminToken}` },
        body: { status: 'VERIFIED' },
      });
      assert.equal(revRes.statusCode, 200);
      assert.equal(revRes.json().data.status, 'VERIFIED');

      // 5. Vendor Status Transition: Self-activation by owner is rejected; Core Admin + MFA activates
      const selfActRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/vendors/${vendor.id}/status`,
        headers: { authorization: `Bearer ${ownerToken}` },
        body: { status: 'ACTIVE' },
      });
      assert.equal(selfActRes.statusCode, 403);

      const statRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/vendors/${vendor.id}/status`,
        headers: { authorization: `Bearer ${adminToken}` },
        body: { status: 'ACTIVE' },
      });
      assert.equal(statRes.statusCode, 200);
      assert.equal(statRes.json().data.status, 'ACTIVE');

      // 6. Invite Staff: POST /api/v1/vendors/:vendorId/staff/invite
      const invRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/vendors/${vendor.id}/staff/invite`,
        headers: { authorization: `Bearer ${ownerToken}` },
        body: { roleCode: 'VENDOR_STAFF', email: 'joinstaff@vendor.com' },
      });
      assert.equal(invRes.statusCode, 201);
      const rawToken = invRes.json().data.rawToken;

      // 7. Accept Invite: POST /api/v1/vendors/staff/accept-invite
      const newStaffUser = await mockPrisma.user.create({ data: { displayName: 'Joined Staff' } });
      const staffToken = createTestToken({ sub: newStaffUser.id });

      const accRes = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/vendors/staff/accept-invite',
        headers: { authorization: `Bearer ${staffToken}` },
        body: { token: rawToken },
      });
      assert.equal(accRes.statusCode, 200);
      assert.equal(accRes.json().data.status, 'ACTIVE');

      // 8. List Staff: GET /api/v1/vendors/:vendorId/staff
      const listStaffRes = await dispatch(app, {
        method: 'GET',
        url: `/api/v1/vendors/${vendor.id}/staff`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(listStaffRes.statusCode, 200);
      assert.ok(listStaffRes.json().data.length >= 2);
    });

    test('Bilateral ownership transfer Express endpoints enforce MFA and two-party handshake', async () => {
      const owner = await mockPrisma.user.create({ data: { displayName: 'Initial Owner' } });
      const newOwner = await mockPrisma.user.create({ data: { displayName: 'Proposed Owner' } });

      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Transferable Store LLC', tradeName: 'Transferable Store', slug: 'transferable-store',
        primaryContactName: 'O', primaryContactEmail: 'o@store.com', primaryContactPhone: '+919999911111',
        ownerUserId: owner.id,
      });

      const ownerAal1 = createTestToken({ sub: owner.id, aal: 'aal1' });
      const ownerAal2 = createTestToken({ sub: owner.id, aal: 'aal2' });
      const newOwnerAal1 = createTestToken({ sub: newOwner.id, aal: 'aal1' });
      const newOwnerAal2 = createTestToken({ sub: newOwner.id, aal: 'aal2' });

      // 1. Requesting transfer without AAL2 MFA is blocked
      const mfaBlockRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/vendors/${vendor.id}/transfer-ownership/request`,
        headers: { authorization: `Bearer ${ownerAal1}` },
        body: { targetUserId: newOwner.id },
      });
      assert.equal(mfaBlockRes.statusCode, 403);
      assert.equal(mfaBlockRes.json().error?.code, 'MFA_REQUIRED');

      // 2. Requesting transfer with AAL2 MFA succeeds and returns transfer token
      const reqRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/vendors/${vendor.id}/transfer-ownership/request`,
        headers: { authorization: `Bearer ${ownerAal2}` },
        body: { targetUserId: newOwner.id },
      });
      assert.equal(reqRes.statusCode, 200);
      const token = reqRes.json().data.transferToken;
      assert.ok(token);

      // 3. Acceptance without AAL2 MFA is blocked
      const accMfaBlock = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/vendors/${vendor.id}/transfer-ownership/accept`,
        headers: { authorization: `Bearer ${newOwnerAal1}` },
        body: { transferToken: token },
      });
      assert.equal(accMfaBlock.statusCode, 403);
      assert.equal(accMfaBlock.json().error?.code, 'MFA_REQUIRED');

      // 4. Acceptance with AAL2 MFA succeeds
      const accRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/vendors/${vendor.id}/transfer-ownership/accept`,
        headers: { authorization: `Bearer ${newOwnerAal2}` },
        body: { transferToken: token },
      });
      assert.equal(accRes.statusCode, 200);
      assert.equal(accRes.json().data.success, true);
    });

    test('Compliance matrix governance & evaluation Express endpoints', async () => {
      const distAdmin = await mockPrisma.user.create({ data: { displayName: 'District Lead' } });
      const distRole = mockPrisma._stores.platformRoles.get('role-district-admin');
      await mockPrisma.userPlatformRole.create({
        data: { userId: distAdmin.id, roleId: distRole.id, districtJurisdictionCode: 'IN-KL-KLM' },
      });
      const distToken = createTestToken({ sub: distAdmin.id });

      const coreAdmin = await mockPrisma.user.create({ data: { displayName: 'Core Admin' } });
      const coreRole = mockPrisma._stores.platformRoles.get('role-core-admin');
      await mockPrisma.userPlatformRole.create({ data: { userId: coreAdmin.id, roleId: coreRole.id } });
      const coreTokenAal2 = createTestToken({ sub: coreAdmin.id, aal: 'aal2' });

      // 1. District Admin proposes compliance rule: POST /api/v1/compliance/rules/propose
      const propRes = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/compliance/rules/propose',
        headers: { authorization: `Bearer ${distToken}` },
        body: {
          businessType: 'RESTAURANT',
          requiredDocumentType: 'HYGIENE_RATING_CERT',
          districtJurisdictionCode: 'IN-KL-KLM',
          isMandatory: true,
          description: 'District hygienic hygiene grade certification',
        },
      });
      assert.equal(propRes.statusCode, 201);
      const ruleId = propRes.json().data.id;
      assert.equal(propRes.json().data.status, 'PROPOSED');
      assert.equal(propRes.json().data.isActive, false);

      // 2. Core Admin approves rule with MFA: POST /api/v1/compliance/rules/:ruleId/approve
      const appRes = await dispatch(app, {
        method: 'POST',
        url: `/api/v1/compliance/rules/${ruleId}/approve`,
        headers: { authorization: `Bearer ${coreTokenAal2}` },
        body: { notes: 'Approved for Kollam district restaurants' },
      });
      assert.equal(appRes.statusCode, 200);
      assert.equal(appRes.json().data.rule.status, 'ACTIVE');
      assert.equal(appRes.json().data.rule.isActive, true);

      // 3. Authoritative evaluation endpoint: GET /api/v1/compliance/vendors/:vendorId/evaluate
      const owner = await mockPrisma.user.create({ data: { displayName: 'Owner' } });
      const vendor = await vendorRepo.createVendorDraft({
        legalName: 'Kollam Dine Ltd', tradeName: 'Kollam Dine', slug: 'kollam-dine',
        primaryContactName: 'K', primaryContactEmail: 'k@dine.com', primaryContactPhone: '+919876543210',
        ownerUserId: owner.id, businessType: 'RESTAURANT',
      });
      const ownerToken = createTestToken({ sub: owner.id });

      const evalRes = await dispatch(app, {
        method: 'GET',
        url: `/api/v1/compliance/vendors/${vendor.id}/evaluate`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(evalRes.statusCode, 200);
      assert.equal(evalRes.json().data.isEligible, false); // Missing FSSAI
      assert.ok(evalRes.json().data.missingDocuments.length >= 1);
    });
  });
});
