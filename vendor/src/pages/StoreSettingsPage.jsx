import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Save, CheckCircle2, AlertCircle } from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { vendorService } from '../services/api/vendorService';
import { verticalService } from '../services/api/verticalService';
import { getBusinessTypeMeta } from '../constants/businessTypes';
import { StatusBadge } from '../components/ui/StatusBadge';
import { VendorSecuritySessionsPanel } from '../components/VendorSecuritySessionsPanel';

export function StoreSettingsPage() {
  const { activeVendorId } = useVendor();
  const queryClient = useQueryClient();

  const [form, setForm] = useState({
    tradeName: '',
    description: '',
    primaryContactName: '',
    primaryContactEmail: '',
    primaryContactPhone: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const vendorQuery = useQuery({
    queryKey: ['vendor-detail', activeVendorId],
    queryFn: ({ signal }) => vendorService.getVendor(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId),
  });

  const capabilitiesQuery = useQuery({
    queryKey: ['vendor-capabilities', activeVendorId],
    queryFn: () => verticalService.getCapabilities(activeVendorId),
    enabled: Boolean(activeVendorId),
  });

  useEffect(() => {
    const v = vendorQuery.data;
    if (!v) return;
    setForm({
      tradeName: v.tradeName || '',
      description: v.description || '',
      primaryContactName: v.primaryContactName || '',
      primaryContactEmail: v.primaryContactEmail || '',
      primaryContactPhone: v.primaryContactPhone || '',
    });
  }, [vendorQuery.data]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!activeVendorId) return;
    setError('');
    setSavedMsg('');
    setSaving(true);
    try {
      await vendorService.updateVendorProfile(activeVendorId, {
        tradeName: form.tradeName.trim(),
        description: form.description.trim(),
        primaryContactName: form.primaryContactName.trim(),
        primaryContactEmail: form.primaryContactEmail.trim(),
        primaryContactPhone: form.primaryContactPhone.trim(),
      });
      setSavedMsg('Store profile updated.');
      await queryClient.invalidateQueries({ queryKey: ['vendor-detail', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Unable to update store settings.');
    } finally {
      setSaving(false);
    }
  };

  if (!activeVendorId) {
    return (
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 text-sm text-[var(--text-muted)]">
        Select a verified store to manage Store Settings.
      </div>
    );
  }

  if (vendorQuery.isLoading) {
    return <div className="h-64 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />;
  }

  const vendor = vendorQuery.data;
  const businessMeta = getBusinessTypeMeta(vendor?.businessType);

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl sm:text-2xl">Store Settings</h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Update public storefront details and contact information.
          </p>
        </div>
        <StatusBadge status={vendor?.verificationStatus || vendor?.status} />
      </div>

      {/* Post-KYC Locked Identity Section */}
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
        <div className="flex items-center gap-2 text-xs font-bold text-amber-600">
          <Lock className="w-4 h-4" />
          <span>Verified Legal Identity (Locked Post-KYC)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/60">
            <p className="text-[var(--text-muted)]">Legal Name</p>
            <p className="font-bold mt-1">{vendor?.legalName}</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/60">
            <p className="text-[var(--text-muted)]">Business Type</p>
            <p className="font-bold mt-1">{businessMeta.label}</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/60">
            <p className="text-[var(--text-muted)]">Tax Identifier</p>
            <p className="font-bold mt-1">{vendor?.taxIdentifier || 'Not provided'}</p>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {savedMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ss-trade-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
              Trade / Display Name
            </label>
            <input
              id="ss-trade-name"
              type="text"
              required
              value={form.tradeName}
              onChange={(e) => setForm((p) => ({ ...p, tradeName: e.target.value }))}
              className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
            />
          </div>
          <div>
            <label htmlFor="ss-contact-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
              Primary Contact Name
            </label>
            <input
              id="ss-contact-name"
              type="text"
              required
              value={form.primaryContactName}
              onChange={(e) => setForm((p) => ({ ...p, primaryContactName: e.target.value }))}
              className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
            />
          </div>
          <div>
            <label htmlFor="ss-contact-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
              Primary Contact Email
            </label>
            <input
              id="ss-contact-email"
              type="email"
              required
              value={form.primaryContactEmail}
              onChange={(e) => setForm((p) => ({ ...p, primaryContactEmail: e.target.value }))}
              className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
            />
          </div>
          <div>
            <label htmlFor="ss-contact-phone" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
              Primary Contact Phone
            </label>
            <input
              id="ss-contact-phone"
              type="tel"
              required
              value={form.primaryContactPhone}
              onChange={(e) => setForm((p) => ({ ...p, primaryContactPhone: e.target.value }))}
              className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ss-desc" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
            Store Description
          </label>
          <textarea
            id="ss-desc"
            rows={3}
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Save Store Profile'}</span>
          </button>
        </div>
      </form>

      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold">Multi-Vertical Capabilities</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Request additional verticals (Food & Beverage, Services, Rentals). New verticals require Admin approval before activation.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(capabilitiesQuery.data?.capabilities || []).map((cap) => (
            <div
              key={cap.vertical}
              className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-between gap-2"
            >
              <div>
                <p className="text-xs font-bold">{cap.vertical}</p>
                <p className="text-[11px] text-[var(--text-muted)]">{cap.status}</p>
              </div>
              {cap.status === 'NOT_ENABLED' || cap.status === 'REJECTED' ? (
                <button
                  type="button"
                  onClick={async () => {
                    await verticalService.requestCapability(activeVendorId, { vertical: cap.vertical });
                    await queryClient.invalidateQueries({ queryKey: ['vendor-capabilities', activeVendorId] });
                  }}
                  className="px-2.5 py-1 rounded-xl bg-[#FF5722] text-white text-[11px] font-bold"
                >
                  Request
                </button>
              ) : (
                <StatusBadge status={cap.status} />
              )}
            </div>
          ))}
        </div>
      </div>

      <VendorSecuritySessionsPanel />
    </div>
  );
}
