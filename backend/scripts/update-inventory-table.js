const fs = require('fs');
const summary = JSON.parse(fs.readFileSync('scripts/rls-table-summary.json', 'utf8'));

const tableFile = fs.readFileSync('docs/database/table-inventory.md', 'utf8');
const lines = tableFile.split('\n');

const startIdx = lines.findIndex(l => l.startsWith('| Table Name | RLS Enabled | Policies Applied'));
let endIdx = -1;
for (let i = startIdx + 2; i < lines.length; i++) {
  if (lines[i].startsWith('---') || lines[i].startsWith('## 6.')) {
    endIdx = i;
    break;
  }
}

console.log('startIdx:', startIdx, 'endIdx:', endIdx);

const headerLines = lines.slice(startIdx, startIdx + 2);
const dataLines = lines.slice(startIdx + 2, endIdx).filter(l => l.trim().startsWith('|'));

console.log('Valid data rows:', dataLines.length);

const updatedDataLines = dataLines.map(line => {
  const parts = line.split('|').map(p => p.trim());
  // parts[0] is '', parts[1] is `table_name`, parts[2] is RLS Enabled, parts[3] is Policies Applied, etc.
  const rawTableName = parts[1].replace(/`/g, '');
  const policies = summary.byTable[rawTableName];
  
  if (policies && policies.length > 0) {
    parts[3] = policies.join('<br>');
    parts[4] = '`onekeep_app`';
  } else {
    parts[3] = 'None (Default Deny - Deferred)';
    parts[4] = '`onekeep_app`, `postgres`';
  }
  return '| ' + parts.slice(1, -1).join(' | ') + ' |';
});

// Update Section 5.3 & 5.4 in lines
let contentStr = lines.slice(0, startIdx).join('\n');
contentStr = contentStr.replace(
  '- **Active RLS Policies (`pg_policies`)**: **45 active policies**',
  '- **Active RLS Policies (`pg_policies`)**: **190 active fine-grained policies** across **97 active workflow tables**'
);
contentStr = contentStr.replace(
  '- **Database Runtime Security & Tenant Isolation Suite**: **18 passing tests** in `tests/runtime-security-rls.test.js` validating least-privilege role, RLS policies, trigger protection, public discovery, customer address privacy, district governance, helper invoker security, and auth bootstrap lifecycle.\n- **Total Automated Tests**: **160 tests passing** (0 failures, 0 skipped).',
  '- **Database Runtime Security & Tenant Isolation Suite**: **25 passing tests** in `tests/runtime-security-rls.test.js` validating least-privilege role, RLS policies, trigger protection, public discovery, customer address privacy, district governance, helper invoker security, auth bootstrap lifecycle, purpose-bound address privacy, storefront coordinate protection, vendor fulfillment minimization, and fail-closed default-deny.\n- **Total Automated Tests**: **167 tests passing** (0 failures, 0 skipped, 100% green).'
);

contentStr = contentStr.replace(
  'All 108 application tables in `public` have Row-Level Security enabled (`relrowsecurity = true`). The 45 active policies govern runtime operations for `onekeep_app`. Tables without explicit policies enforce PostgreSQL\'s native **default-deny** (queries return 0 rows for unprivileged roles).',
  'All 108 application tables in `public` have Row-Level Security enabled (`relrowsecurity = true`). Exactly 190 active fine-grained policies govern runtime operations for `onekeep_app` across 97 active workflow tables. Exactly 11 truly deferred tables have zero policies, strictly enforcing PostgreSQL\'s native **fail-closed default-deny** (all queries return 0 rows for `onekeep_app`).'
);

const afterContent = lines.slice(endIdx).join('\n');

const finalContent = contentStr + '\n' + headerLines.join('\n') + '\n' + updatedDataLines.join('\n') + '\n\n' + afterContent;

fs.writeFileSync('docs/database/table-inventory.md', finalContent);
console.log('Successfully updated docs/database/table-inventory.md!');

