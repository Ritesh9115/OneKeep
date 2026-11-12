// =========================================================================
// WYNKIE — Settings Section A: Account & Verified Contact Details
// Manages Full Name, @username, Bio, Location, Profile Picture (with crop
// modal & transparent W fallback), and OTP-verified Email / Phone changes.
// =========================================================================

import React, { useState, useEffect } from 'react';
import {
  User,
  Camera,
  Trash2,
  Mail,
  Phone,
  MapPin,
  AtSign,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { userService } from '../../../services/api/userService';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';
import { AvatarCropModal } from './AvatarCropModal';

export const AccountSection = ({ onBanner }) => {
  const { user, setUser, refreshUser } = useAuth();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');

  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isRemovingPhoto, setIsRemovingPhoto] = useState(false);
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const [localError, setLocalError] = useState('');

  // Sensitive contact verification state ('EMAIL' | 'PHONE' | null)
  const [editingContactType, setEditingContactType] = useState(null);
  const [contactValue, setContactValue] = useState('');
  const [otpChallenge, setOtpChallenge] = useState(null);
  const [otpInput, setOtpInput] = useState('');
  const [isContactBusy, setIsContactBusy] = useState(false);
  const [contactError, setContactError] = useState('');

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName || user.displayName || '');
    setUsername(user.username || '');
    setBio(typeof user.bio === 'string' ? user.bio : '');
    setLocation(typeof user.location === 'string' ? user.location : '');
  }, [user]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setLocalError('');

    const cleanedName = fullName.trim();
    if (!cleanedName) {
      setLocalError('Full name cannot be empty.');
      return;
    }

    const cleanedUsername = username.trim().replace(/^@+/, '').toLowerCase();
    if (cleanedUsername && !/^[a-z0-9_.]{3,30}$/.test(cleanedUsername)) {
      setLocalError('Username must be 3–30 lowercase letters, numbers, dots, or underscores.');
      return;
    }

    setIsSavingProfile(true);
    try {
      const updated = await userService.updateMyProfile({
        fullName: cleanedName,
        username: cleanedUsername || undefined,
        bio: bio.trim(),
        location: location.trim(),
      });

      if (updated && setUser && user) {
        setUser({
          ...user,
          ...updated,
          displayName: updated.displayName || cleanedName,
          fullName: updated.fullName || updated.displayName || cleanedName,
          username: updated.username ?? cleanedUsername,
          bio: updated.bio ?? bio.trim(),
          location: updated.location ?? location.trim(),
        });
      }
      onBanner?.({ type: 'success', text: 'Profile details updated successfully.' });
    } catch (err) {
      const msg = err?.message || 'Unable to update profile details.';
      setLocalError(msg);
      onBanner?.({ type: 'error', text: msg });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (isRemovingPhoto) return;
    setIsRemovingPhoto(true);
    setLocalError('');
    try {
      const updated = await userService.updateMyProfile({ avatarMediaId: null });
      if (setUser && user) {
        setUser({
          ...user,
          ...(updated || {}),
          avatarMediaId: null,
          avatarUrl: null,
          avatar: null,
        });
      }
      onBanner?.({ type: 'success', text: 'Profile photo removed.' });
    } catch (err) {
      setLocalError(err?.message || 'Could not remove profile photo.');
    } finally {
      setIsRemovingPhoto(false);
    }
  };

  const openContactEditor = (type) => {
    setEditingContactType(type);
    setContactValue(type === 'EMAIL' ? user?.email || '' : user?.phoneNumber || '');
    setOtpChallenge(null);
    setOtpInput('');
    setContactError('');
  };

  const closeContactEditor = () => {
    setEditingContactType(null);
    setContactValue('');
    setOtpChallenge(null);
    setOtpInput('');
    setContactError('');
  };

  const handleRequestContactOtp = async (e) => {
    e.preventDefault();
    if (!editingContactType || !contactValue.trim()) {
      setContactError(
        editingContactType === 'EMAIL' ? 'Please enter a valid email address.' : 'Please enter a valid phone number.'
      );
      return;
    }

    setIsContactBusy(true);
    setContactError('');
    try {
      const res = await userService.requestSensitiveChange(editingContactType, contactValue.trim());
      setOtpChallenge(res);
      onBanner?.({
        type: 'success',
        text: `Verification code sent to ${res?.destinationMasked || contactValue.trim()}.`,
      });
    } catch (err) {
      setContactError(err?.message || 'Unable to send verification code.');
    } finally {
      setIsContactBusy(false);
    }
  };

  const handleVerifyContactOtp = async (e) => {
    e.preventDefault();
    if (!otpInput.trim() || otpInput.trim().length < 4) {
      setContactError('Enter the verification code sent to you.');
      return;
    }

    setIsContactBusy(true);
    setContactError('');
    try {
      const updated = await userService.verifySensitiveChange(
        editingContactType,
        contactValue.trim(),
        otpInput.trim()
      );
      if (setUser && user && updated) {
        setUser({
          ...user,
          email: updated.email ?? user.email,
          phoneNumber: updated.phoneNumber ?? user.phoneNumber,
        });
      }
      await refreshUser?.();
      const label = editingContactType === 'EMAIL' ? 'Email address' : 'Phone number';
      closeContactEditor();
      onBanner?.({ type: 'success', text: `${label} verified and updated.` });
    } catch (err) {
      setContactError(err?.message || 'Invalid or expired verification code.');
    } finally {
      setIsContactBusy(false);
    }
  };

  const avatarSrc = user?.avatarUrl || null;
  const displayName = user?.fullName || user?.displayName || 'WYNKIE Member';

  return (
    <div className="space-y-5" data-testid="settings-section-account">
      {/* Avatar Management Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
            <User className="w-4 h-4 text-[var(--brand-primary)]" />
            <span>Profile Photo</span>
          </h3>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-20 h-20 rounded-full overflow-hidden border border-[var(--border-line)] bg-[var(--bg-secondary)] shrink-0">
            <SafeImage
              src={avatarSrc}
              alt={displayName}
              placeholderType="avatar"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="space-y-2 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsCropModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs hover:opacity-95 transition-opacity"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{avatarSrc ? 'Change Photo' : 'Upload Photo'}</span>
              </button>

              {avatarSrc && (
                <button
                  type="button"
                  onClick={handleRemoveAvatar}
                  disabled={isRemovingPhoto}
                  className="px-3.5 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-xs font-bold text-rose-500 hover:bg-rose-500/10 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {isRemovingPhoto ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Remove Photo</span>
                </button>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Square crop recommended. Accounts without a custom photo display the approved WYNKIE emblem.
            </p>
          </div>
        </div>
      </div>

      {/* Edit Profile Details Form */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4"
      >
        <h3 className="font-bold text-sm text-[var(--text-main)]">Personal Profile</h3>

        {localError && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{localError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label htmlFor="account-full-name" className="font-semibold block mb-1.5 text-[var(--text-main)]">
              Full Name
            </label>
            <input
              id="account-full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={100}
              placeholder="Your display name"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
              required
            />
          </div>

          <div>
            <label htmlFor="account-username" className="font-semibold block mb-1.5 text-[var(--text-main)]">
              Username
            </label>
            <div className="relative">
              <AtSign className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="account-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/^@+/, '').toLowerCase())}
                maxLength={30}
                placeholder="your_handle"
                className="w-full pl-8 pr-3.5 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="account-bio" className="font-semibold text-[var(--text-main)]">
                Bio
              </label>
              <span className="text-[11px] text-[var(--text-muted)]">{bio.length}/300</span>
            </div>
            <textarea
              id="account-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={300}
              placeholder="Tell neighbours and local creators a little about you"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)] resize-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="account-location" className="font-semibold block mb-1.5 text-[var(--text-main)]">
              City / Neighbourhood
            </label>
            <div className="relative">
              <MapPin className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="account-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                maxLength={120}
                placeholder="e.g., Indiranagar, Bengaluru"
                className="w-full pl-8 pr-3.5 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={isSavingProfile}
            className="px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm hover:opacity-95 disabled:opacity-60"
          >
            {isSavingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{isSavingProfile ? 'Saving...' : 'Save Profile'}</span>
          </button>
        </div>
      </form>

      {/* Verified Email & Phone Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--brand-primary)]" />
          <h3 className="font-bold text-sm text-[var(--text-main)]">Verified Contact Identity</h3>
        </div>

        <div className="divide-y divide-[var(--border-line)] text-xs">
          {/* Email row */}
          <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 first:pt-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--brand-primary)] shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-[var(--text-main)] flex items-center gap-1.5">
                  <span>Email Address</span>
                  {user?.email && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 font-bold">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      Verified
                    </span>
                  )}
                </div>
                <p className="text-[var(--text-muted)] truncate">
                  {user?.email || 'No email address linked'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openContactEditor('EMAIL')}
              className="px-3.5 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 self-start sm:self-auto"
            >
              {user?.email ? 'Change Email' : 'Add Email'}
            </button>
          </div>

          {/* Phone row */}
          <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 last:pb-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--brand-primary)] shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-[var(--text-main)] flex items-center gap-1.5">
                  <span>Phone Number</span>
                  {user?.phoneNumber && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 font-bold">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      Verified
                    </span>
                  )}
                </div>
                <p className="text-[var(--text-muted)] truncate">
                  {user?.phoneNumber || 'No phone number linked'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openContactEditor('PHONE')}
              className="px-3.5 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 self-start sm:self-auto"
            >
              {user?.phoneNumber ? 'Change Phone' : 'Add Phone'}
            </button>
          </div>
        </div>

        {/* Inline OTP verification step */}
        {editingContactType && (
          <div className="mt-3 p-4 rounded-2xl bg-[var(--bg-secondary)]/70 border border-[var(--border-line)] space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[var(--text-main)]">
                {editingContactType === 'EMAIL' ? 'Verify New Email Address' : 'Verify New Phone Number'}
              </span>
              <button
                type="button"
                onClick={closeContactEditor}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)] font-semibold"
              >
                Cancel
              </button>
            </div>

            {contactError && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{contactError}</span>
              </div>
            )}

            {!otpChallenge ? (
              <form onSubmit={handleRequestContactOtp} className="flex flex-col sm:flex-row gap-2">
                <input
                  type={editingContactType === 'EMAIL' ? 'email' : 'tel'}
                  value={contactValue}
                  onChange={(e) => setContactValue(e.target.value)}
                  placeholder={editingContactType === 'EMAIL' ? 'name@example.com' : '+919876543210'}
                  aria-label={editingContactType === 'EMAIL' ? 'New email address' : 'New phone number'}
                  className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                  required
                />
                <button
                  type="submit"
                  disabled={isContactBusy}
                  className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {isContactBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Send Code</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyContactOtp} className="space-y-2.5">
                <p className="text-[var(--text-muted)]">
                  Enter the 6-digit verification code sent to{' '}
                  <strong className="text-[var(--text-main)]">{otpChallenge.destinationMasked}</strong>.
                </p>
                {otpChallenge.testOtpCode && (
                  <p className="text-[11px] font-mono text-amber-600 bg-amber-500/10 px-2.5 py-1.5 rounded-lg inline-block">
                    Dev verification code: {otpChallenge.testOtpCode}
                  </p>
                )}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder="Enter 6-digit code"
                    aria-label="Verification OTP code"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)] tracking-widest focus:outline-none focus:border-[var(--brand-primary)]"
                    required
                  />
                  <button
                    type="submit"
                    disabled={isContactBusy}
                    className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    {isContactBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Confirm & Verify</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      <AvatarCropModal
        isOpen={isCropModalOpen}
        onClose={() => setIsCropModalOpen(false)}
        onUploaded={(updatedUser, uploadedAsset) => {
          const nextAvatarUrl =
            updatedUser?.avatarUrl ||
            uploadedAsset?.secureUrl ||
            uploadedAsset?.url ||
            user?.avatarUrl ||
            null;
          if (setUser && user) {
            setUser({
              ...user,
              ...(updatedUser || {}),
              avatarMediaId: uploadedAsset?.id || updatedUser?.avatarMediaId || user.avatarMediaId,
              avatarUrl: nextAvatarUrl,
              avatar: nextAvatarUrl,
            });
          }
          onBanner?.({ type: 'success', text: 'Profile photo updated.' });
        }}
      />
    </div>
  );
};

export default AccountSection;
