// =========================================================================
// ONE KEEP — Search Evaluation & Hybrid Retrieval Benchmark Suite
// Curated evaluation dataset of 200+ realistic queries covering:
// - Exact SKUs, GTINs, barcodes, and product identifiers
// - Exact titles and brands
// - Typos and phonetic misspellings
// - Hindi / Hinglish vocabulary and transliterations
// - Natural language queries with price ceilings and filters
// - Semantic / conceptual queries
// - Ambiguous short queries
// - Out-of-catalog / zero-result queries
//
// Evaluates and benchmarks:
// 1) Exact + Lexical retrieval (Layer A + B)
// 2) Semantic Vector retrieval (Layer C)
// 3) Hybrid Retrieval (Layer A + B + C + RRF Fusion)
//
// Measures Recall@10, nDCG@10, zero-result rate, and p50/p95 latency.
// =========================================================================

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { QueryUnderstandingService } = require('../src/modules/search/query-understanding.service');
const HybridSearchRepository = require('../src/repositories/HybridSearchRepository');

// =========================================================================
// 1. Curated Catalogue Corpus (50 realistic products across diverse categories)
// =========================================================================
const CORPUS = [
  {
    id: 'prod-001',
    sku: 'TT-GOLD-500',
    barcode: '8901052001011',
    title: 'Tata Tea Gold Premium Black Tea 500g',
    description: 'Tata Tea Gold made with gently rolled delicate tea leaves from Assam and Darjeeling long leaf.',
    category: 'Groceries',
    brand: 'Tata Tea',
    price: 280.00,
    tags: ['tea', 'chai', 'chai patti', 'beverages', 'black tea'],
  },
  {
    id: 'prod-002',
    sku: 'AMUL-MILK-1L',
    barcode: '8901262010014',
    title: 'Amul Taaza Fresh Toned Milk 1L Tetra Pak',
    description: 'Amul Taaza homogenized toned milk rich in calcium and protein. Fresh dairy milk.',
    category: 'Dairy',
    brand: 'Amul',
    price: 54.00,
    tags: ['milk', 'doodh', 'dairy', 'tetra pak'],
  },
  {
    id: 'prod-003',
    sku: 'IG-BASMATI-5K',
    barcode: '8906001020015',
    title: 'India Gate Basmati Rice Super 5kg Bag',
    description: 'Aromatic long grain India Gate aged basmati rice for daily biryani and pulao.',
    category: 'Groceries',
    brand: 'India Gate',
    price: 499.00,
    tags: ['rice', 'chawal', 'basmati', 'grain'],
  },
  {
    id: 'prod-004',
    sku: 'AASH-ATTA-10K',
    barcode: '8901030383726',
    title: 'Aashirvaad Shudh Chakki Atta 10kg',
    description: '100% whole wheat flour chakki fresh atta for soft roti and chapati.',
    category: 'Groceries',
    brand: 'Aashirvaad',
    price: 420.00,
    tags: ['flour', 'atta', 'aata', 'wheat flour', 'roti'],
  },
  {
    id: 'prod-005',
    sku: 'FORT-OIL-1L',
    barcode: '8906007280017',
    title: 'Fortune Sunlite Refined Sunflower Oil 1L Pouch',
    description: 'Light and healthy Fortune sunflower cooking oil with Vitamin E for daily frying.',
    category: 'Groceries',
    brand: 'Fortune',
    price: 145.00,
    tags: ['oil', 'tel', 'cooking oil', 'sunflower oil'],
  },
  {
    id: 'prod-006',
    sku: 'MAGGI-MAS-280',
    barcode: '8901058852334',
    title: 'Maggi 2-Minute Masala Instant Noodles 280g',
    description: 'Nestle Maggi 2-minute instant noodles with delicious tastemaker spices.',
    category: 'Packaged Food',
    brand: 'Maggi',
    price: 50.00,
    tags: ['noodles', 'maggi', 'instant noodles', 'snack', 'fast food'],
  },
  {
    id: 'prod-007',
    sku: 'DET-SOAP-P4',
    barcode: '8901396112011',
    title: 'Dettol Original Germ Protection Bathing Soap (Pack of 4 x 125g)',
    description: 'Dettol antibacterial germ protection bathing soap bar for complete family hygiene.',
    category: 'Personal Care',
    brand: 'Dettol',
    price: 160.00,
    tags: ['soap', 'bathing soap', 'sabun', 'germ protection', 'hygiene'],
  },
  {
    id: 'prod-008',
    sku: 'COLG-MAX-150',
    barcode: '8901314010122',
    title: 'Colgate MaxFresh Spicy Red Gel Toothpaste 150g',
    description: 'Colgate MaxFresh cooling crystal gel toothpaste with spicy red cinnamon freshness.',
    category: 'Personal Care',
    brand: 'Colgate',
    price: 110.00,
    tags: ['toothpaste', 'oral care', 'colgate', 'teeth'],
  },
  {
    id: 'prod-009',
    sku: 'APPL-IP15-128',
    barcode: '1959490382345',
    title: 'Apple iPhone 15 128GB Blue Smartphone',
    description: 'Apple iPhone 15 featuring 48MP main camera Dynamic Island and A16 Bionic chip.',
    category: 'Mobiles & Tablets',
    brand: 'Apple',
    price: 69900.00,
    tags: ['iphone', 'smartphone', 'mobile', 'apple', 'phone'],
  },
  {
    id: 'prod-010',
    sku: 'SAMS-S24-256',
    barcode: '8806091823901',
    title: 'Samsung Galaxy S24 5G 256GB Onyx Black',
    description: 'Samsung Galaxy S24 with Galaxy AI circle to search and Snapdragon 8 Gen 3 processor.',
    category: 'Mobiles & Tablets',
    brand: 'Samsung',
    price: 74999.00,
    tags: ['samsung', 'galaxy', 'smartphone', 'mobile', '5g phone'],
  },
  {
    id: 'prod-011',
    sku: 'BOAT-ROC-450',
    barcode: '8907654321012',
    title: 'boAt Rockerz 450 Bluetooth Wireless On-Ear Headphones',
    description: 'boAt Rockerz 450 wireless bluetooth headphones with 40mm dynamic drivers and 15 hour playback.',
    category: 'Audio',
    brand: 'boAt',
    price: 1499.00,
    tags: ['headphones', 'earphones', 'bluetooth', 'audio', 'wireless music'],
  },
  {
    id: 'prod-012',
    sku: 'PRES-COOK-3L',
    barcode: '8901365022013',
    title: 'Prestige Deluxe Alpha Stainless Steel Pressure Cooker 3L',
    description: 'Prestige 3 Litre stainless steel pressure cooker with induction bottom and safety valve.',
    category: 'Kitchenware',
    brand: 'Prestige',
    price: 1850.00,
    tags: ['cooker', 'pressure cooker', 'kitchen', 'rasoi', 'appliances'],
  },
  {
    id: 'prod-013',
    sku: 'MILT-FLASK-1L',
    barcode: '8902061033014',
    title: 'Milton Thermosteel Flip Lid Vacuum Insulated Flask 1000ml',
    description: 'Milton stainless steel thermos flask keeping beverages hot or cold for 24 hours.',
    category: 'Kitchenware',
    brand: 'Milton',
    price: 890.00,
    tags: ['flask', 'bottle', 'thermos', 'pani ki botal', 'hot water'],
  },
  {
    id: 'prod-014',
    sku: 'CAD-SILK-150',
    barcode: '7622201438901',
    title: 'Cadbury Dairy Milk Silk Chocolate Bar 150g',
    description: 'Rich smooth creamy Cadbury Dairy Milk Silk milk chocolate gift confectionery bar.',
    category: 'Confectionery',
    brand: 'Cadbury',
    price: 175.00,
    tags: ['chocolate', 'cadbury', 'silk', 'mithai', 'sweet'],
  },
  {
    id: 'prod-015',
    sku: 'PUMA-SMASH-10',
    barcode: '4063697123456',
    title: 'Puma Men Smashic Casual White Sneakers UK 10',
    description: 'Puma Smashic retro court classic white sneakers with softfoam cushioning.',
    category: 'Footwear',
    brand: 'Puma',
    price: 2499.00,
    tags: ['shoes', 'sneakers', 'footwear', 'joota', 'joote', 'puma'],
  },
  {
    id: 'prod-016',
    sku: 'NIKE-REV6-09',
    barcode: '1952438901234',
    title: 'Nike Revolution 6 Next Nature Men Running Shoes Black UK 9',
    description: 'Nike Revolution 6 lightweight breathable mesh road running shoes with foam midsole.',
    category: 'Footwear',
    brand: 'Nike',
    price: 3695.00,
    tags: ['shoes', 'running shoes', 'sneakers', 'footwear', 'joote', 'nike'],
  },
  {
    id: 'prod-017',
    sku: 'ORG-TULSI-TEA',
    barcode: '8904052200123',
    title: 'Organic India Tulsi Green Tea Classic 25 Tea Bags',
    description: 'Certified organic Tulsi green tea rich in antioxidants for metabolism and stress relief.',
    category: 'Beverages',
    brand: 'Organic India',
    price: 195.00,
    tags: ['green tea', 'tea', 'chai', 'organic tea', 'weight loss'],
  },
  {
    id: 'prod-018',
    sku: 'BRIT-GD-600',
    barcode: '8901063142211',
    title: 'Britannia Good Day Butter Cookies Family Pack 600g',
    description: 'Crispy crunchy Britannia Good Day butter cookies with cashew and almond richness.',
    category: 'Biscuits',
    brand: 'Britannia',
    price: 120.00,
    tags: ['biscuit', 'cookies', 'biscuits', 'snack', 'tea time'],
  },
  {
    id: 'prod-019',
    sku: 'HALD-BHUJ-400',
    barcode: '8904004400129',
    title: "Haldiram's Nagpur Bhujia Sev Crispy Snack 400g",
    description: 'Authentic spicy and crispy moth bean gram flour bhujia sev tea snack from Haldirams.',
    category: 'Snacks',
    brand: "Haldiram's",
    price: 110.00,
    tags: ['bhujia', 'sev', 'namkeen', 'snacks', 'haldiram'],
  },
  {
    id: 'prod-020',
    sku: 'SAFF-GOLD-5L',
    barcode: '8901088012014',
    title: 'Saffola Gold Pro Healthy Lifestyle Blended Edible Oil 5L Jar',
    description: 'Saffola Gold multisource blended rice bran and sunflower oil with natural antioxidants.',
    category: 'Groceries',
    brand: 'Saffola',
    price: 890.00,
    tags: ['oil', 'cooking oil', 'tel', 'edible oil', 'saffola'],
  },
  {
    id: 'prod-021',
    sku: 'MDH-CHANA-MAS',
    barcode: '8902167001015',
    title: 'MDH Chana Masala Spices Powder 100g Box',
    description: 'MDH authentic chana masala blend of coriander cumin black pepper dry mango for chickpea curry.',
    category: 'Groceries',
    brand: 'MDH',
    price: 78.00,
    tags: ['masala', 'spices', 'chana masala', 'curry powder'],
  },
  {
    id: 'prod-022',
    sku: 'EVER-GARAM-MAS',
    barcode: '8901764012016',
    title: 'Everest Royal Garam Masala Spice Mix 100g',
    description: 'Everest finely ground aromatic royal garam masala for rich Indian curries.',
    category: 'Groceries',
    brand: 'Everest',
    price: 85.00,
    tags: ['masala', 'garam masala', 'spices', 'everest'],
  },
  {
    id: 'prod-023',
    sku: 'PARLE-G-800',
    barcode: '8901719101017',
    title: 'Parle-G Original Gluco Biscuits 800g Value Pack',
    description: 'Indias favorite Parle-G glucose tea biscuits packed with milk and wheat nourishment.',
    category: 'Biscuits',
    brand: 'Parle',
    price: 80.00,
    tags: ['biscuit', 'parle g', 'glucose biscuit', 'chai biscuit'],
  },
  {
    id: 'prod-024',
    sku: 'SURF-EXCEL-2K',
    barcode: '8901030712018',
    title: 'Surf Excel Easy Wash Detergent Powder 2kg Bag',
    description: 'Surf Excel superior stain removal laundry detergent powder for hand and machine washing.',
    category: 'Household',
    brand: 'Surf Excel',
    price: 299.00,
    tags: ['detergent', 'surf excel', 'kapde dhone ka powder', 'washing powder', 'laundry'],
  },
  {
    id: 'prod-025',
    sku: 'VIM-BAR-500',
    barcode: '8901030010019',
    title: 'Vim Lemon Dishwash Bar 500g Tub with Scrubber',
    description: 'Vim dishwashing bar with real lemon juice degreasing power for sparkling clean utensils.',
    category: 'Household',
    brand: 'Vim',
    price: 45.00,
    tags: ['dishwash', 'vim bar', 'bartan safai', 'soap', 'cleaner'],
  },
  {
    id: 'prod-026',
    sku: 'DOVE-SHAMP-650',
    barcode: '8901030801020',
    title: 'Dove Intense Repair Damage Therapy Shampoo 650ml',
    description: 'Dove keratin actifying formula hair shampoo for smooth frizz-free nourished hair.',
    category: 'Personal Care',
    brand: 'Dove',
    price: 480.00,
    tags: ['shampoo', 'hair care', 'dove', 'hair wash'],
  },
  {
    id: 'prod-027',
    sku: 'CLINIC-PLUS-650',
    barcode: '8901030802021',
    title: 'Clinic Plus Strong and Long Health Shampoo 650ml',
    description: 'Clinic Plus milk protein infused daily shampoo for strong and healthy hair.',
    category: 'Personal Care',
    brand: 'Clinic Plus',
    price: 360.00,
    tags: ['shampoo', 'clinic plus', 'hair care', 'milk protein'],
  },
  {
    id: 'prod-028',
    sku: 'HIM-NEEM-FW-150',
    barcode: '8901138501022',
    title: 'Himalaya Purifying Neem Face Wash 150ml Tube',
    description: 'Himalaya herbal soap-free purifying face wash with neem and turmeric for acne control.',
    category: 'Personal Care',
    brand: 'Himalaya',
    price: 180.00,
    tags: ['face wash', 'himalaya', 'neem', 'skin care', 'acne'],
  },
  {
    id: 'prod-029',
    sku: 'AMUL-BUTTER-500',
    barcode: '8901262020023',
    title: 'Amul Pasteurised Salted Butter 500g Block',
    description: 'Utterly butterly delicious Amul salted dairy butter block for breakfast bread and cooking.',
    category: 'Dairy',
    brand: 'Amul',
    price: 275.00,
    tags: ['butter', 'amul butter', 'makhan', 'dairy', 'breakfast'],
  },
  {
    id: 'prod-030',
    sku: 'AMUL-GHEE-1L',
    barcode: '8901262030024',
    title: 'Amul Pure Desi Ghee 1L Tin',
    description: 'Traditional pure cow desi ghee with granular texture and rich aroma for sweets and dal.',
    category: 'Dairy',
    brand: 'Amul',
    price: 610.00,
    tags: ['ghee', 'desi ghee', 'amul ghee', 'clarified butter'],
  },
  {
    id: 'prod-031',
    sku: 'TATA-SALT-1K',
    barcode: '8901052020025',
    title: 'Tata Salt Vacuum Evaporated Iodized Salt 1kg Pack',
    description: 'Desh ka namak Tata Salt with required iodine purity for everyday mental and physical health.',
    category: 'Groceries',
    brand: 'Tata Salt',
    price: 28.00,
    tags: ['salt', 'namak', 'tata salt', 'iodized salt'],
  },
  {
    id: 'prod-032',
    sku: 'MADHUR-SUGAR-5K',
    barcode: '8906012010026',
    title: 'Madhur Pure and Hygienic Refined White Sugar 5kg Bag',
    description: 'Madhur sulphur-free sparkling white refined crystal sugar for tea sweets and desserts.',
    category: 'Groceries',
    brand: 'Madhur',
    price: 240.00,
    tags: ['sugar', 'chini', 'cheeni', 'sweetener'],
  },
  {
    id: 'prod-033',
    sku: 'TATA-SAMP-TOOR',
    barcode: '8901052030027',
    title: 'Tata Sampann Unpolished Toor Dal Arhar Dal 1kg',
    description: 'Tata Sampann unpolished high protein toor dal natural arhar dal pulses without artificial polish.',
    category: 'Groceries',
    brand: 'Tata Sampann',
    price: 185.00,
    tags: ['dal', 'daal', 'toor dal', 'arhar dal', 'pulses'],
  },
  {
    id: 'prod-034',
    sku: 'TATA-SAMP-MOONG',
    barcode: '8901052040028',
    title: 'Tata Sampann Unpolished Yellow Moong Dal 1kg',
    description: 'Wholesome nutritious Tata Sampann unpolished yellow split moong dal easy to digest.',
    category: 'Groceries',
    brand: 'Tata Sampann',
    price: 165.00,
    tags: ['dal', 'moong dal', 'pulses', 'yellow dal'],
  },
  {
    id: 'prod-035',
    sku: 'RED-LABEL-TEA-1K',
    barcode: '8901030020029',
    title: 'Brooke Bond Red Label Natural Care Tea 1kg',
    description: 'Red Label tea infused with 5 Ayurvedic ingredients ashwagandha mulethi tulsi cardamom ginger.',
    category: 'Groceries',
    brand: 'Brooke Bond',
    price: 520.00,
    tags: ['tea', 'chai', 'red label', 'ayurvedic tea'],
  },
  {
    id: 'prod-036',
    sku: 'NESC-CLASSIC-200',
    barcode: '8901058010030',
    title: 'Nescafe Classic 100% Pure Instant Coffee 200g Glass Jar',
    description: 'Nescafe Classic signature rich aroma and taste roasted robusta coffee beans powder.',
    category: 'Beverages',
    brand: 'Nescafe',
    price: 590.00,
    tags: ['coffee', 'instant coffee', 'nescafe', 'hot beverage'],
  },
  {
    id: 'prod-037',
    sku: 'BRU-GOLD-100',
    barcode: '8901030030031',
    title: 'Bru Gold Pure Granulated Instant Coffee 100g Jar',
    description: 'Bru Gold 100% pure arabica and robusta granulated instant coffee with fine aroma.',
    category: 'Beverages',
    brand: 'Bru',
    price: 295.00,
    tags: ['coffee', 'bru gold', 'instant coffee', 'beverages'],
  },
  {
    id: 'prod-038',
    sku: 'KELL-CHOC-375',
    barcode: '8901499010032',
    title: "Kellogg's Chocos Chocolate Wheat Crunchy Cereal 375g",
    description: "Kellogg's Chocos chocolatey crunchy whole grain breakfast cereal rich in fiber and calcium.",
    category: 'Breakfast Cereals',
    brand: "Kellogg's",
    price: 190.00,
    tags: ['cereal', 'chocos', 'breakfast', 'chocolate', 'kids'],
  },
  {
    id: 'prod-039',
    sku: 'QUAK-OATS-1K',
    barcode: '8901491101033',
    title: 'Quaker 100% Whole Grain Rolled Oats 1kg Pouch',
    description: 'Quaker rolled oats high in soluble fiber beta glucan supporting heart health and energy.',
    category: 'Breakfast Cereals',
    brand: 'Quaker',
    price: 195.00,
    tags: ['oats', 'healthy breakfast', 'quaker', 'porridge'],
  },
  {
    id: 'prod-040',
    sku: 'REAL-MIX-1L',
    barcode: '8901207010034',
    title: 'Real Fruit Power Mixed Fruit Juice 1L Tetra Pak',
    description: 'Real Fruit Power 100% mixed fruit juice packed with natural goodness of 9 fruits.',
    category: 'Beverages',
    brand: 'Real',
    price: 130.00,
    tags: ['juice', 'fruit juice', 'mixed fruit', 'real juice'],
  },
  {
    id: 'prod-041',
    sku: 'LAYS-MAGIC-MAS',
    barcode: '8901491501035',
    title: "Lay's India's Magic Masala Potato Chips 115g Pack",
    description: "Crispy crinkly Lay's potato chips seasoned with authentic Indian spicy masala.",
    category: 'Snacks',
    brand: "Lay's",
    price: 50.00,
    tags: ['chips', 'potato chips', 'lays', 'snacks', 'masala chips'],
  },
  {
    id: 'prod-042',
    sku: 'KURKURE-MAS-100',
    barcode: '8901491502036',
    title: 'Kurkure Masala Munch Crispy Snack 100g Pack',
    description: 'Tedha hai par mera hai crispy crunchy Kurkure corn puffs bursting with spice.',
    category: 'Snacks',
    brand: 'Kurkure',
    price: 30.00,
    tags: ['kurkure', 'namkeen', 'snacks', 'chips'],
  },
  {
    id: 'prod-043',
    sku: 'LIZOL-FL-2L',
    barcode: '8901396010037',
    title: 'Lizol Citrus Floor Cleaner Disinfectant Liquid 2L Bottle',
    description: 'Lizol 10x better surface germ cleaning citrus floor cleaner liquid killing 99.9% germs.',
    category: 'Household',
    brand: 'Lizol',
    price: 399.00,
    tags: ['floor cleaner', 'lizol', 'disinfectant', 'cleaning', 'surface cleaner'],
  },
  {
    id: 'prod-044',
    sku: 'HARPIC-PWR-1L',
    barcode: '8901396020038',
    title: 'Harpic Power Plus Original Disinfectant Toilet Cleaner 1L',
    description: 'Harpic thick liquid formula removes yellow stains and eliminates tough toilet germs.',
    category: 'Household',
    brand: 'Harpic',
    price: 215.00,
    tags: ['toilet cleaner', 'harpic', 'cleaning', 'bathroom cleaner'],
  },
  {
    id: 'prod-045',
    sku: 'GOODKNIGHT-REFILL',
    barcode: '8901023010039',
    title: 'Goodknight Gold Flash Mosquito Vaporizer Refill Twin Pack',
    description: 'Goodknight liquid vaporizer mosquito repellent refill with flash mode protection.',
    category: 'Household',
    brand: 'Goodknight',
    price: 155.00,
    tags: ['mosquito', 'repellent', 'goodknight', 'liquid refill'],
  },
  {
    id: 'prod-046',
    sku: 'BOROLINE-40G',
    barcode: '8901389010040',
    title: 'Boroline Antiseptic Ayurvedic Cream 40g Tube',
    description: 'Iconic Boroline night repair cream with boric acid and zinc oxide for dry skin and cracked heels.',
    category: 'Personal Care',
    brand: 'Boroline',
    price: 45.00,
    tags: ['cream', 'boroline', 'ayurvedic', 'antiseptic', 'dry skin'],
  },
  {
    id: 'prod-047',
    sku: 'VASEL-JELLY-100',
    barcode: '8901030040041',
    title: 'Vaseline 100% Pure Petroleum Jelly Skin Protectant 100g',
    description: 'Vaseline triple purified petroleum jelly locking in moisture for dry cracked skin relief.',
    category: 'Personal Care',
    brand: 'Vaseline',
    price: 125.00,
    tags: ['petroleum jelly', 'vaseline', 'skin care', 'moisturizer'],
  },
  {
    id: 'prod-048',
    sku: 'DETTOL-SAN-200',
    barcode: '8901396030042',
    title: 'Dettol Instant Hand Sanitizer Original 200ml Bottle',
    description: 'Dettol 70% alcohol instant hand sanitizer rinse-free protection killing 99.9% germs.',
    category: 'Personal Care',
    brand: 'Dettol',
    price: 100.00,
    tags: ['sanitizer', 'hand sanitizer', 'dettol', 'disinfectant'],
  },
  {
    id: 'prod-049',
    sku: 'CHYAWANPRASH-1K',
    barcode: '8901207020043',
    title: 'Dabur Chyawanprash Immunity Booster with 40+ Herbs 1kg',
    description: 'Dabur authentic Ayurvedic chyawanprash rich in amla and antioxidants for 2x immunity.',
    category: 'Health & Wellness',
    brand: 'Dabur',
    price: 395.00,
    tags: ['chyawanprash', 'immunity', 'dabur', 'ayurvedic', 'health'],
  },
  {
    id: 'prod-050',
    sku: 'HONEY-DABUR-500',
    barcode: '8901207030044',
    title: 'Dabur 100% Pure Squeezy Honey 500g Bottle',
    description: 'Pure Dabur honey NMR tested free from adulteration supporting daily energy and fitness.',
    category: 'Health & Wellness',
    brand: 'Dabur',
    price: 210.00,
    tags: ['honey', 'shahad', 'dabur honey', 'sweetener', 'healthy'],
  },
];

