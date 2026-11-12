// =========================================================================
// WYNKIE SHOP — Phase 6 Priority 6 Settings, Addresses, Security & Partner Tests
// Verifies Sections A–I end-to-end against frontend service contracts.
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { AuthContext } from '../context/AuthContext';
import { SettingsPage } from '../features/settings/SettingsPage';
import { SecuritySettingsPage } from '../features/settings/SecuritySettingsPage';

import { userService } from '../services/api/userService';
import { authService } from '../services/api/authService';
import { partnerService } from '../services/api/partnerService';
import { notificationService } from '../services/api/notificationService';
import { socialService } from '../services/api/socialService';
import { mediaService } from '../services/api/mediaService';

vi.mock('../services/api/userService', () => ({
  userService: {
    getMyProfile: vi.fn(),
    updateMyProfile: vi.fn(),
    requestSensitiveChange: vi.fn(),
    verifySensitiveChange: vi.fn(),
    updatePrivacy: vi.fn(),
    listAddresses: vi.fn(),
    createAddress: vi.fn(),
    updateAddress: vi.fn(),
    deleteAddress: vi.fn(),
    listBlocks: vi.fn(),
    unblockTarget: vi.fn(),
    onboardVendor: vi.fn(),
    getMyVendorApplications: vi.fn(),
  },
}));

vi.mock('../services/api/authService', () => ({
  authService: {
    getMe: vi.fn(),
    listSessions: vi.fn(),
    revokeSession: vi.fn(),
    revokeOtherSessions: vi.fn(),
    changePassword: vi.fn(),
    requestPasswordReset: vi.fn(),
    issuePortalSsoHandoff: vi.fn(),
    logout: vi.fn(),
    logoutAll: vi.fn(),
  },
}));

vi.mock('../services/api/partnerService', () => ({
  partnerService: {
    getSummary: vi.fn(),
    listDeliveryApplications: vi.fn(),
    submitDeliveryApplication: vi.fn(),
    listAdvertisingInquiries: vi.fn(),
    submitAdvertisingInquiry: vi.fn(),
  },
}));

vi.mock('../services/api/notificationService', () => ({
  notificationService: {
    getPreferences: vi.fn(),
    updatePreferences: vi.fn(),
  },
}));

vi.mock('../services/api/socialService', () => ({
  socialService: {
    getFollowRequests: vi.fn(),
    acceptFollowRequest: vi.fn(),
    rejectFollowRequest: vi.fn(),
  },
}));

vi.mock('../services/api/mediaService', () => ({
  mediaService: {
    uploadFile: vi.fn(),
  },
}));

const BASE_USER = {
  id: 'usr-100',
  fullName: 'Aarav Sharma',
  displayName: 'Aarav Sharma',
  username: 'aarav_s',
  bio: 'Exploring local shops',
  location: 'Indiranagar, Bengaluru',
  email: 'aarav@example.com',
  phoneNumber: '+919876543210',
  avatarUrl: null,
  isPrivate: false,
  hideWynksProductSuggestions: false,
  isVerifiedVendor: false,
};

function renderSettings(initialPath = '/settings', userOverride = {}) {
  const mockUser = { ...BASE_USER, ...userOverride };
  const setUser = vi.fn();
  const refreshUser = vi.fn().mockResolvedValue(mockUser);
  const logout = vi.fn().mockResolvedValue({});
  const logoutAll = vi.fn().mockResolvedValue({});

  const utils = render(
    <ThemeProvider>
      <LanguageProvider>
        <AuthContext.Provider
          value={{
            user: mockUser,
            isAuthenticated: true,
            isLoading: false,
            isAuthModalOpen: false,
            setUser,
            refreshUser,
            logout,
            logoutAll,
            openAuthModal: vi.fn(),
            closeAuthModal: vi.fn(),
          }}
        >
          <MemoryRouter initialEntries={[initialPath]}>
            <SettingsPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </LanguageProvider>
    </ThemeProvider>
  );

  return { ...utils, setUser, refreshUser, logout, logoutAll, mockUser };
}

