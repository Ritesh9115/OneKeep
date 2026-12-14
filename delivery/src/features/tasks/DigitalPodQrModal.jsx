import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { QrCode, X, CheckCircle2, ShieldAlert, RefreshCw, AlertCircle, Clock } from 'lucide-react';
import QRCode from 'qrcode';
import { deliveryApi } from '../../services/api/deliveryApi';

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
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');

  const fetchQr = useCallback(
    async (forceRefresh = false) => {
      setIsLoadingQr(true);
      setError('');
      try {
        const generator = onGeneratePodQr || ((id, refresh) => deliveryApi.generatePodQr(id, refresh));
        const res = await generator(task.id, forceRefresh);
        setQrData(res || null);
      } catch (err) {
        setError(err?.message || 'Unable to generate Cashfree dynamic UPI QR.');
      } finally {
        setIsLoadingQr(false);
      }
    },
    [onGeneratePodQr, task.id]
  );

  useEffect(() => {
    if (!initialQrData) {
      fetchQr(false);
    }
  }, [fetchQr, initialQrData]);

  const handleCheckPaymentStatus = useCallback(async () => {
    if (isCheckingStatus) return;
    setIsCheckingStatus(true);
    setError('');
    try {
      const verifier = onVerifyPodPayment || ((id, qrId) => deliveryApi.verifyPodPayment(id, qrId));
      const result = await verifier(task.id, qrData?.qrCodeId || null);
      if (result?.isPaid) {
        if (onPaymentVerified) {
          onPaymentVerified(task.id, result);
        }
        onClose();
        return;
      }
      setStatusMessage(
        result?.message || 'Payment not yet confirmed by payment gateway. Awaiting customer UPI authorization.'
      );
    } catch (err) {
      setError(err?.message || 'Unable to check POD payment status.');
    } finally {
      setIsCheckingStatus(false);
    }
  }, [isCheckingStatus, onClose, onPaymentVerified, onVerifyPodPayment, qrData?.qrCodeId, task.id]);

  const [generatedQrDataUrl, setGeneratedQrDataUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (qrData?.qrImageUrl || !qrData?.qrPayload) {
      setGeneratedQrDataUrl('');
      return undefined;
    }
    QRCode.toDataURL(String(qrData.qrPayload), { width: 240, margin: 1 })
      .then((url) => {
        if (!cancelled) setGeneratedQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setGeneratedQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [qrData?.qrImageUrl, qrData?.qrPayload]);

  const resolvedQrImageSrc = qrData?.qrImageUrl || generatedQrDataUrl;
  const sandboxMerchantOrderId = useMemo(() => {
    const match = String(qrData?.qrPayload || '').match(/(?:^|[?&])tn=(?:Suborder|Order)_([^&]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }, [qrData?.qrPayload]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-sm rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 shadow-2xl text-[var(--text-main)]">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm leading-tight">Digital POD — UPI QR</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Order:{' '}
                {task.vendorOrderNumber ||
                  task.shipment?.vendorOrder?.vendorOrderNumber ||
                  task.shipment?.vendorOrder?.orderNumber ||
                  task.taskNumber}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Amount Display */}
        <div className="my-4 text-center">
          <p className="text-xs text-[var(--text-muted)] font-medium">Collect Doorstep Payment</p>
          <p className="text-3xl font-black text-[var(--text-main)] tracking-tight">
            ₹{Number(qrData?.amount ?? task.orderTotal ?? task.shipment?.vendorOrder?.totalAmount ?? 0).toFixed(2)}
          </p>
          <span className="inline-block mt-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-2.5 py-0.5 rounded-full">
            {qrData?.gatewayProvider || 'Cashfree'} Dynamic UPI QR
          </span>
        </div>

        {/* QR Code Presentation Box */}
        <div className="relative p-4 bg-white rounded-xl border-2 border-dashed border-[#FF5722]/30 flex flex-col items-center justify-center shadow-inner">
          {isLoadingQr ? (
            <div className="w-48 h-48 flex flex-col items-center justify-center gap-2 text-zinc-500 text-xs">
              <RefreshCw className="w-6 h-6 animate-spin text-[#FF5722]" />
              <span>Generating Live QR...</span>
            </div>
          ) : resolvedQrImageSrc ? (
            <img
              src={resolvedQrImageSrc}
              alt={`UPI QR payload ${qrData?.qrCodeId || ''}`}
              data-qr-payload={qrData?.qrPayload || ''}
              className="w-48 h-48 object-contain rounded-lg border border-zinc-200 p-2 bg-white"
            />
          ) : qrData?.qrPayload ? (
            <div className="w-48 h-48 flex flex-col items-center justify-center gap-2 text-zinc-500 text-xs">
              <RefreshCw className="w-5 h-5 animate-spin text-[#FF5722]" />
              <span>Rendering scannable QR...</span>
            </div>
          ) : (
            <div className="w-48 h-48 flex items-center justify-center text-xs text-rose-600 text-center px-3">
              Unable to load live QR payload from gateway.
            </div>
          )}

          {qrData && (
            <div className="mt-2 w-full text-center space-y-1">
              <p className="text-[10px] text-zinc-600 font-mono">
                ID: {qrData.qrCodeId} • {qrData.status || 'AWAITING_PAYMENT'}
              </p>
              {qrData.expiresAt && (
                <p className="text-[10px] text-zinc-500 flex items-center justify-center gap-1">
                  <Clock className="w-3 h-3" /> Expires: {new Date(qrData.expiresAt).toLocaleTimeString()}
                </p>
              )}
              {qrData.qrPayload && (
                <p className="text-[9px] font-mono text-zinc-500 break-all line-clamp-2 px-1">
                  {qrData.qrPayload}
                </p>
              )}
              {qrData.qrPayload?.includes('cashfree@bank') && sandboxMerchantOrderId && (
                <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-1 mt-1">
                  Sandbox Mode: Use Cashfree Sandbox Dashboard → Orders →{' '}
                  <span className="font-mono font-bold">{sandboxMerchantOrderId}</span> to simulate payment, then click Check Payment Status.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Strict Cash Prohibition Banner */}
        <div className="mt-3 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="text-[11px] leading-tight">
            <strong>CASH STRICTLY PROHIBITED:</strong> Ask customer to scan this QR. Completion requires server gateway confirmation.
          </div>
        </div>

        {statusMessage && (
          <div className="mt-2 p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-[11px]">
            {statusMessage}
          </div>
        )}

        {error && (
          <div className="mt-2 p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Action Controls (Gateway Verification Only) */}
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={handleCheckPaymentStatus}
            disabled={isCheckingStatus || isLoadingQr || !qrData}
            className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all active:scale-[0.98]"
          >
            {isCheckingStatus ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>Check Payment Status</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => fetchQr(true)}
              disabled={isLoadingQr}
              className="py-2 px-3 rounded-xl bg-[var(--bg-secondary)] hover:bg-zinc-200 dark:hover:bg-zinc-800 text-[var(--text-main)] text-xs font-semibold flex items-center justify-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingQr ? 'animate-spin' : ''}`} />
              <span>Refresh QR</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-2 px-3 rounded-xl bg-[var(--bg-secondary)] hover:bg-zinc-200 dark:hover:bg-zinc-800 text-[var(--text-muted)] text-xs font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

