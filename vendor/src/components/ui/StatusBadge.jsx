import React from 'react';
import { CheckCircle2, Clock, AlertTriangle, XCircle, ShieldCheck } from 'lucide-react';

const STATUS_STYLES = {
  ACTIVE: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  APPROVED: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  VERIFIED: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  SUBMITTED: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  PENDING_VERIFICATION: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  PENDING_REVIEW: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  DRAFT: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30',
  ACTION_REQUIRED: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
  REJECTED: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
  SUSPENDED: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
};

export function StatusBadge({ status, label, className = '' }) {
  const normalized = String(status || 'DRAFT').toUpperCase();
  const style = STATUS_STYLES[normalized] || STATUS_STYLES.DRAFT;
  const displayLabel = label || normalized.replace(/_/g, ' ');

  const Icon =
    normalized === 'ACTIVE' || normalized === 'APPROVED' || normalized === 'VERIFIED'
      ? CheckCircle2
      : normalized === 'REJECTED' || normalized === 'SUSPENDED'
      ? XCircle
      : normalized === 'ACTION_REQUIRED'
      ? AlertTriangle
      : Clock;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${style} ${className}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{displayLabel}</span>
    </span>
  );
}

export function VerifiedBadge() {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
      <ShieldCheck className="w-3 h-3" />
      <span>VERIFIED</span>
    </span>
  );
}
