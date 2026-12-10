import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Boxes,
  ArrowLeftRight,
  Upload,
  Download,
  ClipboardList,
  AlertTriangle,
  CheckCircle2,
  History,
  SlidersHorizontal,
} from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { inventoryService } from '../services/api/inventoryService';
import { StatusBadge } from '../components/ui/StatusBadge';

function computeSellableQty(item) {
  const onHand = Number(item.onHandQty ?? 0);
  const reserved = Number(item.reservedQty ?? 0);
  const transferReserved = Number(item.transferReservedQty ?? 0);
  const damaged = Number(item.damagedQty ?? 0);
  const available = item.availableQty != null ? Number(item.availableQty) : onHand - reserved - transferReserved - damaged;
  return Math.max(0, Number(available.toFixed(3)));
}

function parseCsvText(csvText) {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim());
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });
    return row;
  });
}

export function InventoryPage() {
  const { activeVendorId, availableBranches, activeBranchId } = useVendor();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('STOCK'); // STOCK | MOVEMENTS | TRANSFERS | CSV | RECONCILE
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [search, setSearch] = useState('');

  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    quantityDelta: '',
    adjustmentType: 'MANUAL_ADJUSTMENT',
    reason: '',
  });

  const [transferForm, setTransferForm] = useState({
    sourceBranchId: '',
    targetBranchId: '',
    listingVariantId: '',
    requestedQty: '1',
    notes: '',
  });

  const [csvPreview, setCsvPreview] = useState(null);
  const [csvFileName, setCsvFileName] = useState('');
  const [cycleForm, setCycleForm] = useState({ listingVariantId: '', countedQty: '', notes: '' });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const effectiveBranchId = useMemo(() => {
    if (selectedBranchId && availableBranches.some((b) => b.id === selectedBranchId)) {
      return selectedBranchId;
    }
    if (activeBranchId && activeBranchId !== 'ALL' && availableBranches.some((b) => b.id === activeBranchId)) {
      return activeBranchId;
    }
    return availableBranches[0]?.id || '';
  }, [selectedBranchId, activeBranchId, availableBranches]);

  const stockQuery = useQuery({
    queryKey: ['branch-inventory', activeVendorId, effectiveBranchId, search, lowStockOnly],
    queryFn: ({ signal }) =>
      inventoryService.getBranchInventory(activeVendorId, effectiveBranchId, {
        search: search || undefined,
        lowStockOnly,
        signal,
      }),
    enabled: Boolean(activeVendorId && effectiveBranchId),
  });

  const movementsQuery = useQuery({
    queryKey: ['branch-movements', activeVendorId, effectiveBranchId],
    queryFn: ({ signal }) => inventoryService.getMovements(activeVendorId, effectiveBranchId, { signal }),
    enabled: Boolean(activeVendorId && effectiveBranchId && tab === 'MOVEMENTS'),
  });

  const transfersQuery = useQuery({
    queryKey: ['vendor-transfers', activeVendorId],
    queryFn: ({ signal }) => inventoryService.listTransfers(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId && tab === 'TRANSFERS'),
  });

  const reconciliationsQuery = useQuery({
    queryKey: ['vendor-reconciliations', activeVendorId],
    queryFn: ({ signal }) => inventoryService.listReconciliations(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId && tab === 'RECONCILE'),
  });

  const refreshInventory = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['branch-inventory', activeVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['branch-movements', activeVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-transfers', activeVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-reconciliations', activeVendorId] }),
    ]);
  };

  const handleAdjustStock = async (e) => {
    e.preventDefault();
    if (!adjustTarget || !effectiveBranchId) return;
    setBusy(true);
    setError('');
    try {
      await inventoryService.adjustStock(activeVendorId, effectiveBranchId, {
        listingVariantId: adjustTarget.listingVariantId,
        adjustmentType: adjustForm.adjustmentType,
        quantityDelta: Number(adjustForm.quantityDelta),
        reason: adjustForm.reason.trim() || 'Manual inventory adjustment',
      });
      setSuccessMsg(`Stock adjusted for ${adjustTarget.variantTitle || adjustTarget.sku}.`);
      setAdjustTarget(null);
      setAdjustForm({ quantityDelta: '', adjustmentType: 'MANUAL_ADJUSTMENT', reason: '' });
      await refreshInventory();
    } catch (err) {
      setError(err?.message || 'Stock adjustment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTransfer = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await inventoryService.createTransfer(activeVendorId, {
        sourceBranchId: transferForm.sourceBranchId || effectiveBranchId,
        targetBranchId: transferForm.targetBranchId,
        items: [
          {
            listingVariantId: transferForm.listingVariantId.trim(),
            requestedQty: Number(transferForm.requestedQty),
          },
        ],
        notes: transferForm.notes.trim() || undefined,
      });
      setSuccessMsg('Branch stock transfer request created.');
      setTransferForm({ sourceBranchId: '', targetBranchId: '', listingVariantId: '', requestedQty: '1', notes: '' });
      await refreshInventory();
    } catch (err) {
      setError(err?.message || 'Failed to create branch transfer.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransferTransition = async (transferId, action) => {
    setBusy(true);
    setError('');
    try {
      await inventoryService.transitionTransfer(activeVendorId, transferId, action);
      setSuccessMsg(`Transfer ${action} completed.`);
      await refreshInventory();
    } catch (err) {
      setError(err?.message || `Failed to ${action} transfer.`);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadCsvTemplate = () => {
    const csv = 'sku,quantity,action,reason\nSKU-EXAMPLE-01,25.000,SET_BALANCE,Opening stock\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wynkie-inventory-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvFileSelected = async (file) => {
    if (!file || !effectiveBranchId) return;
    setError('');
    setSuccessMsg('');
    setCsvFileName(file.name);
    setBusy(true);
    try {
      const text = await file.text();
      const parsedRows = parseCsvText(text).map((r) => ({
        sku: r.sku,
        quantity: r.quantity ?? r.onHandQty ?? '0',
        action: (r.action || 'SET_BALANCE').toUpperCase(),
        reason: r.reason || `CSV import ${file.name}`,
      }));
      const preview = await inventoryService.previewImport(activeVendorId, {
        branchId: effectiveBranchId,
        fileName: file.name,
        fileFormat: 'CSV',
        rows: parsedRows,
      });
      setCsvPreview(preview);
    } catch (err) {
      setError(err?.message || 'CSV preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCsvImport = async () => {
    const jobId = csvPreview?.importJobId || csvPreview?.id;
    if (!jobId) return;
    setBusy(true);
    setError('');
    try {
      await inventoryService.confirmImport(activeVendorId, jobId);
      setSuccessMsg(`Inventory import "${csvFileName}" committed atomically.`);
      setCsvPreview(null);
      await refreshInventory();
    } catch (err) {
      setError(err?.message || 'Import confirmation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCycleCountSubmit = async (e) => {
    e.preventDefault();
    if (!effectiveBranchId) return;
    setBusy(true);
    setError('');
    try {
      await inventoryService.auditCycleCount(activeVendorId, {
        branchId: effectiveBranchId,
        notes: cycleForm.notes.trim() || undefined,
        physicalCounts: [
          {
            listingVariantId: cycleForm.listingVariantId.trim(),
            countedQty: Number(cycleForm.countedQty),
          },
        ],
      });
      setSuccessMsg('Cycle count submitted for reconciliation.');
      setCycleForm({ listingVariantId: '', countedQty: '', notes: '' });
      await refreshInventory();
    } catch (err) {
      setError(err?.message || 'Cycle count audit failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!activeVendorId) {
    return (
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 text-sm text-[var(--text-muted)]">
        Select an active verified store to access the Inventory Workbench.
      </div>
    );
  }

  const stockItems = Array.isArray(stockQuery.data) ? stockQuery.data : [];
  const movements = Array.isArray(movementsQuery.data) ? movementsQuery.data : [];
  const transfers = Array.isArray(transfersQuery.data) ? transfersQuery.data : [];
  const reconciliations = Array.isArray(reconciliationsQuery.data) ? reconciliationsQuery.data : [];
  const lowStockCount = stockItems.filter(
    (i) => i.lowStockThreshold != null && computeSellableQty(i) <= Number(i.lowStockThreshold)
  ).length;

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 overflow-hidden">
        <div className="min-w-0">
          <h1 className="font-display font-bold text-lg sm:text-2xl flex items-center gap-2">
            <Boxes className="w-5 h-5 text-[#FF5722] shrink-0" />
            <span className="truncate">Multi-Branch Inventory Workbench</span>
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Sellable stock = On-Hand − Reserved (5-min checkout TTL) − Transfer-Reserved − Damaged.
          </p>
        </div>

        <div className="w-full lg:w-auto min-w-0">
          <select
            value={effectiveBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            aria-label="Select inventory branch"
            className="w-full lg:max-w-xs min-w-0 px-3.5 py-2 pr-8 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold truncate"
          >
            {availableBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} {b.city ? `(${b.city})` : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] w-full sm:w-fit overflow-x-auto">
        {[
          { id: 'STOCK', label: `Branch Stock (${stockItems.length})`, icon: Boxes },
          { id: 'MOVEMENTS', label: 'Movement Ledger', icon: History },
          { id: 'TRANSFERS', label: 'Transfers', icon: ArrowLeftRight },
          { id: 'CSV', label: 'CSV Import', icon: Upload },
          { id: 'RECONCILE', label: 'Cycle Count', icon: ClipboardList },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
                tab === t.id
                  ? 'bg-[#FF5722] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* STOCK TABLE TAB */}
      {tab === 'STOCK' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by SKU or product name..."
                className="w-full max-w-sm px-4 py-2 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs"
              />
              <label className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={lowStockOnly}
                  onChange={(e) => setLowStockOnly(e.target.checked)}
                  className="accent-[#FF5722]"
                />
                <span>Low Stock ({lowStockCount})</span>
              </label>
            </div>
          </div>

          <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-line)] text-[var(--text-muted)]">
                <tr>
                  <th className="p-4">Product / Variant</th>
                  <th className="p-4">On-Hand</th>
                  <th className="p-4">Reserved (5m TTL)</th>
                  <th className="p-4">Transfer Res.</th>
                  <th className="p-4">Damaged</th>
                  <th className="p-4">Sellable Available</th>
                  <th className="p-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-line)]">
                {stockItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-[var(--text-muted)]">
                      No inventory records found for this branch.
                    </td>
                  </tr>
                ) : (
                  stockItems.map((item) => {
                    const available = computeSellableQty(item);
                    const isLow = item.lowStockThreshold != null && available <= Number(item.lowStockThreshold);
                    return (
                      <tr key={item.id || item.listingVariantId}>
                        <td className="p-4">
                          <p className="font-bold">{item.listingVariant?.title || item.variantTitle || item.sku}</p>
                          <p className="text-[11px] text-[var(--text-muted)] font-mono">{item.listingVariant?.sku || item.sku}</p>
                        </td>
                        <td className="p-4 font-semibold">{Number(item.onHandQty ?? 0)}</td>
                        <td className="p-4 text-amber-600">{Number(item.reservedQty ?? 0)}</td>
                        <td className="p-4">{Number(item.transferReservedQty ?? 0)}</td>
                        <td className="p-4 text-rose-600">{Number(item.damagedQty ?? 0)}</td>
                        <td className="p-4">
                          <span className={`font-extrabold ${isLow ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {available}
                          </span>
                          {isLow && (
                            <span className="ml-2 inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-600">
                              <AlertTriangle className="w-3 h-3" /> Low
                            </span>
                          )}
                        </td>
                        <td className="p-4 text-right">
                          <button
                            type="button"
                            onClick={() => setAdjustTarget(item)}
                            className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] font-bold inline-flex items-center gap-1"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>Adjust</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MOVEMENTS LEDGER TAB */}
      {tab === 'MOVEMENTS' && (
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
          <h2 className="font-display font-bold text-base">Immutable Stock Movement Ledger</h2>
          {movements.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6">No stock movements recorded for this branch yet.</p>
          ) : (
            <div className="space-y-2">
              {movements.map((m) => (
                <div key={m.id} className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold">{m.movementType} • {m.reasonCode || 'SYSTEM'}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">{m.notes || m.referenceType || 'Ledger entry'}</p>
                  </div>
                  <span className={`font-mono font-bold ${Number(m.deltaQty) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {Number(m.deltaQty) >= 0 ? `+${m.deltaQty}` : m.deltaQty}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TRANSFERS TAB */}
      {tab === 'TRANSFERS' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateTransfer}
            className="lg:col-span-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3"
          >
            <h2 className="font-display font-bold text-base">Request Branch Transfer</h2>
            <div>
              <label className="block text-xs font-bold mb-1">Source Branch</label>
              <select
                value={transferForm.sourceBranchId || effectiveBranchId}
                onChange={(e) => setTransferForm((p) => ({ ...p, sourceBranchId: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              >
                {availableBranches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Destination Branch *</label>
              <select
                required
                value={transferForm.targetBranchId}
                onChange={(e) => setTransferForm((p) => ({ ...p, targetBranchId: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              >
                <option value="">Select destination...</option>
                {availableBranches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Listing Variant ID *</label>
              <input
                type="text"
                required
                value={transferForm.listingVariantId}
                onChange={(e) => setTransferForm((p) => ({ ...p, listingVariantId: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Quantity *</label>
              <input
                type="number"
                step="0.001"
                required
                value={transferForm.requestedQty}
                onChange={(e) => setTransferForm((p) => ({ ...p, requestedQty: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              />
            </div>
            <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
              Create Transfer Request
            </button>
          </form>

          <div className="lg:col-span-7 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <h2 className="font-display font-bold text-base">Active & Past Transfers ({transfers.length})</h2>
            {transfers.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No branch transfers yet.</p>
            ) : (
              transfers.map((tr) => (
                <div key={tr.id} className="p-4 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)] space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">Transfer #{tr.id.slice(0, 8)}</span>
                    <StatusBadge status={tr.status} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {tr.status === 'REQUESTED' && (
                      <>
                        <button type="button" onClick={() => handleTransferTransition(tr.id, 'approve')} className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold">Approve</button>
                        <button type="button" onClick={() => handleTransferTransition(tr.id, 'reject')} className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold">Reject</button>
                      </>
                    )}
                    {tr.status === 'APPROVED' && (
                      <button type="button" onClick={() => handleTransferTransition(tr.id, 'dispatch')} className="px-3 py-1 rounded-lg bg-[#FF5722] text-white font-bold">Dispatch</button>
                    )}
                    {tr.status === 'IN_TRANSIT' && (
                      <button type="button" onClick={() => handleTransferTransition(tr.id, 'receive')} className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold">Receive at Destination</button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* CSV IMPORT TAB */}
      {tab === 'CSV' && (
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base">Bulk CSV Inventory Import</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Preview validates rows without mutating stock. Inventory updates only on explicit confirmation.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadCsvTemplate}
              className="px-3.5 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Template</span>
            </button>
          </div>

          <label className="block p-6 rounded-2xl border-2 border-dashed border-[var(--border-line)] text-center cursor-pointer hover:border-[#FF5722]">
            <Upload className="w-6 h-6 text-[#FF5722] mx-auto mb-2" />
            <span className="text-xs font-bold block">Select CSV File to Preview</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleCsvFileSelected(file);
              }}
            />
          </label>

          {csvPreview && (
            <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <strong>Preview: {csvFileName}</strong>
                <span>
                  Valid: {csvPreview.validCount ?? 0} • Invalid: {csvPreview.invalidCount ?? 0}
                </span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmCsvImport}
                className="px-5 py-2 rounded-xl bg-emerald-600 text-white font-bold"
              >
                Confirm & Commit Stock Import
              </button>
            </div>
          )}
        </div>
      )}

      {/* CYCLE COUNT & RECONCILIATION TAB */}
      {tab === 'RECONCILE' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCycleCountSubmit}
            className="lg:col-span-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3"
          >
            <h2 className="font-display font-bold text-base">Submit Physical Cycle Count</h2>
            <div>
              <label className="block text-xs font-bold mb-1">Listing Variant ID *</label>
              <input
                type="text"
                required
                value={cycleForm.listingVariantId}
                onChange={(e) => setCycleForm((p) => ({ ...p, listingVariantId: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Counted Quantity *</label>
              <input
                type="number"
                step="0.001"
                required
                value={cycleForm.countedQty}
                onChange={(e) => setCycleForm((p) => ({ ...p, countedQty: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              />
            </div>
            <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
              Record Cycle Count
            </button>
          </form>

          <div className="lg:col-span-7 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <h2 className="font-display font-bold text-base">Reconciliation Exceptions ({reconciliations.length})</h2>
            {reconciliations.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No open stock discrepancies.</p>
            ) : (
              reconciliations.map((rec) => (
                <div key={rec.id} className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold">Variance: {rec.varianceQty}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">{rec.status}</p>
                  </div>
                  {rec.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      onClick={() =>
                        inventoryService
                          .resolveDiscrepancy(activeVendorId, rec.id, {
                            resolutionAction: 'ACCEPT_PHYSICAL_COUNT',
                            resolutionNotes: 'Accepted physical count via Vendor Hub',
                          })
                          .then(refreshInventory)
                      }
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                    >
                      Resolve
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Stock Adjust Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <form
            onSubmit={handleAdjustStock}
            className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-lg">
              Adjust Stock: {adjustTarget.listingVariant?.title || adjustTarget.sku}
            </h3>
            <div>
              <label className="block text-xs font-bold mb-1">Quantity Delta (use negative for write-off)</label>
              <input
                type="number"
                step="0.001"
                required
                value={adjustForm.quantityDelta}
                onChange={(e) => setAdjustForm((p) => ({ ...p, quantityDelta: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Adjustment Type</label>
              <select
                value={adjustForm.adjustmentType}
                onChange={(e) => setAdjustForm((p) => ({ ...p, adjustmentType: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              >
                <option value="MANUAL_ADJUSTMENT">Manual Adjustment</option>
                <option value="DAMAGED_QUARANTINE">Damaged Quarantine</option>
                <option value="QUARANTINE_RESTORE">Quarantine Restore</option>
                <option value="DAMAGE_WRITE_OFF">Damage Write-Off</option>
                <option value="EXPIRY_DISPOSAL">Expiry Disposal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Reason *</label>
              <input
                type="text"
                required
                minLength={3}
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm((p) => ({ ...p, reason: e.target.value }))}
                placeholder="Cycle count / damaged stock reason..."
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAdjustTarget(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
                Apply Adjustment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
