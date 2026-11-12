// =========================================================================
// WYNKIE — Settings Section E: Notification Preferences Matrix
// Syncs real multi-channel preferences (IN_APP, PUSH, EMAIL, SMS) across
// Orders, Deliveries, DMs (Messages), Social, Promotions, and Statutory Security.
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import { Bell, ShieldCheck, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { notificationService } from '../../../services/api/notificationService';

const CHANNELS = [
  { key: 'IN_APP', label: 'In-App' },
  { key: 'PUSH', label: 'Push' },
  { key: 'EMAIL', label: 'Email' },
  { key: 'SMS', label: 'SMS' },
];

const CATEGORIES = [
  {
    key: 'ORDERS',
    title: 'Order Alerts',
    description: 'Order confirmations, vendor preparation, invoices & cancellations',
  },
  {
    key: 'DELIVERIES',
    title: 'Delivery Alerts',
    description: 'Live partner dispatch, arrival ETA & delivery confirmation updates',
  },
  {
    key: 'MESSAGES',
    title: 'DM Notifications',
    description: 'New direct messages from local stores and WYNKIE members',
  },
  {
    key: 'SOCIAL',
    title: 'Social Notifications',
    description: 'Likes, comments, follow requests & creator replies',
  },
  {
    key: 'MARKETING',
    title: 'Promotional Notifications',
    description: 'Neighbourhood drops, verified shop offers & coupon alerts',
  },
];

export const NotificationsSection = ({ onBanner }) => {
  const [prefMap, setPrefMap] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingKey, setSavingKey] = useState('');

  const loadPreferences = useCallback(async (signal) => {
    setIsLoading(true);
    setError('');
    try {
      const data = await notificationService.getPreferences(signal, { includeExtended: true });
      const items = Array.isArray(data?.preferences) ? data.preferences : [];
      const nextMap = {};
      for (const item of items) {
        if (item?.channel && item?.category) {
          nextMap[`${item.channel}:${item.category}`] = Boolean(item.isEnabled);
        }
      }
      setPrefMap(nextMap);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Unable to load notification preferences.');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadPreferences(controller.signal);
    return () => controller.abort();
  }, [loadPreferences]);

  const handleToggle = async (channel, category) => {
    const key = `${channel}:${category}`;
    const currentValue = key in prefMap ? prefMap[key] : true;
    const nextValue = !currentValue;

    setPrefMap((prev) => ({ ...prev, [key]: nextValue }));
    setSavingKey(key);
    setError('');

    try {
      await notificationService.updatePreferences({
        preferences: [{ channel, category, isEnabled: nextValue }],
      });
      onBanner?.({ type: 'success', text: 'Notification preference saved.' });
    } catch (err) {
      setPrefMap((prev) => ({ ...prev, [key]: currentValue }));
      const msg = err?.message || 'Could not save notification preference.';
      setError(msg);
      onBanner?.({ type: 'error', text: msg });
    } finally {
      setSavingKey('');
    }
  };

  return (
    <div className="space-y-4" data-testid="settings-section-notifications">
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Notification Channels</span>
            </h3>
            <p className="text-[11px] text-[var(--text-muted)] pt-0.5">
              Choose how WYNKIE notifies you across activity categories.
            </p>
          </div>
          {savingKey && (
            <span className="text-[11px] text-[var(--brand-primary)] font-semibold flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Saving...</span>
            </span>
          )}
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-medium flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => loadPreferences()}
              className="px-2.5 py-1 rounded-lg bg-rose-500/15 font-bold flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-primary)]" />
            <span>Loading your preferences...</span>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-line)] text-xs">
            {CATEGORIES.map((cat) => (
              <div
                key={cat.key}
                className="py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="space-y-0.5 max-w-sm">
                  <span className="font-bold text-[var(--text-main)] block">{cat.title}</span>
                  <span className="text-[11px] text-[var(--text-muted)] leading-snug block">
                    {cat.description}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {CHANNELS.map((ch) => {
                    const key = `${ch.key}:${cat.key}`;
                    const enabled = key in prefMap ? prefMap[key] : true;
                    const isSavingThis = savingKey === key;

                    return (
                      <button
                        key={key}
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`${cat.title} ${ch.label}`}
                        disabled={Boolean(savingKey)}
                        onClick={() => handleToggle(ch.key, cat.key)}
                        className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all disabled:opacity-60 ${
                          enabled
                            ? 'bg-[var(--brand-primary)]/12 border-[var(--brand-primary)]/40 text-[var(--brand-primary)]'
                            : 'bg-[var(--bg-secondary)] border-[var(--border-line)] text-[var(--text-muted)]'
                        }`}
                      >
                        {isSavingThis ? '...' : ch.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Statutory Security Lock Notice */}
        <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/70 border border-[var(--border-line)] text-[11px] text-[var(--text-muted)] flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-[var(--text-main)] block">
              Account &amp; Security Alerts Always Protected
            </span>
            <span>
              Critical security emails and in-app alerts (password resets, password updates, and sensitive contact verification) cannot be disabled.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default NotificationsSection;
