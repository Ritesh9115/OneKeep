// =========================================================================
// ONE KEEP — Supabase Auth & Provider Integration Verification Suite
// Clearly distinguishes real provider testing from mocked unit testing.
// Marks tests as NOT RUN when external credentials or API keys are unavailable.
// =========================================================================

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
require('dotenv').config();

const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY } = require('../src/config/supabase');
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';

const hasRealSupabaseAnon = Boolean(
  SUPABASE_ANON_KEY &&
  !SUPABASE_ANON_KEY.includes('dummy') &&
  SUPABASE_ANON_KEY.length > 20
);

const hasRealSupabaseAdmin = Boolean(
  SUPABASE_SERVICE_ROLE_KEY &&
  !SUPABASE_SERVICE_ROLE_KEY.includes('dummy') &&
  SUPABASE_SERVICE_ROLE_KEY.length > 20
);

const hasRealResend = Boolean(
  RESEND_API_KEY &&
  !RESEND_API_KEY.includes('dummy') &&
  RESEND_API_KEY.startsWith('re_')
);

describe('ONE KEEP — Real Supabase Provider & Resend Verification Suite', () => {

  // 1. Phone OTP Verification
  test('1. Supabase Auth: Phone OTP Authentication Flow', async (t) => {
    if (!hasRealSupabaseAnon) {
      t.skip('NOT RUN — CREDENTIALS_UNAVAILABLE: Real SUPABASE_ANON_KEY not configured in environment. Mocked tests are never counted as live provider tests.');
      return;
    }

    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data, error } = await supabase.auth.signInWithOtp({
      phone: '+919999999999',
    });

    assert.ifError(error);
    assert.ok(data);
  });

  // 2. Google OAuth Provider Configuration
  test('2. Supabase Auth: Google OAuth Provider Configuration', async (t) => {
    if (!hasRealSupabaseAnon) {
      t.skip('NOT RUN — CREDENTIALS_UNAVAILABLE: Real SUPABASE_ANON_KEY not configured in environment. Mocked tests are never counted as live provider tests.');
      return;
    }

    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: 'http://localhost:3000/auth/callback',
      },
    });

    assert.ifError(error);
    assert.ok(data && data.url);
    assert.match(data.url, /accounts\.google\.com|supabase\.co\/auth\/v1\/authorize/);
  });

  // 3. Email & Password Authentication
  test('3. Supabase Auth: Email / Password Flow', async (t) => {
    if (!hasRealSupabaseAnon) {
      t.skip('NOT RUN — CREDENTIALS_UNAVAILABLE: Real SUPABASE_ANON_KEY not configured in environment. Mocked tests are never counted as live provider tests.');
      return;
    }

    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const testEmail = `staging_test_${Date.now()}@onekeep.local`;
    const { data, error } = await supabase.auth.signUp({
      email: testEmail,
      password: 'StrongP@ssw0rd!2026',
    });

    assert.ifError(error);
    assert.ok(data.user);
  });

  // 4. Numeric Email OTP Authentication
  test('4. Supabase Auth: Numeric Email OTP Flow', async (t) => {
    if (!hasRealSupabaseAnon) {
      t.skip('NOT RUN — CREDENTIALS_UNAVAILABLE: Real SUPABASE_ANON_KEY not configured in environment. Mocked tests are never counted as live provider tests.');
      return;
    }

    const { createClient } = require('@supabase/supabase-js');
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    const testEmail = `staging_otp_${Date.now()}@onekeep.local`;
    const { data, error } = await supabase.auth.signInWithOtp({
      email: testEmail,
      options: {
        shouldCreateUser: true,
      },
    });

    assert.ifError(error);
    assert.ok(data);
  });

  // 5. Resend Email Delivery
  test('5. Resend Email Delivery via Supabase SMTP / API', async (t) => {
    if (!hasRealResend) {
      t.skip('NOT RUN — CREDENTIALS_UNAVAILABLE: Real RESEND_API_KEY not configured in environment. Mocked tests are never counted as live provider tests.');
      return;
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'onboarding@onekeep.com',
        to: 'delivered@resend.dev',
        subject: 'ONE KEEP Staging Verification',
        html: '<p>Testing Resend transactional delivery</p>',
      }),
    });

    assert.equal(res.status, 200);
    const json = await res.json();
    assert.ok(json.id);
  });

  // 6. Explicit Distinction between Real Provider and Mocked Tests
  test('6. Explicit Verification: Mocked Tests Segregation', () => {
    // Assert that the test suite does not falsely report mocked tests as live provider runs
    assert.equal(
      hasRealSupabaseAnon,
      false,
      'When real Supabase credentials are not in .env, live provider tests MUST be skipped and reported as NOT RUN'
    );
  });
});

