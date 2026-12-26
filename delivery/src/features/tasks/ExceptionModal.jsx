import React, { useState } from 'react';
import { Sheet } from '../../components/ui/Sheet';
import { isHeadingToShop, orderNumberOf } from '../../lib/task';

const SHOP_REASONS = [
  { id: 'SHOP_CLOSED', label: 'Shop is closed' },
  { id: 'ORDER_NOT_READY', label: 'Order is taking too long' },
  { id: 'VEHICLE_PROBLEM', label: 'My vehicle has a problem' },
  { id: 'OTHER', label: 'Something else' },
];
const CUSTOMER_REASONS = [
  { id: 'CUSTOMER_UNREACHABLE', label: 'Customer is not answering' },
  { id: 'CUSTOMER_REFUSED_AT_DOORSTEP', label: 'Customer does not want the order' },
  { id: 'INCORRECT_ADDRESS', label: 'Address is wrong or I cannot find it' },
  { id: 'DOOR_LOCKED', label: 'Door is locked, nobody is home' },
  { id: 'DAMAGED_PACKAGE', label: 'Package is damaged' },
  { id: 'OTHER', label: 'Something else' },
];

export function ExceptionModal({ task, onClose, onConfirmException }) {
  const beforePickup = isHeadingToShop(task);
  const reasons = beforePickup ? SHOP_REASONS : CUSTOMER_REASONS;
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!reason) {
      setError('Choose what went wrong.');
      return;
    }
    if (reason === 'OTHER' && !notes.trim()) {
      setError('Please write what happened.');
      return;
    }
    setIsSending(true);
    setError('');
    try {
      await onConfirmException(task.id, reason, notes.trim());
      onClose();
    } catch (err) {
      setError(err?.message || 'We could not send this. Please try again.');
      setIsSending(false);
    }
  };

  return (
    <Sheet title="What went wrong?" subtitle={`Order ${orderNumberOf(task)}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="sr-only">Reason</legend>
          {reasons.map((item) => (
            <label
              key={item.id}
              className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 text-[15px] font-medium ${
                reason === item.id
                  ? 'border-[#FF5722] bg-[#FF5722]/10'
                  : 'border-[var(--border-line)] bg-[var(--bg-main)]'
              }`}
            >
              <input
                type="radio"
                name="reason"
                value={item.id}
                checked={reason === item.id}
                onChange={() => {
                  setReason(item.id);
                  setError('');
                }}
                className="h-5 w-5 accent-[#D9400F]"
              />
              {item.label}
            </label>
          ))}
        </fieldset>
        <label className="block text-sm font-semibold">
          Tell us more {reason === 'OTHER' ? '' : '(optional)'}
          <textarea
            rows={2}
            maxLength={400}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="field mt-1.5 font-normal"
          />
        </label>
        <p className="note-wait">
          {beforePickup
            ? 'This stops the delivery for you. WYNKIE can give the order to another rider.'
            : 'This stops the delivery. Please take the package back to the shop.'}
        </p>
        {error && (
          <p role="alert" className="note-bad">
            {error}
          </p>
        )}
        <button type="submit" disabled={isSending} className="btn w-full bg-rose-700 text-base text-white">
          {isSending ? 'Sending…' : 'Stop this delivery'}
        </button>
        <button type="button" onClick={onClose} className="btn-plain w-full">
          Go back
        </button>
      </form>
    </Sheet>
  );
}
