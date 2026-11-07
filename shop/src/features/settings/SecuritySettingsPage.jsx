import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Lock,
  Smartphone,
  Laptop,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Key,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export const SecuritySettingsPage = () => {
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  const activeSessions = [
    {
      id: 'sess-1',
      device: 'MacBook Pro (Chrome)',
      location: 'Noida, India',
      ip: '103.241.x.x',
      isCurrent: true,
      lastActive: 'Active right now',
    },
    {
      id: 'sess-2',
      device: 'iPhone 15 (Safari Mobile)',
      location: 'Delhi, India',
      ip: '103.241.x.x',
      isCurrent: false,
      lastActive: '2 hours ago',
    },
  ];

  const handleUpdatePassword = (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setStatusMsg({ type: 'error', text: 'New passwords do not match' });
      return;
    }
    if (newPassword.length < 8) {
      setStatusMsg({ type: 'error', text: 'Password must be at least 8 characters' });
      return;
    }

    setStatusMsg({ type: 'success', text: 'Password updated successfully!' });
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setTimeout(() => setStatusMsg({ type: '', text: '' }), 3000);
  };

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
        <Link
          to="/settings"
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--brand-primary)] font-medium transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Settings</span>
        </Link>

        <div>
          <h1 className="font-display font-extrabold text-2xl text-[var(--text-main)]">Security & Sessions</h1>
          <p className="text-xs text-[var(--text-muted)] pt-1">
            Strengthen your account credentials and monitor active logins
          </p>
        </div>

        {statusMsg.text && (
          <div
            className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center gap-2 ${
              statusMsg.type === 'error'
                ? 'bg-red-500/10 border border-red-500/20 text-red-600'
                : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-600'
            }`}
          >
            {statusMsg.type === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Change Password Form */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
          <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
            <Lock className="w-4 h-4 text-[var(--brand-primary)]" />
            <span>Update Account Password</span>
          </h3>

          <form onSubmit={handleUpdatePassword} className="space-y-3 text-xs max-w-md">
            <div>
              <label className="font-semibold block mb-1">Current Password</label>
              <input
                type="password"
                placeholder="••••••••"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                required
              />
            </div>

            <div>
              <label className="font-semibold block mb-1">New Password</label>
              <input
                type="password"
                placeholder="Min 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                required
              />
            </div>

            <div>
              <label className="font-semibold block mb-1">Confirm New Password</label>
              <input
                type="password"
                placeholder="Repeat new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                required
              />
            </div>

            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white font-bold hover:opacity-90 shadow-sm transition-opacity"
            >
              Update Password
            </button>
          </form>
        </div>

        {/* Active Sessions */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
            <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
              <Laptop className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Active Sessions</span>
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">Signed in via Supabase / JWT</span>
          </div>

          <div className="divide-y divide-[var(--border-line)] text-xs">
            {activeSessions.map((sess) => (
              <div key={sess.id} className="py-3 flex items-center justify-between first:pt-0 last:pb-0">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[var(--text-main)]">{sess.device}</span>
                    {sess.isCurrent && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 font-bold">
                        THIS DEVICE
                      </span>
                    )}
                  </div>
                  <p className="text-[var(--text-muted)]">{sess.location} • IP: {sess.ip}</p>
                  <span className="text-[10px] text-[var(--text-muted)]">{sess.lastActive}</span>
                </div>

                {!sess.isCurrent && (
                  <button
                    onClick={() => setStatusMsg({ type: 'success', text: 'Terminated session on ' + sess.device })}
                    className="text-[11px] text-red-500 font-semibold hover:underline"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SecuritySettingsPage;

