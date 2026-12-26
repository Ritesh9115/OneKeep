import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from '../App';
import { DeliveryAuthPanel } from '../components/DeliveryAuthPanel';
import { ExceptionModal } from '../features/tasks/ExceptionModal';
import { needsPayment } from '../lib/task';
import { RiderProfile } from '../features/profile/RiderProfile';
import { deliveryApi, setDeliveryAccessToken, clearDeliveryAccessToken, getDeliveryAccessToken } from '../services/api/deliveryApi';

describe('WYNKIE Delivery Partner App (partner.wynkie.in)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.stubEnv('VITE_DELIVERY_DEMO_MODE', 'true');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ data: {} }),
    });
  });

  const openTab = (name) => fireEvent.click(screen.getByRole('button', { name }));
  const mockGps = (getCurrentPosition) =>
    Object.defineProperty(window.navigator, 'geolocation', {
      value: { getCurrentPosition },
      configurable: true,
      writable: true,
    });

  it('shows the rider, their online state and today at a glance', () => {
    render(<App />);
    expect(screen.getByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Get new orders/i })).toBeChecked();
    expect(screen.getByText('Earned today')).toBeInTheDocument();
    expect(screen.getByText('To deliver')).toBeInTheDocument();
    expect(screen.getByText('Done today')).toBeInTheDocument();
  });

  it('switches between Orders, Map, Earnings, Account and Help', () => {
    render(<App />);
    openTab('Map');
    expect(screen.getByRole('link', { name: /Open in Google Maps/i })).toBeInTheDocument();
    openTab('Earnings');
    expect(screen.getByText('Orders you delivered')).toBeInTheDocument();
    openTab('Account');
    expect(screen.getByText(/Honda Activa 6G/i)).toBeInTheDocument();
    expect(screen.queryByText(/Valid till 2031|Top 5%/i)).toBeNull();
    openTab('Help and SOS');
    expect(screen.getByRole('link', { name: /Call 112/i })).toHaveAttribute('href', 'tel:112');
  });

  it('goes offline and back online', () => {
    render(<App />);
    const toggle = screen.getByRole('switch', { name: /Get new orders/i });
    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    openTab('Map');
    expect(screen.getByText(/You are offline/i)).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
  });

  it('does not allow pickup while the shop is still packing', () => {
    render(<App />);
    const card = screen.getByText('FixIt Mobile Clinic').closest('article');
    expect(within(card).getByText(/shop is still packing/i)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Accept order' }));
    fireEvent.click(within(card).getByRole('button', { name: 'I reached the shop' }));
    expect(within(card).getByRole('button', { name: 'Shop is still packing' })).toBeDisabled();
  });

  it('moves an order from accept to out for delivery', () => {
    render(<App />);
    const card = () => screen.getByText(/Sharma Electronics/i).closest('article');
    for (const step of ['Accept order', 'I reached the shop', 'I picked up the order', 'Start delivery']) {
      fireEvent.click(within(card()).getByRole('button', { name: step }));
    }
    expect(within(card()).getByRole('button', { name: "Enter customer's code" })).toBeInTheDocument();
  });

  it('tells the rider what to collect, and that cash is not allowed', () => {
    render(<App />);
    expect(screen.getByText('Collect ₹1,499 by UPI.')).toBeInTheDocument();
    expect(screen.getAllByText('Already paid.').length).toBe(2);
  });

  it('opens alerts', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Alerts/i }));
    expect(screen.getByRole('dialog', { name: 'Alerts' })).toHaveTextContent('New order: TASK-DEL-8921');
  });

  it('uses the phone location when allowed', () => {
    mockGps((success) =>
      success({ coords: { latitude: 28.5355, longitude: 77.391, accuracy: 6 }, timestamp: Date.now() })
    );
    render(<App />);
    openTab('Map');
    expect(screen.getByText('Your location is on.')).toBeInTheDocument();
  });

  it('explains blocked location and lets the rider try again', () => {
    const getCurrentPosition = vi.fn((_success, error) => error({ code: 1 }));
    mockGps(getCurrentPosition);
    render(<App />);
    openTab('Map');
    expect(screen.getByText(/Location is blocked/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
  });

  describe('what the server receives', () => {
    const lastBody = () => JSON.parse(globalThis.fetch.mock.calls.at(-1)[1].body);
    beforeEach(() => {
      vi.stubEnv('VITE_DELIVERY_DEMO_MODE', 'false');
      setDeliveryAccessToken('t');
    });

    it('never invents a location', async () => {
      await deliveryApi.updateAvailability(true);
      expect(lastBody()).toEqual({ isOnline: true });
      await deliveryApi.updateStatus('t1', 'ACCEPTED');
      expect(lastBody()).not.toHaveProperty('latitude');
      await deliveryApi.updateStatus('t1', 'ACCEPTED', { location: { latitude: 31.3, longitude: 75.5, accuracyMeters: 9 } });
      expect(lastBody()).toMatchObject({ latitude: 31.3, longitude: 75.5, accuracyMeters: 9 });
    });

    it('sends problem notes in the shape the server accepts', async () => {
      await deliveryApi.updateStatus('t1', 'FAILED', { failureReason: 'DOOR_LOCKED', notes: 'Nobody home' });
      expect(lastBody()).toMatchObject({ failureReason: 'DOOR_LOCKED', exceptionDetails: { notes: 'Nobody home' } });
      await deliveryApi.updateStatus('t1', 'FAILED', { failureReason: 'DOOR_LOCKED', notes: '' });
      expect(lastBody()).not.toHaveProperty('exceptionDetails');
    });

    it('ends the session on the server when signing out', async () => {
      await deliveryApi.logout();
      expect(globalThis.fetch.mock.calls.at(-1)[0]).toBe('/api/v1/auth/logout');
      expect(getDeliveryAccessToken()).toBeNull();
    });
  });

  it('treats an unknown payment state as unpaid', () => {
    expect(needsPayment({})).toBe(true);
    expect(needsPayment({ paymentStatus: 'COLLECTION_DUE' })).toBe(true);
    expect(needsPayment({ paymentStatus: 'PAID' })).toBe(false);
  });

  it('keeps the problem sheet open when sending fails', async () => {
    const onClose = vi.fn();
    render(
      <ExceptionModal
        task={{ id: 't1', taskStatus: 'OUT_FOR_DELIVERY' }}
        onClose={onClose}
        onConfirmException={vi.fn().mockRejectedValue(new Error('No internet'))}
      />
    );
    fireEvent.click(screen.getByLabelText(/Door is locked/i));
    fireEvent.click(screen.getByRole('button', { name: 'Stop this delivery' }));
    expect(await screen.findByText('No internet')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('deliveryApi attaches Bearer token and rejects unauthenticated 401 responses without simulated QR fallback', async () => {
    vi.stubEnv('VITE_DELIVERY_DEMO_MODE', 'false');
    clearDeliveryAccessToken();
    setDeliveryAccessToken('rider-jwt-123');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Authentication required' }),
    });

    await expect(deliveryApi.generatePodQr('task-1')).rejects.toThrow(/Authentication required/);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer rider-jwt-123');
    fetchMock.mockRestore();
    clearDeliveryAccessToken();
  });

  it('DeliveryAuthPanel toggles password visibility for show/hide accessibility', () => {
    render(
      <DeliveryAuthPanel
        onLoginPassword={vi.fn()}
        onLoginGoogle={vi.fn()}
        onSubmitApplication={vi.fn()}
        onSendPasswordReset={vi.fn()}
        onConfirmPasswordReset={vi.fn()}
      />
    );
    const pwInput = document.getElementById('delivery-password');
    expect(pwInput).not.toBeNull();
    expect(pwInput.type).toBe('password');

    const toggleBtn = screen.getByRole('button', { name: /Show field/i });
    fireEvent.click(toggleBtn);
    expect(pwInput.type).toBe('text');

    const hideBtn = screen.getByRole('button', { name: /Hide field/i });
    fireEvent.click(hideBtn);
    expect(pwInput.type).toBe('password');
  });

  it('RiderProfile fetches active sessions using in-memory delivery access token (not dead localStorage key)', async () => {
    vi.stubEnv('VITE_DELIVERY_DEMO_MODE', 'false');
    setDeliveryAccessToken('in-mem-delivery-token');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          sessions: [{ id: 'sess-1', deviceType: 'MOBILE', deviceLabel: 'Pixel 8', isCurrent: true }],
        },
      }),
    });

    render(
      <RiderProfile
        rider={{
          fullName: 'Ravi Kumar',
          phoneNumber: '+91 98100 00001',
          email: 'ravi@wynkie.in',
          status: 'ONLINE',
          vehicle: 'Honda Activa',
          serviceArea: 'South Delhi',
          rating: 4.9,
        }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Pixel 8/i)).toBeInTheDocument();
    });
    const sessionCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/auth/sessions'));
    expect(sessionCall).toBeTruthy();
    expect(sessionCall[1].headers.Authorization).toBe('Bearer in-mem-delivery-token');
    fetchMock.mockRestore();
    clearDeliveryAccessToken();
  });
});
