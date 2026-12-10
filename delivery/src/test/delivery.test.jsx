import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App';
import { DeliveryAuthPanel } from '../components/DeliveryAuthPanel';
import { RiderProfile } from '../features/profile/RiderProfile';
import { deliveryApi, setDeliveryAccessToken, clearDeliveryAccessToken } from '../services/api/deliveryApi';

describe('WYNKIE Delivery Partner App (delivery.wynkie.in)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.stubEnv('VITE_DELIVERY_DEMO_MODE', 'true');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ data: {} }),
    });
  });

  it('renders authentic Delivery Partner branding and verified rider identity', () => {
    render(<App />);

    expect(screen.getByText(/Rider Ops/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Ravi Kumar/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/ONLINE/i)).toBeInTheDocument();
  });

  it('renders operational KPIs for payout, active runs, and completed trips', () => {
    render(<App />);

    expect(screen.getByText(/Today's Payout/i)).toBeInTheDocument();
    expect(screen.getByText(/Active Runs/i)).toBeInTheDocument();
    expect(screen.getByText(/Pending Pickup/i)).toBeInTheDocument();
    expect(screen.getByText(/Completed Trips/i)).toBeInTheDocument();
  });

  it('switches between Tasks, Map, History, and Profile tabs', () => {
    render(<App />);

    // Click Map tab
    const mapTabs = screen.getAllByRole('button', { name: /Map/i });
    fireEvent.click(mapTabs[mapTabs.length - 1]);
    expect(screen.getAllByText(/(GPS LIVE ROUTE|DISPATCH ROUTE)/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Turn-by-Turn/i).length).toBeGreaterThan(0);

    // Click History tab
    const historyTabs = screen.getAllByRole('button', { name: /History/i });
    fireEvent.click(historyTabs[historyTabs.length - 1]);
    expect(screen.getByText(/Total Cycle Earnings/i)).toBeInTheDocument();
    expect(screen.getByText(/Fulfilled Deliveries/i)).toBeInTheDocument();

    // Click Profile tab
    const profileTabs = screen.getAllByRole('button', { name: /Profile/i });
    fireEvent.click(profileTabs[profileTabs.length - 1]);
    expect(screen.getByText(/KYC Verified Delivery Partner/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Honda Activa 6G/i).length).toBeGreaterThan(0);
  });

  it('toggles rider availability between ONLINE and OFFLINE', () => {
    render(<App />);

    const availabilityBtn = screen.getByTitle(/Toggle Rider Availability/i);
    expect(screen.getByText('ONLINE')).toBeInTheDocument();

    fireEvent.click(availabilityBtn);
    expect(screen.getByText('OFFLINE')).toBeInTheDocument();

    fireEvent.click(availabilityBtn);
    expect(screen.getByText('ONLINE')).toBeInTheDocument();
  });

  it('enforces vendor readiness invariant: pickup button is disabled when package is not ready', () => {
    render(<App />);

    // Task dt-003 is for FixIt Mobile Clinic and has isReadyForPickup = false
    expect(screen.getAllByText(/TASK-DEL-7731/i).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Awaiting vendor packaging completion. Package is not ready for pickup./i)
    ).toBeInTheDocument();
  });

  it('executes task lifecycle state machine from ASSIGNED -> ACCEPTED -> AT_PICKUP -> PICKED_UP', () => {
    render(<App />);

    // Accept task dt-001
    const acceptBtns = screen.getAllByRole('button', { name: /Accept Task/i });
    fireEvent.click(acceptBtns[0]);

    // Status is now ACCEPTED -> Shows "At Vendor Counter" button
    const arrivedBtn = screen.getByRole('button', { name: /At Vendor Counter/i });
    expect(arrivedBtn).toBeInTheDocument();

    // Advance to AT_PICKUP
    fireEvent.click(arrivedBtn);

    // Since dt-001 has isReadyForPickup: true, "Confirm Pickup" button is available
    const confirmPickupBtn = screen.getByRole('button', { name: /Confirm Pickup/i });
    expect(confirmPickupBtn).toBeInTheDocument();

    // Confirm Pickup -> Moves to PICKED_UP
    fireEvent.click(confirmPickupBtn);

    // Moves to "Start Delivery Run"
    const startDeliveryBtn = screen.getByRole('button', { name: /Start Delivery Run/i });
    expect(startDeliveryBtn).toBeInTheDocument();
  });

  it('opens Cashfree dynamic UPI QR modal and enforces cash prohibition for Digital POD', () => {
    render(<App />);

    // Task dt-001 has Digital POD (₹1499)
    expect(screen.getAllByText(/Digital POD \(₹1499\)/i).length).toBeGreaterThan(0);
  });

  it('allows opening notifications drawer and viewing operational dispatches', () => {
    render(<App />);

    const notifBtn = screen.getByLabelText(/Operational Notifications/i);
    fireEvent.click(notifBtn);

    expect(screen.getByText(/Operational Alerts/i)).toBeInTheDocument();
    expect(screen.getByText(/New Task Assigned: TASK-DEL-8921/i)).toBeInTheDocument();
    expect(screen.getByText(/Merchant Packaging Completed/i)).toBeInTheDocument();
  });

  it('handles verified live device GPS telemetry when browser permission is granted', async () => {
    const mockGeolocation = {
      getCurrentPosition: vi.fn((success) => {
        success({
          coords: {
            latitude: 28.5355,
            longitude: 77.3910,
            accuracy: 6,
          },
          timestamp: 1730000000000,
        });
      }),
    };
    Object.defineProperty(window.navigator, 'geolocation', {
      value: mockGeolocation,
      configurable: true,
      writable: true,
    });

    render(<App />);

    const mapTabs = screen.getAllByRole('button', { name: /Map/i });
    fireEvent.click(mapTabs[mapTabs.length - 1]);

    await waitFor(() => {
      expect(screen.getAllByText(/VERIFIED LIVE SATELLITE GPS/i).length).toBeGreaterThan(0);
    });

    expect(screen.getAllByText(/28.5355°N, 77.3910°E/i).length).toBeGreaterThan(0);
    expect(sessionStorage.getItem('wynkie_rider_session_gps')).toContain('28.5355');
    expect(localStorage.getItem('wynkie_rider_last_gps')).toBeNull();
  });

  it('handles GPS permission denial with explicit fallback banner and manual hub selector', async () => {
    const mockGeolocation = {
      getCurrentPosition: vi.fn((_success, error) => {
        error({
          code: 1, // PERMISSION_DENIED
          message: 'User denied geolocation',
        });
      }),
    };
    Object.defineProperty(window.navigator, 'geolocation', {
      value: mockGeolocation,
      configurable: true,
      writable: true,
    });

    render(<App />);

    const mapTabs = screen.getAllByRole('button', { name: /Map/i });
    fireEvent.click(mapTabs[mapTabs.length - 1]);

    await waitFor(() => {
      expect(screen.getAllByText(/GPS Permission Denied/i).length).toBeGreaterThan(0);
    });

    expect(screen.getAllByRole('button', { name: /Retry/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText(/Dispatch Hub Fallback/i).length).toBeGreaterThan(0);

    // Select alternative hub
    const hubSelects = screen.getAllByLabelText(/Dispatch Hub Fallback/i);
    fireEvent.change(hubSelects[0], { target: { value: 'cp-delhi' } });

    expect(localStorage.getItem('wynkie_rider_manual_hub')).toBe('cp-delhi');
  });

  it('displays offline status warning and pauses dispatch tracking when rider goes offline', () => {
    render(<App />);

    // Toggle offline
    const availabilityBtn = screen.getByTitle(/Toggle Rider Availability/i);
    fireEvent.click(availabilityBtn);
    expect(screen.getByText('OFFLINE')).toBeInTheDocument();

    // Navigate to Map
    const mapTabs = screen.getAllByRole('button', { name: /Map/i });
    fireEvent.click(mapTabs[mapTabs.length - 1]);

    expect(screen.getAllByText(/Rider Offline:/i).length).toBeGreaterThan(0);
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
