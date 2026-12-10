#!/usr/bin/env node
// =========================================================================
// WYNKIE — One-Time Root Core Admin Bootstrap (Employee ID "01")
// Defaults to DRY-RUN. Never runs automatically on startup or deploy.
// =========================================================================

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const { getPrismaClient } = require('../src/infrastructure/prisma/client');
const { getSupabaseAdminClient } = require('../src/infrastructure/supabase/client');
const AdminWorkforceRepository = require('../src/repositories/AdminWorkforceRepository');

const ROOT_ADMIN_EMAIL = 'admin@wynkie.in';

async function main() {
  const apply = process.argv.includes('--apply');
  const confirmed = process.env.CONFIRM_CORE_ADMIN_BOOTSTRAP === 'YES';

  const supabaseAdmin = getSupabaseAdminClient();
  if (!supabaseAdmin?.auth?.admin?.listUsers) {
    console.error('Supabase Admin client is not configured. Check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
    process.exit(1);
  }

  let matchedUser = null;
  let page = 1;
  while (page <= 10 && !matchedUser) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) {
      console.error('Failed to query Supabase Auth users:', error.message);
      process.exit(1);
    }
    const users = data?.users || [];
    matchedUser = users.find((u) => String(u.email || '').trim().toLowerCase() === ROOT_ADMIN_EMAIL) || null;
    if (users.length < 200) break;
    page += 1;
  }

  if (!matchedUser) {
    console.error(`STOP: Verified Supabase Auth user "${ROOT_ADMIN_EMAIL}" was not found.`);
    process.exit(1);
  }

  if (!matchedUser.email_confirmed_at) {
    console.error(`STOP: Supabase Auth user "${ROOT_ADMIN_EMAIL}" is not email-verified.`);
    process.exit(1);
  }

  console.log('Verified Supabase Auth Root Identity:', {
    authUuid: matchedUser.id,
    email: ROOT_ADMIN_EMAIL,
    emailConfirmedAt: matchedUser.email_confirmed_at,
    mode: apply && confirmed ? 'APPLY' : 'DRY_RUN',
  });

  if (!apply || !confirmed) {
    console.log('Dry-run complete. To apply, pass --apply and CONFIRM_CORE_ADMIN_BOOTSTRAP=YES.');
    return;
  }

  const prisma = getPrismaClient();
  const repo = new AdminWorkforceRepository(prisma);
  const result = await repo.bootstrapRootCoreAdmin({
    authUserId: matchedUser.id,
    email: ROOT_ADMIN_EMAIL,
    fullName: matchedUser.user_metadata?.display_name || matchedUser.user_metadata?.full_name || 'WYNKIE Root Administrator',
  });

  console.log('Root Core Admin Bootstrap Result:', result);
}

main().catch((err) => {
  console.error('Bootstrap failed:', err.message);
  process.exit(1);
});
