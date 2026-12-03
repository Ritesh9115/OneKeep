import React, { useState } from 'react';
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
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const { data: regData } = useQuery({
    queryKey: ['pos-registers', activeVendorId, effectiveBranchId],
    enabled: Boolean(activeVendorId && effectiveBranchId),
    queryFn: () => posService.listRegisters(activeVendorId, effectiveBranchId),
  });

  const { data: prodData } = useQuery({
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

  const registers = regData?.registers || [];
  const products = prodData?.items || [];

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
      setSuccessMsg('POS shift opened.');
    } catch (err) {
      setError(err?.message || 'Unable to open shift.');
    }
  };

  const handleCompleteSale = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    try {
      const shiftId = activeShift?.id;
      const registerId = activeShift?.registerId || selectedRegisterId || registers[0]?.id;
      if (!shiftId || !registerId) {
        setError('Open a register shift before completing a POS sale.');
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
      setSuccessMsg('POS sale recorded.');
      await queryClient.invalidateQueries({ queryKey: ['pos-products'] });
    } catch (err) {
      setError(err?.message || 'Unable to complete POS sale.');
    }
  };

  const handleCreateRegister = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await posService.createRegister(activeVendorId, {
        branchId: effectiveBranchId,
        registerCode: registerForm.registerCode,
        registerName: registerForm.registerName,
      });
      setRegisterForm({ registerCode: '', registerName: '' });
      await queryClient.invalidateQueries({ queryKey: ['pos-registers'] });
    } catch (err) {
      setError(err?.message || 'Unable to create register.');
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
      setError(err?.message || 'Unable to record drawer movement.');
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

  const handleProcessReturn = async (e) => {
    e.preventDefault();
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
      setSuccessMsg(`Return processed: ${res?.posReturn?.returnNumber || 'Completed'}`);
    } catch (err) {
      setError(err?.message || 'Unable to process POS return.');
    }
  };

  if (!activeVendorId || !effectiveBranchId) {
    return <div className="p-6 text-sm text-[var(--text-muted)]">Select an active store & branch to launch POS.</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Monitor className="w-5 h-5 text-[#FF5722]" /> WYNKIE Store POS & Operations
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Walk-in billing, Cash/UPI/Card split tenders, shift drawer reconciliation, returns, and branch reports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'terminal', label: 'POS Terminal', icon: Monitor },
            { id: 'shifts', label: 'Shifts & Drawer', icon: Clock },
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
                  tab === t.id ? 'bg-[#FF5722] text-white' : 'border border-[var(--border-color)]'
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
            {!activeShift && (
              <form onSubmit={handleOpenShift} className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4 flex flex-wrap items-center gap-2">
                <select
                  value={selectedRegisterId || registers[0]?.id || ''}
                  onChange={(e) => setSelectedRegisterId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                >
                  <option value="">Select Register...</option>
                  {registers.map((r) => (
                    <option key={r.id} value={r.id}>{r.registerCode} — {r.registerName}</option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(e.target.value)}
                  placeholder="Opening Float"
                  className="w-32 px-3 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                />
                <button type="submit" className="px-3 py-1.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
                  Open Shift
                </button>
              </form>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                <input
                  placeholder="Search product name or SKU..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-xs"
                />
              </div>
              <div className="relative">
                <Barcode className="w-4 h-4 absolute left-3 top-2.5 text-[var(--text-muted)]" />
                <input
                  placeholder="Scan or enter barcode (EAN/UPC)..."
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {products.map((item) => (
                <div key={item.listingVariantId} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-3 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-xs font-bold">{item.title}</span>
                      <span className="text-xs font-black text-[#FF5722]">₹{item.sellingPrice}</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {item.variantTitle} • SKU {item.sku} • Stock: {item.sellableQty}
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
              ))}
            </div>
          </div>

          <form onSubmit={handleCompleteSale} className="lg:col-span-5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-4">
            <h2 className="text-sm font-bold">Current POS Bill ({cart.length} items)</h2>
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {cart.map((c) => (
                <div key={c.listingVariantId} className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--border-color)]">
                  <div>
                    <p className="font-semibold">{c.title}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">₹{c.sellingPrice} × {c.quantity}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => updateCartQty(c.listingVariantId, -1)} className="p-1 rounded border border-[var(--border-color)]">
                      <Minus className="w-3 h-3" />
                    </button>
                    <button type="button" onClick={() => updateCartQty(c.listingVariantId, 1)} className="p-1 rounded border border-[var(--border-color)]">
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
                className="px-2.5 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
              />
              <input
                placeholder="Customer GSTIN (opt.)"
                value={customerForm.gstin}
                onChange={(e) => setCustomerForm({ ...customerForm, gstin: e.target.value })}
                className="px-2.5 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
              />
            </div>

            <div className="space-y-1 text-xs border-t border-[var(--border-color)] pt-2">
              <div className="flex justify-between"><span>Subtotal</span><span>₹{subtotalEstimate.toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Discount</span><span>-₹{discountEstimate.toFixed(2)}</span></div>
              <div className="flex justify-between"><span>Est. Tax</span><span>₹{taxEstimate.toFixed(2)}</span></div>
              <div className="flex justify-between text-sm font-black"><span>Payable</span><span>₹{totalEstimate.toFixed(2)}</span></div>
            </div>

            <div className="space-y-2 border-t border-[var(--border-color)] pt-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold">Payment Tenders</span>
                <button
                  type="button"
                  onClick={() => setTenders((p) => [...p, { paymentMethod: 'UPI', amount: '', cashReceived: '', externalTerminalRef: '' }])}
                  className="text-[11px] font-bold text-[#FF5722]"
                >
                  + Split Tender
                </button>
              </div>
              {tenders.map((t, idx) => (
                <div key={idx} className="grid grid-cols-3 gap-1.5 text-xs">
                  <select
                    value={t.paymentMethod}
                    onChange={(e) => setTenders((p) => p.map((x, i) => (i === idx ? { ...x, paymentMethod: e.target.value } : x)))}
                    className="px-2 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
                  >
                    <option value="CASH">CASH</option>
                    <option value="UPI">UPI</option>
                    <option value="CARD">CARD</option>
                  </select>
                  <input
                    placeholder={totalEstimate.toFixed(2)}
                    value={t.amount}
                    onChange={(e) => setTenders((p) => p.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))}
                    className="px-2 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
                  />
                  {t.paymentMethod === 'CASH' ? (
                    <input
                      placeholder="Cash Given"
                      value={t.cashReceived}
                      onChange={(e) => setTenders((p) => p.map((x, i) => (i === idx ? { ...x, cashReceived: e.target.value } : x)))}
                      className="px-2 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
                    />
                  ) : t.paymentMethod === 'CARD' ? (
                    <input
                      placeholder="Terminal Ref"
                      value={t.externalTerminalRef}
                      onChange={(e) => setTenders((p) => p.map((x, i) => (i === idx ? { ...x, externalTerminalRef: e.target.value } : x)))}
                      className="px-2 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
                    />
                  ) : (
                    <span className="text-[10px] text-[var(--text-muted)] self-center">QR on submit</span>
                  )}
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={cart.length === 0}
              className="w-full py-2.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-40"
            >
              Complete POS Sale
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
          <form onSubmit={handleCreateRegister} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-3">
            <h2 className="text-sm font-bold">Configure POS Register</h2>
            <input
              required
              placeholder="Register Code (e.g. REG-01)"
              value={registerForm.registerCode}
              onChange={(e) => setRegisterForm({ ...registerForm, registerCode: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
            <input
              required
              placeholder="Register Name (e.g. Front Counter 1)"
              value={registerForm.registerName}
              onChange={(e) => setRegisterForm({ ...registerForm, registerName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
              Create Register
            </button>
          </form>

          {activeShift && (
            <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <h2 className="text-sm font-bold">Active Shift Reconciliation</h2>
                <StatusBadge status={activeShift.status} />
              </div>
              {shiftSummaryData?.reconciliation && (
                <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-[var(--bg-main)]">
                  <span>Opening Float: ₹{shiftSummaryData.reconciliation.openingFloat}</span>
                  <span>Expected Cash: ₹{shiftSummaryData.reconciliation.expectedClosingCash}</span>
                  <span>UPI Total: ₹{shiftSummaryData.reconciliation.upiTotal}</span>
                  <span>Card Total: ₹{shiftSummaryData.reconciliation.cardTotal}</span>
                </div>
              )}
              <form onSubmit={handleDrawerMovement} className="flex gap-2">
                <select
                  value={drawerForm.movementType}
                  onChange={(e) => setDrawerForm({ ...drawerForm, movementType: e.target.value })}
                  className="px-2 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
                >
                  <option value="CASH_DROP">CASH_DROP</option>
                  <option value="ADJUSTMENT">ADJUSTMENT</option>
                </select>
                <input
                  required
                  type="number"
                  placeholder="Amount"
                  value={drawerForm.amount}
                  onChange={(e) => setDrawerForm({ ...drawerForm, amount: e.target.value })}
                  className="w-24 px-2 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
                />
                <input
                  required
                  placeholder="Reason"
                  value={drawerForm.reason}
                  onChange={(e) => setDrawerForm({ ...drawerForm, reason: e.target.value })}
                  className="flex-1 px-2 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
                />
                <button type="submit" className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] font-bold">
                  Record
                </button>
              </form>
              <form onSubmit={handleCloseShift} className="flex gap-2 pt-2 border-t border-[var(--border-color)]">
                <input
                  required
                  type="number"
                  step="0.01"
                  placeholder="Actual Counted Cash"
                  value={actualCountedCash}
                  onChange={(e) => setActualCountedCash(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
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
        <form onSubmit={handleProcessReturn} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-3 max-w-xl">
          <h2 className="text-sm font-bold">Process POS Return & Inspection</h2>
          <input
            required
            placeholder="POS Sale UUID"
            value={returnForm.posSaleId}
            onChange={(e) => setReturnForm({ ...returnForm, posSaleId: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <input
            required
            placeholder="POS Sale Item UUID"
            value={returnForm.posSaleItemId}
            onChange={(e) => setReturnForm({ ...returnForm, posSaleItemId: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              required
              type="number"
              min="1"
              value={returnForm.quantity}
              onChange={(e) => setReturnForm({ ...returnForm, quantity: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
            <select
              value={returnForm.disposition}
              onChange={(e) => setReturnForm({ ...returnForm, disposition: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            >
              <option value="RESTOCKABLE">RESTOCKABLE</option>
              <option value="DAMAGED">DAMAGED</option>
              <option value="QUARANTINED">QUARANTINED</option>
            </select>
            <select
              value={returnForm.refundMethod}
              onChange={(e) => setReturnForm({ ...returnForm, refundMethod: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            >
              <option value="CASH">CASH</option>
              <option value="UPI">UPI</option>
              <option value="CARD">CARD</option>
            </select>
          </div>
          {returnForm.refundMethod === 'CARD' && (
            <input
              required
              placeholder="External Card Terminal Refund Ref"
              value={returnForm.externalRefundRef}
              onChange={(e) => setReturnForm({ ...returnForm, externalRefundRef: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          )}
          <input
            required
            placeholder="Return reason"
            value={returnForm.reason}
            onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
            Process Return
          </button>
        </form>
      )}

      {tab === 'reports' && (
        <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-4 text-xs">
          <h2 className="text-sm font-bold">Branch POS & Store Operations Reports</h2>
          {reportData?.totals ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-[var(--bg-main)]">
                <p className="text-[var(--text-muted)]">Gross POS Sales</p>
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
            <p className="text-[var(--text-muted)]">Loading operational report...</p>
          )}
        </div>
      )}
    </div>
  );
}
