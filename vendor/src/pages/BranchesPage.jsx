import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MapPin,
  Plus,
  Clock,
  CalendarOff,
  CheckCircle2,
  AlertCircle,
  Edit3,
  Power,
  Crosshair,
} from 'lucide-react';
import { requestBrowserLocation } from '../lib/geolocation';
import { useVendor } from '../context/VendorContext';
import { branchService } from '../services/api/branchService';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

const EMPTY_BRANCH = {
  name: '',
  code: '',
  addressLine1: '',
  city: '',
  state: '',
  postalCode: '',
  latitude: '28.6139',
  longitude: '77.2090',
  isPickupEnabled: true,
  isDeliveryEnabled: true,
};

export function BranchesPage() {
  const { vendorId: paramVendorId } = useParams();
  const { activeVendorId, activeVendorScope, refetchBranches } = useVendor();
  const queryClient = useQueryClient();

  const targetVendorId = paramVendorId || activeVendorId;

  const [showCreate, setShowCreate] = useState(false);
  const [editingBranch, setEditingBranch] = useState(null);
  const [branchForm, setBranchForm] = useState(EMPTY_BRANCH);
  const [closureTarget, setClosureTarget] = useState(null);
  const [closureForm, setClosureForm] = useState({ startAt: '', endAt: '', reason: '' });
  const [hoursTarget, setHoursTarget] = useState(null);
  const [hoursTime, setHoursTime] = useState({ openTime: '09:00', closeTime: '21:00' });
  const [toggleConfirmBranch, setToggleConfirmBranch] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const branchesQuery = useQuery({
    queryKey: ['vendor-branches', targetVendorId],
    queryFn: ({ signal }) => branchService.listVendorBranches(targetVendorId, { signal }),
    enabled: Boolean(targetVendorId),
  });

  const branches = Array.isArray(branchesQuery.data) ? branchesQuery.data : [];
  const filteredBranches =
    activeVendorScope && activeVendorScope.vendorId === targetVendorId && activeVendorScope.isAllBranches === false
      ? branches.filter((b) => (activeVendorScope.branchIds || []).includes(b.id))
      : branches;

  const refreshBranches = async () => {
    await queryClient.invalidateQueries({ queryKey: ['vendor-branches', targetVendorId] });
    refetchBranches?.();
  };

  const handleSaveBranch = async (e) => {
    e.preventDefault();
    if (!targetVendorId) return;
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const payload = {
        name: branchForm.name.trim(),
        code: branchForm.code?.trim() || undefined,
        addressLine1: branchForm.addressLine1.trim(),
        city: branchForm.city.trim(),
        state: branchForm.state?.trim() || undefined,
        postalCode: branchForm.postalCode.trim(),
        latitude: Number(branchForm.latitude) || 28.6139,
        longitude: Number(branchForm.longitude) || 77.209,
        isPickupEnabled: Boolean(branchForm.isPickupEnabled),
        isDeliveryEnabled: Boolean(branchForm.isDeliveryEnabled),
      };

      if (editingBranch) {
        await branchService.updateBranch(editingBranch.id, payload, { vendorId: targetVendorId });
        setSuccessMsg(`Updated branch "${payload.name}".`);
      } else {
        await branchService.createBranch(targetVendorId, payload);
        setSuccessMsg(`Created branch "${payload.name}".`);
      }

      setShowCreate(false);
      setEditingBranch(null);
      setBranchForm(EMPTY_BRANCH);
      await refreshBranches();
    } catch (err) {
      setError(err?.message || 'Failed to save branch.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBranchActive = async () => {
    if (!toggleConfirmBranch) return;
    setBusy(true);
    setError('');
    try {
      await branchService.updateBranch(
        toggleConfirmBranch.id,
        { isActive: !toggleConfirmBranch.isActive },
        { vendorId: targetVendorId }
      );
      setSuccessMsg(
        `${toggleConfirmBranch.name} is now ${toggleConfirmBranch.isActive ? 'closed/paused' : 'open/active'}.`
      );
      setToggleConfirmBranch(null);
      await refreshBranches();
    } catch (err) {
      setError(err?.message || 'Failed to update branch status.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDefaultHours = async (e) => {
    e.preventDefault();
    if (!hoursTarget) return;
    setBusy(true);
    setError('');
    try {
      const schedule = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
        dayOfWeek,
        openTime: hoursTime.openTime,
        closeTime: hoursTime.closeTime,
        isClosed: false,
      }));
      await branchService.setOperatingHours(hoursTarget.id, schedule, { vendorId: targetVendorId });
      setSuccessMsg(`Operating hours updated for ${hoursTarget.name}.`);
      setHoursTarget(null);
      await refreshBranches();
    } catch (err) {
      setError(err?.message || 'Failed to update operating hours.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddClosure = async (e) => {
    e.preventDefault();
    if (!closureTarget) return;
    setBusy(true);
    setError('');
    try {
      await branchService.addClosure(
        closureTarget.id,
        {
          startAt: new Date(closureForm.startAt).toISOString(),
          endAt: new Date(closureForm.endAt).toISOString(),
          reason: closureForm.reason.trim() || 'Scheduled branch closure',
        },
        { vendorId: targetVendorId }
      );
      setSuccessMsg(`Scheduled temporary closure for ${closureTarget.name}.`);
      setClosureTarget(null);
      setClosureForm({ startAt: '', endAt: '', reason: '' });
      await refreshBranches();
    } catch (err) {
      setError(err?.message || 'Failed to schedule closure.');
    } finally {
      setBusy(false);
    }
  };

  if (!targetVendorId) {
    return (
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 text-sm text-[var(--text-muted)]">
        Select a store first to manage its branches.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl sm:text-2xl flex items-center gap-2">
            <MapPin className="w-5 h-5 text-[#FF5722]" />
            <span>Store Branches</span>
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Manage physical locations, pickup/delivery toggles, hours, and temporary closures.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingBranch(null);
            setBranchForm(EMPTY_BRANCH);
            setShowCreate(true);
          }}
          className="px-4 py-2.5 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>Add Branch</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleSaveBranch}
          className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4"
        >
          <h2 className="font-display font-bold text-lg">
            {editingBranch ? `Edit Branch: ${editingBranch.name}` : 'Create New Branch'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">Branch Name *</label>
              <input
                type="text"
                required
                value={branchForm.name}
                onChange={(e) => setBranchForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full px-4 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">Branch Code</label>
              <input
                type="text"
                value={branchForm.code}
                onChange={(e) => setBranchForm((p) => ({ ...p, code: e.target.value }))}
                className="w-full px-4 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">Address Line 1 *</label>
              <input
                type="text"
                required
                value={branchForm.addressLine1}
                onChange={(e) => setBranchForm((p) => ({ ...p, addressLine1: e.target.value }))}
                className="w-full px-4 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">City *</label>
              <input
                type="text"
                required
                value={branchForm.city}
                onChange={(e) => setBranchForm((p) => ({ ...p, city: e.target.value }))}
                className="w-full px-4 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">Postal Code *</label>
              <input
                type="text"
                required
                value={branchForm.postalCode}
                onChange={(e) => setBranchForm((p) => ({ ...p, postalCode: e.target.value }))}
                className="w-full px-4 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">Latitude</label>
              <input
                type="number"
                step="0.000001"
                value={branchForm.latitude}
                onChange={(e) => setBranchForm((p) => ({ ...p, latitude: e.target.value }))}
                className="w-full px-4 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">Longitude</label>
              <input
                type="number"
                step="0.000001"
                value={branchForm.longitude}
                onChange={(e) => setBranchForm((p) => ({ ...p, longitude: e.target.value }))}
                className="w-full px-4 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={async () => {
                  setFeedback('');
                  try {
                    const coords = await requestBrowserLocation();
                    setBranchForm((p) => ({ ...p, latitude: coords.latitude, longitude: coords.longitude }));
                  } catch (geoErr) {
                    setFeedback(geoErr?.message || 'Unable to detect location.');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] hover:border-[#FF5722]/50 text-xs font-bold transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5 text-[#FF5722]" />
                <span>Use Current Location</span>
              </button>
              <span className="text-[11px] text-[var(--text-muted)]">
                Optional GPS helper; manual latitude/longitude entry is always supported.
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-2">
            <label className="inline-flex items-center gap-2 text-xs font-bold">
              <input
                type="checkbox"
                checked={Boolean(branchForm.isDeliveryEnabled)}
                onChange={(e) => setBranchForm((p) => ({ ...p, isDeliveryEnabled: e.target.checked }))}
                className="accent-[#FF5722]"
              />
              <span>Delivery Enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-bold">
              <input
                type="checkbox"
                checked={Boolean(branchForm.isPickupEnabled)}
                onChange={(e) => setBranchForm((p) => ({ ...p, isPickupEnabled: e.target.checked }))}
                className="accent-[#FF5722]"
              />
              <span>Self-Pickup Enabled</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-line)]">
            <button
              type="button"
              onClick={() => {
                setShowCreate(false);
                setEditingBranch(null);
              }}
              className="px-4 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-50"
            >
              {busy ? 'Saving...' : editingBranch ? 'Save Branch' : 'Create Branch'}
            </button>
          </div>
        </form>
      )}

      {branchesQuery.isLoading ? (
        <div className="h-48 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />
      ) : filteredBranches.length === 0 ? (
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center text-sm text-[var(--text-muted)]">
          No branches configured yet. Click "Add Branch" to add your first store location.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredBranches.map((branch) => (
            <div
              key={branch.id}
              className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-display font-bold text-base">{branch.name}</h3>
                    {branch.isPrimary && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FF5722]/10 text-[#FF5722]">
                        PRIMARY
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    {branch.addressLine1}, {branch.city} {branch.postalCode}
                  </p>
                </div>
                <StatusBadge status={branch.isActive !== false ? 'ACTIVE' : 'SUSPENDED'} label={branch.isActive !== false ? 'OPEN' : 'PAUSED'} />
              </div>

              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className="px-2.5 py-1 rounded-full bg-[var(--bg-secondary)] font-semibold">
                  {branch.isDeliveryEnabled !== false ? 'Delivery: ON' : 'Delivery: OFF'}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-[var(--bg-secondary)] font-semibold">
                  {branch.isPickupEnabled !== false ? 'Pickup: ON' : 'Pickup: OFF'}
                </span>
              </div>

              <div className="flex flex-wrap gap-2 pt-3 border-t border-[var(--border-line)]">
                <button
                  type="button"
                  onClick={() => {
                    setEditingBranch(branch);
                    setBranchForm({
                      name: branch.name || '',
                      code: branch.code || '',
                      addressLine1: branch.addressLine1 || '',
                      city: branch.city || '',
                      state: branch.state || '',
                      postalCode: branch.postalCode || '',
                      latitude: branch.latitude != null ? String(branch.latitude) : '28.6139',
                      longitude: branch.longitude != null ? String(branch.longitude) : '77.2090',
                      isPickupEnabled: branch.isPickupEnabled !== false,
                      isDeliveryEnabled: branch.isDeliveryEnabled !== false,
                    });
                    setShowCreate(true);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1 hover:bg-[var(--bg-secondary)]"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>

                <button
                  type="button"
                  onClick={() => setHoursTarget(branch)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1 hover:bg-[var(--bg-secondary)]"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Hours</span>
                </button>

                <button
                  type="button"
                  onClick={() => setClosureTarget(branch)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1 hover:bg-[var(--bg-secondary)]"
                >
                  <CalendarOff className="w-3.5 h-3.5" />
                  <span>Closure</span>
                </button>

                <button
                  type="button"
                  onClick={() => setToggleConfirmBranch(branch)}
                  className="ml-auto px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] text-xs font-bold inline-flex items-center gap-1"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{branch.isActive !== false ? 'Pause' : 'Resume'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {hoursTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <form
            onSubmit={handleSaveDefaultHours}
            className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-lg">Daily Hours: {hoursTarget.name}</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Open Time</label>
                <input
                  type="time"
                  value={hoursTime.openTime}
                  onChange={(e) => setHoursTime((p) => ({ ...p, openTime: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Close Time</label>
                <input
                  type="time"
                  value={hoursTime.closeTime}
                  onChange={(e) => setHoursTime((p) => ({ ...p, closeTime: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHoursTarget(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold"
              >
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
                Apply to All Days
              </button>
            </div>
          </form>
        </div>
      )}

      {closureTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <form
            onSubmit={handleAddClosure}
            className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-lg">Schedule Closure: {closureTarget.name}</h3>
            <div>
              <label className="block text-xs font-bold mb-1">Start</label>
              <input
                type="datetime-local"
                required
                value={closureForm.startAt}
                onChange={(e) => setClosureForm((p) => ({ ...p, startAt: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">End</label>
              <input
                type="datetime-local"
                required
                value={closureForm.endAt}
                onChange={(e) => setClosureForm((p) => ({ ...p, endAt: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Reason</label>
              <input
                type="text"
                value={closureForm.reason}
                onChange={(e) => setClosureForm((p) => ({ ...p, reason: e.target.value }))}
                placeholder="Festival holiday / maintenance"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClosureTarget(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold"
              >
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
                Schedule Closure
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(toggleConfirmBranch)}
        title={toggleConfirmBranch?.isActive !== false ? 'Pause Branch Orders?' : 'Resume Branch Orders?'}
        description={`Confirm changing operational state for "${toggleConfirmBranch?.name}".`}
        confirmLabel={toggleConfirmBranch?.isActive !== false ? 'Pause Branch' : 'Resume Branch'}
        isBusy={busy}
        onConfirm={handleToggleBranchActive}
        onCancel={() => setToggleConfirmBranch(null)}
      />
    </div>
  );
}
