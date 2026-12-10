// =========================================================================
// WYNKIE — Production-Capable Idempotent Demo Marketplace Seed System
// Defaults to DRY-RUN. Never runs on app startup, deploy, or migrate.
// =========================================================================

const crypto = require('crypto');

const EXPECTED_PROD_REF = 'urzdpqitwtliccgjrufh';
const SEED_VERSION = 'WYNKIE_DEMO_V1';

const DEMO_VERTICAL_VENDORS = [
  // RETAIL (2)
  {
    key: 'retail-1',
    vertical: 'RETAIL',
    slug: 'wynkie-demo-retail-electronics',
    legalName: 'WYNKIE Demo Electronics & Living Pvt Ltd',
    tradeName: 'WYNKIE Demo Electronics & Living',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Noida',
    state: 'Uttar Pradesh',
    postalCode: '201309',
    listings: [
      {
        slug: 'smart-led-desk-lamp',
        title: 'Demo Aura Smart LED Desk Lamp',
        description: 'Dimmable warm-to-cool LED desk lamp with USB-C charging port (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-RET-LAMP-BLK', title: 'Matte Black', mrp: 2499, price: 1799, stock: 24 },
          { sku: 'DEMO-RET-LAMP-WHT', title: 'Warm White', mrp: 2499, price: 1849, stock: 3 }, // low stock
        ],
      },
      {
        slug: 'wireless-ergonomic-mouse',
        title: 'Demo Glide Wireless Ergonomic Mouse',
        description: 'Silent-click dual-mode Bluetooth + 2.4GHz mouse (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-RET-MSE-GRY', title: 'Space Grey', mrp: 1599, price: 1199, stock: 18 },
          { sku: 'DEMO-RET-MSE-NVY', title: 'Midnight Navy', mrp: 1599, price: 1199, stock: 0 }, // unavailable
        ],
      },
      {
        slug: 'ceramic-insulated-tumbler',
        title: 'Demo ThermoSip Insulated Tumbler 500ml',
        description: 'Double-wall stainless steel tumbler for hot and cold beverages (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-RET-TMB-ORG', title: 'Sunset Orange', mrp: 999, price: 749, stock: 40 },
          { sku: 'DEMO-RET-TMB-SLT', title: 'Slate Charcoal', mrp: 999, price: 749, stock: 12 },
        ],
      },
    ],
  },
  {
    key: 'retail-2',
    vertical: 'RETAIL',
    slug: 'wynkie-demo-retail-apparel',
    legalName: 'WYNKIE Demo Urban Apparel Co',
    tradeName: 'WYNKIE Demo Urban Apparel',
    status: 'DRAFT', // Onboarding-incomplete demo scenario for Vendor Portal
    verificationStatus: 'PENDING',
    isVerified: false,
    city: 'Gurugram',
    state: 'Haryana',
    postalCode: '122002',
    listings: [
      {
        slug: 'cotton-crew-tshirt',
        title: 'Demo Combed Cotton Crew T-Shirt',
        description: 'Breathable 180 GSM organic cotton everyday tee (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-APP-TEE-M', title: 'Medium / Olive', mrp: 899, price: 649, stock: 15 },
          { sku: 'DEMO-APP-TEE-L', title: 'Large / Charcoal', mrp: 899, price: 649, stock: 9 },
        ],
      },
      {
        slug: 'canvas-everyday-tote',
        title: 'Demo Heavyweight Canvas Tote Bag',
        description: 'Reinforced 14oz cotton canvas tote with inner pocket (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-APP-TOT-NAT', title: 'Natural Ecru', mrp: 699, price: 499, stock: 22 },
          { sku: 'DEMO-APP-TOT-BLK', title: 'Jet Black', mrp: 699, price: 499, stock: 2 },
        ],
      },
      {
        slug: 'linen-summer-shirt',
        title: 'Demo Relaxed Linen Blend Shirt',
        description: 'Lightweight summer linen-cotton casual shirt (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-APP-SHT-M', title: 'Medium / Sand', mrp: 1999, price: 1499, stock: 11 },
          { sku: 'DEMO-APP-SHT-L', title: 'Large / Sky', mrp: 1999, price: 1499, stock: 0 },
        ],
      },
    ],
  },

  // GROCERY (2)
  {
    key: 'grocery-1',
    vertical: 'GROCERY',
    slug: 'wynkie-demo-grocery-freshmart',
    legalName: 'WYNKIE Demo Fresh Mart Grocers',
    tradeName: 'WYNKIE Demo Fresh Mart',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Noida',
    state: 'Uttar Pradesh',
    postalCode: '201301',
    listings: [
      {
        slug: 'premium-basmati-rice',
        title: 'Demo Aged Long-Grain Basmati Rice',
        description: 'Aromatic 1121 aged basmati rice in sealed packs (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-GRC-RICE-1KG', title: '1 kg Pack', mrp: 180, price: 155, stock: 50 },
          { sku: 'DEMO-GRC-RICE-5KG', title: '5 kg Family Pack', mrp: 850, price: 749, stock: 14 },
        ],
      },
      {
        slug: 'cold-pressed-mustard-oil',
        title: 'Demo Kachi Ghani Mustard Oil',
        description: 'Traditional cold-pressed mustard oil (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-GRC-OIL-1L', title: '1 Litre Bottle', mrp: 220, price: 195, stock: 30 },
          { sku: 'DEMO-GRC-OIL-2L', title: '2 Litre Jar', mrp: 430, price: 379, stock: 4 },
        ],
      },
      {
        slug: 'farm-fresh-arabica-coffee',
        title: 'Demo Roasted Filter Coffee Powder',
        description: 'Chikmagalur Arabica medium-roast blend (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-GRC-COF-250G', title: '250 g Pouch', mrp: 299, price: 249, stock: 19 },
          { sku: 'DEMO-GRC-COF-500G', title: '500 g Pouch', mrp: 560, price: 479, stock: 0 },
        ],
      },
    ],
  },
  {
    key: 'grocery-2',
    vertical: 'GROCERY',
    slug: 'wynkie-demo-grocery-organic',
    legalName: 'WYNKIE Demo Organic Basket Foods',
    tradeName: 'WYNKIE Demo Organic Basket',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560038',
    listings: [
      {
        slug: 'organic-toor-dal',
        title: 'Demo Unpolished Organic Toor Dal',
        description: 'Protein-rich unpolished pigeon peas (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-ORG-DAL-500G', title: '500 g Pack', mrp: 120, price: 105, stock: 40 },
          { sku: 'DEMO-ORG-DAL-1KG', title: '1 kg Pack', mrp: 230, price: 199, stock: 22 },
        ],
      },
      {
        slug: 'raw-forest-honey',
        title: 'Demo Wildflower Raw Honey',
        description: 'Unheated multiflora honey in glass jar (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-ORG-HNY-250G', title: '250 g Jar', mrp: 280, price: 239, stock: 15 },
          { sku: 'DEMO-ORG-HNY-500G', title: '500 g Jar', mrp: 520, price: 449, stock: 6 },
        ],
      },
      {
        slug: 'rolled-oats-breakfast',
        title: 'Demo Wholegrain Rolled Oats',
        description: 'High-fibre breakfast oats (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-ORG-OAT-500G', title: '500 g Pack', mrp: 165, price: 139, stock: 28 },
          { sku: 'DEMO-ORG-OAT-1KG', title: '1 kg Pack', mrp: 310, price: 259, stock: 12 },
        ],
      },
    ],
  },

  // PHARMACY (2 — strictly safe OTC wellness products, zero Rx/controlled items)
  {
    key: 'pharmacy-1',
    vertical: 'PHARMACY',
    slug: 'wynkie-demo-pharmacy-wellness',
    legalName: 'WYNKIE Demo Wellness Pharmacy OTC',
    tradeName: 'WYNKIE Demo Wellness Pharmacy',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Noida',
    state: 'Uttar Pradesh',
    postalCode: '201301',
    listings: [
      {
        slug: 'digital-fever-thermometer',
        title: 'Demo Fast-Read Digital Thermometer (OTC)',
        description: 'Water-resistant flexible-tip digital thermometer for home first aid (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-PHM-THM-STD', title: 'Standard Tip', mrp: 299, price: 229, stock: 25 },
          { sku: 'DEMO-PHM-THM-PRO', title: 'Backlit Flex Tip', mrp: 449, price: 349, stock: 8 },
        ],
      },
      {
        slug: 'adhesive-first-aid-bandages',
        title: 'Demo Waterproof First-Aid Bandages (OTC)',
        description: 'Breathable assorted adhesive bandages for minor cuts (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-PHM-BND-20', title: 'Box of 20 Strips', mrp: 95, price: 79, stock: 60 },
          { sku: 'DEMO-PHM-BND-50', title: 'Family Box of 50', mrp: 210, price: 175, stock: 18 },
        ],
      },
      {
        slug: 'vitamin-c-effervescent',
        title: 'Demo Vitamin C + Zinc Effervescent Tablets (OTC)',
        description: 'Daily immunity orange-flavour effervescent supplement (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-PHM-VITC-20', title: 'Tube of 20 Tablets', mrp: 240, price: 199, stock: 34 },
          { sku: 'DEMO-PHM-VITC-40', title: 'Twin Pack (40 Tablets)', mrp: 460, price: 379, stock: 3 },
        ],
      },
    ],
  },
  {
    key: 'pharmacy-2',
    vertical: 'PHARMACY',
    slug: 'wynkie-demo-pharmacy-careplus',
    legalName: 'WYNKIE Demo CarePlus OTC Essentials',
    tradeName: 'WYNKIE Demo CarePlus OTC',
    status: 'PENDING_VERIFICATION', // Pending KYC review scenario for Vendor Portal
    verificationStatus: 'PENDING_VERIFICATION',
    isVerified: false,
    city: 'Delhi',
    state: 'Delhi',
    postalCode: '110001',
    listings: [
      {
        slug: 'electrolyte-hydration-powder',
        title: 'Demo Oral Rehydration Salts Sachet Pack (OTC)',
        description: 'WHO-formula lemon electrolyte hydration sachets (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-CRP-ORS-5', title: 'Pack of 5 Sachets', mrp: 110, price: 95, stock: 45 },
          { sku: 'DEMO-CRP-ORS-10', title: 'Pack of 10 Sachets', mrp: 210, price: 179, stock: 20 },
        ],
      },
      {
        slug: 'alcohol-free-hand-sanitizer',
        title: 'Demo Gentle Aloe Hand Cleanser Gel (OTC)',
        description: 'Moisturizing travel-ready hand hygiene gel (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-CRP-SAN-100', title: '100 ml Flip-Top', mrp: 85, price: 69, stock: 32 },
          { sku: 'DEMO-CRP-SAN-500', title: '500 ml Pump', mrp: 260, price: 219, stock: 12 },
        ],
      },
      {
        slug: 'hot-cold-gel-pack',
        title: 'Demo Reusable Hot & Cold Compress Pack (OTC)',
        description: 'Flexible reusable gel compress for sports recovery (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-CRP-GEL-M', title: 'Medium Wrap', mrp: 350, price: 279, stock: 16 },
          { sku: 'DEMO-CRP-GEL-L', title: 'Large Wrap', mrp: 499, price: 399, stock: 7 },
        ],
      },
    ],
  },

  // FOOD_BEVERAGE (2)
  {
    key: 'food-1',
    vertical: 'FOOD_BEVERAGE',
    slug: 'wynkie-demo-food-spicekitchen',
    legalName: 'WYNKIE Demo Spice Kitchen Hospitality',
    tradeName: 'WYNKIE Demo Spice Kitchen',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Noida',
    state: 'Uttar Pradesh',
    postalCode: '201301',
    listings: [
      {
        slug: 'paneer-tikka-bowl',
        title: 'Demo Chargrilled Paneer Tikka Rice Bowl',
        description: 'Smoky tandoori paneer served over jeera rice with mint chutney (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-FNB-PNR-REG', title: 'Regular Bowl', mrp: 269, price: 229, stock: 50 },
          { sku: 'DEMO-FNB-PNR-JMB', title: 'Jumbo Meal + Drink', mrp: 349, price: 299, stock: 30 },
        ],
      },
      {
        slug: 'classic-dal-makhani-combo',
        title: 'Demo Slow-Simmered Dal Makhani & Naan Combo',
        description: '24-hour simmered black lentils with two butter naans (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-FNB-DAL-1P', title: 'Single Meal', mrp: 299, price: 249, stock: 40 },
          { sku: 'DEMO-FNB-DAL-2P', title: 'Couple Combo', mrp: 549, price: 469, stock: 20 },
        ],
      },
      {
        slug: 'masala-chaas-cooler',
        title: 'Demo Spiced Mint Buttermilk Cooler',
        description: 'Chilled roasted-cumin buttermilk refresher (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-FNB-CHS-300', title: '300 ml Bottle', mrp: 89, price: 69, stock: 60 },
          { sku: 'DEMO-FNB-CHS-600', title: '600 ml Pitcher', mrp: 159, price: 129, stock: 25 },
        ],
      },
    ],
  },
  {
    key: 'food-2',
    vertical: 'FOOD_BEVERAGE',
    slug: 'wynkie-demo-food-artisanbakery',
    legalName: 'WYNKIE Demo Artisan Bakery & Roasters',
    tradeName: 'WYNKIE Demo Artisan Bakery',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Pune',
    state: 'Maharashtra',
    postalCode: '411001',
    listings: [
      {
        slug: 'sourdough-country-loaf',
        title: 'Demo 36-Hour Fermented Sourdough Loaf',
        description: 'Crusty stone-baked country sourdough loaf (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-BAK-SRD-HALF', title: 'Half Loaf (350g)', mrp: 190, price: 165, stock: 18 },
          { sku: 'DEMO-BAK-SRD-FULL', title: 'Full Loaf (700g)', mrp: 350, price: 299, stock: 10 },
        ],
      },
      {
        slug: 'butter-croissant-box',
        title: 'Demo Flaky French Butter Croissants',
        description: 'Laminated golden croissants baked fresh every morning (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-BAK-CRS-2', title: 'Box of 2', mrp: 240, price: 199, stock: 24 },
          { sku: 'DEMO-BAK-CRS-4', title: 'Box of 4', mrp: 460, price: 379, stock: 12 },
        ],
      },
      {
        slug: 'cold-brew-vanilla-latte',
        title: 'Demo Cold Brew Oat Vanilla Latte',
        description: '18-hour steeped Arabica cold brew with vanilla oat milk (WYNKIE Demo).',
        variants: [
          { sku: 'DEMO-BAK-CLD-250', title: '250 ml Bottle', mrp: 180, price: 149, stock: 30 },
          { sku: 'DEMO-BAK-CLD-500', title: '500 ml Carafe', mrp: 320, price: 269, stock: 10 },
        ],
      },
    ],
  },

  // SERVICE (2)
  {
    key: 'service-1',
    vertical: 'SERVICE',
    slug: 'wynkie-demo-service-homecare',
    legalName: 'WYNKIE Demo HomeCare Services Pvt Ltd',
    tradeName: 'WYNKIE Demo HomeCare Services',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Noida',
    state: 'Uttar Pradesh',
    postalCode: '201301',
    listings: [
      {
        slug: 'split-ac-deep-service',
        title: 'Demo Split AC Foam-Jet Deep Cleaning',
        description: 'Complete indoor/outdoor coil foam wash and airflow check (WYNKIE Demo).',
        serviceDurationMinutes: 60,
        serviceLocationType: 'AT_CUSTOMER',
        variants: [
          { sku: 'DEMO-SRV-AC-1', title: '1 Unit Visit (60 min)', mrp: 699, price: 549, stock: 20 },
          { sku: 'DEMO-SRV-AC-2', title: '2 Units Combo (110 min)', mrp: 1299, price: 999, stock: 10 },
        ],
      },
      {
        slug: 'kitchen-chimney-degreasing',
        title: 'Demo Kitchen Chimney Deep Degreasing',
        description: 'Filter soak, blower degreasing, and suction test (WYNKIE Demo).',
        serviceDurationMinutes: 75,
        serviceLocationType: 'AT_CUSTOMER',
        variants: [
          { sku: 'DEMO-SRV-CHM-STD', title: 'Baffle Filter Chimney', mrp: 799, price: 649, stock: 15 },
          { sku: 'DEMO-SRV-CHM-AUT', title: 'Auto-Clean Chimney', mrp: 999, price: 799, stock: 10 },
        ],
      },
      {
        slug: 'electrical-safety-checkup',
        title: 'Demo Home Electrical & MCB Inspection',
        description: 'Certified technician load-check and socket safety audit (WYNKIE Demo).',
        serviceDurationMinutes: 45,
        serviceLocationType: 'AT_CUSTOMER',
        variants: [
          { sku: 'DEMO-SRV-ELC-CHK', title: '45-Min Diagnostic Visit', mrp: 399, price: 299, stock: 25 },
          { sku: 'DEMO-SRV-ELC-FULL', title: 'Full 3BHK Safety Audit', mrp: 799, price: 599, stock: 12 },
        ],
      },
    ],
  },
  {
    key: 'service-2',
    vertical: 'SERVICE',
    slug: 'wynkie-demo-service-quickfix',
    legalName: 'WYNKIE Demo QuickFix Tech Studio',
    tradeName: 'WYNKIE Demo QuickFix Tech',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Hyderabad',
    state: 'Telangana',
    postalCode: '500081',
    listings: [
      {
        slug: 'laptop-thermal-cleanup',
        title: 'Demo Laptop Thermal Paste & Fan Service',
        description: 'Dust cleanout, heatsink repaste, and thermal benchmark (WYNKIE Demo).',
        serviceDurationMinutes: 90,
        serviceLocationType: 'AT_BRANCH',
        variants: [
          { sku: 'DEMO-QFX-LAP-STD', title: 'Standard Laptop (90 min)', mrp: 999, price: 799, stock: 12 },
          { sku: 'DEMO-QFX-LAP-PRO', title: 'Gaming / Workstation', mrp: 1499, price: 1199, stock: 8 },
        ],
      },
      {
        slug: 'smartphone-screen-guard-pro',
        title: 'Demo Precision Tempered Glass & Port Clean',
        description: 'UV-aligned sapphire-grade screen guard + speaker mesh clean (WYNKIE Demo).',
        serviceDurationMinutes: 30,
        serviceLocationType: 'AT_BRANCH',
        variants: [
          { sku: 'DEMO-QFX-PHN-FLT', title: 'Flat Display (30 min)', mrp: 499, price: 349, stock: 30 },
          { sku: 'DEMO-QFX-PHN-CRV', title: 'Curved Display (30 min)', mrp: 799, price: 599, stock: 15 },
        ],
      },
      {
        slug: 'home-wifi-mesh-tuning',
        title: 'Demo Home Wi-Fi Mesh Setup & Deadzone Fix',
        description: 'Router channel optimization and dual-node mesh placement (WYNKIE Demo).',
        serviceDurationMinutes: 60,
        serviceLocationType: 'AT_CUSTOMER',
        variants: [
          { sku: 'DEMO-QFX-WIF-1', title: 'Single Router Tuning', mrp: 599, price: 449, stock: 18 },
          { sku: 'DEMO-QFX-WIF-2', title: 'Multi-Node Mesh Setup', mrp: 999, price: 799, stock: 10 },
        ],
      },
    ],
  },

  // RENTAL (2)
  {
    key: 'rental-1',
    vertical: 'RENTAL',
    slug: 'wynkie-demo-rental-camera',
    legalName: 'WYNKIE Demo Gear & Camera Rentals',
    tradeName: 'WYNKIE Demo Gear & Camera Rentals',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Mumbai',
    state: 'Maharashtra',
    postalCode: '400050',
    listings: [
      {
        slug: 'mirrorless-4k-camera-kit',
        title: 'Demo Mirrorless 4K Creator Camera Kit',
        description: 'Full-frame mirrorless body + 24-70mm f/2.8 lens + 2 batteries (WYNKIE Demo).',
        rentalDeposit: 5000,
        variants: [
          { sku: 'DEMO-RNT-CAM-1D', title: '24-Hour Rental', mrp: 2200, price: 1799, stock: 5 },
          { sku: 'DEMO-RNT-CAM-3D', title: 'Weekend 3-Day Pack', mrp: 5900, price: 4799, stock: 3 },
        ],
      },
      {
        slug: 'wireless-lavalier-mic-set',
        title: 'Demo Dual Wireless Lavalier Mic Kit',
        description: 'Two-person crystal-clear wireless audio kit with charging case (WYNKIE Demo).',
        rentalDeposit: 1500,
        variants: [
          { sku: 'DEMO-RNT-MIC-1D', title: '24-Hour Rental', mrp: 650, price: 499, stock: 8 },
          { sku: 'DEMO-RNT-MIC-3D', title: '3-Day Rental', mrp: 1750, price: 1299, stock: 4 },
        ],
      },
      {
        slug: 'portable-bi-color-led-light',
        title: 'Demo 60W Bi-Color Studio LED Light + Stand',
        description: 'Compact CRI 96+ video light with softbox and tripod stand (WYNKIE Demo).',
        rentalDeposit: 2000,
        variants: [
          { sku: 'DEMO-RNT-LED-1D', title: '24-Hour Rental', mrp: 800, price: 649, stock: 6 },
          { sku: 'DEMO-RNT-LED-7D', title: 'Weekly Rental', mrp: 4500, price: 3499, stock: 3 },
        ],
      },
    ],
  },
  {
    key: 'rental-2',
    vertical: 'RENTAL',
    slug: 'wynkie-demo-rental-mobility',
    legalName: 'WYNKIE Demo Mobility & Outdoor Rentals',
    tradeName: 'WYNKIE Demo Mobility Rentals',
    status: 'ACTIVE',
    verificationStatus: 'DEMO_ONLY',
    isVerified: false,
    city: 'Noida',
    state: 'Uttar Pradesh',
    postalCode: '201301',
    listings: [
      {
        slug: 'city-hybrid-bicycle',
        title: 'Demo 21-Speed City Hybrid Bicycle',
        description: 'Lightweight alloy frame hybrid bicycle with helmet & lock (WYNKIE Demo).',
        rentalDeposit: 1500,
        variants: [
          { sku: 'DEMO-RNT-BYK-1D', title: 'Full Day (24h)', mrp: 450, price: 349, stock: 10 },
          { sku: 'DEMO-RNT-BYK-7D', title: 'Weekly Pass (7d)', mrp: 2400, price: 1799, stock: 5 },
        ],
      },
      {
        slug: 'camping-2person-tent-kit',
        title: 'Demo Waterproof 2-Person Camping Tent Kit',
        description: 'Quick-pitch dome tent with two sleeping mats (WYNKIE Demo).',
        rentalDeposit: 2000,
        variants: [
          { sku: 'DEMO-RNT-TNT-2D', title: 'Weekend (2 Days)', mrp: 950, price: 749, stock: 7 },
          { sku: 'DEMO-RNT-TNT-5D', title: '5-Day Trek Pack', mrp: 2100, price: 1599, stock: 4 },
        ],
      },
      {
        slug: 'portable-power-station-300w',
        title: 'Demo 300W Portable Lithium Power Station',
        description: 'AC + USB-C PD backup power station for shoots & camping (WYNKIE Demo).',
        rentalDeposit: 3000,
        variants: [
          { sku: 'DEMO-RNT-PWR-1D', title: '24-Hour Rental', mrp: 750, price: 599, stock: 6 },
          { sku: 'DEMO-RNT-PWR-3D', title: '3-Day Rental', mrp: 1999, price: 1499, stock: 3 },
        ],
      },
    ],
  },
];

