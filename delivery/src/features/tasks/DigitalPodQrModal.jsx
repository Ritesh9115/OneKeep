import React, { useState } from 'react';
import { QrCode, X, AlertTriangle, CheckCircle2, ShieldAlert, Sparkles, RefreshCw } from 'lucide-react';

export function DigitalPodQrModal({ task, qrData, onClose, onSimulatePaymentSuccess }) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);

  const handleSimulatePayment = () => {
    setIsSimulating(true);
    setTimeout(() => {
      setIsSimulating(false);
      onSimulatePaymentSuccess(task.id);
      onClose();
    }, 800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-sm rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 shadow-2xl text-[var(--text-main)]">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm leading-tight">Digital POD — UPI QR</h3>
              <p className="text-[11px] text-[var(--text-muted)]">Order: {task.vendorOrderNumber}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Amount Display */}
        <div className="my-4 text-center">
          <p className="text-xs text-[var(--text-muted)] font-medium">Collect Doorstep Payment</p>
          <p className="text-3xl font-black text-[var(--text-main)] tracking-tight">
            ₹{Number(task.orderTotal).toFixed(2)}
          </p>
          <span className="inline-block mt-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-2.5 py-0.5 rounded-full">
            Cashfree Dynamic UPI QR
          </span>
        </div>

        {/* QR Code Presentation Box */}
        <div className="relative p-4 bg-white rounded-xl border-2 border-dashed border-[#FF5722]/30 flex flex-col items-center justify-center shadow-inner">
          {/* Simulated High-Res UPI QR SVG */}
          <div className="w-48 h-48 bg-white p-2 flex items-center justify-center rounded-lg shadow-sm border border-zinc-200">
            <svg viewBox="0 0 100 100" className="w-full h-full text-zinc-900">
              {/* Corner position markers */}
              <rect x="5" y="5" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="4" />
              <rect x="11" y="11" width="13" height="13" fill="currentColor" />
              <rect x="70" y="5" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="4" />
              <rect x="76" y="11" width="13" height="13" fill="currentColor" />
              <rect x="5" y="70" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="4" />
              <rect x="11" y="76" width="13" height="13" fill="currentColor" />
              {/* Simulated QR Payload Matrix */}
              <rect x="35" y="8" width="6" height="6" fill="currentColor" />
              <rect x="45" y="8" width="6" height="6" fill="currentColor" />
              <rect x="55" y="8" width="6" height="6" fill="currentColor" />
              <rect x="35" y="18" width="6" height="6" fill="currentColor" />
              <rect x="50" y="18" width="12" height="6" fill="currentColor" />
              <rect x="35" y="28" width="25" height="6" fill="currentColor" />
              <rect x="10" y="38" width="80" height="4" fill="currentColor" />
              <rect x="10" y="46" width="20" height="6" fill="currentColor" />
              <rect x="35" y="46" width="30" height="6" fill="currentColor" />
              <rect x="70" y="46" width="20" height="6" fill="currentColor" />
              <rect x="10" y="56" width="30" height="6" fill="currentColor" />
              <rect x="50" y="56" width="40" height="6" fill="currentColor" />
              <rect x="35" y="66" width="10" height="28" fill="currentColor" />
              <rect x="50" y="66" width="20" height="10" fill="currentColor" />
              <rect x="75" y="66" width="20" height="28" fill="currentColor" />
              <rect x="50" y="80" width="20" height="14" fill="currentColor" />
              {/* Center Logo */}
              <circle cx="50" cy="50" r="10" fill="#FF5722" />
              <text x="50" y="54" fontSize="10" fontWeight="bold" fill="white" textAnchor="middle">W</text>
            </svg>
          </div>
          <p className="mt-2 text-[10px] text-zinc-500 font-mono">
            ID: {qrData?.qrCodeId || 'cf_pod_live_qr'} • Valid for 15m
          </p>
        </div>

        {/* Strict Cash Prohibition Banner */}
        <div className="mt-3 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="text-[11px] leading-tight">
            <strong>CASH STRICTLY PROHIBITED:</strong> Ask customer to scan using Google Pay, PhonePe, Paytm, or any UPI app.
          </div>
        </div>

        {/* Action Controls & Simulation */}
        <div className="mt-4 flex flex-col gap-2">
          <button
            onClick={handleSimulatePayment}
            disabled={isSimulating}
            className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all active:scale-[0.98]"
          >
            {isSimulating ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>Confirm Webhook Payment Received</span>
          </button>

          <button
            onClick={onClose}
            className="w-full py-2 px-3 rounded-xl bg-[var(--bg-secondary)] hover:bg-zinc-200 dark:hover:bg-zinc-800 text-[var(--text-muted)] text-xs font-semibold"
          >
            Close QR Window
          </button>
        </div>
      </div>
    </div>
  );
}

