// =========================================================================
// WYNKIE — Reversible Showcase Seed & Cleanup Script
// Populates Shop, Vendor, Admin, and Delivery portals for live demos.
// Usage:
//   node prisma/seed-showcase.js --apply     (idempotent upsert/seed)
//   node prisma/seed-showcase.js --cleanup   (removes ONLY showcase records)
// =========================================================================

const crypto = require('crypto');

function showcaseUuid(tag) {
  const hash = crypto.createHash('sha256').update(`wynkie-showcase:${tag}`).digest('hex');
  return [
    '99990000',
    hash.slice(0, 4),
    '4' + hash.slice(4, 7),
    '8' + hash.slice(7, 10),
    hash.slice(10, 22),
  ].join('-');
}

const SHOWCASE_REGIONS = [
  { id: showcaseUuid('region:NORTH'), regionCode: 'SHOWCASE_PUNJAB', name: 'Punjab & Doaba Region', countryCode: 'IN', description: 'Jalandhar, Ludhiana, and Amritsar operations' },
];

const SHOWCASE_DISTRICTS = [
  { id: showcaseUuid('district:PB-JAL'), districtCode: 'SC-PB-JAL', name: 'Jalandhar', state: 'Punjab', regionId: showcaseUuid('region:NORTH') },
];

const SHOWCASE_USERS = [
  { id: showcaseUuid('user:regional'), email: 'showcase-regional@wynkie.internal', displayName: 'Aarav Mehta (Regional Admin)' },
  { id: showcaseUuid('user:district'), email: 'showcase-district@wynkie.internal', displayName: 'Priya Nair (District Admin)' },
  { id: showcaseUuid('user:care-sup'), email: 'showcase-caresup@wynkie.internal', displayName: 'Rohan Kapoor (Care Supervisor)' },
  { id: showcaseUuid('user:care-agent'), email: 'showcase-careagent@wynkie.internal', displayName: 'Sneha Verma (Care Agent)' },
  { id: showcaseUuid('user:rider'), email: 'showcase-rider@wynkie.internal', displayName: 'Ravi Kumar (Delivery Partner)' },
  { id: showcaseUuid('user:customer'), email: 'showcase-customer@wynkie.internal', displayName: 'Ananya Sharma (Shopper)' },
  { id: showcaseUuid('user:applicant'), email: 'showcase-applicant@wynkie.internal', displayName: 'Vikram Joshi (Merchant Applicant)' },
];

