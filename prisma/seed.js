// =========================================================================
// ONE KEEP — Production Database Seeding Script (Part 1 Foundation)
// Idempotent seeding for Reference Permissions, System Roles, and Root Categories
// =========================================================================

const { PrismaClient } = require('@prisma/client');
require('dotenv').config();

const prisma = new PrismaClient();

async function main() {
  console.log('Starting ONE KEEP foundational seed...');

  // -----------------------------------------------------------------------
  // 1. Seed Permissions Allowlist
  // -----------------------------------------------------------------------
  const permissionsData = [
    // Platform Permissions
    { key: 'platform:admin:access', scope: 'PLATFORM', module: 'ADMIN', name: 'Platform Admin Portal Access', desc: 'Allows logging into platform admin dashboard' },
    { key: 'platform:vendor:verify', scope: 'PLATFORM', module: 'ADMIN', name: 'Verify Vendor Accounts', desc: 'Allows approving and verifying vendor tenants' },
    { key: 'platform:category:manage', scope: 'PLATFORM', module: 'CATALOG', name: 'Manage Category Taxonomy', desc: 'Allows modifying category hierarchy up to depth 3' },
    { key: 'platform:catalog:curate', scope: 'PLATFORM', module: 'CATALOG', name: 'Curate Canonical Catalog', desc: 'Allows creating and editing canonical products and brands' },
    { key: 'platform:finance:settle', scope: 'PLATFORM', module: 'FINANCE', name: 'Manage Financial Settlements', desc: 'Allows executing payouts and reconciliation' },
    { key: 'platform:support:manage', scope: 'PLATFORM', module: 'SUPPORT', name: 'Manage Support Disputes', desc: 'Allows handling customer and vendor support tickets' },

    // Vendor Permissions
    { key: 'vendor:store:manage', scope: 'VENDOR', module: 'VENDOR', name: 'Manage Vendor Profile', desc: 'Allows modifying vendor trade name, contact, and legal details' },
    { key: 'vendor:branch:create', scope: 'VENDOR', module: 'VENDOR', name: 'Create Physical Branches', desc: 'Allows adding new branch locations' },
    { key: 'vendor:branch:operate', scope: 'BRANCH', module: 'VENDOR', name: 'Operate Branch', desc: 'Allows updating branch hours and temporary closures' },
    { key: 'vendor:staff:invite', scope: 'VENDOR', module: 'RBAC', name: 'Manage Staff and Roles', desc: 'Allows inviting staff and assigning branch scopes' },
    { key: 'vendor:listing:create', scope: 'VENDOR', module: 'LISTING', name: 'Create Listings', desc: 'Allows drafting and creating vendor listings' },
    { key: 'vendor:listing:publish', scope: 'VENDOR', module: 'LISTING', name: 'Publish Listings', desc: 'Allows publishing listings to the public storefront' },
    { key: 'vendor:price:update', scope: 'VENDOR', module: 'LISTING', name: 'Update Pricing', desc: 'Allows changing MRP and selling prices on variants' },
    { key: 'vendor:inventory:view', scope: 'BRANCH', module: 'INVENTORY', name: 'View Branch Stock', desc: 'Allows viewing current on-hand and reserved balances' },
    { key: 'vendor:inventory:adjust', scope: 'BRANCH', module: 'INVENTORY', name: 'Adjust Stock Balances', desc: 'Allows manual stock adjustments and write-offs' },
    { key: 'vendor:inventory:transfer', scope: 'BRANCH', module: 'INVENTORY', name: 'Dispatch Stock Transfers', desc: 'Allows inter-branch stock dispatch and receipt' },
    { key: 'vendor:pos:operate', scope: 'BRANCH', module: 'POS', name: 'Operate POS Cash Register', desc: 'Allows offline in-store POS checkouts and barcode scans' },
    { key: 'vendor:import:execute', scope: 'VENDOR', module: 'IMPORT', name: 'Execute Bulk Imports', desc: 'Allows uploading CSV/Excel catalog and stock sheets' },
  ];

  const permissionsMap = {};
  for (const p of permissionsData) {
    const record = await prisma.permission.upsert({
      where: { permissionKey: p.key },
      update: { name: p.name, description: p.desc, scopeType: p.scope, module: p.module, isActive: true },
      create: { permissionKey: p.key, scopeType: p.scope, module: p.module, name: p.name, description: p.desc, isActive: true },
    });
    permissionsMap[p.key] = record.id;
  }
  console.log(`✓ Seeded ${Object.keys(permissionsMap).length} reference permissions`);

  // -----------------------------------------------------------------------
  // 2. Seed Platform Roles
  // -----------------------------------------------------------------------
  const platformRoles = [
    { code: 'SUPER_ADMIN', name: 'Platform Super Administrator', desc: 'Full unrestricted platform access' },
    { code: 'DISTRICT_ADMIN', name: 'District Administrator', desc: 'Administrative authority scoped to a designated district' },
    { code: 'CUSTOMER_CARE', name: 'Customer Care Lead', desc: 'Manages support queues, ticket escalations, and moderation' },
    { code: 'FINANCE_ADMIN', name: 'Platform Finance Administrator', desc: 'Oversees vendor payouts, commission accounting, and tax audits' },
  ];

  const platformRoleMap = {};
  for (const r of platformRoles) {
    const role = await prisma.platformRole.upsert({
      where: { roleCode: r.code },
      update: { name: r.name, description: r.desc, isSystemRole: true, isActive: true },
      create: { roleCode: r.code, name: r.name, description: r.desc, isSystemRole: true, isActive: true },
    });
    platformRoleMap[r.code] = role.id;
  }
  console.log(`✓ Seeded ${Object.keys(platformRoleMap).length} platform roles`);

  // -----------------------------------------------------------------------
  // 3. Bind Platform Role Permissions
  // -----------------------------------------------------------------------
  const roleGrants = {
    SUPER_ADMIN: Object.keys(permissionsMap).filter(k => k.startsWith('platform:')),
    DISTRICT_ADMIN: ['platform:admin:access', 'platform:vendor:verify', 'platform:support:manage'],
    CUSTOMER_CARE: ['platform:admin:access', 'platform:support:manage'],
    FINANCE_ADMIN: ['platform:admin:access', 'platform:finance:settle'],
  };

  for (const [roleCode, permKeys] of Object.entries(roleGrants)) {
    const roleId = platformRoleMap[roleCode];
    for (const key of permKeys) {
      const permId = permissionsMap[key];
      if (roleId && permId) {
        await prisma.platformRolePermission.upsert({
          where: { roleId_permissionId: { roleId, permissionId: permId } },
          update: {},
          create: { roleId, permissionId: permId },
        });
      }
    }
  }
  console.log('✓ Bound platform role permissions');

  // -----------------------------------------------------------------------
  // 4. Seed Global Vendor Role Templates (vendorId = null)
  // -----------------------------------------------------------------------
  const vendorTemplates = [
    { code: 'OWNER', name: 'Vendor Owner', desc: 'Full authority over vendor tenant, branches, and financials', isOwner: true },
    { code: 'STORE_MANAGER', name: 'Store Manager', desc: 'Manages branch operations, stock, pricing, and cashier staff', isOwner: false },
    { code: 'INVENTORY_STAFF', name: 'Inventory Specialist', desc: 'Handles stock counts, transfers, receipts, and bulk imports', isOwner: false },
    { code: 'CASHIER_POS', name: 'POS Cashier', desc: 'Operates in-store point of sale checkout and customer billing', isOwner: false },
  ];

  const vendorRoleTemplateMap = {};
  for (const vt of vendorTemplates) {
    const existing = await prisma.vendorRole.findFirst({
      where: { vendorId: null, roleCode: vt.code },
    });

    if (existing) {
      await prisma.vendorRole.update({
        where: { id: existing.id },
        data: { name: vt.name, description: vt.desc, isOwnerRole: vt.isOwner, isActive: true },
      });
      vendorRoleTemplateMap[vt.code] = existing.id;
    } else {
      const created = await prisma.vendorRole.create({
        data: {
          vendorId: null,
          roleCode: vt.code,
          name: vt.name,
          description: vt.desc,
          isOwnerRole: vt.isOwner,
          isActive: true,
        },
      });
      vendorRoleTemplateMap[vt.code] = created.id;
    }
  }
  console.log(`✓ Seeded ${Object.keys(vendorRoleTemplateMap).length} global vendor role templates`);

  // -----------------------------------------------------------------------
  // 5. Bind Vendor Role Template Permissions
  // -----------------------------------------------------------------------
  const vendorRoleGrants = {
    OWNER: Object.keys(permissionsMap).filter(k => k.startsWith('vendor:')),
    STORE_MANAGER: [
      'vendor:branch:operate', 'vendor:listing:create', 'vendor:listing:publish',
      'vendor:price:update', 'vendor:inventory:view', 'vendor:inventory:adjust',
      'vendor:inventory:transfer', 'vendor:pos:operate', 'vendor:import:execute'
    ],
    INVENTORY_STAFF: [
      'vendor:inventory:view', 'vendor:inventory:adjust',
      'vendor:inventory:transfer', 'vendor:import:execute'
    ],
    CASHIER_POS: [
      'vendor:inventory:view', 'vendor:pos:operate'
    ],
  };

  for (const [roleCode, permKeys] of Object.entries(vendorRoleGrants)) {
    const vRoleId = vendorRoleTemplateMap[roleCode];
    for (const key of permKeys) {
      const permId = permissionsMap[key];
      if (vRoleId && permId) {
        await prisma.vendorRolePermission.upsert({
          where: { vendorRoleId_permissionId: { vendorRoleId: vRoleId, permissionId: permId } },
          update: {},
          create: { vendorRoleId: vRoleId, permissionId: permId },
        });
      }
    }
  }
  console.log('✓ Bound vendor role template permissions');

  // -----------------------------------------------------------------------
  // 6. Seed Foundational Root Categories (Depth 1)
  // -----------------------------------------------------------------------
  const rootCategories = [
    { name: 'Groceries & Essentials', slug: 'groceries-and-essentials', vertical: 'GROCERY', order: 1 },
    { name: 'Electronics & Appliances', slug: 'electronics-and-appliances', vertical: 'PRODUCT', order: 2 },
    { name: 'Fashion & Apparel', slug: 'fashion-and-apparel', vertical: 'PRODUCT', order: 3 },
    { name: 'Food & Dining', slug: 'food-and-dining', vertical: 'RESTAURANT', order: 4 },
    { name: 'Home & Professional Services', slug: 'services', vertical: 'SERVICE', order: 5 },
    { name: 'Equipment & Vehicle Rentals', slug: 'rentals', vertical: 'RENTAL', order: 6 },
  ];

  for (const cat of rootCategories) {
    await prisma.category.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, depth: 1, verticalType: cat.vertical, displayOrder: cat.order, isEnabled: true },
      create: { name: cat.name, slug: cat.slug, depth: 1, verticalType: cat.vertical, displayOrder: cat.order, isEnabled: true },
    });
  }
  console.log(`✓ Seeded ${rootCategories.length} foundational root categories`);

  console.log('✅ Foundational database seed completed successfully!');
}

main()
  .catch((e) => {
    console.error('Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
