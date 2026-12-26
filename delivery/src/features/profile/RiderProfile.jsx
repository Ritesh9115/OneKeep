import React, { useCallback, useEffect, useState } from 'react';
import { LogOut } from 'lucide-react';
import { DEMO_RIDERS, deliveryApi, getDeliveryAccessToken, isDeliveryDemoMode } from '../../services/api/deliveryApi';
import { DOC_LABELS, VEHICLE_LABELS, reviewLabel } from '../../lib/onboarding';

export function RiderProfile({ rider, onboarding = null, onSwitchRider, onLogout }) {
  const [sessions, setSessions] = useState([]);
  const [sessionError, setSessionError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const loadSessions = useCallback(async () => {
    if (!getDeliveryAccessToken()) return;
    try {
      const list = await deliveryApi.listSessions();
      setSessions(Array.isArray(list) ? list : []);
      setSessionError('');
    } catch {
      setSessionError('We could not load your phones and computers.');
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const handleRevoke = async (sessionId) => {
    try {
      await deliveryApi.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setSessionError('');
    } catch (err) {
      setSessionError(err?.message || 'We could not sign out that device. Please try again.');
    }
  };

  const application = onboarding?.application;
  const documents = onboarding?.documents || [];
  const name = rider?.fullName || rider?.displayName || application?.fullName || 'Delivery Partner';
  const vehicle =
    rider?.vehicle ||
    [VEHICLE_LABELS[application?.vehicleCategory], application?.vehicleRegistrationNumber].filter(Boolean).join(', ');
  const details = [
    ['Phone', rider?.phoneNumber || rider?.phone || application?.phoneNumber],
    ['Email', rider?.email || application?.email],
    ['Vehicle', vehicle],
    ['Area', rider?.serviceArea || onboarding?.profile?.primaryDistrict?.name || application?.district?.name],
    ['Bank account', application?.bankAccountMasked],
  ].filter(([, value]) => value);

  return (
    <div className="space-y-4">
      <section className="card p-5">
        <div className="flex items-center gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[#D9400F] font-display text-2xl font-bold text-white">
            {name.charAt(0).toUpperCase()}
          </span>
          <div>
            <h2 className="font-display text-xl font-bold">{name}</h2>
            {(onboarding?.profile?.activationStatus === 'ACTIVE' || rider?.activeStatus === 'ACTIVE_APPROVED') && (
              <p className="text-[15px] font-semibold text-emerald-700 dark:text-emerald-400">Checked by WYNKIE</p>
            )}
          </div>
        </div>
        {details.length > 0 && (
          <dl className="mt-4 divide-y divide-[var(--border-line)] border-t border-[var(--border-line)]">
            {details.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 py-3 text-[15px]">
                <dt className="text-[var(--text-muted)]">{label}</dt>
                <dd className="break-words text-right font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {documents.length > 0 && (
        <section className="card p-5">
          <h2 className="font-display text-xl font-bold">My documents</h2>
          <ul className="mt-1 divide-y divide-[var(--border-line)]">
            {documents.map((doc) => (
              <li key={doc.id || doc.documentType} className="flex justify-between gap-4 py-3 text-[15px]">
                <span>
                  {DOC_LABELS[doc.documentType] || 'Document'}
                  {doc.expiresAt && (
                    <span className="block text-sm text-[var(--text-muted)]">
                      Valid until{' '}
                      {new Date(doc.expiresAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  )}
                </span>
                <span className="shrink-0 font-semibold">{reviewLabel(doc.reviewStatus)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(sessions.length > 0 || sessionError) && (
        <section className="card p-5">
          <h2 className="font-display text-xl font-bold">Where you are signed in</h2>
          {sessionError && <p className="note-bad mt-2">{sessionError}</p>}
          <ul className="mt-1 divide-y divide-[var(--border-line)]">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-4 py-2.5 text-[15px]">
                <span className="font-semibold">{s.deviceLabel || s.browserSummary || 'Phone or computer'}</span>
                {s.isCurrent ? (
                  <span className="text-sm text-[var(--text-muted)]">This device</span>
                ) : (
                  <button type="button" onClick={() => handleRevoke(s.id)} className="btn-plain">
                    Sign out
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {isDeliveryDemoMode() && (
        <section className="card p-5">
          <label className="block text-sm font-semibold">
            Demo rider
            <select
              className="field mt-1.5 font-normal"
              value={rider?.id}
              onChange={(e) => onSwitchRider(DEMO_RIDERS.find((r) => r.id === e.target.value))}
            >
              {DEMO_RIDERS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fullName}
                </option>
              ))}
            </select>
          </label>
        </section>
      )}

      <button
        type="button"
        disabled={signingOut}
        onClick={async () => {
          setSigningOut(true);
          await onLogout();
        }}
        className="btn-plain w-full"
      >
        <LogOut className="h-5 w-5" /> {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  );
}
