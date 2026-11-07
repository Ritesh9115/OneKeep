import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import App from '../App';

describe('WYNKIE Admin Console (admin.wynkie.in)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders authentic Admin Console brand logo and Superadmin identity', () => {
    render(<App />);

    expect(screen.getByLabelText(/wynkie admin console/i)).toBeInTheDocument();
    expect(screen.getByText(/Core Platform Administration/i)).toBeInTheDocument();
    expect(screen.getByText(/Telemetry: 99.98% Health/i)).toBeInTheDocument();
  });

  it('renders system telemetry cards for PostgreSQL, Redis, and Cashfree gateway', () => {
    render(<App />);

    expect(screen.getByText(/PostgreSQL Cluster/i)).toBeInTheDocument();
    expect(screen.getByText('15 / 15 Active')).toBeInTheDocument();
    expect(screen.getByText(/Redis L2 Cache/i)).toBeInTheDocument();
    expect(screen.getByText('94.2% Hit')).toBeInTheDocument();
    expect(screen.getByText(/Cashfree Gateway/i)).toBeInTheDocument();
  });

  it('renders double-entry ledger audit panel', () => {
    render(<App />);

    expect(screen.getByText(/Platform Double-Entry Ledger Audit/i)).toBeInTheDocument();
    expect(screen.getByText(/Balanced \(Zero Discrepancy\)/i)).toBeInTheDocument();
    expect(screen.getByText(/₹14,82,400.00/i)).toBeInTheDocument();
  });

  it('switches to District Admin view and renders KYC queue and dispute arbitration', () => {
    render(<App />);

    const districtBtn = screen.getByRole('button', { name: /District Overseer/i });
    fireEvent.click(districtBtn);

    expect(screen.getByText(/District Admin Governance Console/i)).toBeInTheDocument();
    expect(screen.getByText(/Merchant KYC & Compliance Approvals/i)).toBeInTheDocument();
    expect(screen.getByText(/Gupta Sweets & Namkeen/i)).toBeInTheDocument();
    expect(screen.getByText(/Doorstep POD Dispute Arbitration/i)).toBeInTheDocument();
  });

  it('switches to Customer Care view and allows dispatching instant refund', () => {
    render(<App />);

    const careBtn = screen.getByRole('button', { name: /Resolution Officer/i });
    fireEvent.click(careBtn);

    expect(screen.getByText(/Customer Care & Doorstep Resolution Desk/i)).toBeInTheDocument();
    expect(screen.getByText(/Live Escalation Inquiries/i)).toBeInTheDocument();

    const refundBtn = screen.getAllByRole('button', { name: /Dispatch Instant Refund/i })[0];
    fireEvent.click(refundBtn);

    expect(screen.getByText(/Refund Settled via UPI/i)).toBeInTheDocument();
  });
});
