import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Users,
  UserPlus,
  ClipboardList,
  Globe2,
  ShieldCheck,
  FileCheck2,
  ArrowRight,
  Building2,
} from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';
import { adminWorkforceService } from '../services/api/adminWorkforceService';

const ROLE_DESCRIPTIONS = {
  CORE_ADMIN: {
    title: 'Core Admin Command Center',
    subtitle: 'Global platform governance, regional hierarchy, employee registry, and KYC approvals.',
  },
  REGIONAL_ADMIN: {
    title: 'Regional Admin Workspace',
    subtitle: 'Manage assigned region districts, District Admins, Customer Care teams, and regional hiring.',
  },
  DISTRICT_ADMIN: {
    title: 'District Admin Workspace',
    subtitle: 'Oversee local district operations, Delivery Partner onboarding, and support staffing requests.',
  },
  CUSTOMER_CARE_SUPERVISOR: {
    title: 'Customer Care Supervisor Workspace',
    subtitle: 'Manage assigned support agents, raise staffing requests, and coordinate team coverage.',
  },
  CUSTOMER_CARE_AGENT: {
    title: 'Customer Care Agent Workspace',
    subtitle: 'Authenticated WYNKIE support agent workspace scoped to your assigned region and team.',
  },
};

export function RoleDashboardPage({ expectedRole = null }) {
  const { activeRole, employeeWorkspace, isCoreAdmin } = useAdminAuth();
  const effectiveRole = expectedRole || activeRole || 'CORE_ADMIN';
  const meta = ROLE_DESCRIPTIONS[effectiveRole] || ROLE_DESCRIPTIONS.CORE_ADMIN;

  const employeesQuery = useQuery({
    queryKey: ['workforce-dashboard-employees', effectiveRole],
    queryFn: ({ signal }) => adminWorkforceService.listEmployees({ limit: 5, offset: 0, signal }),
  });

  const requestsQuery = useQuery({
    queryKey: ['workforce-dashboard-requests', effectiveRole],
    queryFn: ({ signal }) =>
      adminWorkforceService.listHiringRequests({ status: 'PENDING_APPROVAL', limit: 5, offset: 0, signal }),
  });

  const regionsQuery = useQuery({
    queryKey: ['workforce-dashboard-regions', effectiveRole],
    queryFn: ({ signal }) => adminWorkforceService.listRegions({ signal }),
    enabled: ['CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'].includes(effectiveRole),
  });

  const districtsQuery = useQuery({
    queryKey: ['workforce-dashboard-districts', effectiveRole],
    queryFn: ({ signal }) => adminWorkforceService.listDistricts({ signal }),
    enabled: ['CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'].includes(effectiveRole),
  });

  const employeeTotal = employeesQuery.data?.total ?? 0;
  const pendingRequestsTotal = requestsQuery.data?.total ?? 0;
  const regionCount = Array.isArray(regionsQuery.data) ? regionsQuery.data.length : 0;
  const districtCount = Array.isArray(districtsQuery.data) ? districtsQuery.data.length : 0;

  return (
    <div className="space-y-6">
      {/* Welcome Header */}
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-[#FF5722]/15 text-[#FF5722]">
                {effectiveRole.replace(/_/g, ' ')}
              </span>
              {employeeWorkspace?.employeeId && (
                <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-[var(--bg-secondary)]">
                  Employee ID: {employeeWorkspace.employeeId}
                </span>
              )}
            </div>
            <h1 className="font-display font-bold text-2xl sm:text-3xl">{meta.title}</h1>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-2xl">{meta.subtitle}</p>
          </div>

          {effectiveRole !== 'CUSTOMER_CARE_AGENT' && (
            <Link
              to="/workforce/hiring"
              className="px-5 py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-2 shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              <span>Open Hiring Generator</span>
            </Link>
          )}
        </div>
      </div>

      {/* Live Workforce & Geography Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          to="/workforce/employees"
          className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 hover:border-[#FF5722]/40 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-muted)]">Scoped Workforce</span>
            <Users className="w-4 h-4 text-[#FF5722]" />
          </div>
          <p className="font-display font-bold text-3xl mt-2">
            {employeesQuery.isLoading ? '—' : employeeTotal}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] mt-1">Active & invited records in scope</p>
        </Link>

        <Link
          to="/workforce/requests"
          className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 hover:border-[#FF5722]/40 transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text-muted)]">Pending Hiring Requests</span>
            <ClipboardList className="w-4 h-4 text-[#FF5722]" />
          </div>
          <p className="font-display font-bold text-3xl mt-2">
            {requestsQuery.isLoading ? '—' : pendingRequestsTotal}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] mt-1">Awaiting authorized approval</p>
        </Link>

        {['CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'].includes(effectiveRole) && (
          <>
            <Link
              to="/workforce/geography"
              className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 hover:border-[#FF5722]/40 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--text-muted)]">Regions</span>
                <Globe2 className="w-4 h-4 text-[#FF5722]" />
              </div>
              <p className="font-display font-bold text-3xl mt-2">
                {regionsQuery.isLoading ? '—' : regionCount}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">Data-driven regional hierarchy</p>
            </Link>

            <Link
              to="/workforce/geography"
              className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 hover:border-[#FF5722]/40 transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--text-muted)]">Districts</span>
                <Building2 className="w-4 h-4 text-[#FF5722]" />
              </div>
              <p className="font-display font-bold text-3xl mt-2">
                {districtsQuery.isLoading ? '—' : districtCount}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">Assigned operational districts</p>
            </Link>
          </>
        )}
      </div>

      {/* Phase 1 Quick Modules */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link
          to="/workforce/employees"
          className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 flex items-center justify-between hover:border-[#FF5722]/40"
        >
          <div>
            <h2 className="font-display font-bold text-base">Employee Registry</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">Search by Employee ID, role, or geography</p>
          </div>
          <ArrowRight className="w-4 h-4 text-[#FF5722]" />
        </Link>

        {isCoreAdmin && (
          <Link
            to="/kyc"
            className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 flex items-center justify-between hover:border-[#FF5722]/40"
          >
            <div className="flex items-center gap-3">
              <FileCheck2 className="w-5 h-5 text-[#FF5722]" />
              <div>
                <h2 className="font-display font-bold text-base">Vendor KYC Queue</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">Review & approve store applications</p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#FF5722]" />
          </Link>
        )}

        {['CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'].includes(effectiveRole) && (
          <Link
            to="/workforce/audit"
            className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 flex items-center justify-between hover:border-[#FF5722]/40"
          >
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-5 h-5 text-[#FF5722]" />
              <div>
                <h2 className="font-display font-bold text-base">Security & Audit Trail</h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">Immutable employee & hiring events</p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#FF5722]" />
          </Link>
        )}
      </div>
    </div>
  );
}
