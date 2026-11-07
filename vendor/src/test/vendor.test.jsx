import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import App from '../App';

describe('WYNKIE Vendor Hub (vendor.wynkie.in)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders authentic Vendor Hub brand logo and merchant identity', () => {
    render(<App />);

    expect(screen.getByLabelText(/wynkie vendor hub/i)).toBeInTheDocument();
    expect(screen.getAllByText(/sharma electronics/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/MERCHANT/i).length).toBeGreaterThan(0);
  });

  it('renders live KPI metrics for revenue, orders, catalog health, and digital POD', () => {
    render(<App />);

    expect(screen.getByText(/Today's Net Sales/i)).toBeInTheDocument();
    expect(screen.getByText('₹42,850')).toBeInTheDocument();
    expect(screen.getByText(/Pending Orders/i)).toBeInTheDocument();
    expect(screen.getByText(/100% Cashless/i)).toBeInTheDocument();
  });

  it('switches between order queue, branch inventory, digital POD, and settlements tabs', () => {
    render(<App />);

    // Click Branch Inventory tab
    const inventoryTab = screen.getByRole('button', { name: /Branch Inventory/i });
    fireEvent.click(inventoryTab);
    expect(screen.getByText(/Branch Stock & Availability/i)).toBeInTheDocument();
    expect(screen.getByText(/Amul Taaza Homogenised Toned Milk/i)).toBeInTheDocument();

    // Click Digital POD tab
    const podTab = screen.getByRole('button', { name: /Doorstep Digital POD/i });
    fireEvent.click(podTab);
    expect(screen.getByText(/Cashfree Doorstep Digital POD/i)).toBeInTheDocument();

    // Click Settlements tab
    const settlementsTab = screen.getByRole('button', { name: /Settlements & Payouts/i });
    fireEvent.click(settlementsTab);
    expect(screen.getByText(/Merchant Payouts & Settlement/i)).toBeInTheDocument();
  });

  it('toggles store operational status between Open and Paused', () => {
    render(<App />);

    const storeToggle = screen.getByTitle(/toggle store receiving orders/i);
    expect(screen.getByText(/Store Open/i)).toBeInTheDocument();

    fireEvent.click(storeToggle);
    expect(screen.getByText(/Store Paused/i)).toBeInTheDocument();
  });

  it('allows switching merchant store in reviewer simulator', () => {
    render(<App />);

    const theobromaBtn = screen.getByRole('button', { name: 'Theobroma' });
    fireEvent.click(theobromaBtn);

    expect(screen.getAllByText(/Theobroma Artisanal Bakery/i).length).toBeGreaterThan(0);
  });
});
