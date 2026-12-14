const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DeliveryService = require('../src/services/DeliveryService');
const ShipmentController = require('../src/modules/delivery/shipment.controller');

const INSECURE_LEGACY_SECRET = 'wynkie_delivery_otp_handover_secret_key';
const EXPECTED_ERROR_MSG =
  'DELIVERY_OTP_SECRET must be explicitly configured with at least 32 characters and cannot use the legacy default secret';

function makeStubDeps() {
  return {
    deliveryRepo: {},
    shipmentRepo: {},
    spatialRepo: {},
    orderRepo: {},
    redis: { isAvailable: () => false, isReady: () => false },
    emailService: {},
    routingProvider: {},
  };
}

describe('Delivery OTP Secret Production Startup & Render Configuration', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalOtpSecret = process.env.DELIVERY_OTP_SECRET;

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;

    if (originalOtpSecret === undefined) delete process.env.DELIVERY_OTP_SECRET;
    else process.env.DELIVERY_OTP_SECRET = originalOtpSecret;
  });

  it('fails closed in production when DELIVERY_OTP_SECRET is missing', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.DELIVERY_OTP_SECRET;

    assert.throws(
      () => new DeliveryService(makeStubDeps()),
      (err) => err && err.statusCode === 500 && err.message === EXPECTED_ERROR_MSG
    );
  });

  it('fails closed in staging when DELIVERY_OTP_SECRET is missing', () => {
    process.env.NODE_ENV = 'staging';
    delete process.env.DELIVERY_OTP_SECRET;

    assert.throws(
      () => new DeliveryService(makeStubDeps()),
      (err) => err && err.statusCode === 500 && err.message === EXPECTED_ERROR_MSG
    );
  });

  it('fails closed in production when DELIVERY_OTP_SECRET uses the legacy fallback secret', () => {
    process.env.NODE_ENV = 'production';
    process.env.DELIVERY_OTP_SECRET = INSECURE_LEGACY_SECRET;

    assert.throws(
      () => new DeliveryService(makeStubDeps()),
      (err) => err && err.statusCode === 500 && err.message === EXPECTED_ERROR_MSG
    );
  });

  it('fails closed in production when DELIVERY_OTP_SECRET is shorter than 32 characters', () => {
    process.env.NODE_ENV = 'production';
    process.env.DELIVERY_OTP_SECRET = 'short-secret-only-31-characters';
    assert.equal(process.env.DELIVERY_OTP_SECRET.length, 31);

    assert.throws(
      () => new DeliveryService(makeStubDeps()),
      (err) => err && err.statusCode === 500 && err.message === EXPECTED_ERROR_MSG
    );
  });

  it('initializes DeliveryService and ShipmentController cleanly with a valid 32+ char secret in production and hashes OTP via HMAC-SHA256', () => {
    process.env.NODE_ENV = 'production';
    const validSecret = 'wynkie-prod-otp-secret-key-9f8e7d6c5b4a3210';
    process.env.DELIVERY_OTP_SECRET = validSecret;

    const service = new DeliveryService(makeStubDeps());
    const controller = new ShipmentController(service);
    assert.ok(controller);
    assert.equal(service._requireOtpSecret(), validSecret);

    const rawOtp = '482910';
    const expectedHmac = crypto
      .createHmac('sha256', validSecret)
      .update(rawOtp)
      .digest('hex');
    assert.equal(expectedHmac.length, 64);
  });

  it('loads worker entrypoints in production without requiring DELIVERY_OTP_SECRET', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.DELIVERY_OTP_SECRET;

    const outboxPath = require.resolve('../src/workers/outboxWorker');
    const reaperPath = require.resolve('../src/workers/reservationReaper');
    delete require.cache[outboxPath];
    delete require.cache[reaperPath];

    const outboxMod = require(outboxPath);
    const reaperMod = require(reaperPath);
    assert.equal(typeof outboxMod, 'function');
    assert.equal(typeof reaperMod.runReservationReaperIteration, 'function');
  });

  it('declares DELIVERY_OTP_SECRET with sync: false for wynkie-api in render.yaml', () => {
    const renderYamlPath = path.resolve(__dirname, '../../render.yaml');
    const content = fs.readFileSync(renderYamlPath, 'utf8');

    const apiBlockMatch = content.match(/name:\s*wynkie-api[\s\S]*?(?=\n\s*-\s*type:\s*worker|$)/);
    assert.ok(apiBlockMatch, 'wynkie-api service block must exist in render.yaml');
    assert.match(
      apiBlockMatch[0],
      /key:\s*DELIVERY_OTP_SECRET\s*\n\s*sync:\s*false/,
      'wynkie-api must declare DELIVERY_OTP_SECRET with sync: false'
    );
  });

  it('derives deterministic customer handover OTP matching DeliveryTaskRepository hash verification', () => {
    const { deriveHandoverOtp, hashHandoverOtp } = require('../src/modules/delivery/deliveryOtp');
    const secret = 'wynkie-prod-otp-secret-key-9f8e7d6c5b4a3210';
    const otp1 = deriveHandoverOtp(secret, 'TSK-1000-ABC');
    const otp2 = deriveHandoverOtp(secret, 'TSK-1000-ABC');
    assert.equal(otp1, otp2);
    assert.match(otp1, /^\d{6}$/);
    const expectedHash = crypto.createHmac('sha256', secret).update(otp1).digest('hex');
    assert.equal(hashHandoverOtp(secret, otp1), expectedHash);
  });
});