const SHOWCASE_VENDORS = [
  {
    id: showcaseUuid('vendor:freshmart'),
    slug: 'wynkie-showcase-freshmart',
    legalName: 'FreshMart Neighbourhood Grocers Pvt Ltd',
    tradeName: 'FreshMart Neighbourhood Store',
    businessType: 'GROCERY',
    status: 'ACTIVE',
    isVerified: true,
    verificationStatus: 'VERIFIED',
    linkPrimaryOwner: true,
    city: 'Jalandhar',
    state: 'Punjab',
    postalCode: '144003',
    districtCode: 'SC-PB-JAL',
    lat: 31.3095,
    lng: 75.5794,
    listings: [
      { slug: 'organic-basmati-rice-5kg', title: 'Royal Aged Basmati Rice (5 kg)', desc: 'Long-grain aromatic basmati rice from local mandi.', mrp: 680, price: 549, sku: 'SC-GRC-RICE-5K', imageUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-4.jpg' },
      { slug: 'cold-pressed-mustard-oil-1l', title: 'Kachi Ghani Cold-Pressed Mustard Oil (1L)', desc: 'Unrefined wood-pressed mustard oil.', mrp: 240, price: 199, sku: 'SC-GRC-OIL-1L', imageUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-5.jpg' },
      { slug: 'farm-fresh-a2-ghee-500ml', title: 'Desi Bilona A2 Cow Ghee (500 ml)', desc: 'Small-batch artisanal bilona ghee.', mrp: 799, price: 699, sku: 'SC-GRC-GHEE-500', imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1312461204/sample.jpg' },
    ],
  },
  {
    id: showcaseUuid('vendor:electronics'),
    slug: 'wynkie-showcase-electronics',
    legalName: 'VoltHub Electronics & Accessories LLP',
    tradeName: 'VoltHub Electronics Studio',
    businessType: 'RETAIL',
    status: 'ACTIVE',
    isVerified: true,
    verificationStatus: 'VERIFIED',
    linkPrimaryOwner: false,
    city: 'Jalandhar',
    state: 'Punjab',
    postalCode: '144001',
    districtCode: 'SC-PB-JAL',
    lat: 31.3260,
    lng: 75.5762,
    listings: [
      { slug: 'smart-led-desk-lamp', title: 'Aura Smart LED Desk Lamp (USB-C)', desc: 'Dimmable warm-to-cool study & office desk lamp.', mrp: 2499, price: 1699, sku: 'SC-RET-LAMP-01', imageUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-3.jpg' },
      { slug: 'wireless-ergonomic-mouse', title: 'Glide Dual-Mode Wireless Mouse', desc: 'Silent click Bluetooth + 2.4GHz ergonomic mouse.', mrp: 1599, price: 1149, sku: 'SC-RET-MSE-01', imageUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-5.jpg' },
      { slug: 'gan-fast-charger-65w', title: 'VoltHub 65W GaN 3-Port Fast Charger', desc: 'Compact laptop + phone Type-C fast charger.', mrp: 2999, price: 2199, sku: 'SC-RET-CHG-65W', imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1312461204/sample.jpg' },
    ],
  },
  {
    id: showcaseUuid('vendor:bistro'),
    slug: 'wynkie-showcase-bistro',
    legalName: 'Saffron Bowl Kitchens Pvt Ltd',
    tradeName: 'Saffron Bowl Kitchen & Cafe',
    businessType: 'RESTAURANT',
    status: 'ACTIVE',
    isVerified: true,
    verificationStatus: 'VERIFIED',
    linkPrimaryOwner: false,
    city: 'Jalandhar',
    state: 'Punjab',
    postalCode: '144022',
    districtCode: 'SC-PB-JAL',
    lat: 31.2950,
    lng: 75.5950,
    listings: [
      { slug: 'paneer-tikka-rice-bowl', title: 'Charred Paneer Tikka & Herb Rice Bowl', desc: 'Freshly grilled cottage cheese with mint chutney.', mrp: 320, price: 269, sku: 'SC-FNB-PNR-01', imageUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-4.jpg' },
      { slug: 'cold-brew-hazelnut-coffee', title: '18-Hour Hazelnut Cold Brew (300 ml)', desc: 'Slow-steeped Chikmagalur Arabica cold brew.', mrp: 220, price: 179, sku: 'SC-FNB-COF-01', imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1312461204/sample.jpg' },
      { slug: 'loaded-peri-peri-wrap', title: 'Crispy Peri-Peri Paneer Tortilla Wrap', desc: 'Grilled whole-wheat wrap with chipotle dip.', mrp: 240, price: 199, sku: 'SC-FNB-WRP-01', imageUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-4.jpg' },
    ],
  },
  {
    id: showcaseUuid('vendor:fixit'),
    slug: 'wynkie-showcase-fixit',
    legalName: 'FixIt Home & Tech Services Pvt Ltd',
    tradeName: 'FixIt Express Care',
    businessType: 'SERVICES',
    status: 'ACTIVE',
    isVerified: true,
    verificationStatus: 'VERIFIED',
    linkPrimaryOwner: false,
    city: 'Jalandhar',
    state: 'Punjab',
    postalCode: '144001',
    districtCode: 'SC-PB-JAL',
    lat: 31.3185,
    lng: 75.5912,
    listings: [
      { slug: 'ac-foam-jet-servicing', title: 'Split AC Deep Foam-Jet Servicing', desc: 'Complete indoor + outdoor coil wash & filter check.', mrp: 899, price: 599, sku: 'SC-SRV-AC-01', imageUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-3.jpg' },
      { slug: 'laptop-thermal-cleanup', title: 'Laptop Thermal Paste & Fan Cleanup', desc: 'At-home technician diagnostics & cooling service.', mrp: 1199, price: 799, sku: 'SC-SRV-LPT-01', imageUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-5.jpg' },
      { slug: 'home-electrical-inspection', title: 'Home Switchboard & MCB Safety Audit', desc: 'Certified electrician checkup up to 3BHK.', mrp: 499, price: 349, sku: 'SC-SRV-ELC-01', imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1312461204/sample.jpg' },
    ],
  },
  // Pending KYC applications for Admin KYC & Approvals Queue
  {
    id: showcaseUuid('vendor:kyc-spice'),
    slug: 'wynkie-showcase-kyc-spice',
    legalName: 'Deccan Spice Traders Pvt Ltd',
    tradeName: 'Deccan Spice House',
    businessType: 'GROCERY',
    status: 'PENDING_VERIFICATION',
    isVerified: false,
    verificationStatus: 'PENDING_VERIFICATION',
    linkPrimaryOwner: false,
    city: 'Jalandhar',
    state: 'Punjab',
    postalCode: '144001',
    districtCode: 'SC-PB-JAL',
    lat: 31.3292,
    lng: 75.5811,
    listings: [],
  },
  {
    id: showcaseUuid('vendor:kyc-fashion'),
    slug: 'wynkie-showcase-kyc-fashion',
    legalName: 'Loom & Thread Studio LLP',
    tradeName: 'Loom & Thread Handlooms',
    businessType: 'RETAIL',
    status: 'PENDING_VERIFICATION',
    isVerified: false,
    verificationStatus: 'PENDING_VERIFICATION',
    linkPrimaryOwner: false,
    city: 'Jalandhar',
    state: 'Punjab',
    postalCode: '144003',
    districtCode: 'SC-PB-JAL',
    lat: 31.3112,
    lng: 75.5740,
    listings: [],
  },
  {
    id: showcaseUuid('vendor:kyc-cafe'),
    slug: 'wynkie-showcase-kyc-cafe',
    legalName: 'Roast & Crumb Bakery Co',
    tradeName: 'Roast & Crumb Artisan Bakehouse',
    businessType: 'RESTAURANT',
    status: 'PENDING_VERIFICATION',
    isVerified: false,
    verificationStatus: 'PENDING_VERIFICATION',
    linkPrimaryOwner: false,
    city: 'Jalandhar',
    state: 'Punjab',
    postalCode: '144022',
    districtCode: 'SC-PB-JAL',
    lat: 31.2980,
    lng: 75.5920,
    listings: [],
  },
];

async function runCleanup(prisma) {
  const vendorIds = SHOWCASE_VENDORS.map((v) => v.id);
  const userIds = SHOWCASE_USERS.map((u) => u.id);
  const voIds = [showcaseUuid('vo:1'), showcaseUuid('vo:2'), showcaseUuid('vo:3')];
  const employeeIds = [
    showcaseUuid('emp:90001'),
    showcaseUuid('emp:90002'),
    showcaseUuid('emp:90003'),
    showcaseUuid('emp:90004'),
    showcaseUuid('emp:90005'),
  ];

  await prisma.story.deleteMany({
    where: { id: { in: [1, 2, 3, 4].map((i) => showcaseUuid(`story:${i}`)) } },
  }).catch(() => {});
  await prisma.postListingTag.deleteMany({
    where: { postId: { in: [1, 2, 3, 4, 5, 6, 7].map((i) => showcaseUuid(`post:${i}`)) } },
  }).catch(() => {});
  await prisma.postMedia.deleteMany({
    where: { postId: { in: [1, 2, 3, 4, 5, 6, 7].map((i) => showcaseUuid(`post:${i}`)) } },
  }).catch(() => {});
  await prisma.socialPost.deleteMany({
    where: { id: { in: [1, 2, 3, 4, 5, 6, 7].map((i) => showcaseUuid(`post:${i}`)) } },
  }).catch(() => {});
  await prisma.mediaAsset.deleteMany({
    where: { id: { in: [1, 2, 3, 4, 5, 6, 7].map((i) => showcaseUuid(`media:${i}`)) } },
  }).catch(() => {});
  await prisma.orderDisputeCase.deleteMany({ where: { id: { in: [showcaseUuid('dispute:1')] } } }).catch(() => {});
  await prisma.supportTicket.deleteMany({
    where: { id: { in: [showcaseUuid('ticket:1'), showcaseUuid('ticket:2'), showcaseUuid('ticket:3')] } },
  }).catch(() => {});
  await prisma.deliveryTask.deleteMany({
    where: { vendorOrderId: { in: voIds } },
  }).catch(() => {});
  await prisma.shipment.deleteMany({
    where: { vendorOrderId: { in: voIds } },
  }).catch(() => {});
  await prisma.orderItem.deleteMany({
    where: { vendorOrderId: { in: voIds } },
  }).catch(() => {});
  await prisma.vendorOrder.deleteMany({
    where: { id: { in: voIds } },
  }).catch(() => {});
  await prisma.customerOrder.deleteMany({
    where: { id: { in: [showcaseUuid('co:1'), showcaseUuid('co:2'), showcaseUuid('co:3')] } },
  }).catch(() => {});
  await prisma.couponCampaign.deleteMany({
    where: { id: { in: [showcaseUuid('coupon:1'), showcaseUuid('coupon:2')] } },
  }).catch(() => {});

  await prisma.inventoryBalance.deleteMany({ where: { branch: { vendorId: { in: vendorIds } } } }).catch(() => {});
  await prisma.listingMedia.deleteMany({ where: { listing: { vendorId: { in: vendorIds } } } }).catch(() => {});
  await prisma.listingVariant.deleteMany({ where: { listing: { vendorId: { in: vendorIds } } } }).catch(() => {});
  await prisma.vendorListing.deleteMany({ where: { vendorId: { in: vendorIds } } }).catch(() => {});
  await prisma.mediaAsset.deleteMany({ where: { vendorId: { in: vendorIds } } }).catch(() => {});
  await prisma.category.deleteMany({ where: { slug: { startsWith: 'wynkie-showcase-cat-' } } }).catch(() => {});
  await prisma.vendorComplianceDocument.deleteMany({ where: { vendorId: { in: vendorIds } } }).catch(() => {});
  await prisma.vendorMembership.deleteMany({ where: { vendorId: { in: vendorIds } } }).catch(() => {});
  await prisma.vendorRole.deleteMany({ where: { vendorId: { in: vendorIds } } }).catch(() => {});
  await prisma.vendorBranch.deleteMany({ where: { vendorId: { in: vendorIds } } }).catch(() => {});
  await prisma.vendor.deleteMany({ where: { id: { in: vendorIds } } }).catch(() => {});

  await prisma.hiringRequest.deleteMany({
    where: { id: { in: [showcaseUuid('hr:1'), showcaseUuid('hr:2')] } },
  }).catch(() => {});
  await prisma.employeeAssignment.deleteMany({ where: { employeeId: { in: employeeIds } } }).catch(() => {});
  await prisma.employee.deleteMany({ where: { id: { in: employeeIds } } }).catch(() => {});
  await prisma.platformDistrict.deleteMany({
    where: { districtCode: { in: ['SC-PB-JAL', 'SC-DL-SOUTH', 'SC-UP-NOIDA', 'SC-HR-GGM', 'SC-MH-MUM', 'SC-KA-BLR'] } },
  }).catch(() => {});
  await prisma.platformRegion.deleteMany({
    where: { regionCode: { in: ['SHOWCASE_PUNJAB', 'SHOWCASE_NORTH', 'SHOWCASE_WEST', 'SHOWCASE_SOUTH'] } },
  }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});

  return { mode: 'cleanup', cleaned: true };
}

async function runApply(prisma) {
  const now = new Date();
  const rootAdmin = await prisma.user.findUnique({ where: { email: 'admin@wynkie.in' } }).catch(() => null);
  const riteshUser = await prisma.user.findUnique({ where: { email: 'riteshparasher87@gmail.com' } }).catch(() => null);

  // 1. Regions & Districts
  for (const reg of SHOWCASE_REGIONS) {
    await prisma.platformRegion.upsert({
      where: { id: reg.id },
      update: { regionCode: reg.regionCode, name: reg.name, description: reg.description, isActive: true },
      create: { ...reg, isActive: true },
    });
  }
  for (const dist of SHOWCASE_DISTRICTS) {
    await prisma.platformDistrict.upsert({
      where: { id: dist.id },
      update: { districtCode: dist.districtCode, name: dist.name, state: dist.state, regionId: dist.regionId, isActive: true },
      create: { ...dist, countryCode: 'IN', isActive: true },
    });
  }

  // 2. Showcase Users
  for (const u of SHOWCASE_USERS) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: { displayName: u.displayName, isActive: true, emailVerifiedAt: now },
      create: { id: u.id, email: u.email, displayName: u.displayName, isActive: true, emailVerifiedAt: now },
    });
  }

  // 3. Employees + Assignments + Hiring Requests
  const employees = [
    { id: showcaseUuid('emp:90001'), employeeId: '90001', userId: showcaseUuid('user:regional'), fullName: 'Aarav Mehta', privateEmail: 'showcase-regional@wynkie.internal', primaryRole: 'REGIONAL_ADMIN', department: 'REGIONAL_OPERATIONS', scopeLevel: 'REGION', regionId: showcaseUuid('region:NORTH'), districtId: null },
    { id: showcaseUuid('emp:90002'), employeeId: '90002', userId: showcaseUuid('user:district'), fullName: 'Priya Nair', privateEmail: 'showcase-district@wynkie.internal', primaryRole: 'DISTRICT_ADMIN', department: 'DISTRICT_OPERATIONS', scopeLevel: 'DISTRICT', regionId: showcaseUuid('region:NORTH'), districtId: showcaseUuid('district:PB-JAL') },
    { id: showcaseUuid('emp:90003'), employeeId: '90003', userId: showcaseUuid('user:care-sup'), fullName: 'Rohan Kapoor', privateEmail: 'showcase-caresup@wynkie.internal', primaryRole: 'CUSTOMER_CARE_SUPERVISOR', department: 'CUSTOMER_CARE', scopeLevel: 'REGION', regionId: showcaseUuid('region:NORTH'), districtId: null },
    { id: showcaseUuid('emp:90004'), employeeId: '90004', userId: showcaseUuid('user:care-agent'), fullName: 'Sneha Verma', privateEmail: 'showcase-careagent@wynkie.internal', primaryRole: 'CUSTOMER_CARE_AGENT', department: 'CUSTOMER_CARE', scopeLevel: 'DISTRICT', regionId: showcaseUuid('region:NORTH'), districtId: showcaseUuid('district:PB-JAL') },
    { id: showcaseUuid('emp:90005'), employeeId: '90005', userId: showcaseUuid('user:rider'), fullName: 'Ravi Kumar', privateEmail: 'showcase-rider@wynkie.internal', primaryRole: 'DELIVERY_PARTNER', department: 'DELIVERY_OPERATIONS', scopeLevel: 'DISTRICT', regionId: showcaseUuid('region:NORTH'), districtId: showcaseUuid('district:PB-JAL') },
  ];

  for (const emp of employees) {
    await prisma.employee.upsert({
      where: { employeeId: emp.employeeId },
      update: { fullName: emp.fullName, primaryRole: emp.primaryRole, department: emp.department, status: 'ACTIVE', invitationStatus: 'ACCEPTED', activatedAt: now },
      create: {
        id: emp.id,
        employeeId: emp.employeeId,
        idRange: 'WORKFORCE_5_DIGIT',
        userId: emp.userId,
        fullName: emp.fullName,
        privateEmail: emp.privateEmail,
        primaryRole: emp.primaryRole,
        department: emp.department,
        status: 'ACTIVE',
        invitationStatus: 'ACCEPTED',
        mfaRequired: false,
        mfaEnrolled: false,
        hiredByUserId: rootAdmin?.id || emp.userId,
        joinedAt: now,
        activatedAt: now,
        metadata: { isShowcaseSeed: true },
      },
    });

    const assignId = showcaseUuid(`assign:${emp.employeeId}`);
    await prisma.employeeAssignment.upsert({
      where: { id: assignId },
      update: { isActive: true, isPrimary: true, regionId: emp.regionId, districtId: emp.districtId },
      create: {
        id: assignId,
        employeeId: emp.id,
        roleCode: emp.primaryRole,
        scopeLevel: emp.scopeLevel,
        regionId: emp.regionId,
        districtId: emp.districtId,
        isPrimary: true,
        isActive: true,
        assignedByUserId: rootAdmin?.id || emp.userId,
      },
    });
  }

  const hiringRequests = [
    {
      id: showcaseUuid('hr:1'),
      requestNumber: 'SC-HR-2026-01',
      requestedByEmployeeId: showcaseUuid('emp:90001'),
      requestedByUserId: showcaseUuid('user:regional'),
      targetRole: 'DISTRICT_ADMIN',
      department: 'DISTRICT_OPERATIONS',
      candidateName: 'Kabir Malhotra',
      candidateEmail: 'kabir.showcase@wynkie.internal',
      scopeLevel: 'DISTRICT',
      regionId: showcaseUuid('region:NORTH'),
      districtId: showcaseUuid('district:PB-JAL'),
      justification: 'Model Town Jalandhar merchant onboarding expansion',
      status: 'PENDING',
      requiredApproverRole: 'CORE_ADMIN',
    },
    {
      id: showcaseUuid('hr:2'),
      requestNumber: 'SC-HR-2026-02',
      requestedByEmployeeId: showcaseUuid('emp:90003'),
      requestedByUserId: showcaseUuid('user:care-sup'),
      targetRole: 'CUSTOMER_CARE_AGENT',
      department: 'CUSTOMER_CARE',
      candidateName: 'Meera Joshi',
      candidateEmail: 'meera.showcase@wynkie.internal',
      scopeLevel: 'DISTRICT',
      regionId: showcaseUuid('region:NORTH'),
      districtId: showcaseUuid('district:PB-JAL'),
      justification: 'Jalandhar peak-hour order escalation support',
      status: 'PENDING',
      requiredApproverRole: 'CORE_ADMIN',
    },
  ];
  for (const hr of hiringRequests) {
    await prisma.hiringRequest.upsert({
      where: { requestNumber: hr.requestNumber },
      update: { status: 'PENDING' },
      create: hr,
    });
  }

  // 4. Vendors, Branches, Roles, Memberships, KYC Docs, Categories, Listings, Variants, Inventory
  const branchIdsByVendor = {};
  const variantIdsBySku = {};

  for (const vDef of SHOWCASE_VENDORS) {
    const ownerUserId =
      vDef.linkPrimaryOwner && riteshUser?.id ? riteshUser.id : showcaseUuid('user:applicant');

    await prisma.vendor.upsert({
      where: { slug: vDef.slug },
      update: {
        tradeName: vDef.tradeName,
        legalName: vDef.legalName,
        status: vDef.status,
        isVerified: vDef.isVerified,
        verificationStatus: vDef.verificationStatus,
      },
      create: {
        id: vDef.id,
        legalName: vDef.legalName,
        tradeName: vDef.tradeName,
        slug: vDef.slug,
        businessType: vDef.businessType,
        status: vDef.status,
        primaryContactName: vDef.linkPrimaryOwner && riteshUser ? riteshUser.displayName : 'Vikram Joshi',
        primaryContactEmail: vDef.linkPrimaryOwner && riteshUser ? riteshUser.email : 'showcase-applicant@wynkie.internal',
        primaryContactPhone: '+919810011223',
        isVerified: vDef.isVerified,
        verificationStatus: vDef.verificationStatus,
        verificationNotes: vDef.isVerified ? 'Showcase verified storefront' : 'Submitted for showcase KYC approval',
        verifiedAt: vDef.isVerified ? now : null,
        verifiedByUserId: vDef.isVerified ? (rootAdmin?.id || ownerUserId) : null,
      },
    });

    const roleId = showcaseUuid(`vrole:${vDef.slug}`);
    await prisma.vendorRole.upsert({
      where: { vendorId_roleCode: { vendorId: vDef.id, roleCode: 'VENDOR_OWNER' } },
      update: { isActive: true, isOwnerRole: true },
      create: {
        id: roleId,
        vendorId: vDef.id,
        roleCode: 'VENDOR_OWNER',
        name: 'Store Owner',
        isOwnerRole: true,
        isActive: true,
      },
    });

    await prisma.vendorMembership.upsert({
      where: { userId_vendorId: { userId: ownerUserId, vendorId: vDef.id } },
      update: { status: 'ACTIVE', isAllBranches: true },
      create: {
        id: showcaseUuid(`vmem:${vDef.slug}:${ownerUserId}`),
        userId: ownerUserId,
        vendorId: vDef.id,
        vendorRoleId: roleId,
        status: 'ACTIVE',
        isAllBranches: true,
        joinedAt: now,
      },
    });

    const branchId = showcaseUuid(`branch:${vDef.slug}`);
    branchIdsByVendor[vDef.slug] = branchId;
    await prisma.vendorBranch.upsert({
      where: { vendorId_branchCode: { vendorId: vDef.id, branchCode: 'MAIN' } },
      update: {
        name: `${vDef.tradeName} — Main Branch`,
        city: vDef.city,
        state: vDef.state,
        postalCode: vDef.postalCode,
        districtJurisdictionCode: vDef.districtCode,
        latitude: vDef.lat,
        longitude: vDef.lng,
        isActive: true,
        isTemporarilyClosed: false,
      },
      create: {
        id: branchId,
        vendorId: vDef.id,
        branchCode: 'MAIN',
        name: `${vDef.tradeName} — Main Branch`,
        slug: `${vDef.slug}-main`,
        phoneNumber: '+919810011223',
        email: 'showcase-applicant@wynkie.internal',
        addressLine1: `Sector 18 Market, ${vDef.city}`,
        city: vDef.city,
        state: vDef.state,
        postalCode: vDef.postalCode,
        districtJurisdictionCode: vDef.districtCode,
        countryCode: 'IN',
        timezone: 'Asia/Kolkata',
        latitude: vDef.lat,
        longitude: vDef.lng,
        isPickupEnabled: true,
        isDeliveryEnabled: true,
        deliveryRadiusKm: 15,
        isActive: true,
        isTemporarilyClosed: false,
      },
    });

    // KYC Compliance Documents
    for (const docType of ['GST_CERTIFICATE', 'PAN_CARD']) {
      await prisma.vendorComplianceDocument.upsert({
        where: { id: showcaseUuid(`kyc:${vDef.slug}:${docType}`) },
        update: { status: vDef.isVerified ? 'APPROVED' : 'PENDING' },
        create: {
          id: showcaseUuid(`kyc:${vDef.slug}:${docType}`),
          vendorId: vDef.id,
          documentType: docType,
          documentIdentifier: docType === 'GST_CERTIFICATE' ? '07AAACW1234F1Z5' : 'AAACW1234F',
          documentUrl: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
          status: vDef.isVerified ? 'APPROVED' : 'PENDING',
          verifiedAt: vDef.isVerified ? now : null,
          verifiedByUserId: vDef.isVerified ? (rootAdmin?.id || ownerUserId) : null,
          metadata: { isShowcaseSeed: true },
        },
      });
    }

    // Categories, Listings, Variants & Inventory
    const CATEGORY_VERTICAL_MAP = {
      RETAIL: 'PRODUCT',
      GROCERY: 'GROCERY',
      RESTAURANT: 'RESTAURANT',
      SERVICES: 'SERVICE',
      RENTALS: 'RENTAL',
    };
    for (let i = 0; i < vDef.listings.length; i += 1) {
      const lDef = vDef.listings[i];
      const catVertical = CATEGORY_VERTICAL_MAP[vDef.businessType] || 'PRODUCT';
      const catSlug = `wynkie-showcase-cat-${catVertical.toLowerCase()}`;
      const cat = await prisma.category.upsert({
        where: { slug: catSlug },
        update: { isEnabled: true },
        create: {
          id: showcaseUuid(`cat:${catSlug}`),
          name: vDef.businessType.replace('_', ' '),
          slug: catSlug,
          depth: 1,
          displayOrder: i + 1,
          verticalType: catVertical,
          isEnabled: true,
        },
      });

      const listing = await prisma.vendorListing.upsert({
        where: { vendorId_slug: { vendorId: vDef.id, slug: lDef.slug } },
        update: { listingStatus: 'PUBLISHED', isAvailableOnline: true, isAvailablePos: true, publishedAt: now },
        create: {
          id: showcaseUuid(`listing:${vDef.slug}:${lDef.slug}`),
          vendorId: vDef.id,
          categoryId: cat.id,
          title: lDef.title,
          slug: lDef.slug,
          description: lDef.desc,
          listingStatus: 'PUBLISHED',
          isAvailableOnline: true,
          isAvailablePos: true,
          publishedAt: now,
        },
      });

      if (lDef.imageUrl) {
        const lMediaAssetId = showcaseUuid(`lmedia-asset:${vDef.slug}:${lDef.slug}`);
        const listingS3Key = `${lDef.imageUrl}?item=${lDef.slug}`;
        await prisma.mediaAsset.upsert({
          where: { id: lMediaAssetId },
          update: { s3Key: listingS3Key, mimeType: 'image/jpeg', moderationStatus: 'APPROVED' },
          create: {
            id: lMediaAssetId,
            vendorId: vDef.id,
            uploadedByUserId: ownerUserId,
            s3Bucket: 'wynkie-showcase-public',
            s3Key: listingS3Key,
            originalFileName: `${lDef.slug}.jpg`,
            mimeType: 'image/jpeg',
            fileSizeBytes: BigInt(81920),
            contentSha256: crypto.createHash('sha256').update(`listing-img-${lDef.slug}`).digest('hex'),
            moderationStatus: 'APPROVED',
          },
        });
        await prisma.listingMedia.upsert({
          where: { id: showcaseUuid(`lmedia:${vDef.slug}:${lDef.slug}`) },
          update: { mediaAssetId: lMediaAssetId, isPrimary: true },
          create: {
            id: showcaseUuid(`lmedia:${vDef.slug}:${lDef.slug}`),
            listingId: listing.id,
            mediaAssetId: lMediaAssetId,
            displayOrder: 0,
            isPrimary: true,
          },
        });
      }

      const variantId = showcaseUuid(`variant:${lDef.sku}`);
      variantIdsBySku[lDef.sku] = variantId;
      await prisma.listingVariant.upsert({
        where: { id: variantId },
        update: { sellingPrice: lDef.price, mrp: lDef.mrp, isActive: true },
        create: {
          id: variantId,
          listingId: listing.id,
          vendorSku: lDef.sku,
          variantTitle: 'Standard Pack',
          currency: 'INR',
          mrp: lDef.mrp,
          sellingPrice: lDef.price,
          isActive: true,
        },
      });

      await prisma.inventoryBalance.upsert({
        where: { branchId_listingVariantId: { branchId, listingVariantId: variantId } },
        update: { onHandQty: 45, reservedQty: 0 },
        create: {
          id: showcaseUuid(`inv:${lDef.sku}`),
          branchId,
          listingVariantId: variantId,
          onHandQty: 45,
          reservedQty: 0,
          reorderThresholdQty: 5,
          lastMovementAt: now,
        },
      });
    }
  }

  // 5. Coupons
  const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  await prisma.couponCampaign.upsert({
    where: { code: 'SHOWCASE10' },
    update: { status: 'ACTIVE', endsAt: nextMonth },
    create: {
      id: showcaseUuid('coupon:1'),
      code: 'SHOWCASE10',
      name: 'Showcase 10% Platform Offer',
      description: '10% off up to ₹150 across verified WYNKIE stores',
      status: 'ACTIVE',
      fundingSource: 'ONE_KEEP',
      distributionMode: 'PROMO_CODE',
      discountType: 'PERCENTAGE',
      percentageBasisPoints: 1000,
      maxDiscountPaise: 15000,
      minEligibleSubtotalPaise: 29900,
      totalBudgetPaise: 5000000,
      startsAt: now,
      endsAt: nextMonth,
      timezone: 'Asia/Kolkata',
      createdByUserId: rootAdmin?.id || showcaseUuid('user:regional'),
    },
  });
  await prisma.couponCampaign.upsert({
    where: { code: 'FRESH50' },
    update: { status: 'ACTIVE', endsAt: nextMonth },
    create: {
      id: showcaseUuid('coupon:2'),
      code: 'FRESH50',
      name: 'FreshMart ₹50 Off',
      description: 'Flat ₹50 off on FreshMart Neighbourhood Store',
      status: 'ACTIVE',
      fundingSource: 'VENDOR',
      distributionMode: 'PROMO_CODE',
      discountType: 'FIXED_AMOUNT',
      fixedAmountPaise: 5000,
      maxDiscountPaise: 5000,
      minEligibleSubtotalPaise: 49900,
      totalBudgetPaise: 1000000,
      vendorId: showcaseUuid('vendor:freshmart'),
      eligibilityScopeType: 'VENDOR',
      startsAt: now,
      endsAt: nextMonth,
      timezone: 'Asia/Kolkata',
      createdByUserId: rootAdmin?.id || showcaseUuid('user:regional'),
    },
  });

  // 6. Orders, Delivery Tasks, Support Tickets & Dispute Case
  const ordersSeed = [
    {
      coId: showcaseUuid('co:1'),
      voId: showcaseUuid('vo:1'),
      orderNumber: 'WYNK-SHOW-1001',
      voNumber: 'VO-SHOW-1001',
      vendorSlug: 'wynkie-showcase-freshmart',
      sku: 'SC-GRC-RICE-5K',
      title: 'Royal Aged Basmati Rice (5 kg)',
      amount: 549,
      orderStatus: 'COMPLETED',
      fulfillmentStatus: 'DELIVERED',
      paymentStatus: 'PAID',
      taskId: showcaseUuid('task:1'),
      taskNum: 'TASK-SHOW-001',
      taskStatus: 'DELIVERED',
    },
    {
      coId: showcaseUuid('co:2'),
      voId: showcaseUuid('vo:2'),
      orderNumber: 'WYNK-SHOW-1002',
      voNumber: 'VO-SHOW-1002',
      vendorSlug: 'wynkie-showcase-electronics',
      sku: 'SC-RET-LAMP-01',
      title: 'Aura Smart LED Desk Lamp (USB-C)',
      amount: 1699,
      orderStatus: 'PROCESSING',
      fulfillmentStatus: 'IN_TRANSIT',
      paymentStatus: 'PAID',
      taskId: showcaseUuid('task:2'),
      taskNum: 'TASK-SHOW-002',
      taskStatus: 'IN_TRANSIT',
    },
    {
      coId: showcaseUuid('co:3'),
      voId: showcaseUuid('vo:3'),
      orderNumber: 'WYNK-SHOW-1003',
      voNumber: 'VO-SHOW-1003',
      vendorSlug: 'wynkie-showcase-bistro',
      sku: 'SC-FNB-PNR-01',
      title: 'Charred Paneer Tikka & Herb Rice Bowl',
      amount: 269,
      orderStatus: 'PLACED',
      fulfillmentStatus: 'PENDING_ACCEPTANCE',
      paymentStatus: 'PAID',
      taskId: showcaseUuid('task:3'),
      taskNum: 'TASK-SHOW-003',
      taskStatus: 'ASSIGNED',
    },
  ];

  for (const o of ordersSeed) {
    const vendorId = SHOWCASE_VENDORS.find((v) => v.slug === o.vendorSlug).id;
    const branchId = branchIdsByVendor[o.vendorSlug];
    const variantId = variantIdsBySku[o.sku];

    await prisma.customerOrder.upsert({
      where: { orderNumber: o.orderNumber },
      update: { orderStatus: o.orderStatus, paymentStatus: o.paymentStatus },
      create: {
        id: o.coId,
        orderNumber: o.orderNumber,
        userId: showcaseUuid('user:customer'),
        shippingAddressSnapshot: { fullName: 'Ananya Sharma', line1: 'Model Town', city: 'Jalandhar', postalCode: '144003' },
        billingAddressSnapshot: { fullName: 'Ananya Sharma', line1: 'Model Town', city: 'Jalandhar', postalCode: '144003' },
        subtotalAmount: o.amount,
        deliveryFeeAmount: 25,
        totalAmount: o.amount + 25,
        paymentStatus: o.paymentStatus,
        orderStatus: o.orderStatus,
        placedAt: now,
      },
    });

    await prisma.vendorOrder.upsert({
      where: { vendorOrderNumber: o.voNumber },
      update: { fulfillmentStatus: o.fulfillmentStatus, paymentStatus: o.paymentStatus },
      create: {
        id: o.voId,
        vendorOrderNumber: o.voNumber,
        customerOrderId: o.coId,
        vendorId,
        branchId,
        subtotalAmount: o.amount,
        deliveryFeeAmount: 25,
        totalAmount: o.amount + 25,
        commissionRate: 5,
        commissionAmount: Math.round(o.amount * 0.05),
        vendorPayoutAmount: o.amount - Math.round(o.amount * 0.05),
        fulfillmentStatus: o.fulfillmentStatus,
        paymentStatus: o.paymentStatus,
      },
    });

    await prisma.orderItem.upsert({
      where: { id: showcaseUuid(`oi:${o.orderNumber}`) },
      update: {},
      create: {
        id: showcaseUuid(`oi:${o.orderNumber}`),
        vendorOrderId: o.voId,
        listingVariantId: variantId,
        quantity: 1,
        unitPrice: o.amount,
        totalAmount: o.amount,
        itemTitleSnapshot: o.title,
        vendorSkuSnapshot: o.sku,
        itemStatus: 'ACCEPTED',
      },
    });

    const shipmentId = showcaseUuid(`ship:${o.orderNumber}`);
    await prisma.shipment.upsert({
      where: { shipmentNumber: `SHP-${o.orderNumber}` },
      update: { status: o.taskStatus === 'DELIVERED' ? 'DELIVERED' : 'IN_TRANSIT' },
      create: {
        id: shipmentId,
        shipmentNumber: `SHP-${o.orderNumber}`,
        vendorOrderId: o.voId,
        carrierCode: 'WYNKIE_FLEET',
        trackingNumber: `TRK-${o.orderNumber}`,
        status: o.taskStatus === 'DELIVERED' ? 'DELIVERED' : 'IN_TRANSIT',
      },
    });

    await prisma.deliveryTask.upsert({
      where: { taskNumber: o.taskNum },
      update: { taskStatus: o.taskStatus },
      create: {
        id: o.taskId,
        taskNumber: o.taskNum,
        shipmentId,
        branchId,
        vendorOrderId: o.voId,
        providerName: 'WYNKIE_FLEET',
        taskStatus: o.taskStatus,
        deliveryType: 'LOCAL_EXPRESS',
        assignedRiderId: showcaseUuid('user:rider'),
        driverName: 'Ravi Kumar',
        driverPhone: '+919810099887',
        pickupAddressSnapshot: { line1: 'Model Town Market', city: 'Jalandhar' },
        dropAddressSnapshot: { line1: 'Urban Estate Phase 2', city: 'Jalandhar' },
        deliveryFeeCharged: 25,
        pickupLatitude: 31.3095,
        pickupLongitude: 75.5794,
        deliveryLatitude: 31.2950,
        deliveryLongitude: 75.5950,
        deliveredAt: o.taskStatus === 'DELIVERED' ? now : null,
      },
    });
  }

  // Support Tickets + Dispute Case
  const tickets = [
    { id: showcaseUuid('ticket:1'), ticketNumber: 'TKT-SHOW-001', category: 'DELIVERY_DELAY', priority: 'HIGH', status: 'OPEN', subject: 'Rider arrival update for desk lamp order', description: 'Customer requested live ETA update for WYNK-SHOW-1002 in Jalandhar.', vendorId: showcaseUuid('vendor:electronics'), customerOrderId: showcaseUuid('co:2'), vendorOrderId: showcaseUuid('vo:2'), districtId: showcaseUuid('district:PB-JAL') },
    { id: showcaseUuid('ticket:2'), ticketNumber: 'TKT-SHOW-002', category: 'VENDOR_KYC', priority: 'MEDIUM', status: 'IN_PROGRESS', subject: 'GST certificate review follow-up', description: 'Merchant uploaded GST document for Deccan Spice House (Jalandhar).', vendorId: showcaseUuid('vendor:kyc-spice'), customerOrderId: null, vendorOrderId: null, districtId: showcaseUuid('district:PB-JAL') },
    { id: showcaseUuid('ticket:3'), ticketNumber: 'TKT-SHOW-003', category: 'ORDER_ISSUE', priority: 'LOW', status: 'RESOLVED', subject: 'Invoice copy requested for Basmati Rice order', description: 'Digital invoice shared with customer.', vendorId: showcaseUuid('vendor:freshmart'), customerOrderId: showcaseUuid('co:1'), vendorOrderId: showcaseUuid('vo:1'), districtId: showcaseUuid('district:PB-JAL') },
  ];

  for (const t of tickets) {
    await prisma.supportTicket.upsert({
      where: { ticketNumber: t.ticketNumber },
      update: { status: t.status },
      create: {
        ...t,
        requesterUserId: showcaseUuid('user:customer'),
        regionId: showcaseUuid('region:NORTH'),
        assignedAgentId: showcaseUuid('emp:90004'),
        supervisorId: showcaseUuid('emp:90003'),
        resolvedAt: t.status === 'RESOLVED' ? now : null,
      },
    });
  }

  await prisma.orderDisputeCase.upsert({
    where: { disputeNumber: 'DSP-SHOW-001' },
    update: { status: 'OPEN' },
    create: {
      id: showcaseUuid('dispute:1'),
      disputeNumber: 'DSP-SHOW-001',
      customerOrderId: showcaseUuid('co:2'),
      vendorOrderId: showcaseUuid('vo:2'),
      vendorId: showcaseUuid('vendor:electronics'),
      customerUserId: showcaseUuid('user:customer'),
      ticketId: showcaseUuid('ticket:1'),
      regionId: showcaseUuid('region:NORTH'),
      districtId: showcaseUuid('district:PB-JAL'),
      category: 'DELIVERY_ISSUE',
      priority: 'HIGH',
      status: 'OPEN',
      assignedToEmployeeId: showcaseUuid('emp:90003'),
      summary: 'Package transit delay escalation under review in Jalandhar.',
      refundRequestedAmount: 1699,
      refundRequestStatus: 'PENDING',
    },
  });

  // 7. Wynks Stories & Social Posts (Reels + Product Showcase Posts)
  const storyExpires = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const storiesSeed = [
    {
      id: showcaseUuid('story:1'),
      authorUserId: riteshUser?.id || showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:freshmart'),
      mediaUrl: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=900&q=80',
      mediaType: 'IMAGE',
      caption: 'Fresh morning organic produce & Basmati arrivals in Model Town, Jalandhar!',
      category: 'GROCERY',
      viewCount: 142,
    },
    {
      id: showcaseUuid('story:2'),
      authorUserId: showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:electronics'),
      mediaUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80',
      mediaType: 'IMAGE',
      caption: 'VoltHub Civil Lines Jalandhar — Flat ₹800 off Aura Smart Desk Lamps today!',
      category: 'RETAIL',
      viewCount: 98,
    },
    {
      id: showcaseUuid('story:3'),
      authorUserId: showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:bistro'),
      mediaUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=900&q=80',
      mediaType: 'IMAGE',
      caption: 'Saffron Bowl Urban Estate Jalandhar — Fresh Wood-Fired Bowls & Cold Brews.',
      category: 'RESTAURANT',
      viewCount: 215,
    },
    {
      id: showcaseUuid('story:4'),
      authorUserId: showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:fixit'),
      mediaUrl: 'https://images.unsplash.com/photo-1581092921461-eab62e97a780?auto=format&fit=crop&w=900&q=80',
      mediaType: 'IMAGE',
      caption: 'Same-day Laptop & AC Care anywhere in Jalandhar District!',
      category: 'SERVICES',
      viewCount: 74,
    },
  ];

  for (const s of storiesSeed) {
    await prisma.story.upsert({
      where: { id: s.id },
      update: { isActive: true, expiresAt: storyExpires },
      create: {
        ...s,
        visibility: 'PUBLIC',
        isActive: true,
        expiresAt: storyExpires,
      },
    });
  }

  const postsSeed = [
    {
      idx: 1,
      authorUserId: riteshUser?.id || showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:freshmart'),
      postType: 'REEL_VIDEO',
      caption: 'Inside FreshMart Model Town, Jalandhar! 🛒 Farm-fresh Bilona Ghee & Aged Basmati delivered in 25 mins. #Jalandhar #Wynks',
      mimeType: 'video/mp4',
      mediaUrl: 'https://res.cloudinary.com/demo/video/upload/f_mp4,q_auto/dog.mp4',
      posterUrl: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=900&q=80',
      taggedListingId: showcaseUuid('listing:wynkie-showcase-freshmart:organic-basmati-rice-5kg'),
      likeCount: 64,
      commentCount: 8,
    },
    {
      idx: 2,
      authorUserId: showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:electronics'),
      postType: 'REEL_VIDEO',
      caption: 'Unboxing Aura Smart LED Desk Lamp at VoltHub Civil Lines, Jalandhar 💡 USB-C charging + warm/cool touch modes! #JalandharTech',
      mimeType: 'video/mp4',
      mediaUrl: 'https://res.cloudinary.com/demo/video/upload/f_mp4,q_auto/sea_turtle.mp4',
      posterUrl: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=80',
      taggedListingId: showcaseUuid('listing:wynkie-showcase-electronics:smart-led-desk-lamp'),
      likeCount: 51,
      commentCount: 5,
    },
    {
      idx: 3,
      authorUserId: showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:bistro'),
      postType: 'REEL_VIDEO',
      caption: '18-hour Hazelnut Cold Brew pouring live at Saffron Bowl, Urban Estate Jalandhar ☕🔥 #JalandharFoodies',
      mimeType: 'video/mp4',
      mediaUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
      posterUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=900&q=80',
      taggedListingId: showcaseUuid('listing:wynkie-showcase-bistro:cold-brew-hazelnut-coffee'),
      likeCount: 89,
      commentCount: 12,
    },
    {
      idx: 7,
      authorUserId: showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:fixit'),
      postType: 'REEL_VIDEO',
      caption: 'Same-day Split AC & Laptop Thermal Care across Model Town & Civil Lines, Jalandhar! 🛠️⚡ #JalandharServices',
      mimeType: 'video/mp4',
      mediaUrl: 'https://res.cloudinary.com/demo/video/upload/f_mp4,q_auto/elephants.mp4',
      posterUrl: 'https://images.unsplash.com/photo-1581092921461-eab62e97a780?auto=format&fit=crop&w=900&q=80',
      taggedListingId: showcaseUuid('listing:wynkie-showcase-fixit:ac-foam-jet-servicing'),
      likeCount: 42,
      commentCount: 6,
    },
    {
      idx: 4,
      authorUserId: riteshUser?.id || showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:freshmart'),
      postType: 'PRODUCT_SHOWCASE',
      caption: 'Weekend Grocery Essentials in Jalandhar! Use code FRESH50 for flat ₹50 off at FreshMart Neighbourhood Store.',
      mimeType: 'image/jpeg',
      mediaUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-4.jpg',
      likeCount: 37,
      commentCount: 4,
    },
    {
      idx: 5,
      authorUserId: showcaseUuid('user:applicant'),
      authorVendorId: showcaseUuid('vendor:electronics'),
      postType: 'PRODUCT_SHOWCASE',
      caption: 'Upgrade your study desk in Jalandhar! Aura Smart LED Lamp + Glide Silent Mouse now in stock for express pickup or delivery.',
      mimeType: 'image/jpeg',
      mediaUrl: 'https://res.cloudinary.com/demo/image/upload/w_800,q_auto,f_auto/cld-sample-3.jpg',
      likeCount: 44,
      commentCount: 6,
    },
    {
      idx: 6,
      authorUserId: showcaseUuid('user:customer'),
      authorVendorId: null,
      postType: 'STANDARD',
      caption: 'Just ordered from Saffron Bowl Jalandhar via WYNKIE — super fast doorstep delivery to Model Town! 🙌',
      mimeType: 'image/jpeg',
      mediaUrl: 'https://res.cloudinary.com/demo/image/upload/v1312461204/sample.jpg',
      likeCount: 28,
      commentCount: 3,
    },
  ];

  for (const p of postsSeed) {
    const postId = showcaseUuid(`post:${p.idx}`);
    const mediaId = showcaseUuid(`media:${p.idx}`);
    await prisma.mediaAsset.upsert({
      where: { id: mediaId },
      update: {
        s3Key: p.mediaUrl,
        mimeType: p.mimeType,
        originalFileName: `showcase-${p.idx}.${p.mimeType === 'video/mp4' ? 'mp4' : 'jpg'}`,
        moderationStatus: 'APPROVED',
      },
      create: {
        id: mediaId,
        vendorId: p.authorVendorId,
        uploadedByUserId: p.authorUserId,
        s3Bucket: 'wynkie-showcase-public',
        s3Key: p.mediaUrl,
        originalFileName: `showcase-${p.idx}.${p.mimeType === 'video/mp4' ? 'mp4' : 'jpg'}`,
        mimeType: p.mimeType,
        fileSizeBytes: BigInt(102400),
        contentSha256: crypto.createHash('sha256').update(`showcase-media-${p.idx}`).digest('hex'),
        moderationStatus: 'APPROVED',
      },
    });

    await prisma.socialPost.upsert({
      where: { id: postId },
      update: { moderationStatus: 'APPROVED', visibility: 'PUBLIC', caption: p.caption },
      create: {
        id: postId,
        authorUserId: p.authorUserId,
        authorVendorId: p.authorVendorId,
        postType: p.postType,
        caption: p.caption,
        visibility: 'PUBLIC',
        moderationStatus: 'APPROVED',
        likeCount: p.likeCount,
        commentCount: p.commentCount,
        shareCount: 4,
      },
    });

    await prisma.postMedia.upsert({
      where: { id: showcaseUuid(`pmedia:${p.idx}`) },
      update: {
        mediaAssetId: mediaId,
        aspectRatio: p.postType === 'REEL_VIDEO' ? '9:16' : '4:3',
        mediaMetadata: p.posterUrl ? { thumbnailUrl: p.posterUrl } : undefined,
      },
      create: {
        id: showcaseUuid(`pmedia:${p.idx}`),
        postId,
        mediaAssetId: mediaId,
        displayOrder: 0,
        aspectRatio: p.postType === 'REEL_VIDEO' ? '9:16' : '4:3',
        mediaMetadata: p.posterUrl ? { thumbnailUrl: p.posterUrl } : undefined,
      },
    });

    if (p.taggedListingId) {
      await prisma.postListingTag.upsert({
        where: { id: showcaseUuid(`ptag:${p.idx}`) },
        update: { listingId: p.taggedListingId },
        create: {
          id: showcaseUuid(`ptag:${p.idx}`),
          postId,
          listingId: p.taggedListingId,
        },
      });
    }
  }

  return {
    mode: 'apply',
    districtFocus: 'Jalandhar (SC-PB-JAL)',
    regions: SHOWCASE_REGIONS.length,
    districts: SHOWCASE_DISTRICTS.length,
    employees: employees.length,
    hiringRequests: hiringRequests.length,
    activeShopVendors: SHOWCASE_VENDORS.filter((v) => v.status === 'ACTIVE').length,
    pendingKycVendors: SHOWCASE_VENDORS.filter((v) => v.verificationStatus === 'PENDING_VERIFICATION').length,
    listings: SHOWCASE_VENDORS.reduce((n, v) => n + v.listings.length, 0),
    stories: storiesSeed.length,
    postsAndWynks: postsSeed.length,
    orders: ordersSeed.length,
    tickets: tickets.length,
    coupons: 2,
    linkedOwnerEmail: riteshUser?.email || 'showcase-applicant@wynkie.internal',
  };
}

if (require.main === module) {
  require('dotenv').config();
  const { getPrismaClient } = require('../src/infrastructure/prisma/client');
  const prisma = getPrismaClient();
  const argv = process.argv.slice(2);
  const isCleanup = argv.includes('--cleanup');
  const isApply = argv.includes('--apply');

  if (!isCleanup && !isApply) {
    console.log('Dry-run: pass --apply to seed showcase data or --cleanup to remove it.');
    process.exit(0);
  }

  const task = isCleanup ? runCleanup(prisma) : runApply(prisma);
  task
    .then(async (res) => {
      console.log(JSON.stringify(res, null, 2));
      await prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error(err);
      await prisma.$disconnect().catch(() => {});
      process.exit(1);
    });
}

module.exports = { showcaseUuid, runApply, runCleanup };
