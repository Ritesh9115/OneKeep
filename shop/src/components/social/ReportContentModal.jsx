// =========================================================================
// WYNKIE — Content Moderation Report Modal
// Submits structured abuse/policy reports to POST /api/v1/moderation/reports
// =========================================================================

import React, { useState, useEffect } from 'react';
import { X, Flag, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { socialService } from '../../services/api/socialService';
import { useAuth } from '../../context/AuthContext';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../ui/OverlayPortal';

const REPORT_REASONS = [
  { value: 'SPAM', label: 'Spam or misleading content', desc: 'Repetitive links, fake engagement, or unsolicited ads' },
  { value: 'FRAUD', label: 'Scam, fraud, or deceptive pricing', desc: 'Misleading offers, phishing, or dishonest claims' },
  { value: 'COUNTERFEIT', label: 'Counterfeit or unsafe goods', desc: 'Fake branded products or expired/hazardous items' },
  { value: 'HARASSMENT', label: 'Harassment or bullying', desc: 'Targeted abuse, threats, or intimidation' },
  { value: 'HATE_SPEECH', label: 'Hate speech or symbols', desc: 'Discrimination or demeaning attacks on protected groups' },
  { value: 'INAPPROPRIATE_CONTENT', label: 'Inappropriate or unsafe media', desc: 'Explicit, graphic, or policy-violating imagery' },
  { value: 'OTHER', label: 'Something else', desc: 'Other neighborhood safety or community concern' },
];

export const ReportContentModal = ({
  isOpen,
  onClose,
  targetType = 'SOCIAL_POST',
  targetId,
  targetLabel = 'this content',
  onReported,
}) => {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [reasonCategory, setReasonCategory] = useState('SPAM');
  const [details, setDetails] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedState, setSubmittedState] = useState(null);

  const { zIndex } = useBodyScrollLock(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setReasonCategory('SPAM');
      setDetails('');
      setError('');
      setSubmittedState(null);
      setIsSubmitting(false);
    }
  }, [isOpen, targetId, targetType]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (!targetId) {
      setError('Cannot submit report: missing item identifier.');
      return;
    }
    setIsSubmitting(true);
    setError('');
    try {
      const res = await socialService.submitReport({
        targetType,
        targetId,
        reasonCategory,
        details: details.trim() || null,
      });
      setSubmittedState({
        isDuplicate: Boolean(res?.isDuplicate),
      });
      onReported?.(res);
    } catch (err) {
      setError(err?.message || 'Unable to submit report right now. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150 overflow-hidden"
        style={{ zIndex }}
        onClick={onClose}
        data-lenis-prevent
      >
        <div
          className="w-full sm:max-w-md bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88dvh] overflow-hidden overscroll-contain"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label="Report content"
        >
        {/* Header */}
        <div className="p-4 border-b border-[var(--border-line)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
              <Flag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display font-bold text-sm text-[var(--text-main)]">Report Content</h3>
              <p className="text-[11px] text-[var(--text-muted)] truncate max-w-[230px]">
                Reporting {targetLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
            aria-label="Close report modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        {submittedState ? (
          <div className="p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-sm text-[var(--text-main)]">
                {submittedState.isDuplicate ? 'Already Reported' : 'Report Received'}
              </h4>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {submittedState.isDuplicate
                  ? 'You have already submitted a report for this item. Our moderation team is reviewing it.'
                  : 'Thank you for helping keep WYNKIE safe. Our moderation team will review your report.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3">
            <p className="text-xs text-[var(--text-muted)] font-medium">
              Why are you reporting this? Your report stays confidential from the creator.
            </p>

            <div className="space-y-1.5">
              {REPORT_REASONS.map((reason) => {
                const selected = reasonCategory === reason.value;
                return (
                  <label
                    key={reason.value}
                    className={`flex items-start gap-2.5 p-2.5 rounded-2xl border cursor-pointer transition-all ${
                      selected
                        ? 'bg-rose-500/5 border-rose-500/40'
                        : 'bg-[var(--bg-secondary)]/40 border-[var(--border-line)] hover:border-[var(--brand-primary)]/40'
                    }`}
                  >
                    <input
                      type="radio"
                      name="reasonCategory"
                      value={reason.value}
                      checked={selected}
                      onChange={() => setReasonCategory(reason.value)}
                      className="mt-1 accent-rose-500"
                    />
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-[var(--text-main)]">
                        {reason.label}
                      </span>
                      <span className="block text-[11px] text-[var(--text-muted)]">
                        {reason.desc}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                Additional context (optional)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Share helpful details for our moderation team..."
                className="w-full rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] p-2.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] resize-none"
              />
            </div>

            {error && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="flex-1 py-2.5 rounded-xl border border-[var(--border-line)] text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Flag className="w-3.5 h-3.5" />}
                <span>Submit Report</span>
              </button>
            </div>
          </form>
        )}
      </div>
      </div>
    </OverlayPortal>
  );
};

export default ReportContentModal;
