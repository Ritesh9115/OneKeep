import React from 'react';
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
  AlertCircle
} from 'lucide-react';
import { DEMO_RIDERS } from '../../services/api/deliveryApi';

export function RiderProfile({ rider, onSwitchRider, onLogout }) {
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

