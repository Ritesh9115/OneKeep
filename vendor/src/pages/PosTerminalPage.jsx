import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Monitor,
  Barcode,
  Search,
  Plus,
  Minus,
  Trash2,
  Printer,
  Clock,
  RotateCcw,
  BarChart3,
  X,
  PauseCircle,
  PlayCircle,
} from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { posService } from '../services/api/posService';
import { StatusBadge } from '../components/ui/StatusBadge';

export function PosTerminalPage() {
  const { activeVendorId, activeBranchId, availableBranches } = useVendor();
  const effectiveBranchId = activeBranchId || availableBranches?.[0]?.id || '';
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('terminal'); // terminal | shifts | returns | reports
  const [searchQuery, setSearchQuery] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cart, setCart] = useState([]);
  const [activeShift, setActiveShift] = useState(null);
  const [selectedRegisterId, setSelectedRegisterId] = useState('');
  const [openingFloat, setOpeningFloat] = useState('1000.00');
  const [actualCountedCash, setActualCountedCash] = useState('');
  const [drawerForm, setDrawerForm] = useState({ movementType: 'CASH_DROP', amount: '', reason: '' });
  const [registerForm, setRegisterForm] = useState({ registerCode: '', registerName: '' });
  const [customerForm, setCustomerForm] = useState({ name: 'Walk-in Customer', phone: '', gstin: '' });
  const [discountForm, setDiscountForm] = useState({ type: 'FIXED_AMOUNT', value: '0', reason: '' });
  const [tenders, setTenders] = useState([{ paymentMethod: 'CASH', amount: '', cashReceived: '', externalTerminalRef: '' }]);
  const [receiptNumber, setReceiptNumber] = useState('');
  const [returnSale, setReturnSale] = useState(null);
  const [findingSale, setFindingSale] = useState(false);
  const [returnForm, setReturnForm] = useState({
    posSaleId: '',
    posSaleItemId: '',
    quantity: '1',
    disposition: 'RESTOCKABLE',
    refundMethod: 'CASH',
    externalRefundRef: '',
    reason: '',
  });
  const [completedReceipt, setCompletedReceipt] = useState(null);
  const [completingSale, setCompletingSale] = useState(false);
  const [creatingRegister, setCreatingRegister] = useState(false);
  const [updatingRegisterId, setUpdatingRegisterId] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const { data: regData } = useQuery({
    queryKey: ['pos-registers', activeVendorId, effectiveBranchId],
    enabled: Boolean(activeVendorId && effectiveBranchId),
    queryFn: () => posService.listRegisters(activeVendorId, effectiveBranchId),
  });

  const { data: prodData, isLoading: isLoadingProducts, error: prodError } = useQuery({
    queryKey: ['pos-products', activeVendorId, effectiveBranchId, searchQuery, barcodeInput],
    enabled: Boolean(activeVendorId && effectiveBranchId && tab === 'terminal'),
    queryFn: () => posService.lookupProducts(activeVendorId, effectiveBranchId, { q: searchQuery, barcode: barcodeInput }),
  });

  const { data: shiftSummaryData } = useQuery({
    queryKey: ['pos-shift-summary', activeVendorId, activeShift?.id],
    enabled: Boolean(activeVendorId && activeShift?.id && tab === 'shifts'),
    queryFn: () => posService.getShiftSummary(activeVendorId, activeShift.id),
  });

  const { data: reportData } = useQuery({
    queryKey: ['pos-reports', activeVendorId, effectiveBranchId],
    enabled: Boolean(activeVendorId && tab === 'reports'),
    queryFn: () => posService.getReports(activeVendorId, effectiveBranchId),
  });

  const registers = React.useMemo(() => regData?.registers || [], [regData]);
  const products = prodData?.items || [];

  const effectiveSelectedRegisterId = selectedRegisterId || registers[0]?.id || '';
  const selectedRegister = registers.find((r) => r.id === effectiveSelectedRegisterId) || null;

  useEffect(() => {
    if (!registers.length) return;
    if (selectedRegister?.openShift) {
      if (activeShift?.id !== selectedRegister.openShift.id || activeShift?.status !== selectedRegister.openShift.status) {
        setActiveShift(selectedRegister.openShift);
      }
    } else if (!selectedRegisterId) {
      const openReg = registers.find((r) => r.openShift);
      if (openReg) {
        setSelectedRegisterId(openReg.id);
        setActiveShift(openReg.openShift);
      }
    } else if (selectedRegister && !selectedRegister.openShift && activeShift?.registerId === selectedRegister.id && activeShift?.status === 'OPEN') {
      setActiveShift(null);
    }
  }, [registers, selectedRegister, selectedRegisterId, activeShift?.id, activeShift?.registerId, activeShift?.status]);

  const subtotalEstimate = cart.reduce((sum, line) => sum + Number(line.sellingPrice) * line.quantity, 0);
  const taxEstimate = cart.reduce(
    (sum, line) => sum + Number(line.sellingPrice) * line.quantity * Number(line.taxRate || 0),
    0
  );
  const discountVal = Number(discountForm.value || 0);
  const discountEstimate =
    discountForm.type === 'PERCENTAGE' ? (subtotalEstimate * discountVal) / 100 : discountVal;
  const totalEstimate = Math.max(0, subtotalEstimate - discountEstimate + taxEstimate);

  const addToCart = (item) => {
    setError('');
    if (item.sellableQty <= 0) {
      setError(`${item.title} is out of stock at this branch.`);
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((p) => p.listingVariantId === item.listingVariantId);
      if (idx >= 0) {
        const nextQty = prev[idx].quantity + 1;
        if (nextQty > item.sellableQty) {
          setError(`Only ${item.sellableQty} unit(s) available for ${item.title}.`);
          return prev;
        }
        return prev.map((p, i) => (i === idx ? { ...p, quantity: nextQty } : p));
      }
      return [...prev, { ...item, quantity: 1 }];
    });
  };

  const updateCartQty = (variantId, delta) => {
    setCart((prev) =>
      prev
        .map((it) => {
          if (it.listingVariantId !== variantId) return it;
          const next = it.quantity + delta;
          if (next > it.sellableQty) {
            setError(`Insufficient stock (available: ${it.sellableQty}).`);
            return it;
          }
          return { ...it, quantity: next };
        })
        .filter((it) => it.quantity > 0)
    );
  };

  const handleOpenShift = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const regId = selectedRegisterId || registers[0]?.id;
      const shift = await posService.openShift(activeVendorId, {
        registerId: regId,
        branchId: effectiveBranchId,
        openingFloat,
      });
      setActiveShift(shift);
      setSuccessMsg('Shift started.');
    } catch (err) {
      setError(err?.message || 'Could not start the shift.');
    }
  };

  const handleCompleteSale = async (e) => {
    e.preventDefault();
    if (completingSale) return;
    setError('');
    setSuccessMsg('');
    setCompletingSale(true);
    try {
      const shiftId = activeShift?.id;
      const registerId = activeShift?.registerId || selectedRegisterId || registers[0]?.id;
      if (!shiftId || !registerId) {
        setError('Start a shift before you make a sale.');
        return;
      }
      const normalizedTenders = tenders.map((t) => ({
        paymentMethod: t.paymentMethod,
        amount: t.amount || totalEstimate.toFixed(2),
        ...(t.paymentMethod === 'CASH' && t.cashReceived ? { cashReceived: t.cashReceived } : {}),
        ...(t.paymentMethod === 'CARD' ? { externalTerminalRef: t.externalTerminalRef } : {}),
      }));

      const res = await posService.createSale(activeVendorId, {
        registerId,
        shiftId,
        branchId: effectiveBranchId,
        walkInCustomerName: customerForm.name || 'Walk-in Customer',
        walkInCustomerPhone: customerForm.phone || undefined,
        customerGstin: customerForm.gstin || undefined,
        items: cart.map((c) => ({ listingVariantId: c.listingVariantId, quantity: c.quantity })),
        ...(discountVal > 0
          ? {
              discount: {
                type: discountForm.type,
                value: discountForm.value,
                reason: discountForm.reason || 'POS cashier discount',
              },
            }
          : {}),
        tenders: normalizedTenders,
        idempotencyKey: `pos_ui_${Date.now()}`,
      });
      setCompletedReceipt(res?.sale || res);
      setCart([]);
      setTenders([{ paymentMethod: 'CASH', amount: '', cashReceived: '', externalTerminalRef: '' }]);
      setDiscountForm({ type: 'FIXED_AMOUNT', value: '0', reason: '' });
      setSuccessMsg('Sale saved.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['pos-products'] }),
        queryClient.invalidateQueries({ queryKey: ['pos-registers'] }),
        queryClient.invalidateQueries({ queryKey: ['pos-shift-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['pos-reports'] }),
      ]);
    } catch (err) {
      setError(err?.message || 'Could not save this sale.');
    } finally {
      setCompletingSale(false);
    }
  };

  const handleCreateRegister = async (e) => {
    e.preventDefault();
    if (creatingRegister) return;
    setError('');
    setSuccessMsg('');
    setCreatingRegister(true);
    try {
      const created = await posService.createRegister(activeVendorId, {
        branchId: effectiveBranchId,
        registerCode: registerForm.registerCode,
        registerName: registerForm.registerName,
      });
      setRegisterForm({ registerCode: '', registerName: '' });
      if (created?.id) setSelectedRegisterId(created.id);
      setSuccessMsg(`Counter ${created?.registerCode || ''} created successfully.`.trim());
      await queryClient.invalidateQueries({ queryKey: ['pos-registers'] });
    } catch (err) {
      const msg = String(err?.message || '');
      if (err?.status === 409 || /already exists/i.test(msg)) {
        await queryClient.invalidateQueries({ queryKey: ['pos-registers'] });
        setError(msg || 'This branch already has a counter with that code.');
      } else {
        setError(msg || 'Could not add this counter.');
      }
    } finally {
      setCreatingRegister(false);
    }
  };

  const handleToggleRegisterStatus = async (register, nextActive) => {
    if (!register?.id) return;
    setError('');
    setSuccessMsg('');
    setUpdatingRegisterId(register.id);
    try {
      await posService.updateRegisterStatus(activeVendorId, register.id, {
        branchId: effectiveBranchId,
        isActive: nextActive,
      });
      setSuccessMsg(
        `Register ${register.registerCode} ${nextActive ? 'resumed and active' : 'paused / closed'}.`
      );
      await queryClient.invalidateQueries({ queryKey: ['pos-registers'] });
    } catch (err) {
      setError(err?.message || 'Could not update this counter.');
    } finally {
      setUpdatingRegisterId('');
    }
  };

  const handleDrawerMovement = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await posService.recordDrawerMovement(activeVendorId, activeShift.id, {
        ...drawerForm,
        branchId: effectiveBranchId,
        idempotencyKey: `drawer_${Date.now()}`,
      });
      setDrawerForm({ movementType: 'CASH_DROP', amount: '', reason: '' });
      await queryClient.invalidateQueries({ queryKey: ['pos-shift-summary'] });
    } catch (err) {
      setError(err?.message || 'Could not save this cash change.');
    }
  };

  const handleCloseShift = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await posService.closeShift(activeVendorId, activeShift.id, {
        branchId: effectiveBranchId,
        actualCountedCash,
      });
      setActiveShift(res.shift);
      setSuccessMsg(`Shift status: ${res.shift.status}`);
      await queryClient.invalidateQueries({ queryKey: ['pos-shift-summary'] });
    } catch (err) {
      setError(err?.message || 'Unable to close shift.');
    }
  };

  const handleFindSale = async () => {
    setError('');
    setSuccessMsg('');
    setFindingSale(true);
    try {
      const sale = await posService.findSale(activeVendorId, receiptNumber, effectiveBranchId);
      setReturnSale(sale);
      setReturnForm((prev) => ({ ...prev, posSaleId: sale.id, posSaleItemId: '' }));
    } catch (err) {
      setReturnSale(null);
      setReturnForm((prev) => ({ ...prev, posSaleId: '', posSaleItemId: '' }));
      setError(err?.message || 'Could not find this sale.');
    } finally {
      setFindingSale(false);
    }
  };

  const handleProcessReturn = async (e) => {
    e.preventDefault();
    if (!returnForm.posSaleId) {
      setError('Find the sale with its receipt number first.');
      return;
    }
    setError('');
    setSuccessMsg('');
    try {
      const res = await posService.processReturn(activeVendorId, {
        posSaleId: returnForm.posSaleId,
        branchId: effectiveBranchId,
        shiftId: activeShift?.id || null,
        refundMethod: returnForm.refundMethod,
        ...(returnForm.refundMethod === 'CARD' && returnForm.externalRefundRef
          ? { externalRefundRef: returnForm.externalRefundRef }
          : {}),
        reason: returnForm.reason,
        items: [
          {
            posSaleItemId: returnForm.posSaleItemId,
            quantity: Number(returnForm.quantity),
            disposition: returnForm.disposition,
          },
        ],
        idempotencyKey: `posret_ui_${Date.now()}`,
      });
      setSuccessMsg(`Return done: ${res?.posReturn?.returnNumber || 'Completed'}`);
      setReturnSale(null);
      setReceiptNumber('');
      setReturnForm((prev) => ({ ...prev, posSaleId: '', posSaleItemId: '', quantity: '1' }));
    } catch (err) {
      setError(err?.message || 'Could not save this return.');
    }
  };

  if (!activeVendorId || !effectiveBranchId) {
    return <div className="p-6 text-sm text-[var(--text-muted)]">Choose a shop and branch first.</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Monitor className="w-5 h-5 text-[#FF5722]" /> Counter billing
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Bill customers in your shop, take cash, UPI or card, and take returns.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'terminal', label: 'New bill', icon: Monitor },
            { id: 'shifts', label: 'Shifts and cash', icon: Clock },
            { id: 'returns', label: 'Returns', icon: RotateCcw },
            { id: 'reports', label: 'Reports', icon: BarChart3 },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                  tab === t.id ? 'bg-[#FF5722] text-white' : 'border border-[var(--border-line)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600">{error}</div>}
      {successMsg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700">{successMsg}</div>}

      {tab === 'terminal' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            {!activeShift ? (
              <form onSubmit={handleOpenShift} className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 flex flex-wrap items-center gap-2">
                <select
                  value={effectiveSelectedRegisterId}
                  onChange={(e) => setSelectedRegisterId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
                >
                  <option value="">Choose a counter...</option>
                  {registers.map((r) => (
                    <option key={r.id} value={r.id} disabled={!r.isActive}>
                      {r.registerCode} — {r.registerName}{!r.isActive ? ' (Paused)' : ''}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(e.target.value)}
                  placeholder="Cash at start"
                  className="w-32 px-3 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
                />
                <button type="submit" className="px-3 py-1.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
                  Start shift
                </button>
              </form>
            ) : (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <StatusBadge status={activeShift.status} />
                  <span className="font-bold">
                    {selectedRegister ? `${selectedRegister.registerCode} — ${selectedRegister.registerName}` : 'Counter'}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    Cash at start: ₹{activeShift.openingFloat}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('shifts')}
                  className="px-3 py-1 rounded-xl border border-[var(--border-line)] font-bold hover:bg-[var(--bg-card)]"
                >
                  End shift
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                <input
                  placeholder="Search by name or code..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-card)] text-xs"
                />
              </div>
              <div className="relative">
                <Barcode className="w-4 h-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                <input
                  placeholder="Scan or type a barcode..."
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-card)] text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {prodError ? (
                <div className="sm:col-span-2 p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-600">
                  Could not load products: {prodError.message || 'Search failed.'}
                </div>
              ) : isLoadingProducts ? (
                <div className="sm:col-span-2 p-6 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] text-xs text-[var(--text-muted)] text-center">
                  Loading products...
                </div>
              ) : products.length === 0 ? (
                <div className="sm:col-span-2 p-6 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] text-xs text-[var(--text-muted)] text-center">
                  No products found{searchQuery ? ` matching "${searchQuery}"` : ''}. Add products in Products or Stock to sell here.
                </div>
              ) : (
                products.map((item) => (
                  <div key={item.listingVariantId} className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-3 flex flex-col justify-between gap-2">
                    <div>
                      <div className="flex justify-between items-start gap-2">
                        <span className="text-xs font-bold">{item.title}</span>
                        <span className="text-xs font-black text-[#FF5722]">₹{item.sellingPrice}</span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {item.variantTitle} • Code {item.sku} • Stock: {item.sellableQty}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={item.sellableQty <= 0}
                      onClick={() => addToCart(item)}
                      className="w-full py-1.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-40"
                    >
                      {item.sellableQty > 0 ? 'Add to Bill' : 'Out of Stock'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleCompleteSale} className="lg:col-span-5 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 space-y-4">
            <h2 className="text-sm font-bold">Bill ({cart.length} items)</h2>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {cart.map((c) => (
                <div key={c.listingVariantId} className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--border-line)]">
                  <div>
                    <p className="font-semibold">{c.title}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">₹{c.sellingPrice} × {c.quantity}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => updateCartQty(c.listingVariantId, -1)} className="p-1 rounded border border-[var(--border-line)]">
                      <Minus className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => updateCartQty(c.listingVariantId, 1)} className="p-1 rounded border border-[var(--border-line)]">
                      <Plus className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => updateCartQty(c.listingVariantId, -c.quantity)} className="p-1 rounded text-red-500">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <input
                placeholder="Walk-in Customer"
                value={customerForm.name}
                onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
              />
              <input
                placeholder="Customer GST number (optional)"
                value={customerForm.gstin}
                onChange={(e) => setCustomerForm({ ...customerForm, gstin: e.target.value })}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
              />
            </div>

            <div className="space-y-1 text-xs border-t border-[var(--border-line)] pt-2">
              <div className="flex justify-between"><span>Subtotal</span><span>₹{subtotalEstimate.toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Discount</span><span>-₹{discountEstimate.toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Tax</span><span>₹{taxEstimate.toFixed(2)}</span></div>
              <div className="flex justify-between text-sm font-black"><span>To pay</span><span>₹{totalEstimate.toFixed(2)}</span></div>
            </div>

            <div className="space-y-2 border-t border-[var(--border-line)] pt-2">
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs font-bold">Payment</span>
                <div className="flex items-center gap-2">
                  {tenders.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setTenders((p) => [p[0] || { paymentMethod: 'CASH', amount: '', cashReceived: '', externalTerminalRef: '' }])}
                      className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-rose-500"
                    >
                      One payment only
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setTenders((p) => [...p, { paymentMethod: 'UPI', amount: '', cashReceived: '', externalTerminalRef: '' }])}
                    className="text-[11px] font-bold text-[#FF5722]"
                  >
                    + Split payment
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-12 gap-1.5 text-[10px] font-semibold text-[var(--text-muted)] px-0.5">
                <span className="col-span-3">Method</span>
                <span className="col-span-4">Amount (₹)</span>
                <span className="col-span-4">Cash Given / Ref</span>
                <span className="col-span-1" />
              </div>
              {tenders.map((t, idx) => {
                const billAmt = Number(t.amount || (tenders.length === 1 ? totalEstimate : 0));
                const cashGiven = Number(t.cashReceived || 0);
                const changeDue = t.paymentMethod === 'CASH' && cashGiven > billAmt ? cashGiven - billAmt : 0;
                return (
                  <div key={idx} className="space-y-1">
                    <div className="grid grid-cols-12 gap-1.5 text-xs items-center">
                      <select
                        aria-label={`Payment method ${idx + 1}`}
                        value={t.paymentMethod}
                        onChange={(e) =>
                          setTenders((p) =>
                            p.map((x, i) =>
                              i === idx
                                ? { ...x, paymentMethod: e.target.value, cashReceived: '', externalTerminalRef: '' }
                                : x
                            )
                          )
                        }
                        className="col-span-3 px-2 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
                      >
                        <option value="CASH">CASH</option>
                        <option value="UPI">UPI</option>
                        <option value="CARD">CARD</option>
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        aria-label={`Bill split amount ${idx + 1}`}
                        placeholder={totalEstimate.toFixed(2)}
                        value={t.amount}
                        onChange={(e) => setTenders((p) => p.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))}
                        className="col-span-4 px-2 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
                      />
                      {t.paymentMethod === 'CASH' ? (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          aria-label={`Cash received from customer ${idx + 1}`}
                          placeholder="Cash Recd ₹"
                          title="Cash handed by customer (optional if exact change)"
                          value={t.cashReceived}
                          onChange={(e) => setTenders((p) => p.map((x, i) => (i === idx ? { ...x, cashReceived: e.target.value } : x)))}
                          className="col-span-4 px-2 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
                        />
                      ) : t.paymentMethod === 'CARD' ? (
                        <input
                          aria-label={`Card slip number ${idx + 1}`}
                          placeholder="Card slip number"
                          value={t.externalTerminalRef}
                          onChange={(e) => setTenders((p) => p.map((x, i) => (i === idx ? { ...x, externalTerminalRef: e.target.value } : x)))}
                          className="col-span-4 px-2 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
                        />
                      ) : (
                        <span className="col-span-4 text-[10px] text-[var(--text-muted)] self-center px-1">QR on submit</span>
                      )}
                      <div className="col-span-1 flex justify-end">
                        {tenders.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Remove payment ${idx + 1}`}
                            title="Remove payment line"
                            onClick={() => setTenders((p) => p.filter((_, i) => i !== idx))}
                            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    {changeDue > 0 && (
                      <p className="text-[11px] font-semibold text-emerald-600 pl-1">
                        Return Change: ₹{changeDue.toFixed(2)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={cart.length === 0 || completingSale}
              className="w-full py-2.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-40"
            >
              {completingSale ? 'Completing Sale...' : 'Finish sale'}
            </button>

            {completedReceipt && (
              <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-xs space-y-1">
                <div className="flex justify-between items-center">
                  <span className="font-bold">Sale #{completedReceipt.saleNumber}</span>
                  <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 text-[#FF5722] font-bold">
                    <Printer className="w-3.5 h-3.5" /> Print Receipt
                  </button>
                </div>
                <p>Invoice: {completedReceipt.invoice?.invoiceNumber || 'Pending UPI verification'}</p>
                <p>Total: ₹{completedReceipt.totalAmount}</p>
              </div>
            )}
          </form>
        </div>
      )}

      {tab === 'shifts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-4">
            <form onSubmit={handleCreateRegister} className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 space-y-3">
              <h2 className="text-sm font-bold">Add a counter</h2>
              <input
                required
                placeholder="Counter code (e.g. REG-01)"
                value={registerForm.registerCode}
                onChange={(e) => setRegisterForm({ ...registerForm, registerCode: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
              />
              <input
                required
                placeholder="Counter name (e.g. Front counter)"
                value={registerForm.registerName}
                onChange={(e) => setRegisterForm({ ...registerForm, registerName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
              />
              <button
                type="submit"
                disabled={creatingRegister}
                className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-50"
              >
                {creatingRegister ? 'Adding...' : 'Add counter'}
              </button>
            </form>

            <div className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 space-y-3 text-xs">
              <h2 className="text-sm font-bold">Counters ({registers.length})</h2>
              {registers.length === 0 ? (
                <p className="text-[var(--text-muted)]">No counters here yet.</p>
              ) : (
                <div className="space-y-2">
                  {registers.map((reg) => {
                    const isOpenShift = reg.openShift?.status === 'OPEN';
                    const isBusy = updatingRegisterId === reg.id;
                    return (
                      <div
                        key={reg.id}
                        className="p-3 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold">{reg.registerCode}</span>
                            <span className="text-[var(--text-muted)]">— {reg.registerName}</span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1">
                            <StatusBadge status={reg.isActive ? 'ACTIVE' : 'PAUSED'} label={reg.isActive ? 'ACTIVE' : 'PAUSED'} />
                            {isOpenShift && <StatusBadge status="OPEN" label="SHIFT OPEN" />}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRegisterId(reg.id);
                              if (reg.openShift) setActiveShift(reg.openShift);
                              setTab('terminal');
                            }}
                            className="px-2.5 py-1.5 rounded-xl border border-[var(--border-line)] font-bold hover:bg-[var(--bg-card)]"
                          >
                            Use
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleRegisterStatus(reg, !reg.isActive)}
                            className={`px-2.5 py-1.5 rounded-xl font-bold inline-flex items-center gap-1 disabled:opacity-50 ${
                              reg.isActive
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {reg.isActive ? (
                              <>
                                <PauseCircle className="w-3.5 h-3.5" />
                                <span>Pause / Close</span>
                              </>
                            ) : (
                              <>
                                <PlayCircle className="w-3.5 h-3.5" />
                                <span>Activate</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {activeShift && (
            <div className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <h2 className="text-sm font-bold">This shift</h2>
                <StatusBadge status={activeShift.status} />
              </div>
              {shiftSummaryData?.reconciliation && (
                <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-[var(--bg-main)]">
                  <span>Cash at start: ₹{shiftSummaryData.reconciliation.openingFloat}</span>
                  <span>Cash there should be: ₹{shiftSummaryData.reconciliation.expectedClosingCash}</span>
                  <span>UPI Total: ₹{shiftSummaryData.reconciliation.upiTotal}</span>
                  <span>Card Total: ₹{shiftSummaryData.reconciliation.cardTotal}</span>
                </div>
              )}
              <form onSubmit={handleDrawerMovement} className="flex gap-2">
                <select
                  value={drawerForm.movementType}
                  onChange={(e) => setDrawerForm({ ...drawerForm, movementType: e.target.value })}
                  className="px-2 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
                >
                  <option value="CASH_DROP">Cash taken out</option>
                  <option value="ADJUSTMENT">Correction</option>
                </select>
                <input
                  required
                  type="number"
                  placeholder="Amount"
                  value={drawerForm.amount}
                  onChange={(e) => setDrawerForm({ ...drawerForm, amount: e.target.value })}
                  className="w-24 px-2 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
                />
                <input
                  required
                  placeholder="Reason"
                  value={drawerForm.reason}
                  onChange={(e) => setDrawerForm({ ...drawerForm, reason: e.target.value })}
                  className="flex-1 px-2 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
                />
                <button type="submit" className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] font-bold">
                  Record
                </button>
              </form>
              <form onSubmit={handleCloseShift} className="flex gap-2 pt-2 border-t border-[var(--border-line)]">
                <input
                  required
                  type="number"
                  step="0.01"
                  placeholder="Cash you counted"
                  value={actualCountedCash}
                  onChange={(e) => setActualCountedCash(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)]"
                />
                <button type="submit" className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white font-bold">
                  Close Shift
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {tab === 'returns' && (
        <form onSubmit={handleProcessReturn} className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-5 space-y-3 max-w-xl">
          <h2 className="text-sm font-bold">Take a return</h2>
          <div className="flex gap-2">
            <input
              aria-label="Receipt number"
              placeholder="Receipt number"
              value={receiptNumber}
              onChange={(e) => setReceiptNumber(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleFindSale();
                }
              }}
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
            <button
              type="button"
              disabled={!receiptNumber.trim() || findingSale}
              onClick={handleFindSale}
              className="px-4 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold disabled:opacity-40"
            >
              {findingSale ? 'Finding…' : 'Find sale'}
            </button>
          </div>
          {returnSale && (
            <select
              required
              aria-label="Item to return"
              value={returnForm.posSaleItemId}
              onChange={(e) => setReturnForm({ ...returnForm, posSaleItemId: e.target.value, quantity: '1' })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            >
              <option value="">Which item is coming back?</option>
              {returnSale.items.map((item) => (
                <option key={item.id} value={item.id} disabled={item.returnableQuantity <= 0}>
                  {item.title} • ₹{item.unitPrice} • {item.returnableQuantity > 0 ? `${item.returnableQuantity} can be returned` : 'already returned'}
                </option>
              ))}
            </select>
          )}
          <div className="grid grid-cols-3 gap-2">
            <input
              required
              type="number"
              min="1"
              max={returnSale?.items.find((item) => item.id === returnForm.posSaleItemId)?.returnableQuantity}
              aria-label="How many"
              value={returnForm.quantity}
              onChange={(e) => setReturnForm({ ...returnForm, quantity: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
            <select
              value={returnForm.disposition}
              onChange={(e) => setReturnForm({ ...returnForm, disposition: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            >
              <option value="RESTOCKABLE">Good – put back in stock</option>
              <option value="DAMAGED">Damaged</option>
              <option value="QUARANTINED">Keep aside to check</option>
            </select>
            <select
              value={returnForm.refundMethod}
              onChange={(e) => setReturnForm({ ...returnForm, refundMethod: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            >
              <option value="CASH">CASH</option>
              <option value="UPI">UPI</option>
              <option value="CARD">CARD</option>
            </select>
          </div>
          {returnForm.refundMethod === 'CARD' && (
            <input
              required
              placeholder="Refund number on the card slip"
              value={returnForm.externalRefundRef}
              onChange={(e) => setReturnForm({ ...returnForm, externalRefundRef: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
          )}
          <input
            required
            placeholder="Why is it coming back?"
            value={returnForm.reason}
            onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
            Save return
          </button>
        </form>
      )}

      {tab === 'reports' && (
        <div className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-5 space-y-4 text-xs">
          <h2 className="text-sm font-bold">Counter sales report</h2>
          {reportData?.totals ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-[var(--bg-main)]">
                <p className="text-[var(--text-muted)]">Total sales</p>
                <p className="text-base font-black">₹{reportData.totals.grossSales}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)]">
                <p className="text-[var(--text-muted)]">Tax Collected</p>
                <p className="text-base font-black">₹{reportData.totals.taxCollected}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)]">
                <p className="text-[var(--text-muted)]">Cash / UPI / Card</p>
                <p className="font-bold">
                  ₹{reportData.byPaymentMethod?.CASH} / ₹{reportData.byPaymentMethod?.UPI} / ₹{reportData.byPaymentMethod?.CARD}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)]">
                <p className="text-[var(--text-muted)]">Refunds Issued</p>
                <p className="text-base font-black">₹{reportData.totals.refundsIssued}</p>
              </div>
            </div>
          ) : (
            <p className="text-[var(--text-muted)]">Loading report...</p>
          )}
        </div>
      )}
    </div>
  );
}
