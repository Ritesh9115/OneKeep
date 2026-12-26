import React, { useState, useEffect, useCallback, useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import QRCode from 'qrcode';
import { deliveryApi } from '../../services/api/deliveryApi';
import { Sheet } from '../../components/ui/Sheet';
import { orderNumberOf, orderTotalOf, rupees } from '../../lib/task';

const AUTO_CHECK_MS = 6000;

export function DigitalPodQrModal({
  task,
  qrData: initialQrData = null,
  onClose,
  onGeneratePodQr,
  onVerifyPodPayment,
  onPaymentVerified,
}) {
  const [qrData, setQrData] = useState(initialQrData);
  const [isLoadingQr, setIsLoadingQr] = useState(!initialQrData);
  const [isChecking, setIsChecking] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');
  const [drawnQr, setDrawnQr] = useState('');
  const checkingRef = useRef(false);

  const fetchQr = useCallback(
    async (forceRefresh = false) => {
      setIsLoadingQr(true);
      setError('');
      try {
        const generate = onGeneratePodQr || ((id, refresh) => deliveryApi.generatePodQr(id, refresh));
        setQrData((await generate(task.id, forceRefresh)) || null);
      } catch (err) {
        setError(err?.message || 'We could not make the QR code. Please try again.');
      } finally {
        setIsLoadingQr(false);
      }
    },
    [onGeneratePodQr, task.id]
  );

  useEffect(() => {
    if (!initialQrData) fetchQr(false);
  }, [fetchQr, initialQrData]);

  const checkPayment = useCallback(
    async ({ quiet = false } = {}) => {
      if (checkingRef.current) return;
      checkingRef.current = true;
      if (!quiet) {
        setIsChecking(true);
        setError('');
      }
      try {
        const verify = onVerifyPodPayment || ((id, qrId) => deliveryApi.verifyPodPayment(id, qrId));
        const result = await verify(task.id, qrData?.qrCodeId || null);
        if (result?.isPaid) {
          onPaymentVerified?.(task.id, result);
          onClose();
          return;
        }
        if (!quiet) setStatusMessage(result?.message || 'Not paid yet. Ask the customer to finish the payment.');
      } catch (err) {
        if (!quiet) setError(err?.message || 'We could not check the payment. Please try again.');
      } finally {
        checkingRef.current = false;
        if (!quiet) setIsChecking(false);
      }
    },
    [onClose, onPaymentVerified, onVerifyPodPayment, qrData?.qrCodeId, task.id]
  );

  // Notices the payment by itself, so the rider can keep showing the screen to the customer
  const checkRef = useRef(checkPayment);
  checkRef.current = checkPayment;
  useEffect(() => {
    if (!qrData?.qrCodeId || qrData.isDemoData) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) checkRef.current({ quiet: true });
    }, AUTO_CHECK_MS);
    return () => clearInterval(timer);
  }, [qrData?.qrCodeId, qrData?.isDemoData]);

  useEffect(() => {
    let cancelled = false;
    setDrawnQr('');
    if (qrData?.qrImageUrl || !qrData?.qrPayload) return undefined;
    QRCode.toDataURL(String(qrData.qrPayload), { width: 480, margin: 1 })
      .then((url) => !cancelled && setDrawnQr(url))
      .catch(() => !cancelled && setError('We could not draw the QR code. Tap "New QR code".'));
    return () => {
      cancelled = true;
    };
  }, [qrData?.qrImageUrl, qrData?.qrPayload]);

  const imageSrc = qrData?.qrImageUrl || drawnQr;
  const isTestQr = String(qrData?.qrPayload || '').includes('cashfree@bank');

  return (
    <Sheet title="Customer pays by UPI" subtitle={`Order ${orderNumberOf(task)}`} onClose={onClose}>
      <p className="text-center font-display text-4xl font-bold">{rupees(qrData?.amount ?? orderTotalOf(task))}</p>
      <div className="mx-auto mt-3 grid aspect-square w-full max-w-[280px] place-items-center rounded-2xl border border-zinc-200 bg-white p-3 text-center text-sm text-zinc-600">
        {isLoadingQr || (qrData?.qrPayload && !imageSrc && !error) ? (
          <span className="flex items-center gap-2">
            <RefreshCw className="h-5 w-5 animate-spin text-[#FF5722]" /> Making QR code…
          </span>
        ) : imageSrc ? (
          <img
            src={imageSrc}
            alt={`UPI QR payload ${qrData?.qrCodeId || ''}`}
            data-qr-payload={qrData?.qrPayload || ''}
            className="h-full w-full object-contain"
          />
        ) : (
          'No QR code yet. Tap "New QR code".'
        )}
      </div>
      <p className="mt-3 text-center text-[15px]">
        Ask the customer to scan this with any UPI app, like PhonePe, Google Pay or Paytm.
      </p>
      {qrData?.expiresAt && (
        <p className="mt-1 text-center text-sm text-[var(--text-muted)]">
          Works until {new Date(qrData.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          {' · '}Ref {qrData.qrCodeId}
        </p>
      )}
      <p className="note-bad mt-3 text-center">
        <strong>Do not take cash.</strong>
      </p>
      {isTestQr && <p className="note-wait mt-3">Test payment: no real money will move.</p>}
      {statusMessage && (
        <p role="status" className="note-wait mt-3">
          {statusMessage}
        </p>
      )}
      {error && (
        <p role="alert" className="note-bad mt-3">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => checkPayment()}
        disabled={isChecking || isLoadingQr || !qrData}
        className="btn-go mt-4 w-full text-base"
      >
        {isChecking ? 'Checking…' : 'Check payment'}
      </button>
      <button type="button" onClick={() => fetchQr(true)} disabled={isLoadingQr} className="btn-plain mt-2 w-full">
        New QR code
      </button>
    </Sheet>
  );
}