describe('WYNKIE SHOP — Phase 6 Settings & Account Management (Sections A–I)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userService.updateMyProfile.mockResolvedValue({
      ...BASE_USER,
      fullName: 'Aarav Updated',
      displayName: 'Aarav Updated',
    });
    userService.requestSensitiveChange.mockResolvedValue({
      challengeId: 'chg-1',
      type: 'EMAIL',
      destinationMasked: 'n***2@example.com',
      testOtpCode: '482910',
    });
    userService.verifySensitiveChange.mockResolvedValue({
      ...BASE_USER,
      email: 'new2@example.com',
    });
    userService.updatePrivacy.mockResolvedValue({ isPrivate: true });
    userService.listAddresses.mockResolvedValue([
      {
        id: 'addr-1',
        addressLabel: 'Home',
        recipientName: 'Aarav Sharma',
        recipientPhone: '+919876543210',
        addressLine1: '42, 12th Main Road',
        addressLine2: 'Ring bell at gate',
        landmark: 'Metro Pillar 42',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560038',
        countryCode: 'IN',
        isDefaultDelivery: true,
      },
    ]);
    userService.createAddress.mockResolvedValue({ id: 'addr-2' });
    userService.updateAddress.mockResolvedValue({ id: 'addr-1' });
    userService.deleteAddress.mockResolvedValue({ deleted: true, id: 'addr-1' });
    userService.listBlocks.mockResolvedValue([
      {
        targetId: 'usr-blocked-1',
        targetType: 'USER',
        displayName: 'Spam Account',
        username: 'spam_user',
      },
      {
        targetId: 'vnd-blocked-1',
        targetType: 'VENDOR',
        tradeName: 'Closed Cafe',
        slug: 'closed-cafe',
      },
    ]);
    userService.unblockTarget.mockResolvedValue({ unblocked: true });
    userService.onboardVendor.mockResolvedValue({
      id: 'vnd-draft-1',
      status: 'DRAFT',
      verificationStatus: 'PENDING',
    });

    socialService.getFollowRequests.mockResolvedValue([]);

    authService.listSessions.mockResolvedValue([
      {
        id: 'sess-live-1',
        deviceType: 'WEB',
        deviceLabel: 'Linux Chromium Work',
        ipAddress: '10.20.30.40',
        lastActivityAt: new Date().toISOString(),
        isCurrent: true,
      },
      {
        id: 'sess-live-2',
        deviceType: 'MOBILE',
        deviceLabel: 'Pixel Android App',
        ipAddress: '10.20.30.99',
        lastActivityAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        isCurrent: false,
      },
    ]);
    authService.revokeSession.mockResolvedValue({ success: true });
    authService.revokeOtherSessions.mockResolvedValue({ revokedCount: 1 });
    authService.changePassword.mockResolvedValue({
      success: true,
      revokedOtherSessionsCount: 1,
      message: 'Password updated successfully.',
    });
    authService.requestPasswordReset.mockResolvedValue({
      success: true,
      message: 'Reset code sent.',
    });
    authService.issuePortalSsoHandoff.mockResolvedValue({
      authorized: true,
      targetPortal: 'VENDOR',
      targetUrl: 'https://vendor.wynkie.in/#sso_token=signed_jwt_demo',
    });

    notificationService.getPreferences.mockResolvedValue({
      preferences: [
        { channel: 'IN_APP', category: 'ORDERS', isEnabled: true },
        { channel: 'EMAIL', category: 'ORDERS', isEnabled: true },
        { channel: 'PUSH', category: 'ORDERS', isEnabled: true },
        { channel: 'SMS', category: 'ORDERS', isEnabled: false },
        { channel: 'IN_APP', category: 'MESSAGES', isEnabled: true },
        { channel: 'IN_APP', category: 'SOCIAL', isEnabled: true },
        { channel: 'IN_APP', category: 'MARKETING', isEnabled: false },
      ],
    });
    notificationService.updatePreferences.mockResolvedValue({ updatedCount: 1, preferences: [] });

    mediaService.uploadFile.mockResolvedValue({
      id: 'media-avatar-99',
      secureUrl: 'https://res.cloudinary.com/wynkie/image/upload/avatar-99.jpg',
    });

    partnerService.getSummary.mockResolvedValue({
      vendorApplications: [],
      deliveryApplications: [],
      advertisingInquiries: [],
      vendorPortalAuthorized: false,
      deliveryPortalAuthorized: false,
    });
    partnerService.submitDeliveryApplication.mockResolvedValue({
      id: 'dpa-1',
      applicationNumber: 'DPA-101',
      status: 'SUBMITTED',
    });
    partnerService.submitAdvertisingInquiry.mockResolvedValue({
      id: 'adv-1',
      inquiryNumber: 'ADV-201',
      status: 'SUBMITTED',
    });
  });

  it('Section A: edits profile details, renders transparent W logo avatar fallback, crops & uploads new avatar, and verifies email OTP change', async () => {
    renderSettings('/settings?section=account');

    // Transparent W logo mark fallback rendered when avatarUrl is null
    const avatarFallback = screen.getByRole('img', { name: /Aarav Sharma WYNKIE avatar/i });
    expect(avatarFallback).toBeInTheDocument();

    // Update profile fields
    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Aarav Updated' } });
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: '@aarav_new' } });
    fireEvent.change(screen.getByLabelText(/Bio/i), { target: { value: 'Updated bio' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Profile/i }));

    await waitFor(() => {
      expect(userService.updateMyProfile).toHaveBeenCalledWith({
        fullName: 'Aarav Updated',
        username: 'aarav_new',
        bio: 'Updated bio',
        location: 'Indiranagar, Bengaluru',
      });
    });

    // Open AvatarCropModal & upload image
    fireEvent.click(screen.getByRole('button', { name: /Upload Photo/i }));
    expect(screen.getByRole('dialog', { name: /Update profile photo/i })).toBeInTheDocument();

    const fileInput = screen.getByTestId('avatar-crop-file-input');
    const mockFile = new File(['binary'], 'portrait.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [mockFile] } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Save Photo/i })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Photo/i }));

    await waitFor(() => {
      expect(mediaService.uploadFile).toHaveBeenCalledTimes(1);
      expect(userService.updateMyProfile).toHaveBeenCalledWith({
        avatarMediaId: 'media-avatar-99',
      });
    });

    // Email OTP verification flow
    fireEvent.click(screen.getByRole('button', { name: /Change Email/i }));
    fireEvent.change(screen.getByLabelText(/New email address/i), {
      target: { value: 'new2@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Code/i }));

    await waitFor(() => {
      expect(userService.requestSensitiveChange).toHaveBeenCalledWith('EMAIL', 'new2@example.com');
      expect(screen.getByLabelText(/Verification OTP code/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Verification OTP code/i), {
      target: { value: '482910' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Verify/i }));

    await waitFor(() => {
      expect(userService.verifySensitiveChange).toHaveBeenCalledWith(
        'EMAIL',
        'new2@example.com',
        '482910'
      );
    });
  });

  it('Section B: loads saved addresses, creates a new address, and deletes with confirmation', async () => {
    renderSettings('/settings?section=addresses');

    await waitFor(() => {
      expect(screen.getByText(/42, 12th Main Road/i)).toBeInTheDocument();
      expect(screen.getByText(/DEFAULT/i)).toBeInTheDocument();
    });

    // Add Address modal
    fireEvent.click(screen.getByRole('button', { name: /Add Address/i }));
    expect(screen.getByRole('dialog', { name: /Add delivery address/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Office$/i }));
    fireEvent.change(screen.getByPlaceholderText(/House 42, 12th Main/i), {
      target: { value: 'Tower B, Indiranagar Tech Park' },
    });
    fireEvent.change(screen.getByPlaceholderText(/^Bengaluru$/i), {
      target: { value: 'Bengaluru' },
    });
    fireEvent.change(screen.getByPlaceholderText(/^Karnataka$/i), {
      target: { value: 'Karnataka' },
    });
    fireEvent.change(screen.getByPlaceholderText(/^560038$/i), {
      target: { value: '560008' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Save Address$/i }));

    await waitFor(() => {
      expect(userService.createAddress).toHaveBeenCalledWith(
        expect.objectContaining({
          addressLabel: 'Office',
          addressLine1: 'Tower B, Indiranagar Tech Park',
          postalCode: '560008',
        })
      );
    });

    // Delete with confirmation dialog
    fireEvent.click(screen.getByLabelText(/Delete Home/i));
    expect(screen.getByRole('dialog', { name: /Confirm address deletion/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Delete Address/i }));

    await waitFor(() => {
      expect(userService.deleteAddress).toHaveBeenCalledWith('addr-1');
    });
  });

  it('Section C: toggles account privacy and unblocks both USER and VENDOR blocked targets', async () => {
    renderSettings('/settings?section=privacy');

    await waitFor(() => {
      expect(screen.getByText(/Spam Account/i)).toBeInTheDocument();
      expect(screen.getByText(/Closed Cafe/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Switch to Private account/i }));
    await waitFor(() => {
      expect(userService.updatePrivacy).toHaveBeenCalledWith(true);
    });

    const unblockBtns = screen.getAllByRole('button', { name: /^Unblock$/i });
    fireEvent.click(unblockBtns[1]); // VENDOR Closed Cafe

    await waitFor(() => {
      expect(userService.unblockTarget).toHaveBeenCalledWith('vnd-blocked-1', 'VENDOR');
    });
  });

  it('Section D & /settings/security: displays real sessions without fake MacBook/iPhone mocks and calls real password & revoke APIs', async () => {
    renderSettings('/settings?section=security');

    await waitFor(() => {
      expect(screen.getByText(/Linux Chromium Work/i)).toBeInTheDocument();
      expect(screen.getByText(/Pixel Android App/i)).toBeInTheDocument();
    });

    expect(screen.queryByText(/MacBook Pro/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/iPhone 15/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Revoke$/i }));
    await waitFor(() => {
      expect(authService.revokeSession).toHaveBeenCalledWith('sess-live-2');
    });

    fireEvent.change(screen.getByLabelText(/Current Password/i), { target: { value: 'OldPass@123' } });
    fireEvent.change(screen.getByLabelText(/^New Password$/i), { target: { value: 'NewStrong@456' } });
    fireEvent.change(screen.getByLabelText(/Confirm New Password/i), {
      target: { value: 'NewStrong@456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Update Password/i }));

    await waitFor(() => {
      expect(authService.changePassword).toHaveBeenCalledWith({
        currentPassword: 'OldPass@123',
        newPassword: 'NewStrong@456',
        revokeOtherSessions: true,
      });
    });

    // Also test standalone SecuritySettingsPage route
    render(
      <ThemeProvider>
        <LanguageProvider>
          <AuthContext.Provider
            value={{
              user: BASE_USER,
              isAuthenticated: true,
              isLoading: false,
              logout: vi.fn(),
              logoutAll: vi.fn(),
            }}
          >
            <MemoryRouter>
              <SecuritySettingsPage />
            </MemoryRouter>
          </AuthContext.Provider>
        </LanguageProvider>
      </ThemeProvider>
    );
    expect(screen.getByRole('heading', { name: /Security & Sessions/i })).toBeInTheDocument();
  });

  it('Section E: fetches extended notification preferences and persists toggle updates', async () => {
    renderSettings('/settings?section=notifications');

    await waitFor(() => {
      expect(notificationService.getPreferences).toHaveBeenCalledWith(expect.anything(), {
        includeExtended: true,
      });
      expect(screen.getByText(/DM Notifications/i)).toBeInTheDocument();
      expect(screen.getByText(/Social Notifications/i)).toBeInTheDocument();
    });

    const smsOrderSwitch = screen.getByRole('switch', { name: /Order Alerts SMS/i });
    fireEvent.click(smsOrderSwitch);

    await waitFor(() => {
      expect(notificationService.updatePreferences).toHaveBeenCalledWith({
        preferences: [{ channel: 'SMS', category: 'ORDERS', isEnabled: true }],
      });
    });
  });

  it('Section F & G: manages Light/Dark/System themes, Language, Hide Wynks Suggestions, and honest Shopping policies', async () => {
    renderSettings('/settings?section=appearance');

    fireEvent.click(screen.getByRole('button', { name: /^Dark$/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: /^हिन्दी$/i }));
    expect(localStorage.getItem('wynkie-language')).toBe('hi');

    const hideToggle = screen.getByRole('switch', { name: /Hide product suggestions on Wynks/i });
    fireEvent.click(hideToggle);

    await waitFor(() => {
      expect(userService.updateMyProfile).toHaveBeenCalledWith({
        hideWynksProductSuggestions: true,
      });
    });

    // Switch to Shopping section
    fireEvent.click(screen.getByTestId('settings-tab-shopping'));
    expect(screen.getByText(/Prepaid via Cashfree/i)).toBeInTheDocument();
    expect(screen.getByText(/Pay on Delivery \(Digital Only\)/i)).toBeInTheDocument();
  });

  it('Section H & I: submits Vendor/Delivery/Advertising flows cleanly and hides Manage Vendor Profile from non-verified customers', async () => {
    renderSettings('/settings?section=partner');

    await waitFor(() => {
      expect(partnerService.getSummary).toHaveBeenCalledTimes(1);
    });

    // Strict security check: customer must NOT see Section I Manage Vendor Profile
    expect(screen.queryByTestId('section-manage-vendor-profile')).not.toBeInTheDocument();

    // Start Vendor Application
    fireEvent.click(screen.getByRole('button', { name: /Start Vendor Application/i }));
    fireEvent.change(screen.getByPlaceholderText(/Sharma Bakery Pvt Ltd/i), {
      target: { value: 'Ritesh Artisanal Foods LLP' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Sharma Fresh Bakes/i), {
      target: { value: 'Ritesh Bakes' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Vendor Application/i }));

    await waitFor(() => {
      expect(userService.onboardVendor).toHaveBeenCalledWith(
        expect.objectContaining({
          legalName: 'Ritesh Artisanal Foods LLP',
          tradeName: 'Ritesh Bakes',
          slug: 'ritesh-bakes',
        })
      );
    });

    // Apply as Delivery Partner
    fireEvent.click(screen.getByRole('button', { name: /Apply Now/i }));
    fireEvent.change(screen.getByPlaceholderText(/Required for Scooter/i), {
      target: { value: 'KA0320240012345' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Delivery Application/i }));

    await waitFor(() => {
      expect(partnerService.submitDeliveryApplication).toHaveBeenCalledWith(
        expect.objectContaining({
          city: 'Indiranagar, Bengaluru',
          vehicleType: 'SCOOTER',
          drivingLicenseNumber: 'KA0320240012345',
        })
      );
    });

    // Submit Advertising Inquiry (honest operations inquiry, no fake Ads Manager)
    fireEvent.click(screen.getByRole('button', { name: /Submit Inquiry/i }));
    fireEvent.change(screen.getByPlaceholderText(/Your business or brand name/i), {
      target: { value: 'HSR Book Cafe' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Advertising Inquiry/i }));

    await waitFor(() => {
      expect(partnerService.submitAdvertisingInquiry).toHaveBeenCalledWith(
        expect.objectContaining({
          businessName: 'HSR Book Cafe',
          campaignGoal: 'Store Visits & Discovery',
        })
      );
    });
  });

  it('Section I: renders Manage Vendor Profile and triggers passwordless SSO handoff ONLY when user is an authorized verified vendor', async () => {
    const windowOpenSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    partnerService.getSummary.mockResolvedValue({
      vendorApplications: [
        {
          id: 'vnd-verified-1',
          tradeName: 'Theobroma Artisanal',
          slug: 'theobroma',
          businessType: 'FOOD_BEVERAGE',
          status: 'ACTIVE',
          verificationStatus: 'VERIFIED',
          isVerified: true,
          isApproved: true,
        },
      ],
      deliveryApplications: [],
      advertisingInquiries: [],
      vendorPortalAuthorized: true,
      deliveryPortalAuthorized: false,
    });

    renderSettings('/settings?section=partner', {
      isVerifiedVendor: true,
      managedVendorName: 'Theobroma Artisanal',
    });

    await waitFor(() => {
      expect(screen.getByTestId('section-manage-vendor-profile')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Manage Vendor Profile/i }));

    await waitFor(() => {
      expect(authService.issuePortalSsoHandoff).toHaveBeenCalledWith('VENDOR');
      expect(windowOpenSpy).toHaveBeenCalledWith(
        'https://vendor.wynkie.in/#sso_token=signed_jwt_demo',
        '_blank',
        'noopener,noreferrer'
      );
    });

    windowOpenSpy.mockRestore();
  });
});