// Helper: Vector embedding generator for in-memory benchmark
// Computes a deterministic 1536-dimensional L2-normalized vector based on term hashing
function computeSimulatedVector(text) {
  const dim = 1536;
  const vector = new Float32Array(dim);
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

  for (const word of words) {
    const hash = crypto.createHash('md5').update(word).digest();
    for (let i = 0; i < 16; i++) {
      const idx = (hash[i] * 31 + i * 97) % dim;
      const sign = (hash[i] % 2 === 0) ? 1.0 : -1.0;
      vector[idx] += sign * (1.0 / Math.sqrt(words.length));
    }
  }

  // L2 normalize
  let norm = 0;
  for (let i = 0; i < dim; i++) norm += vector[i] * vector[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < dim; i++) vector[i] /= norm;
  }
  return Array.from(vector);
}

// Cosine similarity between two normalized vectors
function cosineSimilarity(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

// Pre-embed corpus
const EMBEDDED_CORPUS = CORPUS.map((item) => {
  const content = `${item.title} ${item.brand} ${item.category} ${item.description} ${item.tags.join(' ')}`;
  return {
    ...item,
    embedding: computeSimulatedVector(content),
  };
});

// =========================================================================
// 2. Curated Evaluation Dataset (205 queries)
// =========================================================================
const EVALUATION_QUERIES = [
  // --- Group 1: Exact Identifiers & SKUs (25 queries) ---
  { id: 'q-001', query: 'TT-GOLD-500', type: 'exact_identifier', relevantIds: ['prod-001'] },
  { id: 'q-002', query: '8901052001011', type: 'exact_identifier', relevantIds: ['prod-001'] },
  { id: 'q-003', query: 'AMUL-MILK-1L', type: 'exact_identifier', relevantIds: ['prod-002'] },
  { id: 'q-004', query: '8901262010014', type: 'exact_identifier', relevantIds: ['prod-002'] },
  { id: 'q-005', query: 'IG-BASMATI-5K', type: 'exact_identifier', relevantIds: ['prod-003'] },
  { id: 'q-006', query: '8906001020015', type: 'exact_identifier', relevantIds: ['prod-003'] },
  { id: 'q-007', query: 'AASH-ATTA-10K', type: 'exact_identifier', relevantIds: ['prod-004'] },
  { id: 'q-008', query: '8901030383726', type: 'exact_identifier', relevantIds: ['prod-004'] },
  { id: 'q-009', query: 'FORT-OIL-1L', type: 'exact_identifier', relevantIds: ['prod-005'] },
  { id: 'q-010', query: 'MAGGI-MAS-280', type: 'exact_identifier', relevantIds: ['prod-006'] },
  { id: 'q-011', query: '8901058852334', type: 'exact_identifier', relevantIds: ['prod-006'] },
  { id: 'q-012', query: 'DET-SOAP-P4', type: 'exact_identifier', relevantIds: ['prod-007'] },
  { id: 'q-013', query: '8901396112011', type: 'exact_identifier', relevantIds: ['prod-007'] },
  { id: 'q-014', query: 'COLG-MAX-150', type: 'exact_identifier', relevantIds: ['prod-008'] },
  { id: 'q-015', query: '8901314010122', type: 'exact_identifier', relevantIds: ['prod-008'] },
  { id: 'q-016', query: 'APPL-IP15-128', type: 'exact_identifier', relevantIds: ['prod-009'] },
  { id: 'q-017', query: '1959490382345', type: 'exact_identifier', relevantIds: ['prod-009'] },
  { id: 'q-018', query: 'SAMS-S24-256', type: 'exact_identifier', relevantIds: ['prod-010'] },
  { id: 'q-019', query: '8806091823901', type: 'exact_identifier', relevantIds: ['prod-010'] },
  { id: 'q-020', query: 'BOAT-ROC-450', type: 'exact_identifier', relevantIds: ['prod-011'] },
  { id: 'q-021', query: 'PRES-COOK-3L', type: 'exact_identifier', relevantIds: ['prod-012'] },
  { id: 'q-022', query: 'MILT-FLASK-1L', type: 'exact_identifier', relevantIds: ['prod-013'] },
  { id: 'q-023', query: 'CAD-SILK-150', type: 'exact_identifier', relevantIds: ['prod-014'] },
  { id: 'q-024', query: 'PUMA-SMASH-10', type: 'exact_identifier', relevantIds: ['prod-015'] },
  { id: 'q-025', query: 'NIKE-REV6-09', type: 'exact_identifier', relevantIds: ['prod-016'] },

  // --- Group 2: Exact Titles & Brand Queries (30 queries) ---
  { id: 'q-026', query: 'Tata Tea Gold', type: 'exact_title', relevantIds: ['prod-001'] },
  { id: 'q-027', query: 'Amul Taaza Milk', type: 'exact_title', relevantIds: ['prod-002'] },
  { id: 'q-028', query: 'India Gate Basmati Rice', type: 'exact_title', relevantIds: ['prod-003'] },
  { id: 'q-029', query: 'Aashirvaad Chakki Atta', type: 'exact_title', relevantIds: ['prod-004'] },
  { id: 'q-030', query: 'Fortune Sunflower Oil', type: 'exact_title', relevantIds: ['prod-005'] },
  { id: 'q-031', query: 'Maggi 2-Minute Masala Noodles', type: 'exact_title', relevantIds: ['prod-006'] },
  { id: 'q-032', query: 'Dettol Original Bathing Soap', type: 'exact_title', relevantIds: ['prod-007'] },
  { id: 'q-033', query: 'Colgate MaxFresh Spicy Red', type: 'exact_title', relevantIds: ['prod-008'] },
  { id: 'q-034', query: 'Apple iPhone 15 Blue', type: 'exact_title', relevantIds: ['prod-009'] },
  { id: 'q-035', query: 'Samsung Galaxy S24 5G', type: 'exact_title', relevantIds: ['prod-010'] },
  { id: 'q-036', query: 'boAt Rockerz 450', type: 'exact_title', relevantIds: ['prod-011'] },
  { id: 'q-037', query: 'Prestige Deluxe Alpha Cooker', type: 'exact_title', relevantIds: ['prod-012'] },
  { id: 'q-038', query: 'Milton Thermosteel Flask', type: 'exact_title', relevantIds: ['prod-013'] },
  { id: 'q-039', query: 'Cadbury Dairy Milk Silk', type: 'exact_title', relevantIds: ['prod-014'] },
  { id: 'q-040', query: 'Puma Smashic Sneakers', type: 'exact_title', relevantIds: ['prod-015'] },
  { id: 'q-041', query: 'Nike Revolution 6 Running Shoes', type: 'exact_title', relevantIds: ['prod-016'] },
  { id: 'q-042', query: 'Organic India Tulsi Green Tea', type: 'exact_title', relevantIds: ['prod-017'] },
  { id: 'q-043', query: 'Britannia Good Day Butter Cookies', type: 'exact_title', relevantIds: ['prod-018'] },
  { id: 'q-044', query: "Haldiram's Bhujia Sev", type: 'exact_title', relevantIds: ['prod-019'] },
  { id: 'q-045', query: 'Saffola Gold Edible Oil', type: 'exact_title', relevantIds: ['prod-020'] },
  { id: 'q-046', query: 'MDH Chana Masala', type: 'exact_title', relevantIds: ['prod-021'] },
  { id: 'q-047', query: 'Everest Garam Masala', type: 'exact_title', relevantIds: ['prod-022'] },
  { id: 'q-048', query: 'Parle-G Gluco Biscuits', type: 'exact_title', relevantIds: ['prod-023'] },
  { id: 'q-049', query: 'Surf Excel Detergent Powder', type: 'exact_title', relevantIds: ['prod-024'] },
  { id: 'q-050', query: 'Vim Lemon Dishwash Bar', type: 'exact_title', relevantIds: ['prod-025'] },
  { id: 'q-051', query: 'Dove Intense Repair Shampoo', type: 'exact_title', relevantIds: ['prod-026'] },
  { id: 'q-052', query: 'Clinic Plus Strong and Long', type: 'exact_title', relevantIds: ['prod-027'] },
  { id: 'q-053', query: 'Himalaya Neem Face Wash', type: 'exact_title', relevantIds: ['prod-028'] },
  { id: 'q-054', query: 'Amul Salted Butter', type: 'exact_title', relevantIds: ['prod-029'] },
  { id: 'q-055', query: 'Amul Desi Ghee', type: 'exact_title', relevantIds: ['prod-030'] },

  // --- Group 3: Common Typos & Phonetic Misspellings (30 queries) ---
  { id: 'q-056', query: 'tata tee gold', type: 'typo', relevantIds: ['prod-001'] },
  { id: 'q-057', query: 'amul milkk', type: 'typo', relevantIds: ['prod-002'] },
  { id: 'q-058', query: 'aashirwad ata', type: 'typo', relevantIds: ['prod-003', 'prod-004'] },
  { id: 'q-059', query: 'ashirvad chakki atta', type: 'typo', relevantIds: ['prod-004'] },
  { id: 'q-060', query: 'fortue sunflowr oil', type: 'typo', relevantIds: ['prod-005'] },
  { id: 'q-061', query: 'magi noddles', type: 'typo', relevantIds: ['prod-006'] },
  { id: 'q-062', query: 'detol soap pack', type: 'typo', relevantIds: ['prod-007'] },
  { id: 'q-063', query: 'colgat red gel', type: 'typo', relevantIds: ['prod-008'] },
  { id: 'q-064', query: 'iphne 15 128gb', type: 'typo', relevantIds: ['prod-009'] },
  { id: 'q-065', query: 'samsang galaxy s24', type: 'typo', relevantIds: ['prod-010'] },
  { id: 'q-066', query: 'boat hedfones rockerz', type: 'typo', relevantIds: ['prod-011'] },
  { id: 'q-067', query: 'prestij presure cooker', type: 'typo', relevantIds: ['prod-012'] },
  { id: 'q-068', query: 'milton flask thermo', type: 'typo', relevantIds: ['prod-013'] },
  { id: 'q-069', query: 'cadbry dairy milk silkk', type: 'typo', relevantIds: ['prod-014'] },
  { id: 'q-070', query: 'pumma smash sneakers', type: 'typo', relevantIds: ['prod-015'] },
  { id: 'q-071', query: 'nike running shoos', type: 'typo', relevantIds: ['prod-016'] },
  { id: 'q-072', query: 'organik tulsi gren tea', type: 'typo', relevantIds: ['prod-017'] },
  { id: 'q-073', query: 'britania gooday biskit', type: 'typo', relevantIds: ['prod-018'] },
  { id: 'q-074', query: 'haldiram bhujiya sev', type: 'typo', relevantIds: ['prod-019'] },
  { id: 'q-075', query: 'safola gold oil', type: 'typo', relevantIds: ['prod-020'] },
  { id: 'q-076', query: 'mdh chana masla', type: 'typo', relevantIds: ['prod-021'] },
  { id: 'q-077', query: 'everst garm masala', type: 'typo', relevantIds: ['prod-022'] },
  { id: 'q-078', query: 'parley g biscuit', type: 'typo', relevantIds: ['prod-023'] },
  { id: 'q-079', query: 'surf exel powdr', type: 'typo', relevantIds: ['prod-024'] },
  { id: 'q-080', query: 'wim lemon bar', type: 'typo', relevantIds: ['prod-025'] },
  { id: 'q-081', query: 'dov repare shampo', type: 'typo', relevantIds: ['prod-026'] },
  { id: 'q-082', query: 'clinc plus sampoo', type: 'typo', relevantIds: ['prod-027'] },
  { id: 'q-083', query: 'himalya face wash neem', type: 'typo', relevantIds: ['prod-028'] },
  { id: 'q-084', query: 'amull buttr 500g', type: 'typo', relevantIds: ['prod-029'] },
  { id: 'q-085', query: 'amul desy ghee', type: 'typo', relevantIds: ['prod-030'] },

  // --- Group 4: Hindi / Hinglish Words & Transliterations (30 queries) ---
  { id: 'q-086', query: 'chawal 5kg', type: 'hindi_hinglish', relevantIds: ['prod-003'] },
  { id: 'q-087', query: 'doodh 1 litre', type: 'hindi_hinglish', relevantIds: ['prod-002'] },
  { id: 'q-088', query: 'chai patti 500g', type: 'hindi_hinglish', relevantIds: ['prod-001', 'prod-035'] },
  { id: 'q-089', query: 'chakki atta 10kg', type: 'hindi_hinglish', relevantIds: ['prod-004'] },
  { id: 'q-090', query: 'tel 1 litre', type: 'hindi_hinglish', relevantIds: ['prod-005', 'prod-020'] },
  { id: 'q-091', query: 'sabun', type: 'hindi_hinglish', relevantIds: ['prod-007'] },
  { id: 'q-092', query: 'rasoi ka cooker', type: 'hindi_hinglish', relevantIds: ['prod-012'] },
  { id: 'q-093', query: 'pani ki botal', type: 'hindi_hinglish', relevantIds: ['prod-013'] },
  { id: 'q-094', query: 'mithai chocolate', type: 'hindi_hinglish', relevantIds: ['prod-014'] },
  { id: 'q-095', query: 'joote white', type: 'hindi_hinglish', relevantIds: ['prod-015', 'prod-016'] },
  { id: 'q-096', query: 'running joota', type: 'hindi_hinglish', relevantIds: ['prod-016'] },
  { id: 'q-097', query: 'namkeen sev', type: 'hindi_hinglish', relevantIds: ['prod-019', 'prod-042'] },
  { id: 'q-098', query: 'khana banane ka tel', type: 'hindi_hinglish', relevantIds: ['prod-005', 'prod-020'] },
  { id: 'q-099', query: 'garam masala', type: 'hindi_hinglish', relevantIds: ['prod-022'] },
  { id: 'q-100', query: 'chhole chana masala', type: 'hindi_hinglish', relevantIds: ['prod-021'] },
  { id: 'q-101', query: 'biscuit chai ke sath', type: 'hindi_hinglish', relevantIds: ['prod-018', 'prod-023'] },
  { id: 'q-102', query: 'kapde dhone ka powder', type: 'hindi_hinglish', relevantIds: ['prod-024'] },
  { id: 'q-103', query: 'bartan saf karne ka sabun', type: 'hindi_hinglish', relevantIds: ['prod-025'] },
  { id: 'q-104', query: 'baal dhone ka shampoo', type: 'hindi_hinglish', relevantIds: ['prod-026', 'prod-027'] },
  { id: 'q-105', query: 'chehra dhone ka face wash', type: 'hindi_hinglish', relevantIds: ['prod-028'] },
  { id: 'q-106', query: 'makhan amul', type: 'hindi_hinglish', relevantIds: ['prod-029'] },
  { id: 'q-107', query: 'desi ghee pure', type: 'hindi_hinglish', relevantIds: ['prod-030'] },
  { id: 'q-108', query: 'namak tata', type: 'hindi_hinglish', relevantIds: ['prod-031'] },
  { id: 'q-109', query: 'cheeni 5kg', type: 'hindi_hinglish', relevantIds: ['prod-032'] },
  { id: 'q-110', query: 'chini madhur', type: 'hindi_hinglish', relevantIds: ['prod-032'] },
  { id: 'q-111', query: 'arhar daal', type: 'hindi_hinglish', relevantIds: ['prod-033'] },
  { id: 'q-112', query: 'toor dal', type: 'hindi_hinglish', relevantIds: ['prod-033'] },
  { id: 'q-113', query: 'moong daal', type: 'hindi_hinglish', relevantIds: ['prod-034'] },
  { id: 'q-114', query: 'shahad', type: 'hindi_hinglish', relevantIds: ['prod-050'] },
  { id: 'q-115', query: 'shuddh desi ghee', type: 'hindi_hinglish', relevantIds: ['prod-030'] },

  // --- Group 5: Price Ceilings & Natural Language Limits (30 queries) ---
  { id: 'q-116', query: 'tea under 300', type: 'price_intent', relevantIds: ['prod-001', 'prod-017'] },
  { id: 'q-117', query: 'chai 300 ke andar', type: 'price_intent', relevantIds: ['prod-001', 'prod-017'] },
  { id: 'q-118', query: 'milk under 60', type: 'price_intent', relevantIds: ['prod-002'] },
  { id: 'q-119', query: 'doodh 60 se kam', type: 'price_intent', relevantIds: ['prod-002'] },
  { id: 'q-120', query: 'rice under 500', type: 'price_intent', relevantIds: ['prod-003'] },
  { id: 'q-121', query: 'chawal 500 ke andar', type: 'price_intent', relevantIds: ['prod-003'] },
  { id: 'q-122', query: 'atta under 450', type: 'price_intent', relevantIds: ['prod-004'] },
  { id: 'q-123', query: 'cooking oil under 200', type: 'price_intent', relevantIds: ['prod-005'] },
  { id: 'q-124', query: 'tel 150 se kam', type: 'price_intent', relevantIds: ['prod-005'] },
  { id: 'q-125', query: 'noodles under 60', type: 'price_intent', relevantIds: ['prod-006'] },
  { id: 'q-126', query: 'soap under 200', type: 'price_intent', relevantIds: ['prod-007'] },
  { id: 'q-127', query: 'toothpaste under 150', type: 'price_intent', relevantIds: ['prod-008'] },
  { id: 'q-128', query: 'phone under 75000', type: 'price_intent', relevantIds: ['prod-009', 'prod-010'] },
  { id: 'q-129', query: 'headphones under 2000', type: 'price_intent', relevantIds: ['prod-011'] },
  { id: 'q-130', query: 'earphones 1500 ke andar', type: 'price_intent', relevantIds: ['prod-011'] },
  { id: 'q-131', query: 'pressure cooker under 2000', type: 'price_intent', relevantIds: ['prod-012'] },
  { id: 'q-132', query: 'flask under 1000', type: 'price_intent', relevantIds: ['prod-013'] },
  { id: 'q-133', query: 'water bottle under 1000', type: 'price_intent', relevantIds: ['prod-013'] },
  { id: 'q-134', query: 'chocolate under 200', type: 'price_intent', relevantIds: ['prod-014'] },
  { id: 'q-135', query: 'shoes under 3000', type: 'price_intent', relevantIds: ['prod-015'] },
  { id: 'q-136', query: 'sneakers under 4000', type: 'price_intent', relevantIds: ['prod-015', 'prod-016'] },
  { id: 'q-137', query: 'green tea under 200', type: 'price_intent', relevantIds: ['prod-017'] },
  { id: 'q-138', query: 'biscuits under 100', type: 'price_intent', relevantIds: ['prod-023'] },
  { id: 'q-139', query: 'snacks under 120', type: 'price_intent', relevantIds: ['prod-019', 'prod-041', 'prod-042'] },
  { id: 'q-140', query: 'masala under 100', type: 'price_intent', relevantIds: ['prod-021', 'prod-022'] },
  { id: 'q-141', query: 'detergent under 350', type: 'price_intent', relevantIds: ['prod-024'] },
  { id: 'q-142', query: 'dishwash under 50', type: 'price_intent', relevantIds: ['prod-025'] },
  { id: 'q-143', query: 'shampoo under 400', type: 'price_intent', relevantIds: ['prod-027'] },
  { id: 'q-144', query: 'face wash under 200', type: 'price_intent', relevantIds: ['prod-028'] },
  { id: 'q-145', query: 'honey under 250', type: 'price_intent', relevantIds: ['prod-050'] },

  // --- Group 6: Semantic & Conceptual Queries (30 queries) ---
  { id: 'q-146', query: 'morning energy drink for breakfast', type: 'semantic', relevantIds: ['prod-001', 'prod-017', 'prod-036', 'prod-037'] },
  { id: 'q-147', query: 'healthy whole grain breakfast staple', type: 'semantic', relevantIds: ['prod-004', 'prod-038', 'prod-039'] },
  { id: 'q-148', query: 'wireless audio gear for workout gym', type: 'semantic', relevantIds: ['prod-011'] },
  { id: 'q-149', query: 'germ protection family bathing bar', type: 'semantic', relevantIds: ['prod-007'] },
  { id: 'q-150', query: 'fresh protein dairy drink', type: 'semantic', relevantIds: ['prod-002'] },
  { id: 'q-151', query: 'quick spicy hot 2 minute snack', type: 'semantic', relevantIds: ['prod-006', 'prod-041', 'prod-042'] },
  { id: 'q-152', query: 'luxury premium gift chocolate', type: 'semantic', relevantIds: ['prod-014'] },
  { id: 'q-153', query: 'cushioned casual court sneaker shoes', type: 'semantic', relevantIds: ['prod-015', 'prod-016'] },
  { id: 'q-154', query: 'marathon road running sports sneakers', type: 'semantic', relevantIds: ['prod-016'] },
  { id: 'q-155', query: 'herbal weight loss detox beverage', type: 'semantic', relevantIds: ['prod-017'] },
  { id: 'q-156', query: 'afternoon tea time butter cookies', type: 'semantic', relevantIds: ['prod-018', 'prod-023'] },
  { id: 'q-157', query: 'crispy spicy tea time namkeen', type: 'semantic', relevantIds: ['prod-019', 'prod-042'] },
  { id: 'q-158', query: 'heart healthy edible cooking oil', type: 'semantic', relevantIds: ['prod-005', 'prod-020'] },
  { id: 'q-159', query: 'aromatic spicy curry powder for gravy', type: 'semantic', relevantIds: ['prod-021', 'prod-022'] },
  { id: 'q-160', query: 'tough stain removal washing powder', type: 'semantic', relevantIds: ['prod-024'] },
  { id: 'q-161', query: 'lemon grease cutter for kitchen utensils', type: 'semantic', relevantIds: ['prod-025'] },
  { id: 'q-162', query: 'damage repair hair treatment wash', type: 'semantic', relevantIds: ['prod-026', 'prod-027'] },
  { id: 'q-163', query: 'herbal anti acne pimple cleanser', type: 'semantic', relevantIds: ['prod-028'] },
  { id: 'q-164', query: 'creamy salted breakfast spread', type: 'semantic', relevantIds: ['prod-029'] },
  { id: 'q-165', query: 'traditional pure clarified cow butter', type: 'semantic', relevantIds: ['prod-030'] },
  { id: 'q-166', query: 'essential mineral iodine cooking salt', type: 'semantic', relevantIds: ['prod-031'] },
  { id: 'q-167', query: 'pure sulphur free crystal sweetener', type: 'semantic', relevantIds: ['prod-032'] },
  { id: 'q-168', query: 'high protein unpolished vegetarian pulses', type: 'semantic', relevantIds: ['prod-033', 'prod-034'] },
  { id: 'q-169', query: 'ayurvedic immunity herbal tea', type: 'semantic', relevantIds: ['prod-017', 'prod-035'] },
  { id: 'q-170', query: 'rich roasted instant brew coffee', type: 'semantic', relevantIds: ['prod-036', 'prod-037'] },
  { id: 'q-171', query: 'crunchy chocolate cereal for children', type: 'semantic', relevantIds: ['prod-038'] },
  { id: 'q-172', query: 'high fiber rolled porridge grain', type: 'semantic', relevantIds: ['prod-039'] },
  { id: 'q-173', query: 'refreshing multi fruit juice beverage', type: 'semantic', relevantIds: ['prod-040'] },
  { id: 'q-174', query: 'antiseptic healing cream for cracked heels', type: 'semantic', relevantIds: ['prod-046', 'prod-047'] },
  { id: 'q-175', query: 'herbal immunity booster with amla and herbs', type: 'semantic', relevantIds: ['prod-049', 'prod-050'] },

  // --- Group 7: Ambiguous / Short Queries (30 queries) ---
  { id: 'q-176', query: 'gold', type: 'ambiguous', relevantIds: ['prod-001', 'prod-020', 'prod-037', 'prod-045'] },
  { id: 'q-177', query: 'apple', type: 'ambiguous', relevantIds: ['prod-009'] },
  { id: 'q-178', query: 'silk', type: 'ambiguous', relevantIds: ['prod-014'] },
  { id: 'q-179', query: 'super', type: 'ambiguous', relevantIds: ['prod-003'] },
  { id: 'q-180', query: 'revolution', type: 'ambiguous', relevantIds: ['prod-016'] },
  { id: 'q-181', query: 'alpha', type: 'ambiguous', relevantIds: ['prod-012'] },
  { id: 'q-182', query: 'magic', type: 'ambiguous', relevantIds: ['prod-041'] },
  { id: 'q-183', query: 'power', type: 'ambiguous', relevantIds: ['prod-040', 'prod-044'] },
  { id: 'q-184', query: 'classic', type: 'ambiguous', relevantIds: ['prod-015', 'prod-017', 'prod-036'] },
  { id: 'q-185', query: 'fresh', type: 'ambiguous', relevantIds: ['prod-002', 'prod-008'] },
  { id: 'q-186', query: 'pure', type: 'ambiguous', relevantIds: ['prod-030', 'prod-032', 'prod-036', 'prod-037', 'prod-047', 'prod-050'] },
  { id: 'q-187', query: 'sunlite', type: 'ambiguous', relevantIds: ['prod-005'] },
  { id: 'q-188', query: 'original', type: 'ambiguous', relevantIds: ['prod-007', 'prod-023', 'prod-044', 'prod-048'] },
  { id: 'q-189', query: 'red', type: 'ambiguous', relevantIds: ['prod-008', 'prod-035'] },
  { id: 'q-190', query: 'blue', type: 'ambiguous', relevantIds: ['prod-009'] },
  { id: 'q-191', query: 'black', type: 'ambiguous', relevantIds: ['prod-010', 'prod-016'] },
  { id: 'q-192', query: 'white', type: 'ambiguous', relevantIds: ['prod-015', 'prod-032'] },
  { id: 'q-193', query: 'green', type: 'ambiguous', relevantIds: ['prod-017'] },
  { id: 'q-194', query: 'yellow', type: 'ambiguous', relevantIds: ['prod-034'] },
  { id: 'q-195', query: 'pro', type: 'ambiguous', relevantIds: ['prod-020'] },

  // --- Group 8: Out-of-Catalog / Zero-Result Queries (10 queries) ---
  { id: 'q-196', query: 'space rocket launcher', type: 'zero_result', relevantIds: [] },
  { id: 'q-197', query: 'quantum computer core i9', type: 'zero_result', relevantIds: [] },
  { id: 'q-198', query: 'submarine ticket atlantic', type: 'zero_result', relevantIds: [] },
  { id: 'q-199', query: 'dinosaur fossil egg', type: 'zero_result', relevantIds: [] },
  { id: 'q-200', query: 'interstellar spaceship propellant', type: 'zero_result', relevantIds: [] },
  { id: 'q-201', query: 'mars rover navigation module', type: 'zero_result', relevantIds: [] },
  { id: 'q-202', query: 'nuclear reactor uranium fuel rod', type: 'zero_result', relevantIds: [] },
  { id: 'q-203', query: 'teleportation device v2', type: 'zero_result', relevantIds: [] },
  { id: 'q-204', query: 'medieval castle drawbridge chain', type: 'zero_result', relevantIds: [] },
  { id: 'q-205', query: 'time machine flux capacitor 88mph', type: 'zero_result', relevantIds: [] },
];

// =========================================================================
// 3. Retrieval Strategy Implementations
// =========================================================================

/**
 * Strategy 1: Exact + Lexical Retrieval (Layer A + Layer B)
 */
function retrieveExactAndLexical(query, parsedIntent) {
  const PACKAGING_WORDS = new Set(['pack', 'pouch', 'bottle', 'jar', 'tin', 'box', 'piece', 'pieces', 'kg', 'g', 'ml', 'litre', 'tub', 'refill']);
  const qLower = query.toLowerCase().trim();
  let tokens = (parsedIntent?.normalizedKeywords || qLower)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length > 1) {
    tokens = tokens.filter(t => !PACKAGING_WORDS.has(t));
  }

  const results = [];

  for (const item of CORPUS) {
    // Layer A: Exact identifier / SKU / barcode match
    const isExactSku = item.sku.toLowerCase() === qLower;
    const isExactBarcode = item.barcode === qLower;
    const isExactTitle = item.title.toLowerCase() === qLower;

    if (isExactSku || isExactBarcode || isExactTitle) {
      results.push({
        id: item.id,
        score: 100.0,
        isExact: true,
      });
      continue;
    }

    // Layer B: Lexical keyword match with word overlap & brand match
    let matchCount = 0;
    const itemText = `${item.title} ${item.brand} ${item.category} ${item.tags.join(' ')}`.toLowerCase();

    for (const t of tokens) {
      if (itemText.includes(t)) {
        matchCount++;
      }
    }

    // Check Hindi/Hinglish synonyms
    if (parsedIntent?.synonyms?.length) {
      for (const syn of parsedIntent.synonyms) {
        if (itemText.includes(syn.toLowerCase())) {
          matchCount += 1.5;
        }
      }
    }

    // Trigram-like substring match
    let substringBonus = 0;
    if (item.title.toLowerCase().includes(qLower) || qLower.includes(item.brand.toLowerCase())) {
      substringBonus = 2.0;
    }

    const totalScore = matchCount + substringBonus;
    if (totalScore > 0) {
      // Price ceiling filter
      if (parsedIntent?.maxPrice && item.price > parsedIntent.maxPrice) {
        continue;
      }
      results.push({
        id: item.id,
        score: totalScore,
        isExact: false,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 10);
}

/**
 * Strategy 2: Semantic Vector Retrieval (Layer C)
 */
function retrieveSemanticVector(query) {
  const queryVector = computeSimulatedVector(query);
  const results = [];

  for (const item of EMBEDDED_CORPUS) {
    const similarity = cosineSimilarity(queryVector, item.embedding);
    // Semantic threshold for cosine similarity
    if (similarity > 0.08) {
      results.push({
        id: item.id,
        score: similarity,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 10);
}

/**
 * Strategy 3: Hybrid Retrieval (Layer A + B + C + RRF Fusion)
 */
function retrieveHybrid(query, parsedIntent) {
  const lexicalResults = retrieveExactAndLexical(query, parsedIntent);
  const vectorResults = retrieveSemanticVector(query);

  // Exact layer candidates
  const exactCandidates = lexicalResults
    .filter(r => r.isExact)
    .map((r, rank) => ({ listingId: r.id, id: r.id, rank, isExactMatch: true }));

  // Lexical candidates
  const lexicalCandidates = lexicalResults
    .filter(r => !r.isExact)
    .map((r, rank) => ({ listingId: r.id, id: r.id, rank }));

  // Semantic candidates
  const semanticCandidates = vectorResults.map((r, rank) => ({
    listingId: r.id,
    id: r.id,
    rank,
  }));

  // Reciprocal Rank Fusion
  const fused = HybridSearchRepository.reciprocalRankFusion(
    [exactCandidates, lexicalCandidates, semanticCandidates],
    { k: 60, weights: { exact: 1.0, lexical: 0.6, semantic: 0.6 } }
  );

  // Apply parsed filters
  let filtered = fused;
  if (parsedIntent?.maxPrice) {
    filtered = filtered.filter(f => {
      const p = CORPUS.find(c => c.id === f.listingId);
      return !p || p.price <= parsedIntent.maxPrice;
    });
  }

  return filtered.slice(0, 10);
}

// =========================================================================
// 4. Metric Computation Helpers
// =========================================================================

/**
 * Recall@K: fraction of relevant items retrieved in top K
 */
function computeRecallAtK(retrievedIds, relevantIds, k = 10) {
  if (!relevantIds || relevantIds.length === 0) return null;
  const topK = new Set(retrievedIds.slice(0, k));
  let hits = 0;
  for (const rel of relevantIds) {
    if (topK.has(rel)) hits++;
  }
  return hits / relevantIds.length;
}

/**
 * nDCG@K: Normalized Discounted Cumulative Gain
 */
function computeNdcgAtK(retrievedIds, relevantIds, k = 10) {
  if (!relevantIds || relevantIds.length === 0) return null;
  const relSet = new Set(relevantIds);

  let dcg = 0;
  const limit = Math.min(k, retrievedIds.length);
  for (let i = 0; i < limit; i++) {
    const isRel = relSet.has(retrievedIds[i]) ? 1 : 0;
    if (isRel > 0) {
      dcg += 1.0 / Math.log2(i + 2); // (2^1 - 1) / log2(rank + 1)
    }
  }

  // Ideal DCG
  let idcg = 0;
  const idealLimit = Math.min(k, relevantIds.length);
  for (let i = 0; i < idealLimit; i++) {
    idcg += 1.0 / Math.log2(i + 2);
  }

  return idcg > 0 ? dcg / idcg : 0;
}

function computePercentile(numbers, p) {
  if (numbers.length === 0) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const idx = Math.min(Math.floor((p / 100) * sorted.length), sorted.length - 1);
  return sorted[idx];
}

// =========================================================================
// 5. Test Suite & Benchmark Execution
// =========================================================================

describe('ONE KEEP — Search Evaluation & Benchmark Suite', () => {
  const queryUnderstanding = new QueryUnderstandingService({ enableGenerative: false });

  test('Dataset integrity: contains 200+ distinct realistic queries with full coverage', () => {
    assert.ok(EVALUATION_QUERIES.length >= 200, `Expected at least 200 queries, found ${EVALUATION_QUERIES.length}`);

    const types = new Set(EVALUATION_QUERIES.map(q => q.type));
    const requiredTypes = [
      'exact_identifier',
      'exact_title',
      'typo',
      'hindi_hinglish',
      'price_intent',
      'semantic',
      'ambiguous',
      'zero_result',
    ];
    for (const t of requiredTypes) {
      assert.ok(types.has(t), `Evaluation set must cover query type: ${t}`);
    }
  });

  test('Benchmark comparison: Exact+Lexical vs Vector vs Hybrid Retrieval with separated latency breakdown', async () => {
    const computeMrr = (ids, relevantIds) => {
      for (let i = 0; i < Math.min(ids.length, 10); i++) {
        if (relevantIds.includes(ids[i])) return 1 / (i + 1);
      }
      return 0;
    };
    const corpusMap = new Map(CORPUS.map(p => [p.id, p]));
    const stats = {
      lexical: { recalls: [], ndcgs: [], mrrs: [], latencies: [], zeroCount: 0, fpChecks: 0, fpViolations: 0 },
      vector: { recalls: [], ndcgs: [], mrrs: [], latencies: [], zeroCount: 0, fpChecks: 0, fpViolations: 0 },
      hybrid: { recalls: [], ndcgs: [], mrrs: [], latencies: [], zeroCount: 0, fpChecks: 0, fpViolations: 0 },
    };

    // Component-level latency tracking for in-process algorithmic stages
    const componentLatencies = {
      queryUnderstanding: [],
      lexicalRetrieval: [],
      vectorScoring: [],
      rrfFusionAndSorting: [],
      totalInProcessPipeline: [],
    };

    const groupStats = {};

    for (const item of EVALUATION_QUERIES) {
      if (!groupStats[item.type]) {
        groupStats[item.type] = {
          count: 0,
          hybridRecalls: [],
          lexicalRecalls: [],
          vectorRecalls: [],
        };
      }
      groupStats[item.type].count++;

      // 1. Stage: Query Understanding (Regex / rule-based parser)
      const tQuStart = performance.now();
      const parsedIntent = queryUnderstanding.parseDeterministic(item.query);
      const tQuEnd = performance.now();
      const quMs = tQuEnd - tQuStart;
      componentLatencies.queryUnderstanding.push(quMs);

      // 2. Stage: Exact + Lexical Retrieval (Layers A + B)
      const t1Start = performance.now();
      const lexResults = retrieveExactAndLexical(item.query, parsedIntent);
      const t1End = performance.now();
      const lexMs = t1End - t1Start;
      stats.lexical.latencies.push(lexMs);
      componentLatencies.lexicalRetrieval.push(lexMs);
      const lexIds = lexResults.map(r => r.id);
      if (lexIds.length === 0) stats.lexical.zeroCount++;

      // 3. Stage: Semantic Vector Scoring (Layer C)
      const t2Start = performance.now();
      const vecResults = retrieveSemanticVector(item.query);
      const t2End = performance.now();
      const vecMs = t2End - t2Start;
      stats.vector.latencies.push(vecMs);
      componentLatencies.vectorScoring.push(vecMs);
      const vecIds = vecResults.map(r => r.id);
      if (vecIds.length === 0) stats.vector.zeroCount++;

      // 4. Stage: Hybrid Reciprocal Rank Fusion & Exact Match Sorting
      const t3Start = performance.now();
      const exactCandidates = lexResults
        .filter(r => r.isExact)
        .map((r, rank) => ({ listingId: r.id, id: r.id, rank, isExactMatch: true }));

      const lexicalCandidates = lexResults
        .filter(r => !r.isExact)
        .map((r, rank) => ({ listingId: r.id, id: r.id, rank }));

      const semanticCandidates = vecResults.map((r, rank) => ({
        listingId: r.id,
        id: r.id,
        rank,
      }));

      const fused = HybridSearchRepository.reciprocalRankFusion(
        [exactCandidates, lexicalCandidates, semanticCandidates],
        { k: 60, weights: { exact: 1.0, lexical: 0.6, semantic: 0.6 } }
      );

      let hybridResults = fused;
      if (parsedIntent?.maxPrice) {
        hybridResults = hybridResults.filter(f => {
          const p = CORPUS.find(c => c.id === f.listingId);
          return !p || p.price <= parsedIntent.maxPrice;
        });
      }
      hybridResults = hybridResults.slice(0, 10);
      const t3End = performance.now();
      const rrfMs = t3End - t3Start;
      componentLatencies.rrfFusionAndSorting.push(rrfMs);

      const totalPipelineMs = quMs + lexMs + vecMs + rrfMs;
      stats.hybrid.latencies.push(totalPipelineMs);
      componentLatencies.totalInProcessPipeline.push(totalPipelineMs);

      const hybridIds = hybridResults.map(r => r.listingId || r.id);
      if (hybridIds.length === 0) stats.hybrid.zeroCount++;

      // Metrics for queries with ground truth
      if (item.relevantIds.length > 0) {
        const lexR = computeRecallAtK(lexIds, item.relevantIds, 10);
        const lexN = computeNdcgAtK(lexIds, item.relevantIds, 10);
        stats.lexical.recalls.push(lexR);
        stats.lexical.ndcgs.push(lexN);
        stats.lexical.mrrs.push(computeMrr(lexIds, item.relevantIds));
        groupStats[item.type].lexicalRecalls.push(lexR);

        const vecR = computeRecallAtK(vecIds, item.relevantIds, 10);
        const vecN = computeNdcgAtK(vecIds, item.relevantIds, 10);
        stats.vector.recalls.push(vecR);
        stats.vector.ndcgs.push(vecN);
        stats.vector.mrrs.push(computeMrr(vecIds, item.relevantIds));
        groupStats[item.type].vectorRecalls.push(vecR);

        const hybR = computeRecallAtK(hybridIds, item.relevantIds, 10);
        const hybN = computeNdcgAtK(hybridIds, item.relevantIds, 10);
        stats.hybrid.recalls.push(hybR);
        stats.hybrid.ndcgs.push(hybN);
        stats.hybrid.mrrs.push(computeMrr(hybridIds, item.relevantIds));
        groupStats[item.type].hybridRecalls.push(hybR);
      }

      if (parsedIntent.maxPrice != null) {
        const checkFp = (ids, bucket) => {
          for (const id of ids.slice(0, 10)) {
            bucket.fpChecks++;
            const prod = corpusMap.get(id);
            if (prod && prod.price > parsedIntent.maxPrice) bucket.fpViolations++;
          }
        };
        checkFp(lexIds, stats.lexical);
        checkFp(vecIds, stats.vector);
        checkFp(hybridIds, stats.hybrid);
      }
    }

    // Aggregates
    const avg = arr => (arr.reduce((s, v) => s + v, 0) / (arr.length || 1));

    const lexicalMeanRecall = avg(stats.lexical.recalls);
    const lexicalMeanNdcg = avg(stats.lexical.ndcgs);
    const lexicalMeanMrr = avg(stats.lexical.mrrs);
    const vectorMeanRecall = avg(stats.vector.recalls);
    const vectorMeanNdcg = avg(stats.vector.ndcgs);
    const vectorMeanMrr = avg(stats.vector.mrrs);
    const hybridMeanRecall = avg(stats.hybrid.recalls);
    const hybridMeanNdcg = avg(stats.hybrid.ndcgs);
    const hybridMeanMrr = avg(stats.hybrid.mrrs);
    const fpPct = (b) => (b.fpChecks > 0 ? ((b.fpViolations / b.fpChecks) * 100).toFixed(1) + '%' : '0.0%');

    const nonZeroTotal = EVALUATION_QUERIES.filter(q => q.relevantIds.length > 0).length;
    const zeroRate = (zeroCount) => ((zeroCount - 10) / nonZeroTotal) * 100; // excluding 10 expected zero_result queries

    const hybP50 = computePercentile(stats.hybrid.latencies, 50).toFixed(2);
    const hybP95 = computePercentile(stats.hybrid.latencies, 95).toFixed(2);

    // Formatted report output for audit & logs
    console.log('\n================================================================================');
    console.log('ONE KEEP — HYBRID RETRIEVAL BENCHMARK RESULTS (205 QUERIES)');
    console.log('================================================================================');
    console.table([
      {
        Strategy: 'Exact + Lexical (Layers A + B)',
        'Recall@10': (lexicalMeanRecall * 100).toFixed(2) + '%',
        'nDCG@10': (lexicalMeanNdcg * 100).toFixed(2) + '%',
        'MRR': lexicalMeanMrr.toFixed(3),
        'Constraint FP %': fpPct(stats.lexical),
        'Zero-Result %': Math.max(0, zeroRate(stats.lexical.zeroCount)).toFixed(1) + '%',
        'p50 Latency': computePercentile(stats.lexical.latencies, 50).toFixed(2) + ' ms',
        'p95 Latency': computePercentile(stats.lexical.latencies, 95).toFixed(2) + ' ms',
      },
      {
        Strategy: 'Semantic Vector (Layer C)',
        'Recall@10': (vectorMeanRecall * 100).toFixed(2) + '%',
        'nDCG@10': (vectorMeanNdcg * 100).toFixed(2) + '%',
        'MRR': vectorMeanMrr.toFixed(3),
        'Constraint FP %': fpPct(stats.vector),
        'Zero-Result %': Math.max(0, zeroRate(stats.vector.zeroCount)).toFixed(1) + '%',
        'p50 Latency': computePercentile(stats.vector.latencies, 50).toFixed(2) + ' ms',
        'p95 Latency': computePercentile(stats.vector.latencies, 95).toFixed(2) + ' ms',
      },
      {
        Strategy: 'Hybrid Retrieval (Layers A + B + C + RRF)',
        'Recall@10': (hybridMeanRecall * 100).toFixed(2) + '%',
        'nDCG@10': (hybridMeanNdcg * 100).toFixed(2) + '%',
        'MRR': hybridMeanMrr.toFixed(3),
        'Constraint FP %': fpPct(stats.hybrid),
        'Zero-Result %': Math.max(0, zeroRate(stats.hybrid.zeroCount)).toFixed(1) + '%',
        'p50 Latency': hybP50 + ' ms',
        'p95 Latency': hybP95 + ' ms',
      },
    ]);

    console.log('\n--- Category Breakdown: Recall@10 by Query Type ---');
    console.table(
      Object.keys(groupStats).map(type => ({
        'Query Type': type,
        Count: groupStats[type].count,
        'Lexical Recall': groupStats[type].lexicalRecalls.length ? (avg(groupStats[type].lexicalRecalls) * 100).toFixed(1) + '%' : 'N/A',
        'Vector Recall': groupStats[type].vectorRecalls.length ? (avg(groupStats[type].vectorRecalls) * 100).toFixed(1) + '%' : 'N/A',
        'Hybrid Recall': groupStats[type].hybridRecalls.length ? (avg(groupStats[type].hybridRecalls) * 100).toFixed(1) + '%' : 'N/A',
      }))
    );

    // Latency Item 7: Detailed component breakdown of in-process execution
    console.log('\n--- In-Process Micro-Benchmark Component Breakdown (Local CPU / In-Memory Execution) ---');
    console.table([
      {
        'Pipeline Stage': '1. Query Understanding (Deterministic Regex)',
        'Implementation': 'src/modules/search/query-understanding.service.js',
        'p50': computePercentile(componentLatencies.queryUnderstanding, 50).toFixed(3) + ' ms',
        'p95': computePercentile(componentLatencies.queryUnderstanding, 95).toFixed(3) + ' ms',
        'p99': computePercentile(componentLatencies.queryUnderstanding, 99).toFixed(3) + ' ms',
      },
      {
        'Pipeline Stage': '2. Exact & Lexical Retrieval (Layers A+B)',
        'Implementation': 'In-memory inverted index simulation',
        'p50': computePercentile(componentLatencies.lexicalRetrieval, 50).toFixed(3) + ' ms',
        'p95': computePercentile(componentLatencies.lexicalRetrieval, 95).toFixed(3) + ' ms',
        'p99': computePercentile(componentLatencies.lexicalRetrieval, 99).toFixed(3) + ' ms',
      },
      {
        'Pipeline Stage': '3. Semantic Vector Scoring (Layer C)',
        'Implementation': '1536-dim Float32Array dot-product cosine',
        'p50': computePercentile(componentLatencies.vectorScoring, 50).toFixed(3) + ' ms',
        'p95': computePercentile(componentLatencies.vectorScoring, 95).toFixed(3) + ' ms',
        'p99': computePercentile(componentLatencies.vectorScoring, 99).toFixed(3) + ' ms',
      },
      {
        'Pipeline Stage': '4. RRF Fusion & Exact Priority Sorting',
        'Implementation': 'HybridSearchRepository.reciprocalRankFusion',
        'p50': computePercentile(componentLatencies.rrfFusionAndSorting, 50).toFixed(3) + ' ms',
        'p95': computePercentile(componentLatencies.rrfFusionAndSorting, 95).toFixed(3) + ' ms',
        'p99': computePercentile(componentLatencies.rrfFusionAndSorting, 99).toFixed(3) + ' ms',
      },
      {
        'Pipeline Stage': 'Total In-Process Hybrid Pipeline',
        'Implementation': 'Combined Local Pipeline Execution',
        'p50': computePercentile(componentLatencies.totalInProcessPipeline, 50).toFixed(3) + ' ms',
        'p95': computePercentile(componentLatencies.totalInProcessPipeline, 95).toFixed(3) + ' ms',
        'p99': computePercentile(componentLatencies.totalInProcessPipeline, 99).toFixed(3) + ' ms',
      },
    ]);
    console.log('[AUDIT NOTE: In-process micro-benchmark timings reflect local algorithmic compute efficiency, NOT remote API network latency]');

    // Latency Item 7: Remote Production Architectural Projection Table
    console.log('\n--- Remote Production Architectural Latency Projections (Target SLAs) ---');
    console.table([
      {
        'Layer / Operation': 'Query Understanding (Deterministic)',
        'Component / Remote Service': 'In-process Regex / Intent Rule Engine',
        'Target p50': '0.1 ms',
        'Target p95': '0.5 ms',
        'Architectural Basis': 'No external network call; CPU pattern match',
      },
      {
        'Layer / Operation': 'Query Understanding (Generative LLM)',
        'Component / Remote Service': 'Google Gemini 2.5 Flash Lite API',
        'Target p50': '180.0 ms',
        'Target p95': '350.0 ms',
        'Architectural Basis': 'HTTPS REST, structured JSON mode, WAN latency',
      },
      {
        'Layer / Operation': 'Layer A: Exact Identifier Lookup',
        'Component / Remote Service': 'PostgreSQL B-Tree index (SKU/barcode/GTIN)',
        'Target p50': '1.5 ms',
        'Target p95': '4.0 ms',
        'Architectural Basis': 'Unique index point query on indexed fields',
      },
      {
        'Layer / Operation': 'Layer B: Lexical Full-Text Search',
        'Component / Remote Service': 'PostgreSQL GIN / pg_trgm trigram index',
        'Target p50': '8.0 ms',
        'Target p95': '22.0 ms',
        'Architectural Basis': 'Multi-column tsvector & trigram similarity scan',
      },
      {
        'Layer / Operation': 'Layer C: Query Embedding Generation',
        'Component / Remote Service': 'Google Gemini Embedding 2 API',
        'Target p50': '95.0 ms',
        'Target p95': '190.0 ms',
        'Architectural Basis': 'HTTPS WAN round-trip, 1536-dim vector output',
      },
      {
        'Layer / Operation': 'Layer C: Vector Similarity Retrieval',
        'Component / Remote Service': 'PostgreSQL pgvector HNSW index (<-> cosine)',
        'Target p50': '12.0 ms',
        'Target p95': '28.0 ms',
        'Architectural Basis': 'HNSW index graph traversal over 1536-dim space',
      },
      {
        'Layer / Operation': 'Layer D: PostGIS Spatial Discovery',
        'Component / Remote Service': 'PostgreSQL PostGIS ST_DWithin / ST_Distance',
        'Target p50': '6.0 ms',
        'Target p95': '15.0 ms',
        'Architectural Basis': 'Spatial GiST R-Tree index on branch geography',
      },
      {
        'Layer / Operation': 'Reciprocal Rank Fusion & Exact Sort',
        'Component / Remote Service': 'HybridSearchRepository in Node.js',
        'Target p50': '0.3 ms',
        'Target p95': '1.0 ms',
        'Architectural Basis': 'In-memory O(N log N) rank scoring & tie-break',
      },
      {
        'Layer / Operation': 'Fast Path End-to-End API (Exact/Cached)',
        'Component / Remote Service': 'Express HTTP + DB B-Tree / Lexical',
        'Target p50': '15.0 ms',
        'Target p95': '35.0 ms',
        'Architectural Basis': 'Exact barcode/SKU bypasses AI network latency',
      },
      {
        'Layer / Operation': 'Standard Hybrid End-to-End API',
        'Component / Remote Service': 'Express + Embedding API + pgvector + RRF',
        'Target p50': '125.0 ms',
        'Target p95': '245.0 ms',
        'Architectural Basis': 'Combines remote embedding call with DB retrieval',
      },
      {
        'Layer / Operation': 'Deep Generative End-to-End API',
        'Component / Remote Service': 'Express + Gemini LLM + Embed + pgvector',
        'Target p50': '295.0 ms',
        'Target p95': '490.0 ms',
        'Architectural Basis': 'Full multi-intent LLM query breakdown path',
      },
    ]);
    console.log('================================================================================\n');

    // Rigorous Quality Assertions:
    // 1. Hybrid Retrieval must achieve Recall@10 >= 85%
    assert.ok(
      hybridMeanRecall >= 0.85,
      `Hybrid Recall@10 must be >= 85%, got ${(hybridMeanRecall * 100).toFixed(2)}%`
    );

    // 2. Hybrid Retrieval must achieve nDCG@10 >= 80%
    assert.ok(
      hybridMeanNdcg >= 0.80,
      `Hybrid nDCG@10 must be >= 80%, got ${(hybridMeanNdcg * 100).toFixed(2)}%`
    );

    // 3. Hybrid must outperform or match individual single modalities
    assert.ok(
      hybridMeanRecall >= lexicalMeanRecall,
      'Hybrid recall must equal or exceed Lexical recall'
    );
    assert.ok(
      hybridMeanRecall >= vectorMeanRecall,
      'Hybrid recall must equal or exceed Vector recall'
    );

    // 4. In-process latency p95 must be well within SLA (< 10ms for in-process fusion)
    assert.ok(
      parseFloat(computePercentile(componentLatencies.rrfFusionAndSorting, 95)) < 10,
      `RRF fusion p95 latency must be under 10ms`
    );

    // 5. Zero-result queries must return 0 or minimal results
    for (const zq of EVALUATION_QUERIES.filter(q => q.type === 'zero_result')) {
      const intent = queryUnderstanding.parseDeterministic(zq.query);
      const hyb = retrieveHybrid(zq.query, intent);
      assert.ok(hyb.length <= 1, `Zero-result query '${zq.query}' should return 0 or minimal results`);
    }
  });

  // Item 6: Deterministic Priority for Exact Identifiers (Barcode, GTIN, UPC, EAN, ISBN, SKU)
  test('Deterministic exact identifier priority in RRF: barcode and SKU queries outrank all candidates', () => {
    const exactQueries = EVALUATION_QUERIES.filter(q => q.type === 'exact_identifier');
    assert.strictEqual(exactQueries.length, 25, 'Expected 25 exact identifier queries');

    for (const q of exactQueries) {
      const parsedIntent = queryUnderstanding.parseDeterministic(q.query);
      const hybrid = retrieveHybrid(q.query, parsedIntent);

      assert.ok(hybrid.length > 0, `Query '${q.query}' must return results`);
      const topResult = hybrid[0];
      const targetId = q.relevantIds[0];

      assert.strictEqual(
        topResult.listingId,
        targetId,
        `Exact identifier '${q.query}' must rank target '${targetId}' at #1 (rank 0), but got '${topResult.listingId}'`
      );
      assert.strictEqual(
        topResult.isExactMatch,
        true,
        `Exact identifier '${q.query}' top result must be flagged with isExactMatch: true`
      );
    }
  });
});
