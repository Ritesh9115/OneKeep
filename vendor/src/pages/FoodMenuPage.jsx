import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UtensilsCrossed, Plus, Pause, Play, ChefHat } from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { verticalService } from '../services/api/verticalService';
import { ProductSelect } from '../components/ui/ProductSelect';
import { StatusBadge } from '../components/ui/StatusBadge';

const DIET_LABELS = { VEG: 'Veg', NON_VEG: 'Non-veg', VEGAN: 'Vegan', EGG: 'Contains egg' };

export function FoodMenuPage() {
  const { activeVendorId, activeBranchId, availableBranches } = useVendor();
  const effectiveBranchId = activeBranchId || availableBranches?.[0]?.id || '';
  const queryClient = useQueryClient();

  const [error, setError] = useState('');
  const [menuForm, setMenuForm] = useState({ menuName: '', mealType: 'ALL_DAY', description: '' });
  const [itemForm, setItemForm] = useState({
    menuId: '',
    listingId: '',
    sectionName: 'Mains',
    dietaryType: 'VEG',
    preparationTimeMinutes: '15',
  });
  const [modGroupForm, setModGroupForm] = useState({
    itemId: '',
    groupName: '',
    isRequired: false,
    minSelections: '0',
    maxSelections: '1',
    optionName: '',
    priceAdjustment: '0.00',
  });

  const { data: menusData, isLoading: loadingMenus } = useQuery({
    queryKey: ['vendor-food-menus', effectiveBranchId],
    enabled: Boolean(effectiveBranchId),
    queryFn: () => verticalService.listBranchMenus(effectiveBranchId),
  });

  const { data: kotsData } = useQuery({
    queryKey: ['vendor-branch-kots', activeVendorId, effectiveBranchId],
    enabled: Boolean(activeVendorId && effectiveBranchId),
    queryFn: () => verticalService.getBranchKots(activeVendorId, effectiveBranchId),
  });

  const menus = Array.isArray(menusData) ? menusData : menusData?.menus || menusData?.items || [];
  const kots = Array.isArray(kotsData) ? kotsData : kotsData?.kots || kotsData?.items || [];

  const handleCreateMenu = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await verticalService.createMenu(activeVendorId, {
        branchId: effectiveBranchId,
        menuName: menuForm.menuName.trim(),
        mealType: menuForm.mealType,
        description: menuForm.description.trim() || undefined,
      });
      setMenuForm({ menuName: '', mealType: 'ALL_DAY', description: '' });
      await queryClient.invalidateQueries({ queryKey: ['vendor-food-menus', effectiveBranchId] });
    } catch (err) {
      setError(err?.message || 'Unable to create menu.');
    }
  };

  const handleToggleMenu = async (menu) => {
    setError('');
    try {
      await verticalService.updateMenuStatus(activeVendorId, menu.id, !menu.isActive);
      await queryClient.invalidateQueries({ queryKey: ['vendor-food-menus', effectiveBranchId] });
    } catch (err) {
      setError(err?.message || 'Unable to update menu status.');
    }
  };

  const handleAddItem = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await verticalService.addMenuItem(activeVendorId, itemForm.menuId, {
        listingId: itemForm.listingId.trim(),
        sectionName: itemForm.sectionName.trim(),
        dietaryType: itemForm.dietaryType,
        preparationTimeMinutes: Number(itemForm.preparationTimeMinutes || 15),
      });
      setItemForm((prev) => ({ ...prev, listingId: '' }));
      await queryClient.invalidateQueries({ queryKey: ['vendor-food-menus', effectiveBranchId] });
    } catch (err) {
      setError(err?.message || 'Unable to add menu item.');
    }
  };

  const handleToggleItemAvailability = async (item) => {
    setError('');
    try {
      await verticalService.updateItemAvailability(
        activeVendorId,
        item.id,
        !item.isAvailable,
        item.isAvailable ? 'Marked out of stock' : null
      );
      await queryClient.invalidateQueries({ queryKey: ['vendor-food-menus', effectiveBranchId] });
    } catch (err) {
      setError(err?.message || 'Could not change this item.');
    }
  };

  const handleAdvanceKot = async (kotId, newStatus) => {
    setError('');
    try {
      await verticalService.updateKotStatus(activeVendorId, kotId, newStatus);
      await queryClient.invalidateQueries({ queryKey: ['vendor-branch-kots', activeVendorId, effectiveBranchId] });
    } catch (err) {
      setError(err?.message || 'Could not update this kitchen order.');
    }
  };

  const handleAddModifierGroup = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const options = modGroupForm.optionName.trim()
        ? [
            {
              optionName: modGroupForm.optionName.trim(),
              priceAdjustment: modGroupForm.priceAdjustment || '0.00',
              isDefault: false,
              isAvailable: true,
            },
          ]
        : [];
      await verticalService.addModifierGroup(activeVendorId, modGroupForm.itemId, {
        groupName: modGroupForm.groupName.trim(),
        isRequired: Boolean(modGroupForm.isRequired),
        minSelections: Number(modGroupForm.minSelections || 0),
        maxSelections: Number(modGroupForm.maxSelections || 1),
        options,
      });
      setModGroupForm((p) => ({ ...p, groupName: '', optionName: '', priceAdjustment: '0.00' }));
      await queryClient.invalidateQueries({ queryKey: ['vendor-food-menus', effectiveBranchId] });
    } catch (err) {
      setError(err?.message || 'Could not save these choices.');
    }
  };

  if (!activeVendorId || !effectiveBranchId) {
    return <div className="p-6 text-sm text-[var(--text-muted)]">Choose a shop and branch first.</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-black flex items-center gap-2">
          <UtensilsCrossed className="w-5 h-5 text-[#FF5722]" /> Food menu and kitchen orders
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          Set your menu, mark items sold out, and see what the kitchen has to make.
        </p>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleCreateMenu} className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#FF5722]" /> Add a menu
          </h2>
          <input
            required
            placeholder="Menu Name (e.g. Lunch Specials)"
            value={menuForm.menuName}
            onChange={(e) => setMenuForm({ ...menuForm, menuName: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          />
          <select
            value={menuForm.mealType}
            onChange={(e) => setMenuForm({ ...menuForm, mealType: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          >
            <option value="ALL_DAY">All day</option>
            <option value="BREAKFAST">Breakfast</option>
            <option value="LUNCH">Lunch</option>
            <option value="DINNER">Dinner</option>
          </select>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
            Create Menu
          </button>
        </form>

        <form onSubmit={handleAddItem} className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 space-y-3">
          <h2 className="text-sm font-bold">Add a dish to a menu</h2>
          <select
            required
            value={itemForm.menuId}
            onChange={(e) => setItemForm({ ...itemForm, menuId: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          >
            <option value="">Select Menu...</option>
            {menus.map((m) => (
              <option key={m.id} value={m.id}>{m.menuName}</option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <ProductSelect
              vendorId={activeVendorId}
              value={itemForm.listingId}
              onChange={(listingId) => setItemForm({ ...itemForm, listingId })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
            <input
              placeholder="Section (e.g. Starters)"
              value={itemForm.sectionName}
              onChange={(e) => setItemForm({ ...itemForm, sectionName: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
            <select
              value={itemForm.dietaryType}
              onChange={(e) => setItemForm({ ...itemForm, dietaryType: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            >
              <option value="VEG">Veg</option>
              <option value="NON_VEG">Non-veg</option>
              <option value="VEGAN">Vegan</option>
              <option value="EGG">Contains egg</option>
            </select>
            <input
              type="number"
              min="1"
              placeholder="Minutes to make"
              value={itemForm.preparationTimeMinutes}
              onChange={(e) => setItemForm({ ...itemForm, preparationTimeMinutes: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
            Add dish
          </button>
        </form>
      </div>

      <div className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-5 space-y-4">
        <h2 className="text-sm font-bold">Your menus</h2>
        {loadingMenus ? (
          <p className="text-xs text-[var(--text-muted)]">Loading menus...</p>
        ) : menus.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No menus here yet.</p>
        ) : (
          menus.map((m) => (
            <div key={m.id} className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-sm font-bold">{m.menuName}</span>
                  <span className="ml-2 text-[11px] text-[var(--text-muted)]">{m.mealType}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleMenu(m)}
                  className="px-3 py-1 rounded-lg border border-[var(--border-line)] text-xs font-semibold flex items-center gap-1"
                >
                  {m.isActive ? <><Pause className="w-3 h-3" /> Hide menu</> : <><Play className="w-3 h-3" /> Show menu</>}
                </button>
              </div>
              <div className="space-y-1.5">
                {(m.items || []).map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-xs py-1 border-t border-[var(--border-line)]">
                    <span>
                      {item.listing?.title || 'Item'} • {DIET_LABELS[item.dietaryType] || item.dietaryType} • {item.preparationTimeMinutes} min
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleItemAvailability(item)}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        item.isAvailable ? 'bg-emerald-500/10 text-emerald-700' : 'bg-red-500/10 text-red-600'
                      }`}
                    >
                      {item.isAvailable ? 'Available – tap if sold out' : 'Sold out – tap when back'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-5 space-y-3">
        <h2 className="text-sm font-bold">Add extras and choices</h2>
        <form onSubmit={handleAddModifierGroup} className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <select
            required
            value={modGroupForm.itemId}
            onChange={(e) => setModGroupForm({ ...modGroupForm, itemId: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          >
            <option value="">Select Menu Item...</option>
            {menus.flatMap((m) => m.items || []).map((it) => (
              <option key={it.id} value={it.id}>{it.listing?.title || it.listingId}</option>
            ))}
          </select>
          <input
            required
            placeholder="Group Name (e.g. Extra Toppings)"
            value={modGroupForm.groupName}
            onChange={(e) => setModGroupForm({ ...modGroupForm, groupName: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          />
          <label className="flex items-center gap-2 text-xs px-2">
            <input
              type="checkbox"
              checked={modGroupForm.isRequired}
              onChange={(e) => setModGroupForm({ ...modGroupForm, isRequired: e.target.checked })}
            />
            Customer must choose
          </label>
          <input
            type="number"
            min="0"
            placeholder="At least"
            value={modGroupForm.minSelections}
            onChange={(e) => setModGroupForm({ ...modGroupForm, minSelections: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          />
          <input
            type="number"
            min="1"
            placeholder="At most"
            value={modGroupForm.maxSelections}
            onChange={(e) => setModGroupForm({ ...modGroupForm, maxSelections: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          />
          <div className="flex gap-2">
            <input
              placeholder="Option Name (e.g. Extra Cheese)"
              value={modGroupForm.optionName}
              onChange={(e) => setModGroupForm({ ...modGroupForm, optionName: e.target.value })}
              className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
            <input
              placeholder="Extra ₹"
              value={modGroupForm.priceAdjustment}
              onChange={(e) => setModGroupForm({ ...modGroupForm, priceAdjustment: e.target.value })}
              className="w-24 px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold md:col-span-3 w-fit">
            Save choices
          </button>
        </form>
      </div>

      <div className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-5 space-y-3">
        <h2 className="text-sm font-bold flex items-center gap-1.5">
          <ChefHat className="w-4 h-4 text-[#FF5722]" /> Kitchen orders
        </h2>
        {kots.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">Nothing to make right now.</p>
        ) : (
          kots.map((kot) => (
            <div key={kot.id} className="flex items-center justify-between p-3 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs">
              <div>
                <span className="font-mono font-bold">{kot.kotNumber || kot.id}</span>
                <span className="ml-2"><StatusBadge status={kot.kotStatus || kot.status} /></span>
              </div>
              <div className="flex gap-2">
                {(kot.kotStatus || kot.status) === 'QUEUED' && (
                  <button
                    type="button"
                    onClick={() => handleAdvanceKot(kot.id, 'IN_PREPARATION')}
                    className="px-2.5 py-1 rounded-lg bg-[#FF5722] text-white font-semibold"
                  >
                    Start making
                  </button>
                )}
                {(kot.kotStatus || kot.status) === 'IN_PREPARATION' && (
                  <button
                    type="button"
                    onClick={() => handleAdvanceKot(kot.id, 'READY_FOR_HANDOVER')}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold"
                  >
                    Ready
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
