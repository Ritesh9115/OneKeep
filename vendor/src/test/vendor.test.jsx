import React, { useState } from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Navbar } from '../components/Navbar';
import { VendorDashboard } from '../components/VendorDashboard';

function VendorDashboardHarness() {
  const [vendor, setVendor] = useState({ name: 'Sharma Electronics & Fresh Mart' });
  const [isOnline, setIsOnline] = useState(true);
  const [activeBranch, setActiveBranch] = useState('Sector 62 Main');
  const branches = [
    { id: 'b-1', name: 'Sector 62 Main', locality: 'Noida' },
    { id: 'b-2', name: 'Indirapuram', locality: 'Ghaziabad' },
  ];

  return (
    <div>
      <Navbar
        vendor={vendor}
        isOnline={isOnline}
        setIsOnline={setIsOnline}
        theme="light"
        toggleTheme={() => {}}
        activeBranch={activeBranch}
        branches={branches}
        onSelectBranch={setActiveBranch}
      />
      <div className="flex gap-2 p-2">
        <button type="button" onClick={() => setVendor({ name: 'Theobroma Artisanal Bakery' })}>
          Theobroma
        </button>
      </div>
      <VendorDashboard vendor={vendor} activeBranch={activeBranch} isOnline={isOnline} />
    </div>
  );
}

describe('WYNKIE Vendor Hub (vendor.wynkie.in)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders authentic Vendor Hub brand logo and merchant identity', () => {
    render(<VendorDashboardHarness />);

    expect(screen.getByLabelText(/wynkie vendor hub/i)).toBeInTheDocument();
    expect(screen.getAllByText(/sharma electronics/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/MERCHANT/i).length).toBeGreaterThan(0);
  });

  it('renders live KPI metrics for revenue, orders, catalog health, and digital POD', () => {
    render(<VendorDashboardHarness />);

    expect(screen.getByText(/Today's Net Sales/i)).toBeInTheDocument();
    expect(screen.getByText('₹42,850')).toBeInTheDocument();
    expect(screen.getByText(/Pending Orders/i)).toBeInTheDocument();
    expect(screen.getByText(/100% Cashless/i)).toBeInTheDocument();
  });

  it('switches between order queue, branch inventory, digital POD, and settlements tabs', () => {
    render(<VendorDashboardHarness />);

    const inventoryTab = screen.getByRole('button', { name: /Branch Inventory/i });
    fireEvent.click(inventoryTab);
    expect(screen.getByText(/Branch Stock & Availability/i)).toBeInTheDocument();
    expect(screen.getByText(/Amul Taaza Homogenised Toned Milk/i)).toBeInTheDocument();

    const podTab = screen.getByRole('button', { name: /Doorstep Digital POD/i });
    fireEvent.click(podTab);
    expect(screen.getByText(/Cashfree Doorstep Digital POD/i)).toBeInTheDocument();

    const settlementsTab = screen.getByRole('button', { name: /Settlements & Payouts/i });
    fireEvent.click(settlementsTab);
    expect(screen.getByText(/Merchant Payouts & Settlement/i)).toBeInTheDocument();
  });

  it('toggles store operational status between Open and Paused', () => {
    render(<VendorDashboardHarness />);

    const storeToggle = screen.getByTitle(/toggle store receiving orders/i);
    expect(screen.getByText(/Store Open/i)).toBeInTheDocument();

    fireEvent.click(storeToggle);
    expect(screen.getByText(/Store Paused/i)).toBeInTheDocument();
  });

  it('allows switching merchant store in reviewer simulator', () => {
    render(<VendorDashboardHarness />);

    const theobromaBtn = screen.getByRole('button', { name: 'Theobroma' });
    fireEvent.click(theobromaBtn);

    expect(screen.getAllByText(/Theobroma Artisanal Bakery/i).length).toBeGreaterThan(0);
  });
});
