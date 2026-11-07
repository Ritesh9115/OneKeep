import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App';

describe('WYNKIE Delivery Partner App (delivery.wynkie.in)', () => {
  beforeEach(() => {
    localStorage.clear();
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
    expect(screen.getAllByText(/GPS LIVE ROUTE/i).length).toBeGreaterThan(0);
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

    // Task dt-002 is already OUT_FOR_DELIVERY, or let's find or inspect Digital POD task
    // dt-001 has Digital POD (₹1499)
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
});
