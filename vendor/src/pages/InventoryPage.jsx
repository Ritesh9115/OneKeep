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
  Plus,
  X,
  FileSpreadsheet,
  Trash2,
} from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { inventoryService } from '../services/api/inventoryService';
import { catalogService, flattenCategoryTree } from '../services/api/catalogService';
import { mediaService } from '../services/api/mediaService';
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

  // Single-item / product addition modal
  const [showSingleAddModal, setShowSingleAddModal] = useState(false);
  const [singleAddMode, setSingleAddMode] = useState('NEW'); // NEW | EXISTING
  const [singleItemForm, setSingleItemForm] = useState({
    title: '',
    categoryId: '',
    subcategory: '',
    description: '',
    sellingMode: 'UNIT',
    unitLabel: 'PCS',
    sku: '',
    barcode: '',
    sellingPrice: '',
    mrp: '',
    openingStockQty: '1',
    imageFile: null,
    publishNow: true,
    existingVariantId: '',
    existingAddQty: '1',
    reason: 'Initial opening stock',
  });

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

  const categoriesQuery = useQuery({
    queryKey: ['catalog-categories'],
    queryFn: ({ signal }) => catalogService.getCategories({ signal }),
    enabled: Boolean(showSingleAddModal && singleAddMode === 'NEW'),
    staleTime: 5 * 60_000,
  });

  const existingListingsQuery = useQuery({
    queryKey: ['vendor-listings-for-inventory', activeVendorId],
    queryFn: ({ signal }) => catalogService.getVendorListings({ vendorId: activeVendorId, limit: 100, signal }),
    enabled: Boolean(activeVendorId && showSingleAddModal && singleAddMode === 'EXISTING'),
  });

  const categories = useMemo(() => flattenCategoryTree(categoriesQuery.data), [categoriesQuery.data]);
  const existingVariants = useMemo(() => {
    const listings = existingListingsQuery.data?.listings || [];
    const out = [];
    for (const l of listings) {
      for (const v of l.variants || []) {
        out.push({
          id: v.id,
          label: `${l.title} — ${v.variantTitle || v.title || 'Default'} (${v.vendorSku || v.sku || 'No SKU'})`,
        });
      }
    }
    return out;
  }, [existingListingsQuery.data]);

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
    const deltaNum = Number(adjustForm.quantityDelta);
    if (!Number.isFinite(deltaNum) || deltaNum === 0) {
      setError('Enter a non-zero quantity delta.');
      return;
    }
    if (['DAMAGED_QUARANTINE', 'QUARANTINE_RESTORE'].includes(adjustForm.adjustmentType) && deltaNum < 0) {
      setError('Enter a positive quantity for quarantine or restore operations.');
      return;
    }
    const targetName =
      adjustTarget.listingVariant?.variantTitle ||
      adjustTarget.listingVariant?.listing?.title ||
      adjustTarget.listingVariant?.vendorSku ||
      adjustTarget.variantTitle ||
      adjustTarget.sku ||
      'item';
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      await inventoryService.adjustStock(activeVendorId, effectiveBranchId, {
        listingVariantId: adjustTarget.listingVariantId,
        adjustmentType: adjustForm.adjustmentType,
        quantityDelta: deltaNum,
        reason: adjustForm.reason.trim() || 'Manual inventory adjustment',
      });
      setSuccessMsg(`Stock adjusted for ${targetName}.`);
      setAdjustTarget(null);
      setAdjustForm({ quantityDelta: '', adjustmentType: 'MANUAL_ADJUSTMENT', reason: '' });
      await refreshInventory();
    } catch (err) {
      setError(err?.message || 'Stock adjustment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteInventoryItem = async (item) => {
    if (!activeVendorId || !effectiveBranchId || !item?.listingVariantId) return;
    const variant = item.listingVariant || {};
    const displayTitle =
      variant.variantTitle || variant.title || variant.listing?.title || variant.vendorSku || item.sku || 'this item';
    const hasReserved = Number(item.reservedQty ?? 0) > 0 || Number(item.transferReservedQty ?? 0) > 0;
    if (hasReserved) {
      setError(`Cannot delete "${displayTitle}" while units are reserved for active checkouts or transfers.`);
      return;
    }
    if (
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function' &&
      !window.confirm(
        `Remove "${displayTitle}" from this branch's inventory? Any remaining unsold stock will be recorded as a zero-out movement.`
      )
    ) {
      return;
    }
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      const result = await inventoryService.deleteInventoryItem(
        activeVendorId,
        effectiveBranchId,
        item.listingVariantId
      );
      setSuccessMsg(
        `"${displayTitle}" deleted from branch inventory.${
          result?.removedFromShop ? ' Hidden from Shop because no branch stock remains.' : ''
        }`
      );
      await refreshInventory();
      queryClient.invalidateQueries({ queryKey: ['vendor-listings', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Failed to delete inventory item.');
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
    const csv = [
      'sku,quantity,action,reason',
      'SKU-EXAMPLE-01,25.000,SET_BALANCE,Opening morning stock',
      'SKU-EXAMPLE-02,10.000,ADJUST_DELTA,Supplier restock batch',
    ].join('\n') + '\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wynkie-inventory-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadBranchSkusCsv = () => {
    const rows = (Array.isArray(stockQuery.data) ? stockQuery.data : []).map((item) => {
      const sku = item.listingVariant?.vendorSku || item.listingVariant?.sku || item.sku || '';
      const qty = Number(item.onHandQty ?? 0).toFixed(3);
      return `${sku},${qty},SET_BALANCE,Branch stock update`;
    });
    const csv = ['sku,quantity,action,reason', ...rows].join('\n') + '\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wynkie-branch-stock.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSingleItemSubmit = async (e) => {
    e.preventDefault();
    if (!activeVendorId || !effectiveBranchId) return;
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      if (singleAddMode === 'EXISTING') {
        if (!singleItemForm.existingVariantId) {
          setError('Select an existing product variant to stock.');
          setBusy(false);
          return;
        }
        const qtyDelta = Number(singleItemForm.existingAddQty);
        if (!Number.isFinite(qtyDelta) || qtyDelta === 0) {
          setError('Enter a valid non-zero stock quantity.');
          setBusy(false);
          return;
        }
        await inventoryService.adjustStock(activeVendorId, effectiveBranchId, {
          listingVariantId: singleItemForm.existingVariantId,
          adjustmentType: 'MANUAL_ADJUSTMENT',
          quantityDelta: qtyDelta,
          reason: singleItemForm.reason.trim() || 'Single item stock entry',
        });
        setSuccessMsg('Stock updated for selected product.');
      } else {
        const title = singleItemForm.title.trim();
        const sellingPrice = Number(singleItemForm.sellingPrice);
        const mrp = singleItemForm.mrp ? Number(singleItemForm.mrp) : sellingPrice;
        const openingQty = Number(singleItemForm.openingStockQty || 0);
        const catId = singleItemForm.categoryId || categories[0]?.id;

        if (!title) {
          setError('Product name is required.');
          setBusy(false);
          return;
        }
        if (!catId) {
          setError('Select a product category.');
          setBusy(false);
          return;
        }
        if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) {
          setError('Enter a valid selling price greater than zero.');
          setBusy(false);
          return;
        }
        if (!Number.isFinite(openingQty) || openingQty < 0) {
          setError('Opening stock quantity cannot be negative.');
          setBusy(false);
          return;
        }

        const listing = await catalogService.saveDraft(activeVendorId, {
          categoryId: catId,
          title,
          description: singleItemForm.description.trim() || undefined,
        });

        if (listing?.id) {
          const branchIds = availableBranches.map((b) => b.id).filter(Boolean);
          if (branchIds.length > 0) {
            await catalogService.associateBranches(activeVendorId, listing.id, branchIds).catch(() => null);
          }

          const variant = await catalogService.createVariant(activeVendorId, listing.id, {
            vendorSku: singleItemForm.sku.trim() || `SKU-${Date.now()}`,
            variantTitle: `${title} (${singleItemForm.unitLabel})`,
            sellingPrice,
            mrp: Math.max(mrp, sellingPrice),
            quantityUnit: singleItemForm.unitLabel,
            isWeighted: singleItemForm.sellingMode === 'WEIGHT',
            attributesJson: {
              ...(singleItemForm.subcategory.trim()
                ? { subcategory: singleItemForm.subcategory.trim() }
                : {}),
              sellingMode: singleItemForm.sellingMode,
            },
          });

          if (variant?.id && singleItemForm.barcode.trim()) {
            await catalogService
              .registerVariantIdentifier(activeVendorId, variant.id, {
                idType: /^\d{13}$/.test(singleItemForm.barcode.trim()) ? 'EAN13' : 'CUSTOM_BARCODE',
                idValue: singleItemForm.barcode.trim(),
                isPrimary: true,
              })
              .catch(() => null);
          }

          if (variant?.id && openingQty > 0) {
            await inventoryService.adjustStock(activeVendorId, effectiveBranchId, {
              listingVariantId: variant.id,
              adjustmentType: 'MANUAL_ADJUSTMENT',
              quantityDelta: openingQty,
              reason: 'Initial stock on single item creation',
            });
          }

          let publishedLive = false;
          let publishNotice = '';
          if (singleItemForm.imageFile) {
            const uploaded = await mediaService.uploadPublicProductImage({
              vendorId: activeVendorId,
              file: singleItemForm.imageFile,
            });
            const mediaAssetId = uploaded?.assetId || uploaded?.id;
            if (mediaAssetId) {
              await mediaService.linkListingMedia({
                vendorId: activeVendorId,
                listingId: listing.id,
                mediaAssetId,
                isPrimary: true,
              });
              if (singleItemForm.publishNow) {
                try {
                  await catalogService.publishListing(activeVendorId, listing.id);
                  publishedLive = true;
                } catch (pubErr) {
                  publishNotice = pubErr?.message || 'Publication requirements incomplete.';
                }
              }
            }
          } else if (singleItemForm.publishNow) {
            publishNotice = 'Upload a Product Photo in Catalog to publish live on Shop.';
          }

          setSuccessMsg(
            publishedLive
              ? `Added "${title}" with ${openingQty} unit(s) and published live to Shop.`
              : publishNotice
                ? `Added "${title}" with ${openingQty} unit(s) into branch inventory as Draft. ${publishNotice}`
                : `Added "${title}" with ${openingQty} unit(s) into branch inventory.`
          );
        }
      }

      setSingleItemForm({
        title: '',
        categoryId: '',
        subcategory: '',
        description: '',
        sellingMode: 'UNIT',
        unitLabel: 'PCS',
        sku: '',
        barcode: '',
        sellingPrice: '',
        mrp: '',
        openingStockQty: '1',
        imageFile: null,
        publishNow: true,
        existingVariantId: '',
        existingAddQty: '1',
        reason: 'Initial opening stock',
      });
      setShowSingleAddModal(false);
      await refreshInventory();
      await queryClient.invalidateQueries({ queryKey: ['vendor-listings', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Unable to add item to inventory.');
    } finally {
      setBusy(false);
    }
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

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto min-w-0">
          <select
            value={effectiveBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            aria-label="Select inventory branch"
            className="flex-1 lg:flex-none lg:max-w-xs min-w-0 px-3.5 py-2 pr-8 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold truncate"
          >
            {availableBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} {b.city ? `(${b.city})` : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowSingleAddModal(true)}
            className="px-4 py-2 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Single Item</span>
          </button>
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
                    <td colSpan={7} className="p-8 text-center text-[var(--text-muted)] space-y-3">
                      <p>No inventory records found for this branch.</p>
                      <button
                        type="button"
                        onClick={() => setShowSingleAddModal(true)}
                        className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Your First Product / Item</span>
                      </button>
                    </td>
                  </tr>
                ) : (
                  stockItems.map((item) => {
                    const available = computeSellableQty(item);
                    const isLow = item.lowStockThreshold != null && available <= Number(item.lowStockThreshold);
                    const variant = item.listingVariant || {};
                    const displayTitle = variant.variantTitle || variant.title || item.variantTitle || item.sku;
                    const displaySku = variant.vendorSku || variant.sku || item.sku;
                    const categoryName = variant.listing?.category?.name || variant.listing?.catalogProduct?.category?.name;
                    const customSubcategory = variant.attributesJson?.subcategory;
                    return (
                      <tr key={item.id || item.listingVariantId}>
                        <td className="p-4">
                          <p className="font-bold">{displayTitle}</p>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span className="text-[11px] text-[var(--text-muted)] font-mono">{displaySku}</span>
                            {categoryName && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--bg-secondary)] text-[10px] font-semibold text-[var(--text-muted)]">
                                {categoryName}
                              </span>
                            )}
                            {customSubcategory && (
                              <span className="px-1.5 py-0.5 rounded bg-[#FF5722]/10 text-[10px] font-semibold text-[#FF5722]">
                                {customSubcategory}
                              </span>
                            )}
                          </div>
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
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setError('');
                                setAdjustTarget(item);
                              }}
                              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] font-bold inline-flex items-center gap-1 hover:bg-[#FF5722]/10 hover:text-[#FF5722]"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>Adjust</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              title={
                                Number(item.reservedQty ?? 0) > 0 || Number(item.transferReservedQty ?? 0) > 0
                                  ? 'Release active reservations before deleting'
                                  : 'Delete inventory item from this branch'
                              }
                              onClick={() => handleDeleteInventoryItem(item)}
                              aria-label={`Delete ${displayTitle}`}
                              className="px-2.5 py-1.5 rounded-xl border border-rose-500/20 text-rose-600 hover:bg-rose-500/10 font-bold inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </div>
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
              {movements.map((m) => {
                const delta = Number(m.quantityDelta ?? m.deltaQty ?? 0);
                return (
                  <div key={m.id} className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold">
                        {m.movementType}
                        {m.listingVariant?.variantTitle ? ` • ${m.listingVariant.variantTitle}` : ''}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {m.reason || m.notes || m.referenceDocumentType || 'Ledger entry'}
                      </p>
                    </div>
                    <span className={`font-mono font-bold ${delta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {delta >= 0 ? `+${delta}` : delta}
                    </span>
                  </div>
                );
              })}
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
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[#FF5722]" />
                <span>Bulk CSV Inventory Import</span>
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Preview validates rows without mutating stock. Inventory updates only on explicit confirmation.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadCsvTemplate}
                className="px-3.5 py-2 rounded-xl bg-[#FF5722]/10 text-[#FF5722] border border-[#FF5722]/30 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Sample CSV Format</span>
              </button>
              {stockItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadBranchSkusCsv}
                  className="px-3.5 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Branch SKUs CSV</span>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)] p-4 space-y-2.5 text-xs">
            <p className="font-bold">Required CSV Column Format (UTF-8 `.csv`):</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px] border border-[var(--border-line)] rounded-xl overflow-hidden">
                <thead className="bg-[var(--bg-card)] text-[var(--text-muted)]">
                  <tr>
                    <th className="p-2 border-b border-[var(--border-line)]">sku</th>
                    <th className="p-2 border-b border-[var(--border-line)]">quantity</th>
                    <th className="p-2 border-b border-[var(--border-line)]">action</th>
                    <th className="p-2 border-b border-[var(--border-line)]">reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-line)]">
                  <tr>
                    <td className="p-2">SKU-EXAMPLE-01</td>
                    <td className="p-2">25.000</td>
                    <td className="p-2">SET_BALANCE</td>
                    <td className="p-2 font-sans">Opening morning stock (sets exact stock)</td>
                  </tr>
                  <tr>
                    <td className="p-2">SKU-EXAMPLE-02</td>
                    <td className="p-2">10.000</td>
                    <td className="p-2">ADJUST_DELTA</td>
                    <td className="p-2 font-sans">Supplier restock batch (adds or subtracts)</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              • <strong>sku</strong> must match an existing Product Variant SKU in your Catalog (or use <strong>+ Add Single Item</strong> to add 1–2 new products directly without CSV).
            </p>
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
                  Valid: {csvPreview.validCount ?? csvPreview.validRows ?? 0} • Invalid: {csvPreview.invalidCount ?? csvPreview.invalidRows ?? 0}
                </span>
              </div>
              {Array.isArray(csvPreview.rows) && csvPreview.rows.length > 0 && (
                <div className="overflow-x-auto max-h-56 border border-[var(--border-line)] rounded-xl">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[var(--bg-card)] text-[var(--text-muted)]">
                      <tr>
                        <th className="p-2">#</th>
                        <th className="p-2">SKU</th>
                        <th className="p-2">Product</th>
                        <th className="p-2">New Stock</th>
                        <th className="p-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-line)]">
                      {csvPreview.rows.map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="p-2">{r.rowNumber}</td>
                          <td className="p-2 font-mono">{r.sku}</td>
                          <td className="p-2">{r.variantTitle || '—'}</td>
                          <td className="p-2">{r.projectedOnHand}</td>
                          <td className="p-2">
                            {r.status === 'VALIDATED' ? (
                              <span className="text-emerald-600 font-bold">VALID</span>
                            ) : (
                              <span className="text-rose-600 font-bold">{r.errorMessage || 'ERROR'}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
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
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-lg">
                  Adjust Stock:{' '}
                  {adjustTarget.listingVariant?.variantTitle ||
                    adjustTarget.listingVariant?.title ||
                    adjustTarget.listingVariant?.listing?.title ||
                    adjustTarget.listingVariant?.vendorSku ||
                    adjustTarget.sku}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  On-Hand: <strong>{Number(adjustTarget.onHandQty ?? 0)}</strong> • Reserved:{' '}
                  <strong>{Number(adjustTarget.reservedQty ?? 0)}</strong> • Damaged:{' '}
                  <strong>{Number(adjustTarget.damagedQty ?? 0)}</strong> • Sellable:{' '}
                  <strong>{computeSellableQty(adjustTarget)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                aria-label="Close adjust modal"
                className="p-1.5 rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">
                {adjustForm.adjustmentType === 'MANUAL_ADJUSTMENT'
                  ? 'Quantity Delta (+ to add stock, - to deduct)'
                  : adjustForm.adjustmentType === 'DAMAGED_QUARANTINE'
                  ? 'Quantity to Move to Damaged (positive number)'
                  : adjustForm.adjustmentType === 'QUARANTINE_RESTORE'
                  ? 'Quantity to Restore from Damaged (positive number)'
                  : adjustForm.adjustmentType === 'DAMAGE_WRITE_OFF'
                  ? 'Quantity to Write Off from Damaged'
                  : 'Quantity to Dispose from Sellable Stock'}
              </label>
              <input
                type="number"
                step="0.001"
                required
                value={adjustForm.quantityDelta}
                onChange={(e) => setAdjustForm((p) => ({ ...p, quantityDelta: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
              {adjustForm.adjustmentType === 'DAMAGE_WRITE_OFF' && Number(adjustTarget.damagedQty ?? 0) === 0 && (
                <p className="text-[11px] text-amber-600 mt-1">
                  Damaged count is currently 0. Use &ldquo;Damaged Quarantine&rdquo; first, or select &ldquo;Manual Adjustment&rdquo; / &ldquo;Expiry Disposal&rdquo; to reduce sellable stock directly.
                </p>
              )}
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

      {/* Single Item / Product Add Modal */}
      {showSingleAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <form
            onSubmit={handleSingleItemSubmit}
            className="w-full max-w-lg rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-lg">Add Single Item to Inventory</h3>
              <button
                type="button"
                onClick={() => setShowSingleAddModal(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2 p-1 rounded-2xl bg-[var(--bg-secondary)] text-xs font-bold">
              <button
                type="button"
                onClick={() => setSingleAddMode('NEW')}
                className={`flex-1 py-2 rounded-xl ${
                  singleAddMode === 'NEW' ? 'bg-[#FF5722] text-white' : 'text-[var(--text-muted)]'
                }`}
              >
                Create New Product (1-by-1)
              </button>
              <button
                type="button"
                onClick={() => setSingleAddMode('EXISTING')}
                className={`flex-1 py-2 rounded-xl ${
                  singleAddMode === 'EXISTING' ? 'bg-[#FF5722] text-white' : 'text-[var(--text-muted)]'
                }`}
              >
                Stock Existing Catalog Item
              </button>
            </div>

            {singleAddMode === 'EXISTING' ? (
              <div className="space-y-3 text-xs">
                <div>
                  <label htmlFor="si-existing-variant" className="block font-bold mb-1">
                    Select Catalog Product Variant *
                  </label>
                  <select
                    id="si-existing-variant"
                    required
                    value={singleItemForm.existingVariantId}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, existingVariantId: e.target.value }))}
                    className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  >
                    <option value="">Choose a product from your Catalog...</option>
                    {existingVariants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="si-existing-qty" className="block font-bold mb-1">
                    Quantity to Add *
                  </label>
                  <input
                    id="si-existing-qty"
                    type="number"
                    step="0.001"
                    required
                    value={singleItemForm.existingAddQty}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, existingAddQty: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                </div>
                <div>
                  <label htmlFor="si-existing-reason" className="block font-bold mb-1">
                    Reason
                  </label>
                  <input
                    id="si-existing-reason"
                    type="text"
                    value={singleItemForm.reason}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, reason: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="sm:col-span-2">
                  <label htmlFor="si-title" className="block font-bold mb-1">
                    Product Name *
                  </label>
                  <input
                    id="si-title"
                    type="text"
                    required
                    placeholder="e.g. Fresh Chocolate Truffle Cake"
                    value={singleItemForm.title}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                </div>
                <div>
                  <label htmlFor="si-category" className="block font-bold mb-1">
                    Category *
                  </label>
                  <select
                    id="si-category"
                    value={singleItemForm.categoryId}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, categoryId: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  >
                    <option value="">Default Category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="si-subcategory" className="block font-bold mb-1">
                    Custom Subcategory (Optional)
                  </label>
                  <input
                    id="si-subcategory"
                    type="text"
                    placeholder="e.g. Artisan Cakes, Cold Beverages"
                    value={singleItemForm.subcategory}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, subcategory: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                </div>
                <div>
                  <label htmlFor="si-price" className="block font-bold mb-1">
                    Selling Price (₹) *
                  </label>
                  <input
                    id="si-price"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={singleItemForm.sellingPrice}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, sellingPrice: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                </div>
                <div>
                  <label htmlFor="si-mrp" className="block font-bold mb-1">
                    MRP (₹)
                  </label>
                  <input
                    id="si-mrp"
                    type="number"
                    step="0.01"
                    value={singleItemForm.mrp}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, mrp: e.target.value }))}
                    placeholder="Same as selling price if blank"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                </div>
                <div>
                  <label htmlFor="si-qty" className="block font-bold mb-1">
                    Opening Stock Qty *
                  </label>
                  <input
                    id="si-qty"
                    type="number"
                    step="0.001"
                    min="0"
                    required
                    value={singleItemForm.openingStockQty}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, openingStockQty: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                </div>
                <div>
                  <label htmlFor="si-unit" className="block font-bold mb-1">
                    Unit
                  </label>
                  <select
                    id="si-unit"
                    value={singleItemForm.unitLabel}
                    onChange={(e) =>
                      setSingleItemForm((p) => ({
                        ...p,
                        unitLabel: e.target.value,
                        sellingMode: ['KG', 'GRAM', 'LITER'].includes(e.target.value) ? 'WEIGHT' : 'UNIT',
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  >
                    <option value="PCS">PCS (Pieces)</option>
                    <option value="PACK">PACK</option>
                    <option value="BOX">BOX</option>
                    <option value="KG">KG</option>
                    <option value="GRAM">GRAM</option>
                    <option value="LITER">LITER</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="si-sku" className="block font-bold mb-1">
                    SKU (Auto if blank)
                  </label>
                  <input
                    id="si-sku"
                    type="text"
                    placeholder="e.g. CAKE-TRUFFLE-1"
                    value={singleItemForm.sku}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, sku: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                </div>
                <div>
                  <label htmlFor="si-barcode" className="block font-bold mb-1">
                    Barcode (Optional)
                  </label>
                  <input
                    id="si-barcode"
                    type="text"
                    value={singleItemForm.barcode}
                    onChange={(e) => setSingleItemForm((p) => ({ ...p, barcode: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="si-photo" className="block font-bold mb-1">
                    Product Photo (Required to appear on Shop)
                  </label>
                  <input
                    id="si-photo"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) =>
                      setSingleItemForm((p) => ({ ...p, imageFile: e.target.files?.[0] || null }))
                    }
                    className="w-full text-xs"
                  />
                  <label className="mt-2 inline-flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={singleItemForm.publishNow}
                      onChange={(e) =>
                        setSingleItemForm((p) => ({ ...p, publishNow: e.target.checked }))
                      }
                    />
                    <span>Publish live on shop.wynkie.in immediately (requires photo above)</span>
                  </label>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-line)]">
              <button
                type="button"
                onClick={() => setShowSingleAddModal(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-50"
              >
                {busy ? 'Saving...' : singleAddMode === 'EXISTING' ? 'Add Stock' : 'Save Item & Stock'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
