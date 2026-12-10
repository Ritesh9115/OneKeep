import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe2, MapPin, Plus, ArrowRightLeft, AlertCircle } from 'lucide-react';
import { adminWorkforceService } from '../services/api/adminWorkforceService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function GeographyPage() {
  const queryClient = useQueryClient();
  const { isCoreAdmin } = useAdminAuth();

  const [selectedRegionId, setSelectedRegionId] = useState('');
  const [regionCode, setRegionCode] = useState('');
  const [regionName, setRegionName] = useState('');
  const [countryCode, setCountryCode] = useState('IN');

  const [districtCode, setDistrictCode] = useState('');
  const [districtName, setDistrictName] = useState('');
  const [districtState, setDistrictState] = useState('');
  const [districtRegionId, setDistrictRegionId] = useState('');

  const [transferDistrictId, setTransferDistrictId] = useState('');
  const [transferTargetRegionId, setTransferTargetRegionId] = useState('');
  const [transferReason, setTransferReason] = useState('');

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const regionsQuery = useQuery({
    queryKey: ['workforce-regions'],
    queryFn: ({ signal }) => adminWorkforceService.listRegions({ signal }),
  });

  const districtsQuery = useQuery({
    queryKey: ['workforce-districts', selectedRegionId],
    queryFn: ({ signal }) => adminWorkforceService.listDistricts({ regionId: selectedRegionId, signal }),
  });

  const regions = regionsQuery.data || [];
  const districts = districtsQuery.data || [];

  const handleCreateRegion = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminWorkforceService.createRegion({ regionCode, name: regionName, countryCode });
      setSuccess(`Region "${regionName}" created.`);
      setRegionCode('');
      setRegionName('');
      await queryClient.invalidateQueries({ queryKey: ['workforce-regions'] });
    } catch (err) {
      setError(err?.message || 'Unable to create region.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDistrict = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminWorkforceService.createDistrict({
        districtCode,
        name: districtName,
        state: districtState,
        countryCode,
        regionId: districtRegionId,
      });
      setSuccess(`District "${districtName}" created.`);
      setDistrictCode('');
      setDistrictName('');
      setDistrictState('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workforce-districts'] }),
        queryClient.invalidateQueries({ queryKey: ['workforce-regions'] }),
      ]);
    } catch (err) {
      setError(err?.message || 'Unable to create district.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransferDistrict = async (e) => {
    e.preventDefault();
    if (!transferDistrictId || !transferTargetRegionId) return;
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminWorkforceService.transferDistrict(transferDistrictId, {
        targetRegionId: transferTargetRegionId,
        reason: transferReason,
      });
      setSuccess('District transferred to target region.');
      setTransferDistrictId('');
      setTransferTargetRegionId('');
      setTransferReason('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workforce-districts'] }),
        queryClient.invalidateQueries({ queryKey: ['workforce-regions'] }),
      ]);
    } catch (err) {
      setError(err?.message || 'Unable to transfer district.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
          <Globe2 className="w-5 h-5" />
        </div>
        <div>
          <h1 className="font-display font-bold text-xl">Geographic Organization (Country → Region → District)</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Canonical, data-driven regions and districts used across Admin, Customer Care, and Delivery scopes.
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold">
          {success}
        </div>
      )}

      {isCoreAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleCreateRegion} className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-3 text-xs">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#FF5722]" />
              <span>Create Region</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={regionCode}
                onChange={(e) => setRegionCode(e.target.value)}
                placeholder="NORTH_INDIA"
                className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />
              <input
                type="text"
                required
                value={regionName}
                onChange={(e) => setRegionName(e.target.value)}
                placeholder="North India Region"
                className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] sm:col-span-2"
              />
            </div>
            <div className="flex items-center justify-between">
              <input
                type="text"
                maxLength={2}
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                aria-label="Country code"
                className="w-20 px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[#FF5722] text-white font-bold disabled:opacity-50"
              >
                Create Region
              </button>
            </div>
          </form>

          <form onSubmit={handleCreateDistrict} className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-3 text-xs">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#FF5722]" />
              <span>Create District</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={districtCode}
                onChange={(e) => setDistrictCode(e.target.value)}
                placeholder="IN-UP-NOIDA"
                className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />
              <input
                type="text"
                required
                value={districtName}
                onChange={(e) => setDistrictName(e.target.value)}
                placeholder="Gautam Buddha Nagar"
                className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />
              <input
                type="text"
                required
                value={districtState}
                onChange={(e) => setDistrictState(e.target.value)}
                placeholder="Uttar Pradesh"
                className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />
              <select
                required
                value={districtRegionId}
                onChange={(e) => setDistrictRegionId(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              >
                <option value="">Assign Region...</option>
                {regions.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[#FF5722] text-white font-bold disabled:opacity-50"
              >
                Create District
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Regions List */}
        <div className="lg:col-span-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-base">Regions ({regions.length})</h2>
            {selectedRegionId && (
              <button
                type="button"
                onClick={() => setSelectedRegionId('')}
                className="text-xs font-bold text-[#FF5722]"
              >
                Show All
              </button>
            )}
          </div>
          <div className="space-y-2">
            {regions.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRegionId((prev) => (prev === r.id ? '' : r.id))}
                className={`w-full text-left p-3.5 rounded-2xl border text-xs transition-colors ${
                  selectedRegionId === r.id
                    ? 'border-[#FF5722] bg-[#FF5722]/10'
                    : 'border-[var(--border-line)] bg-[var(--bg-secondary)]/40'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>{r.name}</span>
                  <span className="font-mono text-[11px]">{r.regionCode}</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {r.countryCode} • {r._count?.districts ?? r.districts?.length ?? 0} district(s)
                </p>
              </button>
            ))}
          </div>
        </div>

        {/* Districts List & Transfer */}
        <div className="lg:col-span-7 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4">
          <h2 className="font-display font-bold text-base">Districts ({districts.length})</h2>
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {districts.map((d) => (
              <div
                key={d.id}
                className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/40 border border-[var(--border-line)] text-xs flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-bold">{d.name}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {d.districtCode} • {d.state}, {d.countryCode}
                    {d.region ? ` • Region: ${d.region.name}` : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {isCoreAdmin && districts.length > 0 && regions.length > 1 && (
            <form onSubmit={handleTransferDistrict} className="pt-3 border-t border-[var(--border-line)] space-y-2 text-xs">
              <p className="font-bold flex items-center gap-1.5">
                <ArrowRightLeft className="w-3.5 h-3.5 text-[#FF5722]" />
                <span>Transfer District to Another Region</span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  required
                  value={transferDistrictId}
                  onChange={(e) => setTransferDistrictId(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                >
                  <option value="">Select District...</option>
                  {districts.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
                <select
                  required
                  value={transferTargetRegionId}
                  onChange={(e) => setTransferTargetRegionId(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                >
                  <option value="">Target Region...</option>
                  {regions.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  placeholder="Audited transfer reason..."
                  className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-[#FF5722] text-white font-bold disabled:opacity-50"
                >
                  Transfer
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