function extractSupabaseProjectRef(urlStr) {
  if (!urlStr) return null;
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    const m = host.match(/^([a-z0-9]+)\.supabase\.co$/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function validateDemoSeedExecution({ env = process.env, argv = process.argv.slice(2) } = {}) {
  const apply = argv.includes('--apply') || env.DEMO_SEED_APPLY === 'true';
  const confirmProdFlag =
    argv.includes('--confirm-production') ||
    env.DEMO_SEED_CONFIRM_PRODUCTION === 'I_UNDERSTAND_DEMO_SEED_PRODUCTION_WRITES';

  const dbUrl = String(env.DATABASE_URL || '');
  const supaUrl = String(env.SUPABASE_URL || '');
  const expectedRef = String(env.EXPECTED_SUPABASE_PROJECT_REF || '').trim();

  if (expectedRef) {
    const supaRef = extractSupabaseProjectRef(supaUrl);
    if (supaUrl && supaRef && supaRef !== expectedRef) {
      throw new Error(`ABORT: SUPABASE_URL project ref (${supaRef}) does not match EXPECTED_SUPABASE_PROJECT_REF (${expectedRef})`);
    }
    if (dbUrl && !dbUrl.includes(expectedRef)) {
      throw new Error(`ABORT: DATABASE_URL does not target EXPECTED_SUPABASE_PROJECT_REF (${expectedRef})`);
    }
  }

  const isProdTarget =
    env.NODE_ENV === 'production' ||
    dbUrl.includes('supabase.com') ||
    dbUrl.includes(EXPECTED_PROD_REF) ||
    supaUrl.includes(EXPECTED_PROD_REF);

  if (apply && isProdTarget) {
    if (env.DEMO_SEED_PRODUCTION_ENABLED !== 'true') {
      throw new Error('ABORT: Production demo seed refused. DEMO_SEED_PRODUCTION_ENABLED=true is required.');
    }
    if (!confirmProdFlag) {
      throw new Error(
        'ABORT: Production demo seed refused. DEMO_SEED_CONFIRM_PRODUCTION=I_UNDERSTAND_DEMO_SEED_PRODUCTION_WRITES is required.'
      );
    }
    if (expectedRef !== EXPECTED_PROD_REF) {
      throw new Error(`ABORT: EXPECTED_SUPABASE_PROJECT_REF must equal ${EXPECTED_PROD_REF} for production seed.`);
    }
    if (!supaUrl.includes(EXPECTED_PROD_REF) || !dbUrl.includes(EXPECTED_PROD_REF)) {
      throw new Error(`ABORT: Both SUPABASE_URL and DATABASE_URL must target ${EXPECTED_PROD_REF}.`);
    }
  }

  return {
    dryRun: !apply,
    apply,
    isProdTarget,
    expectedRef: expectedRef || (isProdTarget ? EXPECTED_PROD_REF : 'local'),
  };
}

function collectConfiguredOwnerEmails(env = process.env) {
  const emails = [];
  const seen = new Set();
  const pushEmail = (raw) => {
    const normalized = String(raw || '').trim().toLowerCase();
    if (!normalized || !normalized.includes('@') || seen.has(normalized)) return;
    seen.add(normalized);
    emails.push(normalized);
  };
  pushEmail(env.DEMO_PRIMARY_VENDOR_EMAIL);
  String(env.DEMO_VENDOR_OWNER_EMAILS || '')
    .split(',')
    .forEach(pushEmail);
  return emails;
}

async function resolveOwnerIdentities({ ownerEmails, supabaseAdmin, prisma }) {
  const resolved = new Map();
  const missingOwnerIdentities = [];

  // Build map from Supabase Auth (never creates ghost Users, never overwrites passwords)
  const supaByEmail = new Map();
  if (supabaseAdmin?.auth?.admin?.listUsers) {
    let page = 1;
    while (page <= 10) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
      if (error || !data?.users?.length) break;
      for (const u of data.users) {
        if (u?.email) supaByEmail.set(String(u.email).trim().toLowerCase(), u);
      }
      if (data.users.length < 200) break;
      page += 1;
    }
  }

  for (const email of ownerEmails) {
    const supaUser = supaByEmail.get(email) || null;
    if (supaUser?.id) {
      resolved.set(email, {
        email,
        authUuid: supaUser.id,
        displayName: supaUser.user_metadata?.display_name || supaUser.user_metadata?.full_name || email.split('@')[0],
      });
      continue;
    }
    // Check if canonical User + AuthIdentity already exists in DB (for offline/disposable test runs)
    if (prisma?.user?.findUnique) {
      const existingUser = await prisma.user.findUnique({ where: { email } }).catch(() => null);
      if (existingUser?.id) {
        resolved.set(email, {
          email,
          authUuid: existingUser.id,
          displayName: existingUser.displayName || email.split('@')[0],
        });
        continue;
      }
    }
    missingOwnerIdentities.push(email);
  }

  return { resolved, missingOwnerIdentities };
}

async function runDemoSeed({
  prisma,
  supabaseAdmin = null,
  env = process.env,
  argv = process.argv.slice(2),
} = {}) {
  const runId = `demo-seed-${new Date().toISOString()}-${crypto.randomUUID().slice(0, 8)}`;
  const execution = validateDemoSeedExecution({ env, argv });
  const configuredEmails = collectConfiguredOwnerEmails(env);
  const { resolved, missingOwnerIdentities } = await resolveOwnerIdentities({
    ownerEmails: configuredEmails,
    supabaseAdmin,
    prisma,
  });

  const verticalCoverage = {};
  for (const v of DEMO_VERTICAL_VENDORS) {
    verticalCoverage[v.vertical] = (verticalCoverage[v.vertical] || 0) + 1;
  }

  // Validate unique Auth UUIDs across all resolved owners
  const seenAuthUuids = new Set();
  const duplicateAuthUuids = [];
  for (const [email, identity] of resolved.entries()) {
    if (seenAuthUuids.has(identity.authUuid)) {
      duplicateAuthUuids.push({ email, authUuid: identity.authUuid });
    }
    seenAuthUuids.add(identity.authUuid);
  }

  // Validate no resolved owner already owns an incompatible non-demo Vendor profile
  const incompatibleOwners = [];
  if (prisma?.vendorMembership?.findMany) {
    for (const [email, identity] of resolved.entries()) {
      const memberships = await prisma.vendorMembership
        .findMany({
          where: { userId: identity.authUuid },
          include: { vendor: { select: { slug: true } }, vendorRole: { select: { roleCode: true } } },
        })
        .catch(() => []);
      const nonDemoOwned = (memberships || []).find(
        (m) =>
          m?.vendor &&
          (!m.vendorRole || m.vendorRole.roleCode === 'VENDOR_OWNER') &&
          !String(m.vendor.slug || '').startsWith('wynkie-demo-')
      );
      if (nonDemoOwned) {
        incompatibleOwners.push({ email, authUuid: identity.authUuid, existingSlug: nonDemoOwned.vendor.slug });
      }
    }
  }

  // Enforce complete 12-vendor coverage (12 distinct verified owners) before ANY write
  const missingCount = Math.max(0, DEMO_VERTICAL_VENDORS.length - resolved.size);
  if (
    configuredEmails.length < DEMO_VERTICAL_VENDORS.length ||
    missingOwnerIdentities.length > 0 ||
    missingCount > 0 ||
    duplicateAuthUuids.length > 0 ||
    incompatibleOwners.length > 0
  ) {
    const reasons = [];
    if (configuredEmails.length < DEMO_VERTICAL_VENDORS.length) {
      reasons.push(`Need ${DEMO_VERTICAL_VENDORS.length} distinct owner emails (got ${configuredEmails.length})`);
    }
    if (missingOwnerIdentities.length > 0) {
      reasons.push(`Missing verified Auth identities for: ${missingOwnerIdentities.join(', ')}`);
    }
    if (duplicateAuthUuids.length > 0) {
      reasons.push(`Duplicate Auth UUIDs detected: ${duplicateAuthUuids.map((d) => d.email).join(', ')}`);
    }
    if (incompatibleOwners.length > 0) {
      reasons.push(`Incompatible non-demo Vendor already owned by: ${incompatibleOwners.map((o) => o.email).join(', ')}`);
    }
    throw new Error(
      `ABORT: Demo seed requires ${DEMO_VERTICAL_VENDORS.length} distinct verified owner identities (2 per vertical: ${JSON.stringify(verticalCoverage)}). ${reasons.join(' | ')}`
    );
  }

  const summary = {
    runId,
    seedVersion: SEED_VERSION,
    dryRun: execution.dryRun,
    isProdTarget: execution.isProdTarget,
    expectedRef: execution.expectedRef,
    configuredOwnerEmailsCount: configuredEmails.length,
    resolvedOwnersCount: resolved.size,
    missingOwnerIdentities: [],
    totalPlannedVendors: DEMO_VERTICAL_VENDORS.length,
    created: { vendors: 0, branches: 0, categories: 0, listings: 0, variants: 0 },
    updated: { vendors: 0, branches: 0, categories: 0, listings: 0, variants: 0 },
    verticalCoverage,
  };

  const assignedEmails = Array.from(resolved.keys());
  const vendorPlans = DEMO_VERTICAL_VENDORS.map((vendorDef, idx) => ({
    vendorDef,
    ownerIdentity: resolved.get(assignedEmails[idx]),
    index: idx + 1,
  }));

  if (execution.dryRun) {
    return summary;
  }

  // Ensure VENDOR_OWNER role exists
  let ownerRole = await prisma.vendorRole.findFirst({
    where: { roleCode: 'VENDOR_OWNER', vendorId: null },
  });
  if (!ownerRole) {
    ownerRole = await prisma.vendorRole.create({
      data: {
        roleCode: 'VENDOR_OWNER',
        name: 'Vendor Business Owner',
        isOwnerRole: true,
        isActive: true,
      },
    });
  }

  for (const plan of vendorPlans) {
    const { vendorDef, ownerIdentity, index } = plan;

    await prisma.$transaction(async (tx) => {
      // Ensure canonical User exists bound to the verified Auth UUID (never ghost User)
      let user = await tx.user.findUnique({ where: { id: ownerIdentity.authUuid } }).catch(() => null);
      if (!user) {
        user = await tx.user.create({
          data: {
            id: ownerIdentity.authUuid,
            email: ownerIdentity.email,
            displayName: ownerIdentity.displayName,
            emailVerified: true,
            isActive: true,
          },
        });
      }

      // Check existing vendor by deterministic demo slug (only wynkie-demo- slug identifies demo)
      let vendor = await tx.vendor.findUnique({ where: { slug: vendorDef.slug } });
      if (!vendor) {
        vendor = await tx.vendor.create({
          data: {
            legalName: vendorDef.legalName,
            tradeName: vendorDef.tradeName,
            slug: vendorDef.slug,
            businessType: vendorDef.vertical,
            status: vendorDef.status,
            verificationStatus: vendorDef.verificationStatus,
            isVerified: vendorDef.isVerified,
            primaryContactName: ownerIdentity.displayName,
            primaryContactEmail: ownerIdentity.email,
            primaryContactPhone: `+9198000001${String(index).padStart(2, '0')}`,
          },
        });
        summary.created.vendors += 1;
      } else {
        vendor = await tx.vendor.update({
          where: { id: vendor.id },
          data: {
            tradeName: vendorDef.tradeName,
            businessType: vendorDef.vertical,
          },
        });
        summary.updated.vendors += 1;
      }

      // Attach owner membership idempotently
      await tx.vendorMembership.upsert({
        where: { userId_vendorId: { userId: user.id, vendorId: vendor.id } },
        update: { status: 'ACTIVE', isAllBranches: true },
        create: {
          userId: user.id,
          vendorId: vendor.id,
          vendorRoleId: ownerRole.id,
          status: 'ACTIVE',
          isAllBranches: true,
          joinedAt: new Date(),
        },
      });

      // Seed 2 deterministic branches
      for (const bIdx of [1, 2]) {
        const branchCode = `DEMO-BR-${index}-${bIdx}`;
        const existingBranch = await tx.vendorBranch.findFirst({
          where: { vendorId: vendor.id, code: branchCode },
        });
        if (!existingBranch) {
          await tx.vendorBranch.create({
            data: {
              vendorId: vendor.id,
              name: `${vendorDef.tradeName} — Branch ${bIdx}`,
              code: branchCode,
              addressLine1: `Plot ${index * 10 + bIdx}, Demo Commercial Hub`,
              city: vendorDef.city,
              state: vendorDef.state,
              postalCode: vendorDef.postalCode,
              latitude: 28.6139 + bIdx * 0.01,
              longitude: 77.209 + bIdx * 0.01,
              isPrimary: bIdx === 1,
              isActive: vendorDef.status === 'ACTIVE',
              isPickupEnabled: true,
              isDeliveryEnabled: true,
              deliveryRadiusKm: 8,
            },
          });
          summary.created.branches += 1;
        } else {
          summary.updated.branches += 1;
        }
      }

      // Seed 3 deterministic categories + 3 listings with variants
      for (let lIdx = 0; lIdx < vendorDef.listings.length; lIdx += 1) {
        const listingDef = vendorDef.listings[lIdx];
        const catSlug = `wynkie-demo-cat-${vendorDef.vertical.toLowerCase()}-${lIdx + 1}`;
        let category = await tx.category.findUnique({ where: { slug: catSlug } });
        if (!category) {
          category = await tx.category.create({
            data: {
              name: `Demo ${vendorDef.vertical.replace('_', ' ')} ${lIdx + 1}`,
              slug: catSlug,
              depth: 1,
              isActive: true,
            },
          });
          summary.created.categories += 1;
        } else {
          summary.updated.categories += 1;
        }

        const existingListing = await tx.vendorListing.findUnique({
          where: { vendorId_slug: { vendorId: vendor.id, slug: listingDef.slug } },
        });
        let listing = existingListing;
        if (!listing) {
          listing = await tx.vendorListing.create({
            data: {
              vendorId: vendor.id,
              categoryId: category.id,
              title: listingDef.title,
              slug: listingDef.slug,
              description: listingDef.description,
              listingStatus: vendorDef.status === 'ACTIVE' ? 'PUBLISHED' : 'DRAFT',
              isAvailableOnline: vendorDef.status === 'ACTIVE',
              isAvailablePos: vendorDef.status === 'ACTIVE',
              publishedAt: vendorDef.status === 'ACTIVE' ? new Date() : null,
            },
          });
          summary.created.listings += 1;
        } else {
          summary.updated.listings += 1;
        }

        for (const variantDef of listingDef.variants) {
          const existingVar = await tx.listingVariant.findFirst({
            where: { listingId: listing.id, vendorSku: variantDef.sku },
          });
          if (!existingVar) {
            await tx.listingVariant.create({
              data: {
                listingId: listing.id,
                vendorSku: variantDef.sku,
                variantTitle: variantDef.title,
                currency: 'INR',
                mrp: variantDef.mrp,
                sellingPrice: variantDef.price,
                isActive: variantDef.stock > 0,
              },
            });
            summary.created.variants += 1;
          } else {
            summary.updated.variants += 1;
          }
        }
      }
    });
  }

  return summary;
}

if (require.main === module) {
  require('dotenv').config();
  const { getPrismaClient } = require('../src/infrastructure/prisma/client');
  const { createClient } = require('@supabase/supabase-js');
  const prisma = getPrismaClient();
  const supabaseAdmin =
    process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
      ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
          auth: { autoRefreshToken: false, persistSession: false },
        })
      : null;

  runDemoSeed({ prisma, supabaseAdmin })
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      return prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error(err.message);
      await prisma.$disconnect().catch(() => {});
      process.exit(1);
    });
}

module.exports = {
  DEMO_VERTICAL_VENDORS,
  EXPECTED_PROD_REF,
  SEED_VERSION,
  validateDemoSeedExecution,
  collectConfiguredOwnerEmails,
  resolveOwnerIdentities,
  runDemoSeed,
};
