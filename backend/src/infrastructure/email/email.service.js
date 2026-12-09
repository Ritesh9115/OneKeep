// =========================================================================
// WYNKIE — Centralized Multi-Sender Email Service
// Powered by a single shared Resend client with four purpose-specific senders:
//
// 1. Authentication / OTP / Verification: Wynkie <no-reply@wynkie.in>
// 2. Welcome (Verified Signup):          Wynkie <welcome@wynkie.in>
// 3. Account, Security & Marketplace:    Wynkie Updates <updates@wynkie.in>
// 4. Customer Support:                   Wynkie Support <support@wynkie.in> (Reply-To: support@wynkie.in)
// =========================================================================

const { Resend } = require('resend');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class EmailService {
  /**
   * @param {Object} [config]
   * @param {string} [config.apiKey]
   * @param {string} [config.otpFrom]
   * @param {string} [config.welcomeFrom]
   * @param {string} [config.updatesFrom]
   * @param {string} [config.supportFrom]
   * @param {string} [config.supportReplyTo]
   */
  constructor(config = {}) {
    this.apiKey = config.apiKey !== undefined ? config.apiKey : (process.env.RESEND_API_KEY || '');

    // Sender identities
    this.otpFrom = config.otpFrom || process.env.RESEND_OTP_FROM_EMAIL || 'Wynkie <no-reply@wynkie.in>';
    this.welcomeFrom = config.welcomeFrom || process.env.RESEND_WELCOME_FROM_EMAIL || 'Wynkie <welcome@wynkie.in>';
    this.updatesFrom = config.updatesFrom || config.fromEmail || process.env.RESEND_UPDATES_FROM_EMAIL || process.env.RESEND_FROM_EMAIL || 'Wynkie Updates <updates@wynkie.in>';
    this.supportFrom = config.supportFrom || process.env.RESEND_SUPPORT_FROM_EMAIL || 'Wynkie Support <support@wynkie.in>';
    this.supportReplyTo = config.supportReplyTo || config.replyTo || process.env.RESEND_SUPPORT_REPLY_TO || process.env.RESEND_REPLY_TO || 'support@wynkie.in';

    // Shared Resend client singleton
    this.client = this.apiKey ? new Resend(this.apiKey) : null;
  }

  /**
   * Returns whether Resend has valid live credentials
   */
  isConfigured() {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0 && this.client);
  }

  /**
   * Safely masks an email for non-sensitive logging (e.g. ritesh@wynkie.in -> r***h@wynkie.in)
   */
  static maskEmail(email) {
    if (!email || typeof email !== 'string') return '***';
    const parts = email.split('@');
    if (parts.length !== 2) return '***';
    const [user, domain] = parts;
    const maskedUser = user.length <= 2 
      ? `${user[0] || '*'}***` 
      : `${user[0]}***${user[user.length - 1]}`;
    return `${maskedUser}@${domain}`;
  }

  /**
   * Validates standard email address syntax
   */
  static isValidEmail(email) {
    if (!email || typeof email !== 'string') return false;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email.trim());
  }

  /**
   * Extracts clean email address from a From string (e.g. "Wynkie <no-reply@wynkie.in>" -> "no-reply@wynkie.in")
   */
  static extractEmailAddress(senderString) {
    if (!senderString || typeof senderString !== 'string') return '';
    const match = senderString.match(/<([^>]+)>/);
    if (match && match[1]) {
      return match[1].trim().toLowerCase();
    }
    return senderString.trim().toLowerCase();
  }

  /**
   * Validates sender against the configured allowlist of authorized WYNKIE senders
   * Strictly prevents callers/clients from injecting arbitrary From headers
   */
  isAuthorizedSender(from) {
    if (!from || typeof from !== 'string') return false;
    const targetEmail = EmailService.extractEmailAddress(from);
    const authorized = [
      EmailService.extractEmailAddress(this.otpFrom),
      EmailService.extractEmailAddress(this.welcomeFrom),
      EmailService.extractEmailAddress(this.updatesFrom),
      EmailService.extractEmailAddress(this.supportFrom),
    ].filter(Boolean);

    return authorized.includes(targetEmail);
  }

  /**
   * Core low-level delivery handler.
   * Sender selection is strictly controlled server-side.
   * 
   * SECURITY INVARIANT: In production (NODE_ENV=production), if unconfigured,
   * it throws an error immediately instead of simulating fake mock success.
   */
  async _send({
    from,
    to,
    subject,
    html,
    text,
    replyTo = null,
    tags = [],
    headers = {},
  }) {
    if (!from || !this.isAuthorizedSender(from)) {
      throw new AppError(
        `Unauthorized sender identity: "${from}". Sender must match an authorized WYNKIE sender address.`,
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    const recipients = Array.isArray(to) ? to : [to];
    for (const r of recipients) {
      if (!EmailService.isValidEmail(r)) {
        throw new AppError(`Invalid recipient email address: "${r}"`, 400, ErrorCodes.VALIDATION_ERROR);
      }
    }

    if (!subject || typeof subject !== 'string' || subject.trim().length === 0) {
      throw new AppError('Email subject is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!html && !text) {
      throw new AppError('Email must contain either HTML or text content', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Production guardrail: never fake success when live key is missing
    if (!this.isConfigured()) {
      if (process.env.NODE_ENV === 'production') {
        throw new AppError(
          'Email delivery service is unconfigured or unavailable in production',
          503,
          ErrorCodes.SERVICE_UNAVAILABLE
        );
      }

      // Safe synthetic mock for local development and unit tests
      const mockId = `mock_resend_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      return {
        id: mockId,
        status: 'mock_sent',
        from,
        recipient: recipients.join(', '),
        subject,
        mock: true,
      };
    }

    try {
      const payload = {
        from,
        to: recipients,
        subject,
        html,
        text,
        tags,
        headers,
      };

      if (replyTo) {
        payload.reply_to = replyTo;
      }

      const { data, error } = await this.client.emails.send(payload);

      if (error) {
        throw new AppError(
          `Resend delivery failed: ${error.message || 'Unknown provider error'}`,
          502,
          ErrorCodes.BAD_GATEWAY
        );
      }

      return {
        id: data.id,
        status: 'sent',
        from,
        recipient: recipients.join(', '),
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        `Failed to send email via Resend: ${err.message}`,
        502,
        ErrorCodes.BAD_GATEWAY
      );
    }
  }

  // =========================================================================
  // 1. AUTHENTICATION & VERIFICATION EMAILS (Wynkie <no-reply@wynkie.in>)
  // =========================================================================

  /**
   * Dispatches authentication emails (signup OTP, invite, magic link, password recovery, email change, reauthentication)
   * Sender: Wynkie <no-reply@wynkie.in>
   * 
   * SECURITY INVARIANT: Plaintext token is NEVER logged.
   */
  async sendAuthenticationEmail({
    to,
    actionType,
    token = null,
    tokenHash = null,
    redirectTo = null,
    siteUrl = null,
  }) {
    const masked = EmailService.maskEmail(to);
    let subject = '';
    let title = '';
    let description = '';
    let buttonUrl = null;
    let buttonText = 'Continue';

    // Build action-specific messaging
    switch (actionType) {
      case 'signup':
        subject = token ? `Verify your email for WYNKIE: ${token.slice(0, 2)}****` : 'Verify your email for WYNKIE';
        title = 'Confirm your registration';
        description = 'Welcome to WYNKIE! Enter the verification code below to verify your email address and activate your account.';
        break;

      case 'invite':
        subject = 'You have been invited to WYNKIE';
        title = 'You have been invited';
        description = 'You have been invited to join WYNKIE. Use the code or link below to accept the invitation and set up your access.';
        buttonText = 'Accept Invitation';
        break;

      case 'magiclink':
        subject = 'Your WYNKIE magic link';
        title = 'Sign in to WYNKIE';
        description = 'Click the link or enter the verification code below to securely sign in to your WYNKIE account without a password.';
        buttonText = 'Sign In';
        break;

      case 'recovery':
        subject = token ? `Reset your WYNKIE password: ${token.slice(0, 2)}****` : 'Reset your WYNKIE password';
        title = 'Reset your password';
        description = 'We received a request to reset your password for WYNKIE. Enter the code below or use the secure recovery link.';
        buttonText = 'Reset Password';
        break;

      case 'email_change':
        subject = token ? `Confirm email change for your WYNKIE account: ${token.slice(0, 2)}****` : 'Confirm email change for your WYNKIE account';
        title = 'Confirm your email change';
        description = 'A request was made to update your email address on WYNKIE. Use the verification code below to confirm this change.';
        break;

      case 'reauthentication':
        subject = token ? `Confirm your identity on WYNKIE: ${token.slice(0, 2)}****` : 'Confirm your identity on WYNKIE';
        title = 'Security Verification';
        description = 'Confirm your identity to proceed with this sensitive account action on WYNKIE.';
        break;

      default:
        throw new AppError(`Unsupported authentication email action type: ${actionType}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (redirectTo) {
      buttonUrl = redirectTo;
    } else if (siteUrl) {
      buttonUrl = siteUrl;
    }
    if (buttonUrl && actionType === 'signup' && tokenHash && !String(buttonUrl).includes('token_hash=')) {
      try {
        const parsed = new URL(buttonUrl);
        parsed.searchParams.set('token_hash', tokenHash);
        parsed.searchParams.set('type', 'signup');
        buttonUrl = parsed.toString();
      } catch {
        // Keep original buttonUrl if relative or non-standard
      }
    }

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .container { max-width: 480px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: #0f172a; padding: 28px 24px; text-align: center; }
    .logo { color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 3px; margin: 0; }
    .content { padding: 32px 24px; text-align: center; }
    .title { font-size: 18px; font-weight: 600; color: #0f172a; margin-top: 0; margin-bottom: 8px; }
    .description { font-size: 14px; color: #64748b; margin-bottom: 24px; line-height: 1.5; }
    .otp-box { background: #f1f5f9; border: 2px dashed #cbd5e1; border-radius: 8px; padding: 16px 24px; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0f172a; display: inline-block; margin-bottom: 24px; }
    .button { display: inline-block; background-color: #0f172a; color: #ffffff; padding: 12px 28px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px; margin-bottom: 20px; }
    .expiry { font-size: 13px; color: #dc2626; font-weight: 500; margin-bottom: 20px; }
    .warning { font-size: 12px; color: #94a3b8; line-height: 1.5; border-top: 1px solid #f1f5f9; padding-top: 20px; text-align: left; }
    .footer { background: #f8fafc; padding: 16px 24px; text-align: center; font-size: 12px; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo">WYNKIE</div>
    </div>
    <div class="content">
      <h2 class="title">${title}</h2>
      <p class="description">${description}</p>
      ${token ? `<div class="otp-box">${token}</div>` : ''}
      ${buttonUrl ? `<div><a href="${buttonUrl}" class="button">${buttonText}</a></div>` : ''}
      <p class="expiry">This verification code expires in 5 minutes.</p>
      <div class="warning">
        If you did not initiate this request, someone may have entered your email by mistake. Never share this code with anyone. WYNKIE staff will never ask for your code or password.
      </div>
    </div>
    <div class="footer">
      &copy; ${new Date().getFullYear()} WYNKIE. All rights reserved.
    </div>
  </div>
</body>
</html>
    `.trim();

    const text = `WYNKIE Verification\n\n${title}\n\n${description}\n\n${token ? `Your code is: ${token}\n\n` : ''}${buttonUrl ? `Link: ${buttonUrl}\n\n` : ''}Expires in 5 minutes.\nNever share this code with anyone.\n\n© ${new Date().getFullYear()} WYNKIE`;

    return this._send({
      from: this.otpFrom,
      to,
      subject,
      html,
      text,
      tags: [{ name: 'category', value: `auth_${actionType}` }],
    });
  }

  // =========================================================================
  // 2. WELCOME EMAIL (Wynkie <welcome@wynkie.in>)
  // =========================================================================

  /**
   * Dispatches the official WYNKIE welcome email after verified registration
   * Sender: Wynkie <welcome@wynkie.in>
   * 
   * CRITICAL INVARIANT: Sent ONLY after verified registration is server-confirmed.
   */
  async sendWelcomeEmail({ to, displayName = null }) {
    const greetingName = displayName ? ` ${displayName}` : '';
    const subject = 'Welcome to WYNKIE!';

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .container { max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: #0f172a; padding: 28px 24px; text-align: center; }
    .logo { color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 3px; margin: 0; }
    .content { padding: 32px 24px; }
    .title { font-size: 20px; font-weight: 700; color: #0f172a; margin-top: 0; margin-bottom: 16px; }
    .message { font-size: 15px; color: #475569; line-height: 1.6; margin-bottom: 24px; }
    .feature-list { list-style: none; padding: 0; margin: 0 0 24px 0; }
    .feature-item { padding: 10px 0; border-bottom: 1px solid #f1f5f9; font-size: 14px; color: #334155; }
    .feature-item:last-child { border-bottom: none; }
    .button { display: inline-block; background-color: #0f172a; color: #ffffff; padding: 12px 28px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px; }
    .footer { background: #f8fafc; padding: 16px 24px; text-align: center; font-size: 12px; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo">WYNKIE</div>
    </div>
    <div class="content">
      <h1 class="title">Welcome to WYNKIE${greetingName}!</h1>
      <p class="message">Your account has been successfully verified. You are now ready to explore local commerce, discovered brands, verified merchants, and unified services on WYNKIE.</p>
      <ul class="feature-list">
        <li class="feature-item">&#10003; <strong>Discover Local Branches:</strong> Fast, hyperlocal catalogue with real-time inventory.</li>
        <li class="feature-item">&#10003; <strong>Multi-Tenant Marketplace:</strong> Guaranteed order tracking and transparent merchant operations.</li>
        <li class="feature-item">&#10003; <strong>Secure Experience:</strong> PostGIS spatial discovery with strict tenant privacy.</li>
      </ul>
      <div style="text-align: center; margin: 28px 0;">
        <a href="https://wynkie.in" class="button">Explore WYNKIE</a>
      </div>
    </div>
    <div class="footer">
      &copy; ${new Date().getFullYear()} WYNKIE. All rights reserved.<br>
      Have questions? Write to us at <a href="mailto:support@wynkie.in" style="color: #64748b;">support@wynkie.in</a>.
    </div>
  </div>
</body>
</html>
    `.trim();

    const text = `Welcome to WYNKIE${greetingName}!\n\nYour account has been successfully verified. You are now ready to explore local commerce and discovered brands on WYNKIE.\n\nVisit: https://wynkie.in\n\nHave questions? Write to us at support@wynkie.in\n\n© ${new Date().getFullYear()} WYNKIE`;

    return this._send({
      from: this.welcomeFrom,
      to,
      subject,
      html,
      text,
      tags: [{ name: 'category', value: 'welcome' }],
    });
  }

  // =========================================================================
  // 3. ACCOUNT SECURITY NOTIFICATIONS (Wynkie Updates <updates@wynkie.in>)
  // =========================================================================

  /**
   * Dispatches Supabase account security notifications
   * Sender: Wynkie Updates <updates@wynkie.in>
   */
  async sendAccountSecurityNotification({ to, actionType, metadata = {} }) {
    let subject = 'Security alert for your WYNKIE account';
    let heading = 'Account Security Alert';
    let message = 'A security-related change was made to your WYNKIE account.';

    switch (actionType) {
      case 'password_changed_notification':
        subject = 'Security alert: Your WYNKIE password was changed';
        heading = 'Password Changed';
        message = 'The password for your WYNKIE account was recently changed. If you performed this action, no further steps are needed.';
        break;

      case 'email_changed_notification':
        subject = 'Security alert: Your WYNKIE email was updated';
        heading = 'Email Address Changed';
        message = 'The email address associated with your WYNKIE account has been updated.';
        break;

      case 'phone_changed_notification':
        subject = 'Security alert: Your WYNKIE phone number was updated';
        heading = 'Phone Number Changed';
        message = 'The phone number linked to your WYNKIE account has been updated.';
        break;

      case 'identity_linked_notification':
        subject = 'Security alert: New login identity linked to WYNKIE';
        heading = 'Login Identity Linked';
        message = 'A new identity provider was linked to your WYNKIE account.';
        break;

      case 'identity_unlinked_notification':
        subject = 'Security alert: Login identity unlinked from WYNKIE';
        heading = 'Login Identity Unlinked';
        message = 'An identity provider was unlinked from your WYNKIE account.';
        break;

      case 'mfa_factor_enrolled_notification':
        subject = 'Security alert: Two-factor authentication enrolled';
        heading = 'MFA Factor Enrolled';
        message = 'A new multi-factor authentication (MFA) factor was added to your WYNKIE account.';
        break;

      case 'mfa_factor_unenrolled_notification':
        subject = 'Security alert: Two-factor authentication removed';
        heading = 'MFA Factor Removed';
        message = 'A multi-factor authentication (MFA) factor was removed from your WYNKIE account.';
        break;

      default:
        throw new AppError(`Unsupported security notification action type: ${actionType}`, 400, ErrorCodes.VALIDATION_ERROR);
    }

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .container { max-width: 500px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: #0f172a; padding: 24px; text-align: center; }
    .logo { color: #ffffff; font-size: 20px; font-weight: 800; letter-spacing: 2px; margin: 0; }
    .content { padding: 32px 24px; }
    .title { font-size: 18px; font-weight: 700; color: #0f172a; margin-top: 0; margin-bottom: 12px; }
    .message { font-size: 14px; color: #475569; line-height: 1.6; margin-bottom: 20px; }
    .security-notice { background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; padding: 14px; font-size: 13px; color: #991b1b; line-height: 1.5; margin-bottom: 24px; }
    .footer { background: #f8fafc; padding: 16px 24px; text-align: center; font-size: 12px; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo">WYNKIE</div>
    </div>
    <div class="content">
      <h2 class="title">${heading}</h2>
      <p class="message">${message}</p>
      <div class="security-notice">
        <strong>Did not make this change?</strong><br>
        If you did not authorize this change, please immediately reset your password and contact our support team at <a href="mailto:support@wynkie.in" style="color: #991b1b; font-weight: 600;">support@wynkie.in</a>.
      </div>
    </div>
    <div class="footer">
      &copy; ${new Date().getFullYear()} WYNKIE Security Team. All rights reserved.
    </div>
  </div>
</body>
</html>
    `.trim();

    const text = `WYNKIE Security Alert: ${heading}\n\n${message}\n\nIf you did not authorize this change, contact support@wynkie.in immediately.\n\n© ${new Date().getFullYear()} WYNKIE`;

    return this._send({
      from: this.updatesFrom,
      to,
      subject,
      html,
      text,
      tags: [{ name: 'category', value: `security_${actionType}` }],
    });
  }

  // =========================================================================
  // 4. CUSTOMER SUPPORT EMAIL (Wynkie Support <support@wynkie.in>)
  // =========================================================================

  /**
   * Dispatches customer support communication
   * Sender: Wynkie Support <support@wynkie.in>
   * Reply-To: support@wynkie.in
   */
  async sendSupportEmail({
    to,
    subject,
    html,
    text,
    replyTo = this.supportReplyTo,
  }) {
    const formattedSubject = subject.startsWith('WYNKIE Support:') ? subject : `WYNKIE Support: ${subject}`;

    return this._send({
      from: this.supportFrom,
      to,
      subject: formattedSubject,
      html,
      text,
      replyTo: replyTo || this.supportReplyTo,
      tags: [{ name: 'category', value: 'customer_support' }],
    });
  }

  // =========================================================================
  // 5. GENERAL TRANSACTIONAL UPDATES (Wynkie Updates <updates@wynkie.in>)
  // =========================================================================

  /**
   * Dispatches operational/transactional notifications (e.g. branch approval, system notices)
   * Sender: Wynkie Updates <updates@wynkie.in>
   */
  async sendTransactionalUpdate({
    to,
    subject,
    heading,
    message,
    actionUrl = null,
    actionText = 'View Details',
    tags = null,
  }) {
    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b; }
    .container { max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: #0f172a; padding: 24px; text-align: center; }
    .logo { color: #ffffff; font-size: 20px; font-weight: 800; letter-spacing: 2px; margin: 0; }
    .content { padding: 32px 24px; }
    .title { font-size: 18px; font-weight: 600; color: #0f172a; margin-top: 0; margin-bottom: 16px; }
    .message { font-size: 14px; color: #475569; line-height: 1.6; margin-bottom: 24px; }
    .button { display: inline-block; background-color: #0f172a; color: #ffffff; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 500; font-size: 14px; }
    .footer { background: #f8fafc; padding: 16px 24px; text-align: center; font-size: 12px; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo">WYNKIE</div>
    </div>
    <div class="content">
      <h2 class="title">${heading || subject}</h2>
      <div class="message">${message}</div>
      ${actionUrl ? `<div style="text-align: center; margin: 24px 0;"><a href="${actionUrl}" class="button">${actionText}</a></div>` : ''}
    </div>
    <div class="footer">
      &copy; ${new Date().getFullYear()} WYNKIE Marketplace. All rights reserved.
    </div>
  </div>
</body>
</html>
    `.trim();

    return this._send({
      from: this.updatesFrom,
      to,
      subject,
      html,
      text: `${heading || subject}\n\n${message.replace(/<[^>]+>/g, '')}${actionUrl ? `\n\nLink: ${actionUrl}` : ''}\n\n© WYNKIE`,
      tags: tags || [{ name: 'category', value: 'transactional_update' }],
    });
  }

  // =========================================================================
  // 6. MARKETPLACE NOTIFICATIONS (Wynkie Updates <updates@wynkie.in>)
  // =========================================================================

  /**
   * Order confirmation or status update
   */
  async sendOrderNotification({
    to,
    orderNumber,
    status,
    totalAmount = null,
    currency = 'INR',
    items = [],
    trackingUrl = null,
  }) {
    const formattedAmount = totalAmount !== null ? ` • ₹${Number(totalAmount).toFixed(2)}` : '';
    const subject = `WYNKIE Order ${orderNumber}: ${status}`;
    const heading = `Order Status: ${status}`;
    const message = `Your order <strong>#${orderNumber}</strong> has been updated to <strong>${status}</strong>${formattedAmount}.`;

    return this.sendTransactionalUpdate({
      to,
      subject,
      heading,
      message,
      actionUrl: trackingUrl,
      actionText: 'Track Order',
      tags: [{ name: 'category', value: 'marketplace_order' }],
    });
  }

  /**
   * Payment receipt or status notification
   */
  async sendPaymentNotification({
    to,
    orderNumber,
    paymentIntentId,
    status,
    amount,
    currency = 'INR',
    receiptUrl = null,
  }) {
    const isSuccess = status === 'SUCCESS' || status === 'CAPTURED' || status === 'COMPLETED';
    const subject = isSuccess
      ? `WYNKIE Payment Successful: ₹${Number(amount).toFixed(2)}`
      : `WYNKIE Payment Update: ${status}`;
    const heading = isSuccess ? 'Payment Successful' : `Payment Status: ${status}`;
    const message = `Payment of <strong>₹${Number(amount).toFixed(2)} ${currency}</strong> for Order <strong>#${orderNumber}</strong> has been confirmed.<br><small style="color: #64748b;">Transaction Reference: ${paymentIntentId || 'N/A'}</small>`;

    return this.sendTransactionalUpdate({
      to,
      subject,
      heading,
      message,
      actionUrl: receiptUrl,
      actionText: 'View Receipt',
      tags: [{ name: 'category', value: 'marketplace_payment' }],
    });
  }

  /**
   * Hyperlocal delivery lifecycle update
   */
  async sendDeliveryNotification({
    to,
    orderNumber,
    deliveryStatus,
    estimatedDelivery = null,
    trackingUrl = null,
  }) {
    const subject = `WYNKIE Delivery Update: Order #${orderNumber}`;
    const heading = `Delivery: ${deliveryStatus}`;
    const estText = estimatedDelivery ? `<br><strong>Estimated Delivery:</strong> ${estimatedDelivery}` : '';
    const message = `Your delivery for order <strong>#${orderNumber}</strong> is currently: <strong>${deliveryStatus}</strong>.${estText}`;

    return this.sendTransactionalUpdate({
      to,
      subject,
      heading,
      message,
      actionUrl: trackingUrl,
      actionText: 'Track Live Delivery',
      tags: [{ name: 'category', value: 'marketplace_delivery' }],
    });
  }

  /**
   * Customer doorstep handover Delivery OTP notification
   */
  async sendDeliveryOtpEmail({
    to,
    orderNumber,
    otp,
    taskNumber,
    branchName = null,
  }) {
    const subject = `Your WYNKIE Delivery OTP for Order #${orderNumber}`;
    const heading = 'Delivery Handover OTP';
    const branchText = branchName ? ` from <strong>${branchName}</strong>` : '';
    const message = `Your package${branchText} is out for delivery.<br><br>Please share this 6-digit Delivery Handover OTP with the delivery agent only after receiving your package at your doorstep:<br><br><span style="font-size:24px; font-weight:bold; letter-spacing:4px; color:#1e293b;">${otp}</span><br><br><em>Do not share this OTP over the phone or prior to physical inspection of your delivery.</em>`;

    return this.sendTransactionalUpdate({
      to,
      subject,
      heading,
      message,
      tags: [{ name: 'category', value: 'marketplace_delivery_otp' }],
    });
  }

  /**
   * Service booking confirmation / update
   */
  async sendBookingNotification({
    to,
    bookingReference,
    serviceName,
    status,
    scheduledTime = null,
    branchName = null,
    detailsUrl = null,
  }) {
    const subject = `WYNKIE Booking ${bookingReference}: ${status}`;
    const heading = `Booking ${status}`;
    const locText = branchName ? `<br><strong>Provider:</strong> ${branchName}` : '';
    const timeText = scheduledTime ? `<br><strong>Scheduled Time:</strong> ${scheduledTime}` : '';
    const message = `Your booking for <strong>${serviceName}</strong> (Ref: <strong>#${bookingReference}</strong>) is <strong>${status}</strong>.${locText}${timeText}`;

    return this.sendTransactionalUpdate({
      to,
      subject,
      heading,
      message,
      actionUrl: detailsUrl,
      actionText: 'View Booking',
      tags: [{ name: 'category', value: 'marketplace_booking' }],
    });
  }

  /**
   * Equipment / item rental lifecycle update
   */
  async sendRentalNotification({
    to,
    rentalReference,
    assetTitle,
    status,
    returnDate = null,
    detailsUrl = null,
  }) {
    const subject = `WYNKIE Rental ${rentalReference}: ${status}`;
    const heading = `Rental ${status}`;
    const returnText = returnDate ? `<br><strong>Scheduled Return:</strong> ${returnDate}` : '';
    const message = `Your rental of <strong>${assetTitle}</strong> (Ref: <strong>#${rentalReference}</strong>) is currently <strong>${status}</strong>.${returnText}`;

    return this.sendTransactionalUpdate({
      to,
      subject,
      heading,
      message,
      actionUrl: detailsUrl,
      actionText: 'View Rental Agreement',
      tags: [{ name: 'category', value: 'marketplace_rental' }],
    });
  }

  /**
   * Refund status update
   */
  async sendRefundNotification({
    to,
    refundNumber,
    orderNumber,
    amount,
    currency = 'INR',
    status = 'PROCESSED',
  }) {
    const subject = `WYNKIE Refund ${status}: ₹${Number(amount).toFixed(2)} for Order #${orderNumber}`;
    const heading = `Refund ${status}`;
    const message = `A refund of <strong>₹${Number(amount).toFixed(2)} ${currency}</strong> for Order <strong>#${orderNumber}</strong> has been <strong>${status}</strong> (Refund Ref: <strong>#${refundNumber}</strong>). Depending on your bank, it may take 3-5 business days to reflect in your account.`;

    return this.sendTransactionalUpdate({
      to,
      subject,
      heading,
      message,
      tags: [{ name: 'category', value: 'marketplace_refund' }],
    });
  }

  /**
   * Vendor merchant onboarding & application status
   */
  async sendVendorApplicationNotification({
    to,
    vendorName,
    status,
    reason = null,
    dashboardUrl = null,
  }) {
    const isApproved = status === 'APPROVED' || status === 'VERIFIED';
    const subject = `WYNKIE Merchant Partner Application: ${status}`;
    const heading = `Merchant Application ${status}`;
    const reasonText = reason ? `<br><div style="margin-top: 8px; padding: 10px; background: #f8fafc; border-left: 3px solid #64748b; font-size: 13px;">${reason}</div>` : '';
    const message = `Your merchant partner application for <strong>${vendorName}</strong> has been updated to: <strong>${status}</strong>.${reasonText}`;

    return this.sendTransactionalUpdate({
      to,
      subject,
      heading,
      message,
      actionUrl: dashboardUrl,
      actionText: isApproved ? 'Open Merchant Dashboard' : 'Review Application',
      tags: [{ name: 'category', value: 'marketplace_vendor_onboarding' }],
    });
  }

  // =========================================================================
  // BACKWARDS COMPATIBILITY METHODS
  // =========================================================================

  async sendEmail(params) {
    return this._send({
      from: params.from || this.updatesFrom,
      to: params.to,
      subject: params.subject,
      html: params.html,
      text: params.text,
      replyTo: params.replyTo,
      tags: params.tags,
      headers: params.headers,
    });
  }

  async sendOtpEmail({ to, otp, purpose = 'VERIFICATION', expiresInMinutes = 5 }) {
    if (!otp || typeof otp !== 'string' || otp.trim().length < 4) {
      throw new AppError('A valid OTP code is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    let actionType = 'signup';
    const p = (purpose || '').toLowerCase();
    if (p.includes('recover') || p.includes('reset') || p.includes('password')) actionType = 'recovery';
    else if (p.includes('reauth')) actionType = 'reauthentication';
    else if (p.includes('email_change') || p.includes('change')) actionType = 'email_change';
    else if (p.includes('invite')) actionType = 'invite';
    else if (p.includes('magic')) actionType = 'magiclink';

    return this.sendAuthenticationEmail({
      to,
      actionType,
      token: otp,
    });
  }

  async sendNotification(params) {
    return this.sendTransactionalUpdate(params);
  }
}

const defaultEmailService = new EmailService();

module.exports = {
  EmailService,
  emailService: defaultEmailService,
  ResendEmailService: EmailService, // Compatibility alias
  resendService: defaultEmailService, // Compatibility alias
};
