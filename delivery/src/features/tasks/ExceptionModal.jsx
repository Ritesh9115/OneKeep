import React, { useState } from 'react';
import { AlertTriangle, X, ShieldX, Check } from 'lucide-react';

const EXCEPTION_REASONS = [
  { id: 'CUSTOMER_REFUSED_AT_DOORSTEP', label: 'Customer Refused Delivery at Doorstep' },
  { id: 'CUSTOMER_UNREACHABLE', label: 'Customer Unreachable (Called 3+ times)' },
  { id: 'INCORRECT_ADDRESS', label: 'Incorrect / Unlocatable Address' },
  { id: 'DAMAGED_PACKAGE', label: 'Damaged or Compromised Package' },
  { id: 'DOOR_LOCKED', label: 'Premises Closed / Door Locked' },
];

export function ExceptionModal({ task, onClose, onConfirmException }) {
  const [selectedReason, setSelectedReason] = useState(EXCEPTION_REASONS[0].id);
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setTimeout(() => {
      setIsSubmitting(false);
      onConfirmException(task.id, selectedReason, notes);
      onClose();
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-sm rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 shadow-2xl text-[var(--text-main)]">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-rose-500/10 text-rose-600 flex items-center justify-center">
              <ShieldX className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm leading-tight">Report Delivery Issue</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Order:{' '}
                {task.vendorOrderNumber ||
                  task.shipment?.vendorOrder?.vendorOrderNumber ||
                  task.shipment?.vendorOrder?.orderNumber ||
                  task.taskNumber}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 my-3">
          <div>
            <label className="block text-xs font-bold text-[var(--text-muted)] mb-2">
              SELECT FAILURE REASON
            </label>
            <div className="space-y-2">
              {EXCEPTION_REASONS.map((r) => (
                <label
                  key={r.id}
                  className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer text-xs transition-colors ${
                    selectedReason === r.id
                      ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300 font-bold'
                      : 'border-[var(--border-line)] bg-[var(--bg-main)] text-[var(--text-muted)]'
                  }`}
                >
                  <span>{r.label}</span>
                  <input
                    type="radio"
                    name="reason"
                    value={r.id}
                    checked={selectedReason === r.id}
                    onChange={() => setSelectedReason(r.id)}
                    className="sr-only"
                  />
                  {selectedReason === r.id && <Check className="w-4 h-4 text-rose-600" />}
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">
              ADDITIONAL NOTES / EVIDENCE
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Provide exact details for audit and returns initiation..."
              className="w-full text-xs p-2.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] focus:outline-none focus:ring-1 focus:ring-rose-500"
            />
          </div>

          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-[11px]">
            Package will be flagged for reverse-logistics return to vendor branch.
          </div>

          <div className="flex flex-col gap-2 pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-rose-600/20 transition-all active:scale-[0.98]"
            >
              <AlertTriangle className="w-4 h-4" />
              <span>Confirm Delivery Refusal / Return</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 px-3 rounded-xl bg-[var(--bg-secondary)] hover:bg-zinc-200 dark:hover:bg-zinc-800 text-[var(--text-muted)] text-xs font-semibold"
            >
              Back to Task
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

