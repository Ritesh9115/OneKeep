// =========================================================================
// WYNKIE — Settings Section D: Security, Password & Live Device Sessions
// Uses real /auth/password/change, /auth/password/reset-request,
// /auth/sessions, /auth/sessions/revoke-others, /auth/logout, /auth/logout-all.
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Lock,
  Laptop,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  Loader2,
  LogOut,
  KeyRound,
  RefreshCw,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { authService } from '../../../services/api/authService';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { formatRelativeTime } from '../../../utils/formatRelativeTime';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';

export const SecuritySection = ({ onBanner }) => {
  const { user, logout, logoutAll } = useAuth();
  const navigate = useNavigate();

  // Password form state (never persisted in browser storage)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [revokeOthersOnPasswordChange, setRevokeOthersOnPasswordChange] = useState(true);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState({ type: '', text: '' });

  // Reset password state
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [resetMessage, setResetMessage] = useState('');

  // Live sessions state
  const [sessions, setSessions] = useState([]);
  const [isSessionsLoading, setIsSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState('');
  const [revokingId, setRevokingId] = useState(null);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);

  // Confirm Logout All modal
  const [isLogoutAllConfirmOpen, setIsLogoutAllConfirmOpen] = useState(false);
  const [isLoggingOutAll, setIsLoggingOutAll] = useState(false);

  const { zIndex: logoutAllZIndex } = useBodyScrollLock(
    isLogoutAllConfirmOpen,
    () => setIsLogoutAllConfirmOpen(false)
  );

  const fetchSessions = useCallback(async (signal) => {
    setIsSessionsLoading(true);
    setSessionsError('');
    try {
      const items = await authService.listSessions(signal);
      setSessions(Array.isArray(items) ? items : []);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setSessionsError(err?.message || 'Unable to load active sessions.');
      }
    } finally {
      setIsSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchSessions(controller.signal);
    return () => controller.abort();
  }, [fetchSessions]);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordStatus({ type: '', text: '' });

    if (!currentPassword) {
      setPasswordStatus({ type: 'error', text: 'Enter your current password.' });
      return;
    }
    if (newPassword.length < 8) {
      setPasswordStatus({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordStatus({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await authService.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOthersOnPasswordChange,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      const revokedCount = Number(res?.revokedOtherSessionsCount || 0);
      const msg =
        revokedCount > 0
          ? `${res?.message || 'Password updated.'} Signed out ${revokedCount} other session(s).`
          : res?.message || 'Password updated successfully.';
      setPasswordStatus({ type: 'success', text: msg });
      onBanner?.({ type: 'success', text: msg });
      fetchSessions();
    } catch (err) {
      const msg = err?.message || 'Could not update password.';
      setPasswordStatus({ type: 'error', text: msg });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleRequestReset = async () => {
    if (!user?.email) {
      navigate('/forgot-password');
      return;
    }
    setIsSendingReset(true);
    setResetMessage('');
    try {
      const res = await authService.requestPasswordReset(user.email);
      setResetMessage(res?.message || 'Verification code sent to your email.');
    } catch (err) {
      setResetMessage(err?.message || 'Could not initiate password reset.');
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleRevokeSession = async (sessionId) => {
    setRevokingId(sessionId);
    setSessionsError('');
    try {
      await authService.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      onBanner?.({ type: 'success', text: 'Device session revoked.' });
    } catch (err) {
      setSessionsError(err?.message || 'Unable to revoke selected session.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setIsRevokingOthers(true);
    setSessionsError('');
    try {
      const res = await authService.revokeOtherSessions();
      await fetchSessions();
      onBanner?.({
        type: 'success',
        text: `Signed out ${res?.revokedCount ?? 0} other session(s).`,
      });
    } catch (err) {
      setSessionsError(err?.message || 'Unable to revoke other sessions.');
    } finally {
      setIsRevokingOthers(false);
    }
  };

  const handleLogoutCurrent = async () => {
    await logout();
    navigate('/login');
  };

  const handleConfirmLogoutAll = async () => {
    setIsLoggingOutAll(true);
    try {
      await logoutAll();
      setIsLogoutAllConfirmOpen(false);
      navigate('/login');
    } finally {
      setIsLoggingOutAll(false);
    }
  };

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="space-y-5" data-testid="settings-section-security">
      {/* Change Password Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
            <Lock className="w-4 h-4 text-[var(--brand-primary)]" />
            <span>Change Password</span>
          </h3>
          <button
            type="button"
            onClick={handleRequestReset}
            disabled={isSendingReset}
            className="text-xs font-bold text-[var(--brand-primary)] hover:underline flex items-center gap-1 disabled:opacity-50"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{isSendingReset ? 'Sending reset code...' : 'Reset via Email Code'}</span>
          </button>
        </div>

        {resetMessage && (
          <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-main)] flex items-center justify-between gap-2">
            <span>{resetMessage}</span>
            <button
              type="button"
              onClick={() => navigate('/reset-password')}
              className="font-bold text-[var(--brand-primary)] hover:underline shrink-0"
            >
              Enter Code
            </button>
          </div>
        )}

        {passwordStatus.text && (
          <div
            className={`p-3 rounded-2xl text-xs font-semibold flex items-center gap-2 ${
              passwordStatus.type === 'error'
                ? 'bg-rose-500/10 border border-rose-500/20 text-rose-500'
                : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-600'
            }`}
          >
            {passwordStatus.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{passwordStatus.text}</span>
          </div>
        )}

        <form onSubmit={handleChangePassword} className="space-y-3 text-xs max-w-md">
          <div>
            <label htmlFor="sec-current-pw" className="font-semibold block mb-1">
              Current Password
            </label>
            <div className="relative">
              <input
                id="sec-current-pw"
                type={showCurrentPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3.5 pr-10 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                required
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword((p) => !p)}
                aria-label={showCurrentPassword ? 'Hide current field' : 'Show current field'}
                title={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                className="absolute right-2.5 top-2 p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="sec-new-pw" className="font-semibold block mb-1">
              New Password
            </label>
            <div className="relative">
              <input
                id="sec-new-pw"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 pr-10 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                required
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((p) => !p)}
                aria-label={showNewPassword ? 'Hide new field' : 'Show new field'}
                title={showNewPassword ? 'Hide new password' : 'Show new password'}
                className="absolute right-2.5 top-2 p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="sec-confirm-pw" className="font-semibold block mb-1">
              Confirm New Password
            </label>
            <div className="relative">
              <input
                id="sec-confirm-pw"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Repeat new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 pr-10 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((p) => !p)}
                aria-label={showConfirmPassword ? 'Hide confirm field' : 'Show confirm field'}
                title={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-2.5 top-2 p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={revokeOthersOnPasswordChange}
              onChange={(e) => setRevokeOthersOnPasswordChange(e.target.checked)}
              className="w-4 h-4 accent-[var(--brand-primary)]"
            />
            <span className="text-[var(--text-main)]">
              Log out from all other active devices after updating password
            </span>
          </label>

          <button
            type="submit"
            disabled={isChangingPassword}
            className="px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white font-bold hover:opacity-95 shadow-sm flex items-center gap-1.5 disabled:opacity-60"
          >
            {isChangingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{isChangingPassword ? 'Updating Password...' : 'Update Password'}</span>
          </button>
        </form>
      </div>

      {/* Live Active Sessions Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-line)]">
          <div>
            <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
              <Laptop className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Active Device Sessions</span>
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Live authenticated sessions stored on your account
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => fetchSessions()}
              disabled={isSessionsLoading}
              className="p-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
              aria-label="Refresh sessions"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSessionsLoading ? 'animate-spin' : ''}`} />
            </button>

            {otherSessionsCount > 0 && (
              <button
                type="button"
                onClick={handleRevokeOtherSessions}
                disabled={isRevokingOthers}
                className="px-3 py-1.5 rounded-xl bg-amber-500/10 text-amber-600 border border-amber-500/20 font-bold hover:bg-amber-500/20 disabled:opacity-50"
              >
                {isRevokingOthers ? 'Signing out...' : 'Log Out Other Devices'}
              </button>
            )}
          </div>
        </div>

        {sessionsError && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{sessionsError}</span>
          </div>
        )}

        {isSessionsLoading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-primary)]" />
            <span>Loading active sessions...</span>
          </div>
        ) : sessions.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-3">
            No active session records found for this account.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-line)] text-xs">
            {sessions.map((sess) => {
              const isMobile = /android|ios|mobile|iphone/i.test(`${sess.deviceType} ${sess.userAgent}`);
              const DeviceIcon = isMobile ? Smartphone : Laptop;
              const deviceTitle = sess.deviceLabel || `${sess.deviceType || 'Web'} Session`;
              const lastActive = sess.lastActivityAt
                ? formatRelativeTime(sess.lastActivityAt, 'Active recently')
                : 'Active';

              return (
                <div
                  key={sess.id}
                  className="py-3 flex items-center justify-between gap-3 first:pt-0 last:pb-0"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-2xl bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--brand-primary)] shrink-0">
                      <DeviceIcon className="w-4 h-4" />
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[var(--text-main)] truncate">{deviceTitle}</span>
                        {sess.portal && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] font-semibold">
                            {sess.portal}
                          </span>
                        )}
                        {sess.isCurrent && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 font-bold">
                            THIS DEVICE
                          </span>
                        )}
                      </div>
                      <p className="text-[var(--text-muted)] truncate">
                        {(sess.maskedIp || sess.ipAddress) ? `IP: ${sess.maskedIp || sess.ipAddress}` : 'IP recorded at login'}
                        {' • '}
                        {lastActive}
                      </p>
                    </div>
                  </div>

                  {sess.isCurrent ? (
                    <button
                      type="button"
                      onClick={handleLogoutCurrent}
                      className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-main)] font-bold hover:border-rose-500/40 shrink-0"
                    >
                      Sign Out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(sess.id)}
                      disabled={revokingId === sess.id}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/10 text-rose-500 font-bold hover:bg-rose-500/20 shrink-0 disabled:opacity-50"
                    >
                      {revokingId === sess.id ? 'Revoking...' : 'Revoke'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Session Footer */}
        <div className="pt-3 border-t border-[var(--border-line)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={handleLogoutCurrent}
            className="px-3.5 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] font-bold text-[var(--text-main)] flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Log Out Current Session</span>
          </button>

          <button
            type="button"
            onClick={() => setIsLogoutAllConfirmOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 font-bold hover:bg-rose-500/20"
          >
            Log Out All Sessions
          </button>
        </div>
      </div>

      {/* Confirm Logout All Modal */}
      {isLogoutAllConfirmOpen && (
        <OverlayPortal>
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-hidden"
            style={{ zIndex: logoutAllZIndex }}
            onClick={() => setIsLogoutAllConfirmOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm log out from all sessions"
            data-lenis-prevent
          >
            <div
              className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-2xl space-y-4 text-xs max-h-[85dvh] overflow-y-auto overscroll-contain"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-1">
                <h4 className="font-display font-extrabold text-base text-[var(--text-main)]">
                  Log out from every device?
                </h4>
                <p className="text-[var(--text-muted)] leading-relaxed">
                  This will immediately revoke all active WYNKIE sessions including your current browser session.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsLogoutAllConfirmOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] font-bold text-[var(--text-main)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmLogoutAll}
                  disabled={isLoggingOutAll}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isLoggingOutAll && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isLoggingOutAll ? 'Signing Out...' : 'Log Out All'}</span>
                </button>
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}
    </div>
  );
};

export default SecuritySection;
