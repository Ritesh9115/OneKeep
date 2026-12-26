import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Package,
  Search,
  ScanLine,
  Plus,
  CheckCircle2,
  AlertCircle,
  PauseCircle,
  PlayCircle,
  Archive,
  Barcode,
  Scale,
  Camera,
  Trash2,
  X,
} from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { catalogService, flattenCategoryTree } from '../services/api/catalogService';
import { inventoryService } from '../services/api/inventoryService';
import { mediaService } from '../services/api/mediaService';
import { StatusBadge } from '../components/ui/StatusBadge';
import { NoStoreState } from '../components/ui/NoStoreState';

function useDebouncedValue(value, delayMs = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function CatalogPage() {
  const { activeVendorId, availableBranches, activeBranchId } = useVendor();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('LISTINGS'); // LISTINGS | MASTER | CREATE
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [listingSearch, setListingSearch] = useState('');
  const [masterSearch, setMasterSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [masterPage, setMasterPage] = useState(0);

  const debouncedListingSearch = useDebouncedValue(listingSearch, 300);
  const debouncedMasterSearch = useDebouncedValue(masterSearch, 300);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeResult, setBarcodeResult] = useState(null);
  const [scanningCamera, setScanningCamera] = useState(false);
  const videoRef = useRef(null);

  const [priceModal, setPriceModal] = useState(null); // { variantId, title, sellingPrice, mrp, branchId }
  const [editModal, setEditModal] = useState(null); // { id, title, description, categoryId }
  const [barcodeModal, setBarcodeModal] = useState(null); // { variantId, title, idType, idValue }
  const [customForm, setCustomForm] = useState({
    title: '',
    categoryId: '',
    subcategory: '',
    description: '',
    sellingMode: 'UNIT', // UNIT | WEIGHT
    unitLabel: 'PCS',
    minOrderQty: '1',
    stepQty: '1',
    sku: '',
    sellingPrice: '',
    mrp: '',
    openingStockQty: '',
    barcode: '',
    imageFile: null,
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const categoriesQuery = useQuery({
    queryKey: ['catalog-categories'],
    queryFn: ({ signal }) => catalogService.getCategories({ signal }),
    staleTime: 5 * 60_000,
  });

  const brandsQuery = useQuery({
    queryKey: ['catalog-brands'],
    queryFn: ({ signal }) => catalogService.getBrands({ signal }),
    staleTime: 5 * 60_000,
  });

  const listingsQuery = useQuery({
    queryKey: ['vendor-listings', activeVendorId, statusFilter, debouncedListingSearch],
    queryFn: ({ signal }) =>
      catalogService.getVendorListings({
        vendorId: activeVendorId,
        status: statusFilter,
        search: debouncedListingSearch,
        signal,
      }),
    enabled: Boolean(activeVendorId),
  });

  const masterQuery = useQuery({
    queryKey: ['master-catalog', debouncedMasterSearch, categoryFilter, brandFilter, masterPage],
    queryFn: ({ signal }) =>
      catalogService.getMasterProducts({
        search: debouncedMasterSearch,
        categoryId: categoryFilter || undefined,
        brandId: brandFilter || undefined,
        limit: 12,
        offset: masterPage * 12,
        signal,
      }),
    enabled: tab === 'MASTER',
  });

  const categories = useMemo(() => flattenCategoryTree(categoriesQuery.data), [categoriesQuery.data]);

  const brands = useMemo(() => {
    const raw = brandsQuery.data;
    return Array.isArray(raw) ? raw : [];
  }, [brandsQuery.data]);

  const refreshListings = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vendor-listings', activeVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['branch-inventory', activeVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-dashboard-listings', activeVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-dashboard-inventory', activeVendorId] }),
    ]);
  };

  // Barcode camera scanner (graceful fallback when BarcodeDetector unavailable)
  const lookupBarcodeRef = React.useRef(null);
  useEffect(() => {
    if (!scanningCamera) return;
    let stream = null;
    let rafId = null;
    let active = true;

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('The camera does not work in this browser. Type the barcode instead.');
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (videoRef.current && active) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        if ('BarcodeDetector' in window) {
          const detector = new window.BarcodeDetector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'code_128'],
          });
          const tick = async () => {
            if (!active || !videoRef.current) return;
            try {
              const codes = await detector.detect(videoRef.current);
              if (codes.length > 0 && codes[0].rawValue) {
                setBarcodeInput(codes[0].rawValue);
                setScanningCamera(false);
                lookupBarcodeRef.current?.(codes[0].rawValue);
                return;
              }
            } catch {
              // continue scanning
            }
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
        }
      } catch (err) {
        if (active) {
          setError(err?.message || 'Could not start the camera.');
          setScanningCamera(false);
        }
      }
    }

    startCamera();
    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [scanningCamera]);

  const handleLookupBarcode = async (codeOverride = null) => {
    const code = String(codeOverride ?? barcodeInput).trim();
    if (!code) return;
    setError('');
    setBusy(true);
    try {
      const res = await catalogService.lookupBarcode(code);
      setBarcodeResult(res);
    } catch (err) {
      setError(err?.message || 'Could not check this barcode. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  lookupBarcodeRef.current = handleLookupBarcode;

  const handleAddMasterProductToStore = async (product) => {
    if (!activeVendorId) return;
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const defaultCatId = product.categoryId || categories[0]?.id;
      const created = await catalogService.createListing(activeVendorId, {
        catalogProductId: product.id,
        categoryId: defaultCatId,
        title: product.title || product.name,
        description: product.description || '',
        listingStatus: 'DRAFT',
      });
      if (created?.id && availableBranches.length > 0) {
        const branchIds =
          activeBranchId && activeBranchId !== 'ALL'
            ? [activeBranchId]
            : availableBranches.map((b) => b.id);
        await catalogService.associateBranches(activeVendorId, created.id, branchIds).catch(() => null);
      }
      setSuccessMsg(`Added "${product.title || product.name}" to your products. Add a photo, then put it in the shop.`);
      setTab('LISTINGS');
      await refreshListings();
    } catch (err) {
      setError(err?.message || 'Could not add this product.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmExternalSuggestion = (product) => {
    setCustomForm((prev) => ({
      ...prev,
      title: product.title || '',
      barcode: product.barcode || '',
      description: product.brandName ? `Brand: ${product.brandName} (${product.quantityText || ''})` : '',
    }));
    setBarcodeResult(null);
    setTab('CREATE');
  };

  const handleCreateCustomProduct = async (e) => {
    e.preventDefault();
    if (!activeVendorId) return;
    setError('');
    setSuccessMsg('');

    const stepNum = Number(customForm.stepQty);
    const minNum = Number(customForm.minOrderQty);
    if (!Number.isFinite(stepNum) || stepNum <= 0) {
      setError('"Sold in steps of" must be more than 0.');
      return;
    }
    if (customForm.sellingMode === 'UNIT' && !Number.isInteger(stepNum)) {
      setError('Products sold by piece need whole numbers.');
      return;
    }
    if (!Number.isFinite(minNum) || minNum < stepNum) {
      setError('The smallest order cannot be less than one step.');
      return;
    }

    setBusy(true);
    try {
      const catId = customForm.categoryId || categories[0]?.id;
      const listing = await catalogService.saveDraft(activeVendorId, {
        categoryId: catId,
        title: customForm.title.trim(),
        description: customForm.description.trim(),
        metadata: {
          sellingMode: customForm.sellingMode,
          unitLabel: customForm.unitLabel,
          minOrderQty: minNum,
          stepQty: stepNum,
        },
      });

      const listingId = listing?.id;
      if (listingId) {
        if (availableBranches.length > 0) {
          const branchIds =
            activeBranchId && activeBranchId !== 'ALL'
              ? [activeBranchId]
              : availableBranches.map((b) => b.id);
          await catalogService.associateBranches(activeVendorId, listingId, branchIds).catch(() => null);
        }

        const variant = await catalogService.createVariant(activeVendorId, listingId, {
          vendorSku: customForm.sku.trim() || `SKU-${Date.now()}`,
          variantTitle: `${customForm.title.trim()} (${customForm.unitLabel})`,
          sellingPrice: Number(customForm.sellingPrice),
          mrp: customForm.mrp ? Number(customForm.mrp) : Number(customForm.sellingPrice),
          quantityUnit: customForm.unitLabel,
          isWeighted: customForm.sellingMode === 'WEIGHT',
          attributesJson: {
            ...(customForm.subcategory?.trim() ? { subcategory: customForm.subcategory.trim() } : {}),
            sellingMode: customForm.sellingMode,
            minOrderQty: minNum,
            stepQty: stepNum,
          },
        });

        const initialQty = Number(customForm.openingStockQty);
        const targetBranchId =
          activeBranchId && activeBranchId !== 'ALL' ? activeBranchId : availableBranches[0]?.id;
        if (variant?.id && targetBranchId && Number.isFinite(initialQty) && initialQty > 0) {
          await inventoryService
            .adjustStock(activeVendorId, targetBranchId, {
              listingVariantId: variant.id,
              adjustmentType: 'MANUAL_ADJUSTMENT',
              quantityDelta: initialQty,
              reason: 'Initial opening stock during product creation',
            })
            .catch(() => null);
        }

        if (variant?.id && customForm.barcode.trim()) {
          await catalogService
            .registerVariantIdentifier(activeVendorId, variant.id, {
              idType: /^\d{13}$/.test(customForm.barcode.trim()) ? 'EAN13' : 'CUSTOM_BARCODE',
              idValue: customForm.barcode.trim(),
              isPrimary: true,
            })
            .catch(() => null);
        }

        let publishedLive = false;
        let publishNotice = '';
        if (customForm.imageFile) {
          const uploaded = await mediaService.uploadPublicProductImage({
            vendorId: activeVendorId,
            file: customForm.imageFile,
          });
          const mediaAssetId = uploaded?.assetId || uploaded?.id;
          if (mediaAssetId) {
            await mediaService.linkListingMedia({
              vendorId: activeVendorId,
              listingId,
              mediaAssetId,
              isPrimary: true,
            });
            try {
              await catalogService.publishListing(activeVendorId, listingId);
              publishedLive = true;
            } catch (pubErr) {
              publishNotice = pubErr?.message || '';
            }
          }
        }

        setSuccessMsg(
          publishedLive
            ? `Created "${customForm.title}". It is now live in the shop.`
            : publishNotice
              ? `Created "${customForm.title}". It is not in the shop yet (${publishNotice}).`
              : `Created "${customForm.title}". Add a photo and tap "Put in shop" so customers can see it.`
        );
      } else {
        setSuccessMsg(`Created "${customForm.title}" in your products.`);
      }

      setCustomForm({
        title: '',
        categoryId: '',
        subcategory: '',
        description: '',
        sellingMode: 'UNIT',
        unitLabel: 'PCS',
        minOrderQty: '1',
        stepQty: '1',
        sku: '',
        sellingPrice: '',
        mrp: '',
        openingStockQty: '',
        barcode: '',
        imageFile: null,
      });
      setTab('LISTINGS');
      await refreshListings();
    } catch (err) {
      setError(err?.message || 'Could not add this product.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadListingPhoto = async (listingId, file) => {
    if (!activeVendorId || !file) return;
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const uploaded = await mediaService.uploadPublicProductImage({ vendorId: activeVendorId, file });
      const mediaAssetId = uploaded?.assetId || uploaded?.id;
      if (!mediaAssetId) {
        throw new Error('The photo did not upload. Please try again.');
      }
      await mediaService.linkListingMedia({
        vendorId: activeVendorId,
        listingId,
        mediaAssetId,
        isPrimary: true,
      });
      setSuccessMsg('Photo added. Tap "Put in shop" so customers can see it.');
      await refreshListings();
    } catch (err) {
      setError(err?.message || 'Could not upload the photo.');
    } finally {
      setBusy(false);
    }
  };

  const handleLifecycleAction = async (listingId, action) => {
    if (!activeVendorId) return;
    setError('');
    setBusy(true);
    try {
      if (action === 'publish') await catalogService.publishListing(activeVendorId, listingId);
      else if (action === 'pause') await catalogService.pauseListing(activeVendorId, listingId);
      else if (action === 'resume') await catalogService.resumeListing(activeVendorId, listingId);
      else if (action === 'archive') await catalogService.archiveListing(activeVendorId, listingId);
      else if (action === 'reactivate') await catalogService.reactivateListing(activeVendorId, listingId);
      setSuccessMsg({
        publish: 'Your product is now live in the shop.',
        pause: 'Your product is hidden from the shop.',
        resume: 'Your product is live in the shop again.',
        archive: 'Moved to old products.',
        reactivate: 'Your product is back in your list.',
      }[action]);
      await refreshListings();
    } catch (err) {
      setError(err?.message || 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteListing = async (item) => {
    if (!activeVendorId || !item?.id) return;
    if (
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function' &&
      !window.confirm(`Delete "${item.title}"? Its stock count will be removed too.`)
    ) {
      return;
    }
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const result = await catalogService.deleteListing(activeVendorId, item.id);
      setSuccessMsg(
        result?.mode === 'ARCHIVED_WITH_LEDGER'
          ? `"${item.title}" removed from your products and the shop. Its past stock record is kept.`
          : `"${item.title}" deleted permanently.`
      );
      await refreshListings();
    } catch (err) {
      setError(err?.message || 'Could not delete this product.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePrice = async (e) => {
    e.preventDefault();
    if (!priceModal || !activeVendorId) return;
    setBusy(true);
    setError('');
    try {
      const payload = {
        sellingPrice: Number(priceModal.sellingPrice),
        ...(priceModal.mrp ? { mrp: Number(priceModal.mrp) } : {}),
      };
      if (priceModal.branchId) {
        await catalogService.setBranchPrice(activeVendorId, priceModal.variantId, priceModal.branchId, payload);
      } else {
        await catalogService.updateVariantPrice(activeVendorId, priceModal.variantId, payload);
      }
      setSuccessMsg(`Updated price for ${priceModal.title}.`);
      setPriceModal(null);
      await refreshListings();
    } catch (err) {
      setError(err?.message || 'Could not change the price.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDetails = async (e) => {
    e.preventDefault();
    if (!editModal || !activeVendorId) return;
    setBusy(true);
    setError('');
    try {
      await catalogService.updateListing(activeVendorId, editModal.id, {
        title: editModal.title.trim(),
        description: editModal.description.trim(),
        ...(editModal.categoryId ? { categoryId: editModal.categoryId } : {}),
      });
      setSuccessMsg(`Saved changes to ${editModal.title.trim()}.`);
      setEditModal(null);
      await refreshListings();
    } catch (err) {
      setError(err?.message || 'Could not save the changes. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBarcode = async (e) => {
    e.preventDefault();
    if (!barcodeModal || !activeVendorId) return;
    setBusy(true);
    setError('');
    try {
      await catalogService.registerVariantIdentifier(activeVendorId, barcodeModal.variantId, {
        idType: barcodeModal.idType,
        idValue: barcodeModal.idValue.trim(),
      });
      setSuccessMsg(`Registered ${barcodeModal.idType} barcode on ${barcodeModal.title}.`);
      setBarcodeModal(null);
      await refreshListings();
    } catch (err) {
      setError(err?.message || 'Could not save the barcode.');
    } finally {
      setBusy(false);
    }
  };

  if (!activeVendorId) {
    return <NoStoreState purpose="add and edit products" />;
  }

  const rawListings = listingsQuery.data?.listings || [];
  const listings =
    statusFilter === 'ALL'
      ? rawListings.filter((l) => l.listingStatus !== 'ARCHIVED')
      : rawListings;
  const masterProducts = masterQuery.data?.products || [];
  const masterTotal = masterQuery.data?.total || 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl sm:text-2xl flex items-center gap-2">
            <Package className="w-5 h-5 text-[#FF5722]" />
            <span>Your products</span>
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Find ready-made products, scan a barcode, or add your own.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
          {[
            { id: 'LISTINGS', label: 'My products' },
            { id: 'MASTER', label: 'Find or scan' },
            { id: 'CREATE', label: '+ Add my own' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                tab === t.id
                  ? 'bg-[#FF5722] text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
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

      {/* TAB 1: MY LISTINGS */}
      {tab === 'LISTINGS' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
              <input
                type="text"
                value={listingSearch}
                onChange={(e) => setListingSearch(e.target.value)}
                placeholder="Search your products..."
                className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Show products by status"
              className="px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-bold"
            >
              <option value="ALL">All</option>
              <option value="PUBLISHED">In the shop</option>
              <option value="DRAFT">Not in shop yet</option>
              <option value="PAUSED">Hidden</option>
              <option value="ARCHIVED">Old products</option>
            </select>
          </div>

          {listingsQuery.isLoading ? (
            <div className="h-48 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />
          ) : listings.length === 0 ? (
            <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center text-sm text-[var(--text-muted)]">
              No products here. Use "Find or scan" for ready-made products, or add your own.
            </div>
          ) : (
            <div className="space-y-3">
              {listings.map((item) => (
                <div
                  key={item.id}
                  className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="font-display font-bold text-base">{item.title}</h2>
                        <StatusBadge status={item.listingStatus} />
                      </div>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">
                        {item.catalogProductId ? 'From the WYNKIE product list' : 'Added by you'}
                        {item.listingStatus === 'DRAFT' && !(item.media && item.media.length > 0)
                          ? ' • Add a photo to put it in the shop'
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setEditModal({
                            id: item.id,
                            title: item.title || '',
                            description: item.description || '',
                            categoryId: item.categoryId || item.category?.id || '',
                          })
                        }
                        className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] text-xs font-bold"
                      >
                        Edit details
                      </button>
                      {item.listingStatus === 'DRAFT' && (
                        <>
                          <label className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                            <Camera className="w-3.5 h-3.5" />
                            <span>{item.media && item.media.length > 0 ? 'Add Photo' : 'Upload Photo'}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              disabled={busy}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) handleUploadListingPhoto(item.id, file);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleLifecycleAction(item.id, 'publish')}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
                          >
                            <PlayCircle className="w-3.5 h-3.5" />
                            <span>Put in shop</span>
                          </button>
                        </>
                      )}
                      {item.listingStatus === 'PUBLISHED' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleLifecycleAction(item.id, 'pause')}
                          className="px-3 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>Hide from shop</span>
                        </button>
                      )}
                      {item.listingStatus === 'PAUSED' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleLifecycleAction(item.id, 'resume')}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <PlayCircle className="w-3.5 h-3.5" />
                          <span>Show in shop</span>
                        </button>
                      )}
                      {item.listingStatus !== 'ARCHIVED' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleLifecycleAction(item.id, 'archive')}
                          className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>Move to old</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleLifecycleAction(item.id, 'reactivate')}
                          className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] text-xs font-bold"
                        >
                          Bring back
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteListing(item)}
                        className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-500/25 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>

                  {/* Variants */}
                  {Array.isArray(item.variants) && item.variants.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-[var(--border-line)]">
                      {item.variants.map((v) => (
                        <div
                          key={v.id}
                          className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 flex items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <p className="font-bold">{v.title || v.sku}</p>
                            <p className="text-[var(--text-muted)]">
                              ₹{Number(v.sellingPrice || 0).toFixed(2)} {v.mrp ? `(MRP ₹${Number(v.mrp).toFixed(2)})` : ''}
                            </p>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setPriceModal({
                                  variantId: v.id,
                                  title: v.title || item.title,
                                  sellingPrice: String(v.sellingPrice || ''),
                                  mrp: String(v.mrp || ''),
                                  branchId: '',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-line)] font-bold"
                            >
                              Edit Price
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setBarcodeModal({
                                  variantId: v.id,
                                  title: v.title || item.title,
                                  idType: 'EAN',
                                  idValue: '',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-line)] font-bold inline-flex items-center gap-1"
                            >
                              <Barcode className="w-3 h-3" />
                              <span>Barcode</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MASTER CATALOG & BARCODE SCANNER */}
      {tab === 'MASTER' && (
        <div className="space-y-4">
          <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <ScanLine className="w-4 h-4 text-[#FF5722] absolute left-3.5 top-3" />
                <input
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Type the barcode number..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
              <button
                type="button"
                onClick={() => handleLookupBarcode()}
                disabled={busy}
                className="px-4 py-2.5 rounded-2xl bg-[#FF5722] text-white text-xs font-bold"
              >
                Find
              </button>
              <button
                type="button"
                onClick={() => setScanningCamera((s) => !s)}
                className="px-4 py-2.5 rounded-2xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4" />
                <span>{scanningCamera ? 'Stop Camera' : 'Scan with Camera'}</span>
              </button>
            </div>

            {scanningCamera && (
              <div className="rounded-2xl overflow-hidden border border-[var(--border-line)] bg-black max-w-sm">
                <video ref={videoRef} className="w-full h-48 object-cover" muted playsInline />
              </div>
            )}

            {barcodeResult && (
              <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold">
                    Found in: {barcodeResult.source}
                    {barcodeResult.attribution ? ` (${barcodeResult.attribution})` : ''}
                  </span>
                  <button type="button" onClick={() => setBarcodeResult(null)} aria-label="Close">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {barcodeResult.source === 'WYNKIE_MASTER_CATALOG' && barcodeResult.product && (
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-bold text-sm">{barcodeResult.product.title}</p>
                      <p className="text-[var(--text-muted)]">This product is in the WYNKIE list</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddMasterProductToStore(barcodeResult.product)}
                      className="px-3.5 py-2 rounded-xl bg-[#FF5722] text-white font-bold"
                    >
                      Add to Store
                    </button>
                  </div>
                )}

                {barcodeResult.source === 'OPEN_FOOD_FACTS' && barcodeResult.product && (
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="font-bold text-sm">
                        Is it this? {barcodeResult.product.title} ({barcodeResult.product.brandName || 'FMCG'})
                      </p>
                      <p className="text-[var(--text-muted)]">
                        Please check this is the right product before you add it.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleConfirmExternalSuggestion(barcodeResult.product)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold"
                    >
                      Yes, add my price
                    </button>
                  </div>
                )}

                {barcodeResult.source === 'NONE' && (
                  <p className="text-[var(--text-muted)]">
                    No product found for barcode {barcodeResult.barcode}. You can add it yourself.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
              <input
                type="text"
                value={masterSearch}
                onChange={(e) => {
                  setMasterSearch(e.target.value);
                  setMasterPage(0);
                }}
                placeholder="Search ready-made products (Maggi, Amul...)"
                className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setMasterPage(0);
              }}
              aria-label="Show one category"
              className="px-3 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-bold"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={brandFilter}
              onChange={(e) => {
                setBrandFilter(e.target.value);
                setMasterPage(0);
              }}
              aria-label="Show one brand"
              className="px-3 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-bold"
            >
              <option value="">All Brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {masterQuery.isLoading ? (
            <div className="h-48 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />
          ) : masterProducts.length === 0 ? (
            <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center text-sm text-[var(--text-muted)]">
              Nothing found. Use "+ Add my own" to add it yourself.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {masterProducts.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex gap-3">
                      {p.primaryImageUrl ? (
                        <img
                          src={p.primaryImageUrl}
                          alt={p.title || p.name}
                          loading="lazy"
                          className="w-14 h-14 rounded-2xl object-cover shrink-0 bg-[var(--bg-secondary)]"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-2xl bg-[var(--bg-secondary)] flex items-center justify-center shrink-0">
                          <Package className="w-6 h-6 text-[var(--text-muted)]" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm truncate">{p.title || p.name}</h3>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {p.brand?.name || 'Generic'} • {p.category?.name || 'Retail'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAddMasterProductToStore(p)}
                      className="w-full py-2 rounded-xl bg-[#FF5722]/15 hover:bg-[#FF5722] hover:text-white text-[#FF5722] text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add to my shop</span>
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>
                  Page {masterPage + 1} • {masterTotal} products
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={masterPage === 0}
                    onClick={() => setMasterPage((p) => Math.max(0, p - 1))}
                    className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] font-bold disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={(masterPage + 1) * 12 >= masterTotal}
                    onClick={() => setMasterPage((p) => p + 1)}
                    className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] font-bold disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 3: CREATE CUSTOM OR LOOSE-WEIGHT PRODUCT */}
      {tab === 'CREATE' && (
        <form
          onSubmit={handleCreateCustomProduct}
          className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-5"
        >
          <div className="flex items-center gap-2">
            <Scale className="w-5 h-5 text-[#FF5722]" />
            <h2 className="font-display font-bold text-lg">Add your own product</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="cp-title" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Product name *
              </label>
              <input
                id="cp-title"
                type="text"
                required
                value={customForm.title}
                onChange={(e) => setCustomForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="Organic Loose Basmati Rice"
                className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>

            <div>
              <label htmlFor="cp-category" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Category *
              </label>
              <select
                id="cp-category"
                value={customForm.categoryId}
                onChange={(e) => setCustomForm((p) => ({ ...p, categoryId: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              >
                <option value="">Choose a category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cp-subcategory" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Smaller group (optional)
              </label>
              <input
                id="cp-subcategory"
                type="text"
                value={customForm.subcategory}
                onChange={(e) => setCustomForm((p) => ({ ...p, subcategory: e.target.value }))}
                placeholder="e.g. Organic Grains, Bakery Bestsellers"
                className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>

            <div>
              <label htmlFor="cp-opening-stock" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                How many do you have? (optional)
              </label>
              <input
                id="cp-opening-stock"
                type="number"
                step="0.001"
                min="0"
                value={customForm.openingStockQty}
                onChange={(e) => setCustomForm((p) => ({ ...p, openingStockQty: e.target.value }))}
                placeholder="e.g. 25"
                className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">How do you sell it?</label>
              <select
                value={customForm.sellingMode}
                onChange={(e) =>
                  setCustomForm((p) => ({
                    ...p,
                    sellingMode: e.target.value,
                    unitLabel: e.target.value === 'WEIGHT' ? 'KG' : 'PCS',
                    stepQty: e.target.value === 'WEIGHT' ? '0.25' : '1',
                    minOrderQty: e.target.value === 'WEIGHT' ? '0.25' : '1',
                  }))
                }
                className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              >
                <option value="UNIT">By piece or pack</option>
                <option value="WEIGHT">Loose, by weight or litre</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">Unit and step</label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={customForm.unitLabel}
                  onChange={(e) => setCustomForm((p) => ({ ...p, unitLabel: e.target.value }))}
                  className="px-3 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                >
                  {customForm.sellingMode === 'WEIGHT' ? (
                    <>
                      <option value="KG">KG</option>
                      <option value="GRAM">GRAM</option>
                      <option value="LITER">LITER</option>
                    </>
                  ) : (
                    <>
                      <option value="PCS">PCS</option>
                      <option value="PACK">PACK</option>
                      <option value="BOX">BOX</option>
                    </>
                  )}
                </select>
                <input
                  type="number"
                  step="0.001"
                  required
                  value={customForm.stepQty}
                  onChange={(e) => setCustomForm((p) => ({ ...p, stepQty: e.target.value }))}
                  placeholder="Sold in steps of"
                  className="px-3 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="cp-price" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Selling Price (₹) *
              </label>
              <input
                id="cp-price"
                type="number"
                step="0.01"
                required
                value={customForm.sellingPrice}
                onChange={(e) => setCustomForm((p) => ({ ...p, sellingPrice: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>

            <div>
              <label htmlFor="cp-mrp" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                MRP (₹)
              </label>
              <input
                id="cp-mrp"
                type="number"
                step="0.01"
                value={customForm.mrp}
                onChange={(e) => setCustomForm((p) => ({ ...p, mrp: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>

            <div>
              <label htmlFor="cp-barcode" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Barcode (Optional)
              </label>
              <input
                id="cp-barcode"
                type="text"
                value={customForm.barcode}
                onChange={(e) => setCustomForm((p) => ({ ...p, barcode: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Photo (needed to show it in the shop)
              </label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setCustomForm((p) => ({ ...p, imageFile: e.target.files?.[0] || null }))}
                className="w-full text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-6 py-2.5 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold disabled:opacity-50"
            >
              {busy ? 'Creating...' : 'Save product'}
            </button>
          </div>
        </form>
      )}

      {/* Edit details */}
      {editModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="edit-details-title">
          <form onSubmit={handleSaveDetails} className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
            <h3 id="edit-details-title" className="font-display font-bold text-lg">Edit product</h3>
            <div>
              <label htmlFor="edit-title" className="block text-xs font-bold mb-1">Product name</label>
              <input
                id="edit-title"
                required
                maxLength={255}
                value={editModal.title}
                onChange={(e) => setEditModal((p) => ({ ...p, title: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />
            </div>
            <div>
              <label htmlFor="edit-category" className="block text-xs font-bold mb-1">Category</label>
              <select
                id="edit-category"
                value={editModal.categoryId}
                onChange={(e) => setEditModal((p) => ({ ...p, categoryId: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              >
                {!editModal.categoryId && <option value="">Choose a category</option>}
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.label || c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="edit-description" className="block text-xs font-bold mb-1">About this product</label>
              <textarea
                id="edit-description"
                rows={4}
                value={editModal.description}
                onChange={(e) => setEditModal((p) => ({ ...p, description: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditModal(null)} className="min-h-[44px] px-4 rounded-xl border text-sm font-bold">Cancel</button>
              <button type="submit" disabled={busy || !editModal.title.trim()} className="min-h-[44px] px-5 rounded-xl bg-[#FF5722] text-white text-sm font-bold disabled:opacity-50">
                {busy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Price Modal */}
      {priceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <form
            onSubmit={handleSavePrice}
            className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-lg">Update Price: {priceModal.title}</h3>
            <div>
              <label className="block text-xs font-bold mb-1">Where?</label>
              <select
                value={priceModal.branchId}
                onChange={(e) => setPriceModal((p) => ({ ...p, branchId: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              >
                <option value="">All branches</option>
                {availableBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    Only {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Selling Price (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={priceModal.sellingPrice}
                  onChange={(e) => setPriceModal((p) => ({ ...p, sellingPrice: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">MRP (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  value={priceModal.mrp}
                  onChange={(e) => setPriceModal((p) => ({ ...p, mrp: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPriceModal(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
                Save Price
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Barcode Registration Modal */}
      {barcodeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <form
            onSubmit={handleSaveBarcode}
            className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-lg">Add barcode: {barcodeModal.title}</h3>
            <div>
              <label className="block text-xs font-bold mb-1">Barcode type</label>
              <select
                value={barcodeModal.idType}
                onChange={(e) => setBarcodeModal((p) => ({ ...p, idType: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
              >
                <option value="EAN">EAN-13</option>
                <option value="GTIN-8">EAN-8 / GTIN-8</option>
                <option value="UPC">UPC-A</option>
                <option value="GTIN">GTIN</option>
                <option value="BARCODE">My own barcode</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Barcode number *</label>
              <input
                type="text"
                required
                value={barcodeModal.idValue}
                onChange={(e) => setBarcodeModal((p) => ({ ...p, idValue: e.target.value }))}
                placeholder="8901058851234"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBarcodeModal(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
                Save barcode
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
