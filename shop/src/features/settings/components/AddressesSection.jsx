// =========================================================================
// WYNKIE — Settings Section B: Delivery & Billing Address Book
// Connects exclusively to caller-owned /users/me/addresses endpoints.
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  MapPin,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Navigation,
  Home,
  Briefcase,
  Tag,
  X,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { userService } from '../../../services/api/userService';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';

const LABEL_PRESETS = ['Home', 'Office', 'Other'];

const EMPTY_FORM = {
  addressLabel: 'Home',
  customLabel: '',
  recipientName: '',
  recipientPhone: '',
  addressLine1: '',
  addressLine2: '',
  landmark: '',
  city: '',
  state: '',
  postalCode: '',
  countryCode: 'IN',
  latitude: '',
  longitude: '',
  isDefaultDelivery: false,
};

function getLabelIcon(label) {
  const lower = String(label || '').toLowerCase();
  if (lower === 'home') return Home;
  if (lower === 'office' || lower === 'work') return Briefcase;
  return Tag;
}

export const AddressesSection = ({ onBanner }) => {
  const { user } = useAuth();
  const [addresses, setAddresses] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  // Add / Edit modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isLocating, setIsLocating] = useState(false);

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const closeFormModal = useCallback(() => {
    setIsFormOpen(false);
    setEditingAddress(null);
    setFormError('');
  }, []);

  const closeDeleteModal = useCallback(() => {
    setDeleteTarget(null);
  }, []);

  const { zIndex: formZIndex } = useBodyScrollLock(isFormOpen, closeFormModal);
  const { zIndex: deleteZIndex } = useBodyScrollLock(Boolean(deleteTarget), closeDeleteModal);

  const loadAddresses = useCallback(async (signal) => {
    setIsLoading(true);
    setError('');
    try {
      const items = await userService.listAddresses(signal);
      setAddresses(Array.isArray(items) ? items : []);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Unable to load your saved addresses.');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadAddresses(controller.signal);
    return () => controller.abort();
  }, [loadAddresses]);

  const openAddModal = () => {
    setEditingAddress(null);
    setForm({
      ...EMPTY_FORM,
      recipientName: user?.fullName || user?.displayName || '',
      recipientPhone: user?.phoneNumber || '',
      isDefaultDelivery: addresses.length === 0,
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditModal = (addr) => {
    const existingLabel = addr.addressLabel || 'Home';
    const isPreset = LABEL_PRESETS.includes(existingLabel);
    setEditingAddress(addr);
    setForm({
      addressLabel: isPreset ? existingLabel : 'Other',
      customLabel: isPreset ? '' : existingLabel,
      recipientName: addr.recipientName || '',
      recipientPhone: addr.recipientPhone || '',
      addressLine1: addr.addressLine1 || '',
      addressLine2: addr.addressLine2 || '',
      landmark: addr.landmark || '',
      city: addr.city || '',
      state: addr.state || '',
      postalCode: addr.postalCode || '',
      countryCode: addr.countryCode || 'IN',
      latitude: addr.latitude != null ? String(addr.latitude) : '',
      longitude: addr.longitude != null ? String(addr.longitude) : '',
      isDefaultDelivery: Boolean(addr.isDefaultDelivery),
    });
    setFormError('');
    setIsFormOpen(true);
  };

  const handleUseGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFormError('Geolocation is not supported in this browser.');
      return;
    }
    setIsLocating(true);
    setFormError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          latitude: Number(pos.coords.latitude).toFixed(6),
          longitude: Number(pos.coords.longitude).toFixed(6),
        }));
        setIsLocating(false);
      },
      (geoErr) => {
        setFormError(geoErr?.message || 'Location permission was declined. Enter address manually.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    setFormError('');

    const resolvedLabel =
      form.addressLabel === 'Other' && form.customLabel.trim()
        ? form.customLabel.trim()
        : form.addressLabel;

    if (!form.recipientName.trim() || !form.recipientPhone.trim()) {
      setFormError('Recipient name and phone number are required.');
      return;
    }
    if (!form.addressLine1.trim() || !form.city.trim() || !form.state.trim() || !form.postalCode.trim()) {
      setFormError('Street address, city, state, and postal code are required.');
      return;
    }
    if (form.countryCode === 'IN' && !/^\d{6}$/.test(form.postalCode.trim())) {
      setFormError('Please enter a valid 6-digit Indian PIN code.');
      return;
    }

    const payload = {
      addressLabel: resolvedLabel,
      recipientName: form.recipientName.trim(),
      recipientPhone: form.recipientPhone.trim(),
      addressLine1: form.addressLine1.trim(),
      addressLine2: form.addressLine2.trim() || null,
      landmark: form.landmark.trim() || null,
      city: form.city.trim(),
      state: form.state.trim(),
      postalCode: form.postalCode.trim(),
      countryCode: (form.countryCode || 'IN').trim().toUpperCase(),
      isDefaultDelivery: Boolean(form.isDefaultDelivery),
      ...(form.latitude !== '' && form.longitude !== ''
        ? { latitude: Number(form.latitude), longitude: Number(form.longitude) }
        : {}),
    };

    setIsSaving(true);
    try {
      if (editingAddress) {
        await userService.updateAddress(editingAddress.id, payload);
        onBanner?.({ type: 'success', text: 'Address updated.' });
      } else {
        await userService.createAddress(payload);
        onBanner?.({ type: 'success', text: 'New delivery address saved.' });
      }
      await loadAddresses();
      closeFormModal();
    } catch (err) {
      setFormError(err?.message || 'Failed to save address.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSetDefault = async (addressId) => {
    setBusyId(addressId);
    setError('');
    try {
      await userService.updateAddress(addressId, { isDefaultDelivery: true });
      await loadAddresses();
      onBanner?.({ type: 'success', text: 'Default delivery address updated.' });
    } catch (err) {
      setError(err?.message || 'Could not update default address.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setError('');
    try {
      await userService.deleteAddress(deleteTarget.id);
      await loadAddresses();
      closeDeleteModal();
      onBanner?.({ type: 'success', text: 'Address removed from address book.' });
    } catch (err) {
      setError(err?.message || 'Could not delete address.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="settings-section-addresses">
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Saved Delivery Addresses</span>
            </h3>
            <p className="text-[11px] text-[var(--text-muted)] pt-0.5">
              Existing orders keep their original snapshot even if you edit or delete an address here.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddModal}
            className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs hover:opacity-95"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Address</span>
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-medium flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => loadAddresses()}
              className="px-2.5 py-1 rounded-lg bg-rose-500/15 font-bold flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="py-10 flex flex-col items-center justify-center text-[var(--text-muted)] text-xs gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--brand-primary)]" />
            <span>Loading addresses...</span>
          </div>
        ) : addresses.length === 0 ? (
          <div className="py-10 text-center space-y-2 text-xs text-[var(--text-muted)]">
            <div className="w-11 h-11 rounded-2xl bg-[var(--bg-secondary)] flex items-center justify-center mx-auto text-[var(--brand-primary)]">
              <MapPin className="w-5 h-5" />
            </div>
            <p className="font-bold text-sm text-[var(--text-main)]">No Saved Addresses</p>
            <p className="max-w-sm mx-auto">
              Save your home, office, or neighbourhood drop-off spot for faster checkout.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {addresses.map((addr) => {
              const Icon = getLabelIcon(addr.addressLabel);
              const isBusy = busyId === addr.id;
              return (
                <div
                  key={addr.id}
                  className={`p-4 rounded-2xl border transition-colors text-xs ${
                    addr.isDefaultDelivery
                      ? 'border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/5'
                      : 'border-[var(--border-line)] bg-[var(--bg-secondary)]/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-line)] font-bold text-[var(--text-main)]">
                          <Icon className="w-3 h-3 text-[var(--brand-primary)]" />
                          <span>{addr.addressLabel || 'Address'}</span>
                        </span>
                        {addr.isDefaultDelivery && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 text-[10px] font-extrabold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>DEFAULT</span>
                          </span>
                        )}
                      </div>

                      <p className="font-bold text-[var(--text-main)] pt-0.5">
                        {addr.recipientName} <span className="font-normal text-[var(--text-muted)]">• {addr.recipientPhone}</span>
                      </p>
                      <p className="text-[var(--text-main)] leading-relaxed">
                        {addr.addressLine1}
                        {addr.landmark ? `, Near ${addr.landmark}` : ''}
                      </p>
                      {addr.addressLine2 && (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Delivery instructions: {addr.addressLine2}
                        </p>
                      )}
                      <p className="text-[var(--text-muted)]">
                        {addr.city}, {addr.state} — {addr.postalCode} ({addr.countryCode || 'IN'})
                      </p>
                      {addr.latitude != null && addr.longitude != null && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 font-semibold">
                          <Navigation className="w-2.5 h-2.5" />
                          <span>GPS coordinates verified</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0">
                      {!addr.isDefaultDelivery && (
                        <button
                          type="button"
                          onClick={() => handleSetDefault(addr.id)}
                          disabled={isBusy}
                          className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-line)] font-semibold text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 disabled:opacity-50"
                        >
                          {isBusy ? 'Saving...' : 'Set Default'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(addr)}
                        className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--brand-primary)]"
                        aria-label={`Edit ${addr.addressLabel || 'address'}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(addr)}
                        className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-rose-500"
                        aria-label={`Delete ${addr.addressLabel || 'address'}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Address Dialog */}
      {isFormOpen && (
        <OverlayPortal>
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden"
            style={{ zIndex: formZIndex }}
            onClick={closeFormModal}
            role="dialog"
            aria-modal="true"
            aria-label={editingAddress ? 'Edit delivery address' : 'Add delivery address'}
            data-lenis-prevent
          >
            <div
              className="w-full sm:max-w-lg bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-line)] shrink-0">
              <h3 className="font-display font-extrabold text-base text-[var(--text-main)]">
                {editingAddress ? 'Edit Delivery Address' : 'Add Delivery Address'}
              </h3>
              <button
                type="button"
                onClick={closeFormModal}
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
                aria-label="Close address dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form id="address-book-form" onSubmit={handleSaveAddress} className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-3.5 text-xs">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Label Presets */}
              <div>
                <span className="font-semibold block mb-1.5 text-[var(--text-main)]">Address Label</span>
                <div className="flex flex-wrap gap-2">
                  {LABEL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, addressLabel: preset }))}
                      className={`px-3.5 py-1.5 rounded-xl font-bold border transition-colors ${
                        form.addressLabel === preset
                          ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]'
                          : 'bg-[var(--bg-secondary)] text-[var(--text-main)] border-[var(--border-line)]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                {form.addressLabel === 'Other' && (
                  <input
                    type="text"
                    value={form.customLabel}
                    onChange={(e) => setForm((prev) => ({ ...prev, customLabel: e.target.value }))}
                    placeholder="Custom label (e.g., Parents Home)"
                    className="mt-2 w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Recipient Name</label>
                  <input
                    type="text"
                    value={form.recipientName}
                    onChange={(e) => setForm((prev) => ({ ...prev, recipientName: e.target.value }))}
                    placeholder="Full name"
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                    required
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Recipient Phone</label>
                  <input
                    type="tel"
                    value={form.recipientPhone}
                    onChange={(e) => setForm((prev) => ({ ...prev, recipientPhone: e.target.value }))}
                    placeholder="+919876543210"
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1">Flat / House No., Building, Street</label>
                <input
                  type="text"
                  value={form.addressLine1}
                  onChange={(e) => setForm((prev) => ({ ...prev, addressLine1: e.target.value }))}
                  placeholder="House 42, 12th Main, HAL 2nd Stage"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                  required
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Delivery Instructions (Optional)</label>
                <input
                  type="text"
                  value={form.addressLine2}
                  onChange={(e) => setForm((prev) => ({ ...prev, addressLine2: e.target.value }))}
                  placeholder="Leave at reception / Ring bell twice"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Landmark (Optional)</label>
                <input
                  type="text"
                  value={form.landmark}
                  onChange={(e) => setForm((prev) => ({ ...prev, landmark: e.target.value }))}
                  placeholder="Opposite Metro Pillar 42"
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold block mb-1">City</label>
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm((prev) => ({ ...prev, city: e.target.value }))}
                    placeholder="Bengaluru"
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                    required
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">State</label>
                  <input
                    type="text"
                    value={form.state}
                    onChange={(e) => setForm((prev) => ({ ...prev, state: e.target.value }))}
                    placeholder="Karnataka"
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                    required
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">PIN / Postal Code</label>
                  <input
                    type="text"
                    value={form.postalCode}
                    onChange={(e) => setForm((prev) => ({ ...prev, postalCode: e.target.value }))}
                    placeholder="560038"
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                    required
                  />
                </div>
              </div>

              {/* Serviceability GPS assist */}
              <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/70 border border-[var(--border-line)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold block text-[var(--text-main)]">Location Serviceability Pin</span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {form.latitude && form.longitude
                      ? `Pinned at ${form.latitude}, ${form.longitude}`
                      : 'Optional: pin exact GPS coordinates for hyperlocal delivery radius matching'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleUseGps}
                  disabled={isLocating}
                  className="px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] font-bold text-[var(--brand-primary)] flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isLocating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5" />}
                  <span>{isLocating ? 'Detecting...' : 'Detect GPS'}</span>
                </button>
              </div>

              <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.isDefaultDelivery}
                  onChange={(e) => setForm((prev) => ({ ...prev, isDefaultDelivery: e.target.checked }))}
                  className="w-4 h-4 accent-[var(--brand-primary)]"
                />
                <span className="font-semibold text-[var(--text-main)]">Set as my default delivery address</span>
              </label>
            </form>

            <div className="px-5 py-4 border-t border-[var(--border-line)] flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={closeFormModal}
                className="px-4 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-xs font-bold text-[var(--text-main)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="address-book-form"
                disabled={isSaving}
                className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSaving ? 'Saving...' : editingAddress ? 'Update Address' : 'Save Address'}</span>
              </button>
            </div>
          </div>
        </div>
        </OverlayPortal>
      )}

      {/* Delete Confirmation Dialog */}
      {deleteTarget && (
        <OverlayPortal>
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-hidden"
            style={{ zIndex: deleteZIndex }}
            onClick={closeDeleteModal}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm address deletion"
            data-lenis-prevent
          >
            <div
              className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-2xl space-y-4 text-xs max-h-[85dvh] overflow-y-auto overscroll-contain"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-1">
                <h4 className="font-display font-extrabold text-base text-[var(--text-main)]">
                  Delete {deleteTarget.addressLabel || 'Saved'} Address?
                </h4>
                <p className="text-[var(--text-muted)] leading-relaxed">
                  Active and past orders keep their saved address snapshot.{' '}
                  {deleteTarget.isDefaultDelivery
                    ? 'If another address is available, WYNKIE will automatically promote it to default.'
                    : 'This action removes the address from future checkouts.'}
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  disabled={isDeleting}
                  className="px-4 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] font-bold text-[var(--text-main)]"
                >
                  Keep Address
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isDeleting ? 'Deleting...' : 'Delete Address'}</span>
                </button>
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}
    </div>
  );
};

export default AddressesSection;
