import React, { useState } from 'react';
import { deliveryApi } from '../../services/api/deliveryApi';
import { Sheet } from '../../components/ui/Sheet';
import { customerOf, needsPayment, orderNumberOf } from '../../lib/task';

export function OtpModal({ task, onClose, onVerifyOtp, onVerifySuccess }) {
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const customer = customerOf(task);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isVerifying) return;
    const code = otp.trim();
    if (!/^\d{6}$/.test(code)) {
      setError('Enter all 6 numbers of the code.');
      return;
    }

    setIsVerifying(true);
    setError('');
    try {
      const verify = onVerifyOtp || ((id, value) => deliveryApi.verifyOtp(id, value));
      const result = await verify(task.id, code);
      if (!result || result.success !== true) {
        const left =
          typeof result?.attemptsRemaining === 'number' ? ` You have ${result.attemptsRemaining} tries left.` : '';
        setError(`${result?.reason || result?.message || 'That code is not right. Ask the customer again.'}${left}`);
        return;
      }
      onVerifySuccess?.(task.id, result);
      onClose(result);
    } catch (err) {
      setError(err?.message || 'We could not check the code. Please try again.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <Sheet title="Enter customer's code" subtitle={`Order ${orderNumberOf(task)}`} onClose={() => onClose()}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-[15px]">
          Ask <strong>{customer.name}</strong> for the 6-digit code. It is in their WYNKIE app, on the order page.
        </p>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          maxLength={6}
          value={otp}
          onChange={(e) => {
            setOtp(e.target.value.replace(/\D/g, ''));
            setError('');
          }}
          placeholder="••••••"
          aria-label="6-digit code"
          aria-invalid={Boolean(error)}
          autoFocus
          className="w-full rounded-2xl border-2 border-[var(--border-line)] bg-[var(--bg-main)] py-4 text-center font-mono font-bold tracking-[0.35em] focus:border-[#FF5722] focus:outline-none"
          style={{ fontSize: '2rem' }}
        />
        {error && (
          <p role="alert" className="note-bad">
            {error}
          </p>
        )}
        <p className="text-sm text-[var(--text-muted)]">
          {needsPayment(task)
            ? 'Next, you will show a QR code so the customer can pay.'
            : 'This order is already paid. Do not take any money.'}
        </p>
        <button type="submit" disabled={isVerifying || otp.length !== 6} className="btn-go w-full text-base">
          {isVerifying ? 'Checking…' : 'Confirm delivery'}
        </button>
      </form>
    </Sheet>
  );
}
