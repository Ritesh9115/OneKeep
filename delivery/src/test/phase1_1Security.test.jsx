import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { OtpModal } from '../features/tasks/OtpModal';
import { DigitalPodQrModal } from '../features/tasks/DigitalPodQrModal';
import { TaskCard } from '../features/tasks/TaskCard';
import { DeliveryDashboard } from '../features/dashboard/DeliveryDashboard';
import { RiderProfile } from '../features/profile/RiderProfile';
import { deliveryApi, setDeliveryAccessToken, clearDeliveryAccessToken } from '../services/api/deliveryApi';

describe('WYNKIE Delivery Phase 1.1 Security Regression Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearDeliveryAccessToken();
    setDeliveryAccessToken('sec-rider-jwt');
    vi.stubEnv('VITE_DELIVERY_DEMO_MODE', 'false');
  });

  it('OtpModal rejects hardcoded 123456 bypass, omits customer OTP hint, and verifies strictly via backend API', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ success: false, message: 'Invalid OTP entered' }),
    });
    const onClose = vi.fn();
    const onVerifySuccess = vi.fn();

    render(
      <OtpModal
        task={{
          id: 'task-otp-1',
          vendorOrderNumber: 'VO-2026-999',
          otp: '999888', // even if stale property existed, must never be shown
          customer: { name: 'Asha Devi', address: 'Sector 62, Noida' },
        }}
        onClose={onClose}
        onVerifySuccess={onVerifySuccess}
      />
    );

    expect(screen.queryByText(/Customer OTP for review/i)).toBeNull();
    expect(screen.queryByText(/999888/)).toBeNull();

    const input = screen.getByPlaceholderText('••••••');
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Handover Proof/i }));

    await waitFor(() => {
      expect(screen.getByText(/Invalid OTP entered/i)).toBeInTheDocument();
    });
    expect(onVerifySuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/delivery/tasks/task-otp-1/verify-otp'),
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('OtpModal succeeds only when backend returns success: true', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: { success: true, isDelivered: true, pendingPayment: false } }),
    });
    const onClose = vi.fn();
    const onVerifySuccess = vi.fn();

    render(
      <OtpModal
        task={{
          id: 'task-otp-2',
          vendorOrderNumber: 'VO-2026-1000',
          customer: { name: 'Mohit Kumar', address: 'Indirapuram' },
        }}
        onClose={onClose}
        onVerifySuccess={onVerifySuccess}
      />
    );

    fireEvent.change(screen.getByPlaceholderText('••••••'), { target: { value: '482910' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Handover Proof/i }));

    await waitFor(() => {
      expect(onVerifySuccess).toHaveBeenCalledWith(
        'task-otp-2',
        expect.objectContaining({ success: true, isDelivered: true })
      );
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('DigitalPodQrModal fetches real gateway payload, removes simulated confirmation button, and enforces backend pod-verify', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            qrCodeId: 'cf_qr_real_91',
            gatewayProvider: 'CASHFREE',
            qrPayload: 'upi://pay?pa=wynkie@icici&am=450.00&tr=cf_qr_real_91',
            amount: 450,
            status: 'ACTIVE',
            expiresAt: new Date(Date.now() + 600000).toISOString(),
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            isPaid: false,
            pendingPayment: true,
            message: 'Payment has not yet been confirmed by payment gateway.',
          },
        }),
      });

    const onPaymentVerified = vi.fn();
    const onClose = vi.fn();

    render(
      <DigitalPodQrModal
        task={{ id: 'task-pod-1', vendorOrderNumber: 'VO-POD-1', orderTotal: 450 }}
        onClose={onClose}
        onPaymentVerified={onPaymentVerified}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText(/cf_qr_real_91/).length).toBeGreaterThan(0);
    });

    expect(screen.queryByRole('button', { name: /Confirm Webhook Payment Received/i })).toBeNull();
    const qrSvg = await screen.findByRole('img', { name: /UPI QR payload cf_qr_real_91/i });
    expect(qrSvg.getAttribute('data-qr-payload')).toContain('upi://pay?pa=wynkie@icici');

    fireEvent.click(screen.getByRole('button', { name: /Check Payment Status/i }));
    await waitFor(() => {
      expect(screen.getByText(/Payment has not yet been confirmed by payment gateway/i)).toBeInTheDocument();
    });
    expect(onPaymentVerified).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/api/v1/delivery/tasks/task-pod-1/pod-verify'),
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('TaskCard masks customer phone and never exposes raw tel: links or leaks contact on DELIVERED tasks', () => {
    const { rerender } = render(
      <TaskCard
        task={{
          id: 'dt-sec-1',
          taskNumber: 'TASK-SEC-1',
          vendorOrderNumber: 'VO-SEC-1',
          taskStatus: 'OUT_FOR_DELIVERY',
          deliveryType: 'STANDARD',
          payoutAmount: 60,
          distanceKm: 1.5,
          estimatedMinutes: 10,
          paymentMethod: 'PREPAID',
          orderTotal: 300,
          vendor: { name: 'Store', branch: 'Hub', phone: '+91 90000 00001' },
          customer: {
            name: 'Priya Singh',
            maskedPhone: '******4567',
            phone: null,
            address: 'Noida',
          },
          items: [],
          isReadyForPickup: true,
        }}
        onAccept={vi.fn()}
        onArrivedAtVendor={vi.fn()}
        onConfirmPickup={vi.fn()}
        onStartOutForDelivery={vi.fn()}
        onOpenPodQr={vi.fn()}
        onOpenOtpModal={vi.fn()}
        onOpenExceptionModal={vi.fn()}
        onSelectForMap={vi.fn()}
      />
    );

    expect(screen.getByText('******4567')).toBeInTheDocument();
    const telLinks = Array.from(document.querySelectorAll('a[href^="tel:"]'));
    expect(telLinks.some((el) => el.getAttribute('href').includes('4567'))).toBe(false);

    rerender(
      <TaskCard
        task={{
          id: 'dt-sec-1',
          taskNumber: 'TASK-SEC-1',
          vendorOrderNumber: 'VO-SEC-1',
          taskStatus: 'DELIVERED',
          deliveryType: 'STANDARD',
          payoutAmount: 60,
          distanceKm: 1.5,
          estimatedMinutes: 0,
          paymentMethod: 'PREPAID',
          orderTotal: 300,
          vendor: { name: 'Store', branch: 'Hub', phone: '+91 90000 00001' },
          customer: { name: 'Priya Singh', maskedPhone: '******4567', address: 'Noida' },
          items: [],
          isReadyForPickup: true,
        }}
        onAccept={vi.fn()}
        onArrivedAtVendor={vi.fn()}
        onConfirmPickup={vi.fn()}
        onStartOutForDelivery={vi.fn()}
        onOpenPodQr={vi.fn()}
        onOpenOtpModal={vi.fn()}
        onOpenExceptionModal={vi.fn()}
        onSelectForMap={vi.fn()}
      />
    );
    expect(screen.getByText(/Contact hidden/i)).toBeInTheDocument();
    expect(screen.queryByText('******4567')).toBeNull();
  });

  it('deliveryApi refuses direct client-side DELIVERED shortcuts', async () => {
    await expect(deliveryApi.updateStatus('task-1', 'DELIVERED')).rejects.toThrow(/prohibited/i);
    await expect(deliveryApi.updateStatus('task-1', 'PAYMENT_CONFIRMED')).rejects.toThrow(/prohibited/i);
    await expect(deliveryApi.updateStatus('task-1', 'OTP_VERIFIED')).rejects.toThrow(/prohibited/i);
  });

  it('TaskCard safely renders backend DeliveryTask snapshots without customer or vendor objects', () => {
    const backendTask = {
      id: 'task-snap-1',
      taskStatus: 'ASSIGNED',
      paymentMode: 'DIGITAL_POD',
      pickupAddressSnapshot: {
        vendorName: 'Demo Store',
        branchName: 'Main Branch (Jalandhar)',
        addressLine1: 'Model Town Road',
        city: 'Jalandhar',
      },
      dropAddressSnapshot: {
        recipientName: 'Ritesh Sharma',
        addressLine1: 'Block B, Bank Colony',
        city: 'Bhiwani',
        postalCode: '127021',
        instructions: 'Call on arrival',
      },
      shipment: {
        shipmentNumber: 'SHP-1001',
        vendorOrder: {
          orderNumber: 'ORD-1001-V1',
          totalAmount: '295.00',
        },
      },
    };

    render(
      <TaskCard
        task={backendTask}
        onStatusAdvance={vi.fn()}
        onOpenOtpModal={vi.fn()}
        onOpenExceptionModal={vi.fn()}
        onSelectForMap={vi.fn()}
      />
    );

    expect(screen.getByText(/Block B, Bank Colony/i)).toBeInTheDocument();
  });

  it('DeliveryDashboard and RiderProfile render safely when rider is null or lacks optional fields', () => {
    render(
      <DeliveryDashboard
        rider={null}
        tasks={[]}
        onUpdateTaskStatus={vi.fn()}
        onVerifyOtp={vi.fn()}
        onVerifyPodPayment={vi.fn()}
        onSelectForMap={vi.fn()}
      />
    );
    expect(screen.getByText(/Completed Trips/i)).toBeInTheDocument();

    render(<RiderProfile rider={null} onSwitchRider={vi.fn()} onLogout={vi.fn()} />);
    expect(screen.getByText('Delivery Partner')).toBeInTheDocument();
  });
});
