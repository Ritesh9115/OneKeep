import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ShoppingCart } from 'lucide-react';
import { verticalService } from '../../../services/api/verticalService';
import { useCart } from '../../../context/CartContext';
import { Notice, PrimaryButton, TabState, inputClass } from './shared';

const DIET = { VEG: 'Veg', NON_VEG: 'Non-veg', VEGAN: 'Vegan', EGG: 'Contains egg' };
const MEAL = { BREAKFAST: 'Breakfast', LUNCH: 'Lunch', DINNER: 'Dinner' };

/** Total for one dish with the chosen size and extras, and the first choice still missing. */
export function priceDish(item, variantId, optionIds) {
  const variants = item.listing?.variants || [];
  const variant = variants.find((v) => v.id === variantId) || variants[0];
  let total = Number(variant?.sellingPrice ?? 0);
  let missing = null;
  for (const group of item.modifierGroups || []) {
    const chosen = (group.options || []).filter((o) => optionIds.includes(o.id));
    total += chosen.reduce((sum, o) => sum + Number(o.priceAdjustment || 0), 0);
    const least = Math.max(Number(group.minSelections || 0), group.isRequired ? 1 : 0);
    if (!missing && chosen.length < least) missing = group.groupName;
  }
  return { variantId: variant?.id, total, missing };
}

function Dish({ item, branchId, onDone }) {
  const { addItem } = useCart();
  const [variantId, setVariantId] = useState('');
  const [optionIds, setOptionIds] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const variants = item.listing?.variants || [];
  const price = priceDish(item, variantId, optionIds);

  const toggle = (group, optionId) => {
    const groupIds = (group.options || []).map((o) => o.id);
    const most = Number(group.maxSelections || 0);
    setOptionIds((prev) => {
      if (prev.includes(optionId)) return prev.filter((id) => id !== optionId);
      const inGroup = prev.filter((id) => groupIds.includes(id));
      if (most === 1) return [...prev.filter((id) => !groupIds.includes(id)), optionId];
      return most > 0 && inGroup.length >= most ? prev : [...prev, optionId];
    });
  };

  const add = async () => {
    if (price.missing) {
      setError(`Please choose: ${price.missing}`);
      return;
    }
    if (!price.variantId) {
      setError('This dish cannot be ordered right now.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await addItem(price.variantId, 1, branchId, { optionIds });
      onDone(`${item.listing?.title || 'Dish'} is in your cart.`);
    } catch (err) {
      setError(err?.message || 'Could not add this dish. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="space-y-3 border-t border-[var(--border-line)] py-4 first:border-t-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold">{item.listing?.title || 'Dish'}</h4>
          <p className="text-xs text-[var(--text-muted)]">
            {[DIET[item.dietaryType], item.preparationTimeMinutes ? `Ready in ${item.preparationTimeMinutes} min` : null].filter(Boolean).join(' • ')}
          </p>
        </div>
        <span className="shrink-0 text-sm font-bold">₹{price.total.toLocaleString('en-IN')}</span>
      </div>
      {variants.length > 1 && (
        <select aria-label="Size" value={price.variantId || ''} onChange={(e) => setVariantId(e.target.value)} className={inputClass}>
          {variants.map((v) => (
            <option key={v.id} value={v.id}>{`${v.variantTitle} – ₹${Number(v.sellingPrice)}`}</option>
          ))}
        </select>
      )}
      {(item.modifierGroups || []).map((group) => (
        <fieldset key={group.id}>
          <legend className="mb-1 text-xs font-semibold">
            {group.groupName} {group.isRequired ? '(choose one)' : '(optional)'}
          </legend>
          {(group.options || []).map((option) => (
            <label key={option.id} className="flex min-h-[40px] items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4"
                disabled={!item.isAvailable || option.isAvailable === false}
                checked={optionIds.includes(option.id)}
                onChange={() => toggle(group, option.id)}
              />
              <span>
                {option.optionName}
                {Number(option.priceAdjustment) > 0 && ` (+₹${Number(option.priceAdjustment)})`}
              </span>
            </label>
          ))}
        </fieldset>
      ))}
      {error && <Notice tone="error">{error}</Notice>}
      <PrimaryButton disabled={!item.isAvailable || busy} onClick={add}>
        <ShoppingCart className="h-4 w-4" />
        {!item.isAvailable ? 'Sold out' : busy ? 'Adding…' : 'Add to cart'}
      </PrimaryButton>
    </li>
  );
}

function Menu({ branch, onBack, onDone }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['shop-branch-menus', branch.id],
    queryFn: () => verticalService.getBranchMenus(branch.id),
  });
  const menus = (Array.isArray(data) ? data : data?.menus || data?.items || []).filter((m) => (m.items || []).length > 0);
  return (
    <section className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold">
        <ChevronLeft className="h-4 w-4" /> All restaurants
      </button>
      <h2 className="text-xl font-bold">{branch.vendor?.tradeName || branch.name}</h2>
      <TabState isLoading={isLoading} isError={isError} onRetry={refetch} isEmpty={menus.length === 0} emptyText="Nothing on the menu right now.">
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
          {menus.map((menu) => (
            <div key={menu.id} className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4">
              <h3 className="text-base font-bold">
                {menu.menuName}
                {MEAL[menu.mealType] && MEAL[menu.mealType] !== menu.menuName ? ` • ${MEAL[menu.mealType]}` : ''}
              </h3>
              <ul>
                {menu.items.map((item) => (
                  <Dish key={item.id} item={item} branchId={branch.id} onDone={onDone} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      </TabState>
    </section>
  );
}

export function FoodTab({ onDone }) {
  const [branch, setBranch] = useState(null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['shop-restaurants'],
    queryFn: () => verticalService.listRestaurants(),
  });
  const branches = Array.isArray(data) ? data : [];

  if (branch) return <Menu branch={branch} onBack={() => setBranch(null)} onDone={onDone} />;
  return (
    <TabState isLoading={isLoading} isError={isError} onRetry={refetch} isEmpty={branches.length === 0} emptyText="No restaurants near you yet. Please check again soon.">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {branches.map((b) => (
          <li key={b.id}>
            <button
              type="button"
              onClick={() => setBranch(b)}
              className="w-full rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 text-left hover:border-[var(--brand-primary)]"
            >
              <span className="block text-base font-bold">{b.vendor?.tradeName || b.name}</span>
              <span className="mt-1 block text-xs text-[var(--text-muted)]">{[b.addressLine1, b.city].filter(Boolean).join(', ')}</span>
              <span className="mt-2 block text-xs font-semibold">
                {[b.isDeliveryEnabled && 'Home delivery', b.isPickupEnabled && 'Pick up'].filter(Boolean).join(' • ')}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </TabState>
  );
}
