// =========================================================================
// WYNKIE — Authentication & Security Email Templates (1 to 8)
// Sender: Wynkie <no-reply@wynkie.in> & Wynkie <welcome@wynkie.in> & Wynkie Updates <updates@wynkie.in>
// =========================================================================

const {
  renderBaseEmail,
  renderButton,
  renderOtpBox,
  renderCalloutBox,
  htmlToPlainText,
} = require('./base.template');

/**
 * 1. Welcome Email
 * Sender: Wynkie <welcome@wynkie.in>
 */
function renderWelcomeTemplate({ displayName = '', email = '', exploreUrl = 'https://wynkie.in/discover', theme = 'light' }) {
  const greeting = displayName ? ` ${displayName}` : '';
  const title = `Welcome to WYNKIE${greeting}!`;
  const preheader = 'Your account has been verified. Discover trusted local businesses in your neighbourhood.';

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 20px;">
      We're excited to have you join <strong>WYNKIE</strong> — your unified local marketplace connecting you with verified neighborhood shops, restaurants, home services, and equipment rentals.
    </p>

    <div style="background-color: #F5ECE3; border: 1px solid #EADFD4; border-radius: 16px; padding: 20px; margin: 24px 0;">
      <h3 style="font-size: 14px; font-weight: 700; margin: 0 0 12px 0; color: #1C1612;">Here is what you can do on WYNKIE:</h3>
      <table border="0" cellpadding="0" cellspacing="0" width="100%">
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #1C1612; vertical-align: top; width: 24px;">&#10003;</td>
          <td style="padding: 6px 0; font-size: 13px; color: #1C1612;"><strong>One Unified Search:</strong> Type in natural Hindi, English, or Hinglish to find anything nearby.</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #1C1612; vertical-align: top; width: 24px;">&#10003;</td>
          <td style="padding: 6px 0; font-size: 13px; color: #1C1612;"><strong>Multi-Vendor Cart:</strong> Add products from multiple local stores into one cart and checkout once.</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; font-size: 13px; color: #1C1612; vertical-align: top; width: 24px;">&#10003;</td>
          <td style="padding: 6px 0; font-size: 13px; color: #1C1612;"><strong>Live Proximity Delivery:</strong> Track orders directly from local branch shelves to your doorstep.</td>
        </tr>
      </table>
    </div>

    ${renderButton('Explore Nearby Stores', exploreUrl)}

    <p style="font-size: 13px; color: #7A6D63; margin-top: 24px; margin-bottom: 0;">
      Logged in as: <strong>${email || 'Registered User'}</strong>. If you did not create this account, please contact our support team immediately.
    </p>
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Verified Member',
  });

  return {
    subject: `Welcome to WYNKIE!`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 2. Email Verification OTP
 * Sender: Wynkie <no-reply@wynkie.in>
 */
function renderEmailVerificationOtpTemplate({ otp, expiresInMinutes = 5, theme = 'light' }) {
  const title = 'Confirm your email address';
  const preheader = `Your WYNKIE verification code is ${otp}. Valid for ${expiresInMinutes} minutes.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Welcome to WYNKIE! Enter the verification code below to verify your email address and activate your account.
    </p>

    ${renderOtpBox(otp, expiresInMinutes)}

    ${renderCalloutBox(
      'Security Tip',
      'Never share this verification code with anyone. WYNKIE personnel will never ask for your code, password, or bank details.'
    )}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Email Verification',
  });

  return {
    subject: `Verify your email for WYNKIE: ${otp ? `${otp.slice(0, 2)}****` : ''}`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 3. Email Verification Link
 * Sender: Wynkie <no-reply@wynkie.in>
 */
function renderEmailVerificationLinkTemplate({ verificationUrl, expiresInMinutes = 15, theme = 'light' }) {
  const title = 'Verify your email address';
  const preheader = 'Click the link to verify your email address for WYNKIE.';

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Thank you for signing up for WYNKIE. Please click the button below to verify your email address and proceed with your registration:
    </p>

    ${renderButton('Verify Email Address', verificationUrl)}

    <p style="font-size: 12px; color: #7A6D63; word-break: break-all; margin: 16px 0;">
      If the button above does not work, copy and paste this link into your browser:<br>
      <a href="${verificationUrl}" style="color: #FF5A1F;">${verificationUrl}</a>
    </p>

    ${renderCalloutBox(
      'Notice',
      `This verification link will expire in ${expiresInMinutes} minutes. If you did not request this email, no action is needed.`
    )}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Secure Verification',
  });

  return {
    subject: 'Verify your email address for WYNKIE',
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 4. Login OTP
 * Sender: Wynkie <no-reply@wynkie.in>
 */
function renderLoginOtpTemplate({ otp, expiresInMinutes = 5, theme = 'light' }) {
  const title = 'Your WYNKIE login code';
  const preheader = `Your login code is ${otp}. Valid for ${expiresInMinutes} minutes.`;

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      Use the one-time code below to securely log in to your WYNKIE account:
    </p>

    ${renderOtpBox(otp, expiresInMinutes)}

    ${renderCalloutBox(
      'Important Security Warning',
      'If you did not request this login code, your account may be compromised. Please reset your password immediately or contact support@wynkie.in.',
      true
    )}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Login Verification',
  });

  return {
    subject: `Your WYNKIE login code: ${otp ? `${otp.slice(0, 2)}****` : ''}`,
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 5. Password Reset Request
 * Sender: Wynkie <no-reply@wynkie.in>
 */
function renderPasswordResetTemplate({ resetUrl, otp = null, expiresInMinutes = 15, theme = 'light' }) {
  const title = 'Reset your WYNKIE password';
  const preheader = 'Follow the instructions below to reset your WYNKIE account password.';

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      We received a request to reset the password for your WYNKIE account. Click the button below to set a new password:
    </p>

    ${resetUrl ? renderButton('Reset Password', resetUrl) : ''}
    ${otp ? renderOtpBox(otp, expiresInMinutes) : ''}

    ${resetUrl ? `
    <p style="font-size: 12px; color: #7A6D63; word-break: break-all; margin: 16px 0;">
      Direct link: <a href="${resetUrl}" style="color: #FF5A1F;">${resetUrl}</a>
    </p>` : ''}

    ${renderCalloutBox(
      'Did not request a password reset?',
      'If you did not initiate this request, you can safely ignore this email. Your password will remain unchanged.',
      false
    )}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Password Recovery',
  });

  return {
    subject: otp ? `Reset your WYNKIE password: ${otp.slice(0, 2)}****` : 'Reset your WYNKIE password',
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 6. Password Changed Confirmation
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderPasswordChangedTemplate({ changedAt = null, ipAddress = null, theme = 'light' }) {
  const title = 'Your password has been changed';
  const preheader = 'The password for your WYNKIE account was successfully updated.';
  const timeFormatted = changedAt ? new Date(changedAt).toUTCString() : new Date().toUTCString();

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      This email confirms that the password for your WYNKIE account was updated on <strong>${timeFormatted}</strong>${ipAddress ? ` from IP: <strong>${ipAddress}</strong>` : ''}.
    </p>

    <div style="background-color: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 14px; padding: 16px; margin: 20px 0;">
      <span style="color: #166534; font-weight: 700; font-size: 13px;">&#10003; Password Updated Successfully</span>
      <p style="margin: 4px 0 0 0; font-size: 12px; color: #15803D;">All active sessions on other devices have been maintained or refreshed according to your security settings.</p>
    </div>

    ${renderCalloutBox(
      'Did not make this change?',
      'If you did NOT authorize this change, your account may have been accessed without permission. Reset your password immediately and contact support@wynkie.in.',
      true
    )}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Security Alert',
  });

  return {
    subject: 'Security alert: Your WYNKIE password was changed',
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 7. Email Address Changed Confirmation
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderEmailChangedTemplate({ oldEmail = '', newEmail = '', theme = 'light' }) {
  const title = 'Your email address was updated';
  const preheader = 'The email address associated with your WYNKIE account was changed.';

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      The primary email address for your WYNKIE account has been changed from <strong>${oldEmail || 'your previous address'}</strong> to <strong>${newEmail || 'your new address'}</strong>.
    </p>

    ${renderCalloutBox(
      'Security Notice',
      'If you authorized this change, no further action is necessary. If you did NOT make this request, please contact our support team immediately at support@wynkie.in.',
      true
    )}
  `;

  const html = renderBaseEmail({
    title,
    preheader,
    contentHtml,
    theme,
    badgeText: 'Account Update',
  });

  return {
    subject: 'Security alert: Your WYNKIE email was updated',
    html,
    text: htmlToPlainText(html),
  };
}

/**
 * 8. Important Account Security Notification
 * Sender: Wynkie Updates <updates@wynkie.in>
 */
function renderSecurityNotificationTemplate({ actionType, metadata = {}, theme = 'light' }) {
  let heading = 'Account Security Alert';
  let message = 'A security-related change was made to your WYNKIE account.';
  let subject = 'Security alert for your WYNKIE account';

  switch (actionType) {
    case 'phone_changed_notification':
      subject = 'Security alert: Your WYNKIE phone number was updated';
      heading = 'Phone Number Updated';
      message = 'The mobile phone number linked to your WYNKIE account has been updated.';
      break;
    case 'identity_linked_notification':
      subject = 'Security alert: New login identity linked to WYNKIE';
      heading = 'Login Identity Linked';
      message = 'A new login provider (such as Google OAuth) was linked to your WYNKIE account.';
      break;
    case 'identity_unlinked_notification':
      subject = 'Security alert: Login identity unlinked from WYNKIE';
      heading = 'Login Identity Unlinked';
      message = 'A login identity provider was unlinked from your WYNKIE account.';
      break;
    case 'mfa_factor_enrolled_notification':
      subject = 'Security alert: Two-factor authentication enrolled';
      heading = 'Two-Factor Authentication Enrolled';
      message = 'A new multi-factor authentication (MFA) factor was added to your account for enhanced security.';
      break;
    case 'mfa_factor_unenrolled_notification':
      subject = 'Security alert: Two-factor authentication removed';
      heading = 'Two-Factor Authentication Removed';
      message = 'A multi-factor authentication (MFA) factor was removed from your WYNKIE account.';
      break;
    default:
      heading = 'Account Security Notice';
      message = `Security action recorded: ${actionType.replace(/_/g, ' ')}.`;
      break;
  }

  const contentHtml = `
    <p style="font-size: 15px; line-height: 1.6; margin-top: 0; margin-bottom: 16px;">
      ${message}
    </p>

    ${renderCalloutBox(
      'Did not authorize this action?',
      'If you did not perform this change, please immediately review your account activity, change your password, and report this to support@wynkie.in.',
      true
    )}
  `;

  const html = renderBaseEmail({
    title: heading,
    preheader: message,
    contentHtml,
    theme,
    badgeText: 'Security Alert',
  });

  return {
    subject,
    html,
    text: htmlToPlainText(html),
  };
}

module.exports = {
  renderWelcomeTemplate,
  renderEmailVerificationOtpTemplate,
  renderEmailVerificationLinkTemplate,
  renderLoginOtpTemplate,
  renderPasswordResetTemplate,
  renderPasswordChangedTemplate,
  renderEmailChangedTemplate,
  renderSecurityNotificationTemplate,
};

