import React, { useState, useEffect } from 'react';
import { 
  User, 
  Bike, 
  ShieldCheck, 
  Phone, 
  Mail, 
  MapPin, 
  Award, 
  FileText, 
  LogOut, 
  RefreshCw,
  PhoneCall,
  CheckCircle2,
  AlertCircle,
  Laptop
} from 'lucide-react';
import { DEMO_RIDERS } from '../../services/api/deliveryApi';

export function RiderProfile({ rider, onSwitchRider, onLogout }) {
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  const loadSessions = async () => {
    const token = typeof window !== 'undefined' ? window.localStorage?.getItem('wynkie_delivery_token') : null;
    if (!token) return;
    setSessionsLoading(true);
    try {
      const baseUrl = (import.meta.env?.VITE_API_URL || '/api/v1').replace(/\/+$/, '');
      const res = await fetch(`${baseUrl}/auth/sessions`, {
        headers: { Authorization: `Bearer ${token}`, 'X-Wynkie-Portal': 'DELIVERY' },
        credentials: 'include',
      });
      const json = await res.json();
      if (Array.isArray(json?.data?.sessions)) {
        setSessions(json.data.sessions);
      }
    } catch {
      // Offline/demo rider fallback
    } finally {
      setSessionsLoading(false);
    }
  };

  useEffect(() => {
    loadSessions();
  }, []);

  const handleRevokeSession = async (sessionId) => {
    const token = typeof window !== 'undefined' ? window.localStorage?.getItem('wynkie_delivery_token') : null;
    if (!token) return;
    try {
      const baseUrl = (import.meta.env?.VITE_API_URL || '/api/v1').replace(/\/+$/, '');
      await fetch(`${baseUrl}/auth/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}`, 'X-Wynkie-Portal': 'DELIVERY' },
        credentials: 'include',
      });
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch {}
  };
  return (
    <div className="space-y-4">
      {/* Profile Header Card */}
      <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm text-center">
        <div className="relative inline-block mx-auto mb-3">
          <div className="w-20 h-20 rounded-3xl bg-gradient-to-tr from-[#FF5722] to-[#FF8A65] text-white flex items-center justify-center text-3xl font-extrabold shadow-lg shadow-[#FF5722]/30">
            {rider.fullName.charAt(0)}
          </div>
          <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 border-2 border-[var(--bg-card)] flex items-center justify-center text-white">
            <CheckCircle2 className="w-3.5 h-3.5" />
          </div>
        </div>

        <h3 className="font-extrabold text-base text-[var(--text-main)]">{rider.fullName}</h3>
        <p className="text-xs text-[var(--text-muted)] font-mono">{rider.phoneNumber}</p>

        <div className="inline-flex items-center gap-1 mt-2 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold border border-emerald-500/20">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>KYC Verified Delivery Partner</span>
        </div>
      </div>

      {/* Operational Details Card */}
      <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-3 text-xs">
        <h4 className="font-extrabold text-[var(--text-main)] text-xs uppercase tracking-wider">
          Field Operations Info
        </h4>

        <div className="space-y-2">
          <div className="flex items-center justify-between py-1 border-b border-[var(--border-line)]">
            <span className="text-[var(--text-muted)] flex items-center gap-1.5">
              <Bike className="w-4 h-4 text-[#FF5722]" /> Assigned Vehicle
            </span>
            <span className="font-bold text-[var(--text-main)]">{rider.vehicle}</span>
          </div>

          <div className="flex items-center justify-between py-1 border-b border-[var(--border-line)]">
            <span className="text-[var(--text-muted)] flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#FF5722]" /> Assigned Hub
            </span>
            <span className="font-bold text-[var(--text-main)]">{rider.serviceArea}</span>
          </div>

          <div className="flex items-center justify-between py-1 border-b border-[var(--border-line)]">
            <span className="text-[var(--text-muted)] flex items-center gap-1.5">
              <Award className="w-4 h-4 text-amber-500" /> Partner Rating
            </span>
            <span className="font-bold text-[var(--text-main)]">★ {rider.rating} (Top 5% Courier)</span>
          </div>

          <div className="flex items-center justify-between py-1">
            <span className="text-[var(--text-muted)] flex items-center gap-1.5">
              <Mail className="w-4 h-4 text-blue-500" /> Dispatch Email
            </span>
            <span className="font-mono text-[var(--text-main)]">{rider.email}</span>
          </div>
        </div>
      </div>

      {/* Compliance & Verification Card */}
      <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2.5 text-xs">
        <h4 className="font-extrabold text-[var(--text-main)] text-xs uppercase tracking-wider">
          Compliance & Documents
        </h4>
        <div className="grid grid-cols-2 gap-2">
          <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
            <p className="text-[10px] text-[var(--text-muted)]">Driving License</p>
            <p className="font-bold text-emerald-600 mt-0.5 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" /> Valid till 2031
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
            <p className="text-[10px] text-[var(--text-muted)]">Vehicle Insurance</p>
            <p className="font-bold text-emerald-600 mt-0.5 flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" /> Comprehensive
            </p>
          </div>
        </div>
      </div>

      {/* Demo Identity Switcher for QA Review */}
      <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2 text-xs">
        <h4 className="font-extrabold text-[var(--text-main)] text-xs uppercase tracking-wider flex items-center gap-1.5">
          <RefreshCw className="w-3.5 h-3.5 text-[#FF5722]" /> Switch Demo Rider
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {DEMO_RIDERS.map((dr) => (
            <button
              key={dr.id}
              onClick={() => onSwitchRider(dr)}
              className={`p-2.5 rounded-xl border text-left transition-all ${
                rider.id === dr.id
                  ? 'border-[#FF5722] bg-[#FF5722]/10 font-bold'
                  : 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:border-zinc-400'
              }`}
            >
              <p className="text-xs text-[var(--text-main)] font-extrabold">{dr.fullName}</p>
              <p className="text-[10px] text-[var(--text-muted)]">{dr.vehicle}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Active Device Sessions Card */}
      <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2.5 text-xs">
        <div className="flex items-center justify-between">
          <h4 className="font-extrabold text-[var(--text-main)] text-xs uppercase tracking-wider flex items-center gap-1.5">
            <Laptop className="w-3.5 h-3.5 text-[#FF5722]" /> Active Delivery Sessions
          </h4>
          <button
            type="button"
            onClick={loadSessions}
            disabled={sessionsLoading}
            className="text-[11px] font-bold text-[#FF5722] inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 ${sessionsLoading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
        {sessions.length === 0 ? (
          <p className="text-[11px] text-[var(--text-muted)]">
            {sessionsLoading ? 'Loading active sessions...' : 'Active session managed by WYNKIE Delivery Auth.'}
          </p>
        ) : (
          <div className="space-y-1.5">
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between py-1.5 border-b border-[var(--border-line)] last:border-0">
                <div>
                  <p className="font-bold text-[var(--text-main)]">
                    {s.deviceLabel || s.browserSummary || 'Rider Device'} {s.isCurrent ? '(Current)' : ''}
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)]">{s.portal || 'DELIVERY'} • {s.maskedIp || 'Masked IP'}</p>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    onClick={() => handleRevokeSession(s.id)}
                    className="px-2 py-1 rounded-lg bg-rose-500/10 text-rose-500 font-bold text-[10px]"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Support & Logout */}
      <div className="space-y-2 pt-2">
        <a
          href="tel:1800996543"
          className="w-full py-2.5 px-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-rose-400 text-rose-600 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
        >
          <PhoneCall className="w-4 h-4" />
          <span>24/7 Field Escalation & Safety SOS</span>
        </a>

        <button
          onClick={onLogout}
          className="w-full py-2.5 px-4 rounded-2xl bg-[var(--bg-secondary)] hover:bg-zinc-200 dark:hover:bg-zinc-800 text-[var(--text-muted)] font-bold text-xs flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out Session</span>
        </button>
      </div>
    </div>
  );
}

