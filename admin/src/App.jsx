import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { AdminConsole } from './components/AdminConsole';

const ADMIN_IDENTITIES = [
  {
    role: 'CORE_ADMIN',
    name: 'Neha Kapoor',
    clearance: 'Tier-1 Superadmin',
    jurisdiction: 'Global Platform Control (Root Tier)',
  },
  {
    role: 'DISTRICT_ADMIN',
    name: 'Amit Singhal',
    clearance: 'District Overseer',
    jurisdiction: 'Zone 102 - Gautam Buddha Nagar (NCR)',
  },
  {
    role: 'CUSTOMER_CARE',
    name: 'Vikram Rathore',
    clearance: 'Resolution Officer',
    jurisdiction: 'NCR Regional Escalations Desk',
  },
];

export function App() {
  const [currentAdmin, setCurrentAdmin] = useState(ADMIN_IDENTITIES[0]);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('wynkie-admin-theme') || 'light';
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
      localStorage.setItem('wynkie-admin-theme', theme);
    } catch {}
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] transition-colors duration-200">
      <Navbar currentAdmin={currentAdmin} theme={theme} toggleTheme={toggleTheme} />

      {/* Reviewer Admin Role Switcher Bar */}
      <div className="bg-[var(--bg-card)] border-b border-[var(--border-line)] px-4 py-2 text-xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[var(--text-muted)]">Switch Admin Role:</span>
            {ADMIN_IDENTITIES.map((admin) => (
              <button
                key={admin.role}
                onClick={() => setCurrentAdmin(admin)}
                className={`px-3 py-1 rounded-xl font-semibold transition-all ${
                  currentAdmin.role === admin.role
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {admin.clearance} ({admin.name.split(' ')[0]})
              </button>
            ))}
          </div>

          <span className="text-[11px] text-[var(--text-muted)]">
            Operating Domain: <strong>admin.wynkie.in</strong>
          </span>
        </div>
      </div>

      <main>
        <AdminConsole currentAdmin={currentAdmin} />
      </main>
    </div>
  );
}

export default App;

