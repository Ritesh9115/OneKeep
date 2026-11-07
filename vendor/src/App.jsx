import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { VendorDashboard } from './components/VendorDashboard';

const DEMO_VENDORS = [
  {
    id: 'vnd_demo_sharma',
    name: 'Sharma Electronics & Mobile Hub',
    category: 'Consumer Electronics & Repairs',
    branches: [
      { id: 'b1', name: 'Indirapuram Branch', locality: 'Shop 14, Main Market' },
      { id: 'b2', name: 'Sector 62 Branch', locality: 'C-Block Commercial Complex' },
    ],
  },
  {
    id: 'vnd_demo_theobroma',
    name: 'Theobroma Artisanal Bakery',
    category: 'Fresh Bakes & Desserts',
    branches: [
      { id: 'b3', name: 'Sector 62 High Street', locality: 'G-18 Ground Floor' },
    ],
  },
  {
    id: 'vnd_demo_fixit',
    name: 'FixIt Mobile Clinic',
    category: 'Tech Repairs',
    branches: [
      { id: 'b4', name: 'Sector 63 Tech Booth', locality: 'Booth 4, Electronic Zone' },
    ],
  },
];

export function App() {
  const [vendor, setVendor] = useState(DEMO_VENDORS[0]);
  const [activeBranch, setActiveBranch] = useState(DEMO_VENDORS[0].branches[0].name);
  const [isOnline, setIsOnline] = useState(true);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('wynkie-vendor-theme') || 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('wynkie-vendor-theme', theme);
    } catch {}
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const handleSelectVendor = (vendorId) => {
    const selected = DEMO_VENDORS.find((v) => v.id === vendorId) || DEMO_VENDORS[0];
    setVendor(selected);
    setActiveBranch(selected.branches[0].name);
  };

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] transition-colors duration-200">
      {/* Top Navigation */}
      <Navbar
        vendor={vendor}
        isOnline={isOnline}
        setIsOnline={setIsOnline}
        theme={theme}
        toggleTheme={toggleTheme}
        activeBranch={activeBranch}
        branches={vendor.branches}
        onSelectBranch={setActiveBranch}
      />

      {/* Reviewer Vendor Switcher bar */}
      <div className="bg-[var(--bg-card)] border-b border-[var(--border-line)] px-4 py-2 text-xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[var(--text-muted)]">Switch Merchant Store:</span>
            {DEMO_VENDORS.map((v) => (
              <button
                key={v.id}
                onClick={() => handleSelectVendor(v.id)}
                className={`px-2.5 py-1 rounded-xl font-semibold transition-all ${
                  vendor.id === v.id
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {v.name.split(' ')[0]}
              </button>
            ))}
          </div>

          <span className="text-[11px] text-[var(--text-muted)]">
            Operating Domain: <strong>vendor.wynkie.in</strong>
          </span>
        </div>
      </div>

      {/* Main Vendor Dashboard */}
      <main>
        <VendorDashboard vendor={vendor} activeBranch={activeBranch} />
      </main>
    </div>
  );
}

export default App;

