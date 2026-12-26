import React, { useState, useEffect, useCallback } from 'react';
import { Laptop, ShieldCheck, RefreshCw, LogOut } from 'lucide-react';
import { authService } from '../services/api/authService';

export function VendorSecuritySessionsPanel() {
  const [sessions, setSessions] = useState([]);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const loadSecurity = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sessList, secOverview] = await Promise.all([
        authService.listSessions(),
        authService.getSecurityOverview().catch(() => null),
      ]);
      setSessions(Array.isArray(sessList) ? sessList : []);
      setOverview(secOverview);
    } catch (err) {
      setError(err?.message || 'Could not load your signed-in devices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSecurity();
  }, [loadSecurity]);

  const handleRevoke = async (sessionId) => {
    setBusyId(sessionId);
    try {
      await authService.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      setError(err?.message || 'Could not sign out that device.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeOthers = async () => {
    setBusyId('others');
    try {
      await authService.revokeOtherSessions();
      setSessions((prev) => prev.filter((s) => s.isCurrent));
    } catch (err) {
      setError(err?.message || 'Could not sign out the other devices.');
    } finally {
      setBusyId(null);
    }
  };

  const otherCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#FF5722]" />
            <span>Account Security &amp; Active Sessions</span>
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Assurance Level: {overview?.currentAal ? overview.currentAal.toUpperCase() : 'AAL1'} • Sign out devices you do not use
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadSecurity}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {otherCount > 0 && (
            <button
              type="button"
              onClick={handleRevokeOthers}
              disabled={busyId === 'others'}
              className="px-3 py-1.5 rounded-xl bg-amber-500/10 text-amber-600 border border-amber-500/20 text-xs font-bold"
            >
              Sign Out Other Devices ({otherCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => authService.logoutAll().then(() => window.location.assign('/login'))}
            className="px-3 py-1.5 rounded-xl bg-rose-500/10 text-rose-500 border border-rose-500/20 text-xs font-bold inline-flex items-center gap-1"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out All</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500">
          {error}
        </div>
      )}

      <div className="divide-y divide-[var(--border-line)] text-xs">
        {sessions.length === 0 && !loading ? (
          <p className="text-[var(--text-muted)] py-2">No other devices are signed in.</p>
        ) : (
          sessions.map((sess) => (
            <div key={sess.id} className="py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Laptop className="w-4 h-4 text-[#FF5722] shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold truncate">{sess.deviceLabel || sess.browserSummary || 'Web Session'}</span>
                    <span className="px-2 py-0.5 rounded-full bg-[var(--bg-secondary)] text-[10px] font-semibold">
                      {sess.portal || 'VENDOR'}
                    </span>
                    {sess.isCurrent && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 text-[10px] font-bold">
                        CURRENT
                      </span>
                    )}
                  </div>
                  <p className="text-[var(--text-muted)]">
                    {sess.maskedIp ? `IP ${sess.maskedIp}` : 'Masked IP'} • Last active{' '}
                    {sess.lastActivityAt ? new Date(sess.lastActivityAt).toLocaleString() : 'recently'}
                  </p>
                </div>
              </div>
              {!sess.isCurrent && (
                <button
                  type="button"
                  onClick={() => handleRevoke(sess.id)}
                  disabled={busyId === sess.id}
                  className="px-3 py-1 rounded-xl bg-rose-500/10 text-rose-500 font-bold"
                >
                  {busyId === sess.id ? 'Revoking...' : 'Sign out'}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default VendorSecuritySessionsPanel;
