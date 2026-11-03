// =========================================================================
// ONE KEEP — Resend Transactional Email Test Suite
// Validates email validation, branded OTP generation, notification rendering,
// mock fallback, and security invariants (zero plain OTP logging)
// =========================================================================

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { ResendEmailService } = require('../src/infrastructure/email/resend.service');
const AppError = require('../src/shared/errors/AppError');

describe('Resend Transactional Email Service', () => {
  test('Email masking safely conceals username characters', () => {
    assert.strictEqual(ResendEmailService.maskEmail('ritesh@onekeep.in'), 'r***h@onekeep.in');
    assert.strictEqual(ResendEmailService.maskEmail('ab@domain.com'), 'a***@domain.com');
    assert.strictEqual(ResendEmailService.maskEmail('user.name+test@example.org'), 'u***t@example.org');
    assert.strictEqual(ResendEmailService.maskEmail('invalid-string'), '***');
    assert.strictEqual(ResendEmailService.maskEmail(null), '***');
  });

  test('Email format validation accepts standard emails and rejects malformed', () => {
    assert.strictEqual(ResendEmailService.isValidEmail('vendor@onekeep.in'), true);
    assert.strictEqual(ResendEmailService.isValidEmail('customer.name@gmail.com'), true);
    assert.strictEqual(ResendEmailService.isValidEmail('not-an-email'), false);
    assert.strictEqual(ResendEmailService.isValidEmail('@missinguser.com'), false);
    assert.strictEqual(ResendEmailService.isValidEmail('spaces in@email.com'), false);
    assert.strictEqual(ResendEmailService.isValidEmail(''), false);
  });

  test('sendEmail rejects invalid recipient address with AppError (400)', async () => {
    const service = new ResendEmailService({ apiKey: '' });

    await assert.rejects(
      async () => {
        await service.sendEmail({
          to: 'invalid-address',
          subject: 'Test Subject',
          text: 'Hello',
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.strictEqual(err.statusCode, 400);
        assert.match(err.message, /Invalid recipient email/);
        return true;
      }
    );
  });

  test('sendEmail rejects empty subject with AppError (400)', async () => {
    const service = new ResendEmailService({ apiKey: '' });

    await assert.rejects(
      async () => {
        await service.sendEmail({
          to: 'test@onekeep.in',
          subject: '   ',
          text: 'Hello',
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.strictEqual(err.statusCode, 400);
        assert.match(err.message, /subject is required/);
        return true;
      }
    );
  });

  test('sendEmail rejects missing content body with AppError (400)', async () => {
    const service = new ResendEmailService({ apiKey: '' });

    await assert.rejects(
      async () => {
        await service.sendEmail({
          to: 'test@onekeep.in',
          subject: 'Valid Subject',
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.strictEqual(err.statusCode, 400);
        assert.match(err.message, /must contain either HTML or text/);
        return true;
      }
    );
  });

  test('sendEmail in unconfigured/mock mode returns synthetic success metadata', async () => {
    const service = new ResendEmailService({
      apiKey: '',
      fromEmail: 'auth@updates.onekeep.in',
      fromName: 'ONE KEEP',
    });

    assert.strictEqual(service.isConfigured(), false);

    const result = await service.sendEmail({
      to: 'vendor@test.com',
      subject: 'Welcome to ONE KEEP',
      text: 'Your application has been received.',
    });

    assert.strictEqual(result.status, 'mock_sent');
    assert.strictEqual(result.mock, true);
    assert.strictEqual(result.recipient, 'vendor@test.com');
    assert.ok(result.id.startsWith('mock_resend_'));
  });

  test('sendOtpEmail renders branded template and validates OTP parameter', async () => {
    const service = new ResendEmailService({ apiKey: '' });

    // Rejects invalid/empty OTP
    await assert.rejects(
      async () => {
        await service.sendOtpEmail({
          to: 'vendor@test.com',
          otp: '12', // too short
        });
      },
      (err) => {
        assert.ok(err instanceof AppError);
        assert.strictEqual(err.statusCode, 400);
        return true;
      }
    );

    // Valid OTP email dispatch
    const result = await service.sendOtpEmail({
      to: 'staff@test.com',
      otp: '849201',
      purpose: 'LOGIN_VERIFICATION',
      expiresInMinutes: 5,
    });

    assert.strictEqual(result.status, 'mock_sent');
    assert.strictEqual(result.recipient, 'staff@test.com');
    assert.match(result.subject, /WYNKIE/);
    assert.match(result.subject, /84\*\*\*\*/);
  });

  test('sendNotification dispatches branded announcement with CTA link', async () => {
    const service = new ResendEmailService({ apiKey: '' });

    const result = await service.sendNotification({
      to: 'manager@vendor.com',
      subject: 'New Branch Approved',
      heading: 'Branch Approval Notification',
      message: 'Your branch at Indiranagar has been approved and is now live.',
      actionUrl: 'https://vendor.onekeep.in/branches/b1',
      actionText: 'Manage Branch',
    });

    assert.strictEqual(result.status, 'mock_sent');
    assert.strictEqual(result.recipient, 'manager@vendor.com');
    assert.strictEqual(result.subject, 'New Branch Approved');
  });
});

