import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, Users, UserPlus, ChevronLeft, ChevronRight } from 'lucide-react';
import { adminWorkforceService } from '../services/api/adminWorkforceService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function EmployeeRegistryPage() {
  const { activeRole } = useAdminAuth();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const limit = 20;

  const query = useQuery({
    queryKey: ['workforce-employees', search, role, status, page],
    queryFn: ({ signal }) =>
      adminWorkforceService.listEmployees({
        search,
        role,
        status,
        limit,
        offset: page * limit,
        signal,
      }),
  });

  const employees = query.data?.employees || [];
  const total = query.data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl">Employee Registry</h1>
            <p className="text-xs text-[var(--text-muted)]">
              Showing {employees.length} of {total} scoped employee records
            </p>
          </div>
        </div>

        {activeRole !== 'CUSTOMER_CARE_AGENT' && (
          <Link
            to="/workforce/hiring"
            className="px-4 py-2.5 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <UserPlus className="w-4 h-4" />
            <span>Hire / Request Staff</span>
          </Link>
        )}
      </div>

      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search Employee ID or name..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
            />
          </div>

          <select
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(0);
            }}
            aria-label="Filter by role"
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold"
          >
            <option value="">All Roles</option>
            <option value="CORE_ADMIN">CORE_ADMIN</option>
            <option value="REGIONAL_ADMIN">REGIONAL_ADMIN</option>
            <option value="DISTRICT_ADMIN">DISTRICT_ADMIN</option>
            <option value="CUSTOMER_CARE_SUPERVISOR">CUSTOMER_CARE_SUPERVISOR</option>
            <option value="CUSTOMER_CARE_AGENT">CUSTOMER_CARE_AGENT</option>
            <option value="DELIVERY_PARTNER">DELIVERY_PARTNER</option>
          </select>

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
            aria-label="Filter by status"
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold"
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="INVITED">INVITED</option>
            <option value="PENDING_ACTIVATION">PENDING_ACTIVATION</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="TERMINATED">TERMINATED</option>
          </select>
        </div>

        {query.isLoading ? (
          <div className="h-48 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
        ) : query.isError ? (
          <div className="p-4 rounded-2xl bg-rose-500/10 text-rose-600 text-xs font-semibold">
            {query.error?.message || 'Unable to load employees.'}
          </div>
        ) : employees.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] text-center py-10">No matching employee records found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-line)] text-[var(--text-muted)]">
                  <th className="py-3 px-3 font-bold">Employee ID</th>
                  <th className="py-3 px-3 font-bold">Name</th>
                  <th className="py-3 px-3 font-bold">Role</th>
                  <th className="py-3 px-3 font-bold">Scope</th>
                  <th className="py-3 px-3 font-bold">Status</th>
                  <th className="py-3 px-3 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-line)]">
                {employees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-[var(--bg-secondary)]/40">
                    <td className="py-3 px-3 font-mono font-bold text-[#FF5722]">{emp.employeeId}</td>
                    <td className="py-3 px-3">
                      <p className="font-bold">{emp.fullName}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">{emp.department}</p>
                    </td>
                    <td className="py-3 px-3 font-semibold">{emp.primaryRole.replace(/_/g, ' ')}</td>
                    <td className="py-3 px-3 text-[var(--text-muted)]">
                      {emp.primaryAssignment?.district?.name ||
                        emp.primaryAssignment?.region?.name ||
                        emp.primaryAssignment?.scopeLevel ||
                        'GLOBAL'}
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[var(--bg-secondary)]">
                        {emp.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <Link
                        to={`/workforce/employees/${emp.id}`}
                        className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] hover:bg-[#FF5722]/15 hover:text-[#FF5722] font-bold"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 text-xs">
          <span className="text-[var(--text-muted)]">
            Page {page + 1} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="p-1.5 rounded-xl border border-[var(--border-line)] disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-xl border border-[var(--border-line)] disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
