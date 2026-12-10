import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Award, Info } from 'lucide-react';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';

export function WorkforcePerformancePage() {
  const perfQuery = useQuery({
    queryKey: ['admin-workforce-performance'],
    queryFn: ({ signal }) => adminIntelligenceService.listEmployeePerformance({}, { signal }),
  });

  const employees = perfQuery.data?.employees || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold font-['Outfit'] flex items-center gap-2">
          <Award className="w-6 h-6 text-[#FF5722]" />
          <span>Employee Performance &amp; Workforce Analytics</span>
        </h1>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Role-specific measurable KPIs and historical manager reviews. No fabricated AI scores or attendance data.
        </p>
      </div>

      <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs text-[var(--text-muted)] flex items-center gap-2">
        <Info className="w-4 h-4 text-[#FF5722] shrink-0" />
        <span>
          Attendance &amp; shift tracking shows <strong>UNAVAILABLE_NO_TIME_INTEGRATION</strong> until a verified time/attendance source is connected.
        </span>
      </div>

      {employees.length === 0 ? (
        <div className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs text-[var(--text-muted)]">
          No employees found in your scope.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {employees.map((emp) => (
            <div key={emp.id} className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-extrabold text-sm">{emp.fullName}</span>
                  <span className="ml-2 text-xs text-[#FF5722] font-bold">#{emp.employeeId}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-[var(--bg-secondary)] text-[10px] font-bold">
                  {emp.primaryRole}
                </span>
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                Department: {emp.department} · Tickets: {emp.ticketsHandledCount} · Disputes: {emp.disputesHandledCount}
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Latest Manager Score:{' '}
                <strong className="text-[var(--text-main)]">
                  {emp.latestManagerReview?.managerScore != null ? `${emp.latestManagerReview.managerScore}/5` : 'No review recorded'}
                </strong>
                {' · '}Attendance: <span>Unavailable</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
