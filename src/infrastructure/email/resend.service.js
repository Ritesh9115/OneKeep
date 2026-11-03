// =========================================================================
// WYNKIE — Resend Service Adapter (Re-exports Centralized EmailService)
// Preserves backward compatibility while directing all email through the
// WYNKIE multi-sender EmailService engine.
// =========================================================================

const { EmailService, emailService } = require('./email.service');

module.exports = {
  ResendEmailService: EmailService,
  resendService: emailService,
  EmailService,
  emailService,
};
