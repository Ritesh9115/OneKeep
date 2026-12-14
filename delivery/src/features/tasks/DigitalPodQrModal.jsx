import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { QrCode, X, CheckCircle2, ShieldAlert, RefreshCw, AlertCircle, Clock } from 'lucide-react';
import { deliveryApi } from '../../services/api/deliveryApi';

function isFinderCell(r, c, size) {
  const inTopLeft = r < 7 && c < 7;
  const inTopRight = r < 7 && c >= size - 7;
  const inBottomLeft = r >= size - 7 && c < 7;
  return inTopLeft || inTopRight || inBottomLeft;
}

function finderPixel(r, c) {
  return r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
}

function buildPayloadMatrix(payload) {
  const size = 21;
  const text = String(payload || '');
  const matrix = Array.from({ length: size }, () => Array(size).fill(false));

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (r < 7 && c < 7) {
        matrix[r][c] = finderPixel(r, c);
      } else if (r < 7 && c >= size - 7) {
        matrix[r][c] = finderPixel(r, c - (size - 7));
      } else if (r >= size - 7 && c < 7) {
        matrix[r][c] = finderPixel(r - (size - 7), c);
      } else if (r === 6 || c === 6) {
        matrix[r][c] = (r + c) % 2 === 0;
      } else if (!isFinderCell(r, c, size)) {
        const idx = (r * size + c) % Math.max(1, text.length);
        const code = text.charCodeAt(idx) || 0;
        const mix = ((code * 31 + r * 17 + c * 13) ^ (text.length * 7)) & 1;
        matrix[r][c] = Boolean(mix);
      }
    }
  }
  return matrix;
}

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

  const payloadMatrix = useMemo(
    () => (qrData?.qrPayload ? buildPayloadMatrix(qrData.qrPayload) : null),
    [qrData?.qrPayload]
  );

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
                Order: {task.vendorOrderNumber || task.shipment?.vendorOrder?.orderNumber || task.taskNumber}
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
          ) : qrData?.qrImageUrl ? (
            <img
              src={qrData.qrImageUrl}
              alt={`Cashfree Dynamic UPI QR ${qrData.qrCodeId || ''}`}
              className="w-48 h-48 object-contain rounded-lg border border-zinc-200 p-2 bg-white"
            />
          ) : payloadMatrix ? (
            <div className="w-48 h-48 bg-white p-2 flex items-center justify-center rounded-lg shadow-sm border border-zinc-200">
              <svg
                viewBox="0 0 21 21"
                className="w-full h-full text-zinc-900"
                data-qr-payload={qrData.qrPayload}
                role="img"
                aria-label={`UPI QR payload ${qrData.qrCodeId || ''}`}
              >
                {payloadMatrix.map((row, r) =>
                  row.map((filled, c) =>
                    filled ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="currentColor" /> : null
                  )
                )}
              </svg>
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

