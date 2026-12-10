import React, { useEffect, useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Users,
  UserPlus,
  ClipboardList,
  Globe2,
  ShieldCheck,
  FileCheck2,
  SlidersHorizontal,
  Store,
  ShoppingBag,
  Headphones,
  ChevronDown,
  ChevronRight,
  Menu,
  X,
  Sun,
  Moon,
  LogOut,
  Bell,
  Search,
  BarChart3,
  Wallet,
  Truck,
  Award,
  Sliders,
} from 'lucide-react';
import { Logo } from './Logo';
import { AdminMfaModal } from './AdminMfaModal';
import { useAdminAuth } from '../context/AdminAuthContext';
import { adminOperationsService } from '../services/api/adminOperationsService';

export function AdminLayout({ children, theme, toggleTheme }) {
  const { user, activeRole, employeeWorkspace, workspaceRoute, isCoreAdmin, hasAal2Mfa, logout } = useAdminAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mfaModalOpen, setMfaModalOpen] = useState(false);

  useEffect(() => {
    const handleOpenMfa = () => setMfaModalOpen(true);
    window.addEventListener('wynkie:open-admin-mfa', handleOpenMfa);
    return () => window.removeEventListener('wynkie:open-admin-mfa', handleOpenMfa);
  }, []);
  const [expandedGroups, setExpandedGroups] = useState({
    overview: true,
    intelligence: true,
    operations: true,
    workforce: true,
    geography: true,
    governance: true,
  });

  const badgesQuery = useQuery({
    queryKey: ['admin-ops-badges', activeRole],
    queryFn: ({ signal }) => adminOperationsService.getBadges({ signal }),
    refetchInterval: 60_000,
    retry: false,
  });
  const badges = badgesQuery.data || { kycPending: 0, hiringPending: 0, disputesOpen: 0, supportEscalated: 0 };

  const toggleGroup = (key) => setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));

  const isAdminHierarchy = ['CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN'].includes(activeRole);
  const isSupportRole = ['CUSTOMER_CARE_SUPERVISOR', 'CUSTOMER_CARE_AGENT'].includes(activeRole);
  const canManageWorkforce = ['CORE_ADMIN', 'REGIONAL_ADMIN', 'DISTRICT_ADMIN', 'CUSTOMER_CARE_SUPERVISOR'].includes(activeRole);
  const canViewGeo = isAdminHierarchy;
  const canViewAudit = isAdminHierarchy;

  const navGroups = [
    {
      key: 'overview',
      title: 'Workspace',
      items: [
        { to: workspaceRoute || '/core/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      ],
    },
    {
      key: 'intelligence',
      title: 'Intelligence & Control',
      items: [
        { to: '/intelligence/analytics', label: 'Analytics & BI', icon: BarChart3 },
        ...(isAdminHierarchy ? [{ to: '/intelligence/finance', label: 'Finance & Payouts', icon: Wallet }] : []),
        ...(isAdminHierarchy ? [{ to: '/intelligence/delivery', label: 'Delivery Ops', icon: Truck }] : []),
        ...(canManageWorkforce ? [{ to: '/intelligence/performance', label: 'Workforce KPIs', icon: Award }] : []),
        ...(isAdminHierarchy ? [{ to: '/intelligence/control', label: 'Control Center', icon: Sliders }] : []),
      ],
    },
    {
      key: 'operations',
      title: 'Operations & Care',
      items: [
        ...(isAdminHierarchy ? [{ to: '/ops/vendors', label: 'Vendor Management', icon: Store }] : []),
        ...(isAdminHierarchy ? [{ to: '/ops/kyc', label: 'KYC & Approvals', icon: FileCheck2, badge: badges.kycPending }] : []),
        ...(isAdminHierarchy ? [{ to: '/ops/users', label: 'Users & Customers', icon: Users }] : []),
        ...(isAdminHierarchy || activeRole === 'CUSTOMER_CARE_SUPERVISOR'
          ? [{ to: '/ops/orders', label: 'Orders & Disputes', icon: ShoppingBag, badge: badges.disputesOpen }]
          : []),
        ...(isAdminHierarchy || isSupportRole
          ? [
              {
                to: '/ops/support',
                label: isSupportRole ? 'Support Workspace' : 'Customer Care',
                icon: Headphones,
                badge: badges.supportEscalated,
              },
            ]
          : []),
      ],
    },
    ...(canManageWorkforce
      ? [
          {
            key: 'workforce',
            title: 'People & Workforce',
            items: [
              { to: '/workforce/employees', label: 'Employee Registry', icon: Users },
              { to: '/workforce/hiring', label: 'Hiring Generator', icon: UserPlus },
              { to: '/workforce/requests', label: 'Hiring Requests', icon: ClipboardList, badge: badges.hiringPending },
            ],
          },
        ]
      : []),
    ...(canViewGeo
      ? [
          {
            key: 'geography',
            title: 'Organization & Scope',
            items: [
              { to: '/workforce/geography', label: 'Regions & Districts', icon: Globe2 },
            ],
          },
        ]
      : []),
    {
      key: 'governance',
      title: 'Governance & Audit',
      items: [
        ...(isCoreAdmin ? [{ to: '/kyc', label: 'Flat KYC Queue', icon: FileCheck2 }] : []),
        ...(isCoreAdmin ? [{ to: '/governance', label: 'Verticals & Coupons', icon: SlidersHorizontal }] : []),
        ...(canViewAudit ? [{ to: '/workforce/audit', label: 'Security Audit', icon: ShieldCheck }] : []),
      ],
    },
  ].filter((g) => g.items.length > 0);

  const roleLabel = (activeRole || 'ADMIN').replace(/_/g, ' ');
  const scopeBadge =
    employeeWorkspace?.district?.name ||
    employeeWorkspace?.region?.name ||
    (isCoreAdmin ? 'Global Scope' : 'Assigned Scope');

  const renderNavContent = (onNavigate = null) => (
    <div className="space-y-4">
      {navGroups.map((group) => {
        const isOpen = expandedGroups[group.key] !== false;
        return (
          <div key={group.key} className="space-y-1">
            <button
              type="button"
              onClick={() => toggleGroup(group.key)}
              className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-main)]"
            >
              <span>{group.title}</span>
              {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
            {isOpen && (
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={onNavigate || undefined}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 px-3 py-2 rounded-2xl text-xs font-semibold transition-colors ${
                          isActive
                            ? 'bg-[#FF5722]/15 text-[#FF5722]'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-main)]'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="flex-1 truncate">{item.label}</span>
                      {Number(item.badge) > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-600 text-white">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] flex flex-col overflow-x-hidden">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[var(--bg-card)]/90 backdrop-blur-md border-b border-[var(--border-line)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open admin navigation"
              className="lg:hidden p-2 rounded-xl bg-[var(--bg-secondary)] text-[var(--text-main)]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <Link to={workspaceRoute || '/core/dashboard'} className="flex items-center gap-2.5">
              <Logo size="md" />
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-display font-bold text-sm sm:text-base">WYNKIE Admin</span>
                  <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FF5722]/15 text-[#FF5722]">
                    {roleLabel}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {employeeWorkspace?.employeeId ? `ID: ${employeeWorkspace.employeeId} • ` : ''}
                  {scopeBadge} • {hasAal2Mfa ? 'AAL2 MFA' : 'AAL1'}
                </p>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMfaModalOpen(true)}
              title={hasAal2Mfa ? 'AAL2 MFA Verified' : 'Verify TOTP MFA to unlock AAL2 admin actions'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                hasAal2Mfa
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-600 hover:bg-amber-500/20'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{hasAal2Mfa ? 'AAL2 Verified' : 'Verify MFA'}</span>
            </button>
            <Link
              to="/workforce/employees"
              title="Search Employee Registry"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-muted)] hover:text-[var(--text-main)]"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Find Employee</span>
            </Link>
            <Link
              to="/workforce/requests"
              title="Hiring Requests"
              className="p-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
            >
              <Bell className="w-4 h-4" />
            </Link>
            {toggleTheme && (
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle theme"
                className="p-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            )}
            <div className="hidden md:block text-right px-2">
              <p className="text-xs font-bold leading-tight">{employeeWorkspace?.fullName || user?.displayName || 'Admin'}</p>
              <p className="text-[10px] text-[var(--text-muted)]">{roleLabel}</p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="px-3 py-1.5 rounded-xl bg-rose-500/10 text-rose-600 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-rose-500/15"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[var(--bg-card)] h-full border-r border-[var(--border-line)] p-5 overflow-y-auto">
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-[var(--border-line)]">
              <div className="flex items-center gap-2">
                <Logo size="sm" />
                <span className="font-display font-bold text-sm">WYNKIE Admin</span>
              </div>
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close navigation">
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderNavContent(() => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex gap-6">
        <aside className="hidden lg:block w-60 shrink-0">
          <nav
            aria-label="Admin Navigation"
            className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-3.5 sticky top-24"
          >
            {renderNavContent()}
          </nav>
        </aside>

        <main className="flex-1 min-w-0">{children}</main>
      </div>

      <AdminMfaModal open={mfaModalOpen} onClose={() => setMfaModalOpen(false)} />
    </div>
  );
}
