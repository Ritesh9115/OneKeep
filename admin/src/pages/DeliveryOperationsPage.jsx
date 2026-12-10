import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Truck, CheckCircle2, XCircle } from 'lucide-react';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function DeliveryOperationsPage() {
  const { activeRole, employeeWorkspace } = useAdminAuth();
  const queryClient = useQueryClient();
  const [districtIdInput, setDistrictIdInput] = useState(employeeWorkspace?.districtId || '');
  const [feedback, setFeedback] = useState('');

  const opsQuery = useQuery({
    queryKey: ['admin-delivery-ops'],
    queryFn: ({ signal }) => adminIntelligenceService.getDeliveryOperationsDashboard({ signal }),
  });

  const appsQuery = useQuery({
    queryKey: ['admin-delivery-apps'],
    queryFn: ({ signal }) => adminIntelligenceService.listDeliveryApplications({}, { signal }),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ applicationId, action }) =>
      adminIntelligenceService.reviewDeliveryApplication(applicationId, {
        action,
        districtId: districtIdInput || employeeWorkspace?.districtId || undefined,
      }),
    onSuccess: () => {
      setFeedback('Delivery application updated.');
      queryClient.invalidateQueries({ queryKey: ['admin-delivery-apps'] });
    },
    onError: (err) => setFeedback(err?.message || 'Unable to review application.'),
  });

  const summary = opsQuery.data?.summary || {};
  const tasks = opsQuery.data?.recentTasks || [];
  const applications = appsQuery.data?.applications || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold font-['Outfit'] flex items-center gap-2">
          <Truck className="w-6 h-6 text-[#FF5722]" />
          <span>Delivery Workforce &amp; Operations</span>
        </h1>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Delivery partner applications (originating from wynkie.in), district assignment, and live assignment pipeline.
        </p>
      </div>

      {feedback && (
        <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-semibold">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          ['Unassigned', summary.unassigned ?? 0],
          ['Assigned', summary.assigned ?? 0],
          ['Picked Up', summary.pickedUp ?? 0],
          ['In Transit', summary.inTransit ?? 0],
          ['Failed', summary.failed ?? 0],
          ['Delivered', summary.delivered ?? 0],
          ['Active Partners', summary.activePartners ?? 0],
        ].map(([label, val]) => (
          <div key={label} className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
            <span className="text-[11px] font-bold text-[var(--text-muted)] block">{label}</span>
            <span className="text-lg font-extrabold mt-1 block">{val}</span>
          </div>
        ))}
      </div>

      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold font-['Outfit']">Delivery Partner Applications</h2>
          {activeRole !== 'DISTRICT_ADMIN' && (
            <input
              type="text"
              value={districtIdInput}
              onChange={(e) => setDistrictIdInput(e.target.value)}
              placeholder="Target District UUID for approval"
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs w-64"
            />
          )}
        </div>
        {applications.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No delivery partner applications found.</p>
        ) : (
          <div className="space-y-2">
            {applications.map((app) => (
              <div key={app.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold">{app.fullName} ({app.applicationNumber})</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {app.city} · {app.vehicleType} · {app.availabilityType} · Status: <strong>{app.status}</strong>
                  </div>
                </div>
                {app.status === 'SUBMITTED' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => reviewMutation.mutate({ applicationId: app.id, action: 'APPROVE' })}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => reviewMutation.mutate({ applicationId: app.id, action: 'REJECT' })}
                      className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px] flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <h2 className="text-sm font-extrabold font-['Outfit']">Recent Delivery Assignments</h2>
        {tasks.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No delivery tasks in your geographic scope.</p>
        ) : (
          <div className="space-y-2">
            {tasks.map((t) => (
              <div key={t.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold">{t.taskNumber || t.id.slice(0, 8)}</span>
                  <span className="ml-2 text-[var(--text-muted)]">{t.branch?.name} ({t.branch?.city})</span>
                </div>
                <span className="font-bold text-[#FF5722]">{t.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
