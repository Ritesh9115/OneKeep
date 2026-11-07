import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingBag,
  Utensils,
  Wrench,
  Camera,
  Users,
  Search,
  Check,
  ChevronRight,
  Sparkles,
  ArrowRight,
  Star,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

const SEARCH_DEMOS = [
  {
    category: 'Repair',
    query: 'Mere aas-paas best mobile repair shop',
    results: [
      { name: 'FixIt Mobile', sub: 'Screen and battery · 4.8 rating', distance: '0.4 km', extra: 'Open' },
      { name: 'Cell Doctor', sub: 'All brands · 4.6 rating', distance: '0.9 km', extra: 'Open' },
      { name: 'Gadget Clinic', sub: 'Same-day repair · 4.5 rating', distance: '1.3 km', extra: 'Closes 8 PM' },
    ],
  },
  {
    category: 'Shop',
    query: 'iPhone 15 ka back cover under ₹500',
    results: [
      { name: 'Case Hub', sub: 'Silicone cover', distance: '₹349', extra: '0.6 km', isPrice: true },
      { name: 'Mobile Bazaar', sub: 'Clear shockproof', distance: '₹429', extra: '1.1 km', isPrice: true },
      { name: 'Accessory Point', sub: 'Leather look', distance: '₹499', extra: '1.4 km', isPrice: true },
    ],
  },
  {
    category: 'Grocery',
    query: 'Nearby grocery store se 2 litre milk',
    results: [
      { name: 'Fresh Basket', sub: 'Toned milk · 2 L', distance: '₹124', extra: '0.3 km', isPrice: true },
      { name: 'Sharma Kirana', sub: 'Full cream · 2 L', distance: '₹136', extra: '0.5 km', isPrice: true },
      { name: 'Daily Needs', sub: 'Toned milk · 2 L', distance: '₹122', extra: '0.9 km', isPrice: true },
    ],
  },
  {
    category: 'Rent',
    query: 'Mujhe 2 din ke liye camera rent par chahiye',
    results: [
      { name: 'LensRent', sub: 'DSLR kit · 2 days', distance: '₹1,800', extra: '1.2 km', isPrice: true },
      { name: 'Frame Store', sub: 'Mirrorless · 2 days', distance: '₹2,400', extra: '2.0 km', isPrice: true },
      { name: 'Shoot Needs', sub: 'Action camera · 2 days', distance: '₹900', extra: '2.6 km', isPrice: true },
    ],
  },
];

export const HomePage = () => {
  const { t, language } = useLanguage();

  // Search Simulator State
  const [activeDemoIndex, setActiveDemoIndex] = useState(0);
  const [displayedText, setDisplayedText] = useState('');
  const [isTyping, setIsTyping] = useState(true);
  const isAutoRef = useRef(true);
  const timerRef = useRef(null);

  // Intersection observer for order progress reveal
  const [isOrderCardVisible, setIsOrderCardVisible] = useState(false);
  const orderCardRef = useRef(null);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setIsOrderCardVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.25 }
    );

    if (orderCardRef.current) {
      observer.observe(orderCardRef.current);
    }

    return () => observer.disconnect();
  }, []);

  // Typing animation effect
  useEffect(() => {
    const currentDemo = SEARCH_DEMOS[activeDemoIndex];
    const textToType = currentDemo.query;
    let charIndex = 0;
    setDisplayedText('');
    setIsTyping(true);

    const typeTick = () => {
      charIndex++;
      setDisplayedText(textToType.slice(0, charIndex));

      if (charIndex < textToType.length) {
        timerRef.current = setTimeout(typeTick, 32);
      } else {
        setIsTyping(false);
        if (isAutoRef.current) {
          timerRef.current = setTimeout(() => {
            setActiveDemoIndex((prev) => (prev + 1) % SEARCH_DEMOS.length);
          }, 3600);
        }
      }
    };

    timerRef.current = setTimeout(typeTick, 150);

    return () => clearTimeout(timerRef.current);
  }, [activeDemoIndex]);

  const handleChipClick = (index) => {
    isAutoRef.current = false;
    clearTimeout(timerRef.current);
    setActiveDemoIndex(index);
  };

  const activeDemo = SEARCH_DEMOS[activeDemoIndex];

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] transition-colors">
      {/* 1. HERO SECTION */}
      <section className="relative overflow-hidden pt-12 pb-20 md:pt-20 md:pb-28 px-4 sm:px-6 lg:px-8 border-b border-[var(--border-line)]">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
          {/* Left Column: Headline & CTA */}
          <div className="lg:col-span-7 space-y-6 md:space-y-8">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--brand-glow)] border border-[var(--brand-primary)]/30 text-xs font-semibold text-[var(--brand-primary)]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Hyperlocal Commerce Reimagined</span>
            </div>

            <h1 className="font-display font-extrabold text-4xl sm:text-6xl lg:text-7xl tracking-tight leading-[1.05]">
              {language === 'hi' ? 'आपका पूरा मोहल्ला।' : 'Your whole neighbourhood.'}{' '}
              <span className="text-[var(--text-muted)]">
                {language === 'hi' ? 'सिर्फ एक खोज।' : 'One search.'}
              </span>
            </h1>

            <p className="text-lg sm:text-xl text-[var(--text-muted)] max-w-xl font-normal leading-relaxed">
              {language === 'hi'
                ? 'दुकानें, खाना, रिपेयरिंग, रेंटल और बुकिंग्स — सब कुछ आपके नज़दीकी व्यापारियों से। अपनी भाषा में बोलें या टाइप करें, एक साथ ऑर्डर करें।'
                : 'Shops, food, repairs, rentals and bookings from businesses near you. Search the way you talk, pay once and track every delivery.'}
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link
                to="/discover"
                className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full font-semibold text-sm bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-lg shadow-[var(--brand-primary)]/20 hover:scale-[1.02] active:scale-[0.98] transition-all"
              >
                <span>{t('hero.exploreNearby')}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#vendors"
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full font-semibold text-sm border border-[var(--border-line)] bg-[var(--bg-card)] hover:border-[var(--brand-primary)] text-[var(--text-main)] hover:scale-[1.02] active:scale-[0.98] transition-all"
              >
                <span>{t('hero.sellOnWynkie')}</span>
              </a>
            </div>

            {/* Proof Stats */}
            <div className="grid grid-cols-3 gap-6 pt-6 border-t border-[var(--border-line)] max-w-lg">
              <div>
                <span className="block font-display font-bold text-2xl sm:text-3xl text-[var(--text-main)]">
                  5 in 1
                </span>
                <span className="text-xs text-[var(--text-muted)]">shop, eat, book, rent, deliver</span>
              </div>
              <div>
                <span className="block font-display font-bold text-2xl sm:text-3xl text-[var(--brand-primary)]">
                  Hinglish
                </span>
                <span className="text-xs text-[var(--text-muted)]">natural search that gets you</span>
              </div>
              <div>
                <span className="block font-display font-bold text-2xl sm:text-3xl text-[var(--text-main)]">
                  1 cart
                </span>
                <span className="text-xs text-[var(--text-muted)]">many local vendors</span>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Search Simulation Phone */}
          <div className="lg:col-span-5 flex justify-center">
            <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-line)] rounded-[32px] p-5 shadow-2xl shadow-black/10 transition-shadow">
              {/* Phone Header / Search bar */}
              <div className="flex items-center gap-3 bg-[var(--bg-secondary)] rounded-2xl px-4 py-3.5 border border-[var(--border-line)]/50">
                <Search className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                <div className="flex-1 font-mono text-xs sm:text-sm text-[var(--text-main)] truncate">
                  <span>{displayedText}</span>
                  {isTyping && (
                    <span className="inline-block w-1.5 h-4 bg-[var(--brand-primary)] ml-1 animate-pulse align-middle" />
                  )}
                </div>
              </div>

              {/* Chips selector */}
              <div className="flex gap-2 my-3 overflow-x-auto no-scrollbar py-1">
                {SEARCH_DEMOS.map((demo, idx) => (
                  <button
                    key={demo.category}
                    onClick={() => handleChipClick(idx)}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-colors shrink-0 ${
                      idx === activeDemoIndex
                        ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                        : 'border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-secondary)]'
                    }`}
                  >
                    {demo.category}
                  </button>
                ))}
              </div>

              {/* Animated Results List */}
              <div className="space-y-2.5 min-h-[220px]">
                {activeDemo.results.map((res) => (
                  <div
                    key={res.name}
                    className="flex items-center justify-between p-3 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] hover:border-[var(--brand-primary)]/40 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] font-display font-bold text-sm flex items-center justify-center shrink-0">
                        {res.name.charAt(0)}
                      </div>
                      <div>
                        <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] leading-tight">
                          {res.name}
                        </h4>
                        <p className="text-[11px] text-[var(--text-muted)]">{res.sub}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="font-semibold text-xs text-[var(--text-main)] block">
                        {res.distance}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)] block">{res.extra}</span>
                    </div>
                  </div>
                ))}
              </div>

              <p className="text-[11px] text-center text-[var(--text-muted)] mt-4">
                Interactive preview. Live results utilize your device location.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. FEATURE VERTICAL TILES ("Everything local, one place") */}
      <section id="explore" className="py-20 md:py-28 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
          <div>
            <h2 className="font-display font-bold text-3xl sm:text-5xl tracking-tight leading-tight">
              Everything local,<br />one place.
            </h2>
          </div>
          <p className="text-[var(--text-muted)] max-w-md text-sm sm:text-base">
            No more switching between separate food, grocery, repair, and booking apps. Tell WYNKIE what you need, and it finds the closest verified business.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-5">
          {/* Tile 1: Shop Nearby (Hot Highlight Tile) */}
          <div className="lg:col-span-3 bg-gradient-to-br from-[#FF5A1F] via-[#FF8A1F] to-[#FFC83D] text-white rounded-3xl p-7 flex flex-col justify-between shadow-xl relative overflow-hidden group">
            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center mb-6">
              <ShoppingBag className="w-6 h-6 text-white" />
            </div>
            <div>
              <h3 className="font-display font-bold text-2xl mb-2">Shop nearby</h3>
              <p className="text-white/90 text-sm leading-relaxed mb-6">
                Browse products from neighborhood stores. Filter by price, brand, rating and what is in stock right now.
              </p>
              <div className="flex flex-wrap gap-2">
                <span className="text-xs px-3 py-1 rounded-full bg-white/20 backdrop-blur-sm border border-white/30 font-medium">
                  Grocery lists
                </span>
                <span className="text-xs px-3 py-1 rounded-full bg-white/20 backdrop-blur-sm border border-white/30 font-medium">
                  Multi-vendor cart
                </span>
                <span className="text-xs px-3 py-1 rounded-full bg-white/20 backdrop-blur-sm border border-white/30 font-medium">
                  Instant stock sync
                </span>
              </div>
            </div>
          </div>

          {/* Tile 2: Order Food */}
          <div className="lg:col-span-3 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-7 flex flex-col justify-between hover:border-[var(--brand-primary)] transition-all">
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-glow)] flex items-center justify-center text-[var(--brand-primary)] mb-6">
              <Utensils className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display font-bold text-2xl text-[var(--text-main)] mb-2">Order food</h3>
              <p className="text-[var(--text-muted)] text-sm leading-relaxed mb-4">
                Full restaurant menus and live kitchen status, from the moment it is accepted to packed and handed to the delivery rider.
              </p>
              <div className="flex gap-2">
                <span className="text-xs px-2.5 py-1 rounded-full bg-[var(--bg-secondary)] text-[var(--text-muted)] font-medium">
                  Live kitchen status
                </span>
                <span className="text-xs px-2.5 py-1 rounded-full bg-[var(--bg-secondary)] text-[var(--text-muted)] font-medium">
                  Direct dining & takeout
                </span>
              </div>
            </div>
          </div>

          {/* Tile 3: Book Services */}
          <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-7 flex flex-col justify-between hover:border-[var(--brand-primary)] transition-all">
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-glow)] flex items-center justify-center text-[var(--brand-primary)] mb-6">
              <Wrench className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display font-bold text-xl text-[var(--text-main)] mb-2">Book services</h3>
              <p className="text-[var(--text-muted)] text-xs sm:text-sm leading-relaxed">
                Salons, electricians, device repairs, and home service technicians with visible open booking slots.
              </p>
            </div>
          </div>

          {/* Tile 4: Rent Anything */}
          <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-7 flex flex-col justify-between hover:border-[var(--brand-primary)] transition-all">
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-glow)] flex items-center justify-center text-[var(--brand-primary)] mb-6">
              <Camera className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display font-bold text-xl text-[var(--text-main)] mb-2">Rent anything</h3>
              <p className="text-[var(--text-muted)] text-xs sm:text-sm leading-relaxed">
                DSLR cameras, lenses, party projectors, generators, and tools for a day, a weekend, or a month.
              </p>
            </div>
          </div>

          {/* Tile 5: Shop With Friends */}
          <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-7 flex flex-col justify-between hover:border-[var(--brand-primary)] transition-all">
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-glow)] flex items-center justify-center text-[var(--brand-primary)] mb-6">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display font-bold text-xl text-[var(--text-main)] mb-2">Shop with friends</h3>
              <p className="text-[var(--text-muted)] text-xs sm:text-sm leading-relaxed">
                A shared collaborative cart with seamless bill splitting and group delivery coordination.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 3. MULTI-VENDOR ORDER TRACKING BAND ("One checkout. Every vendor tracked.") */}
      <section id="orders" className="py-20 md:py-28 bg-[var(--bg-secondary)] border-y border-[var(--border-line)] px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-center">
          <div>
            <h2 className="font-display font-bold text-3xl sm:text-5xl tracking-tight leading-tight mb-4">
              One checkout.<br />Every vendor tracked.
            </h2>
            <p className="text-base sm:text-lg text-[var(--text-muted)] leading-relaxed mb-8">
              Add items from different stores in your locality to a single cart. WYNKIE decomposes your order on the backend: each vendor receives its own suborder, assigns its own preparation line, and tracks its own delivery ETA.
            </p>

            <ul className="space-y-4">
              <li className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span className="text-sm sm:text-base font-medium text-[var(--text-main)]">
                  Pay once online via UPI/cards or digital pay on doorstep delivery
                </span>
              </li>
              <li className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span className="text-sm sm:text-base font-medium text-[var(--text-main)]">
                  Invite roommates or family to a group cart and split the bill cleanly
                </span>
              </li>
              <li className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span className="text-sm sm:text-base font-medium text-[var(--text-main)]">
                  Live real-time status and delivery progression right to your doorstep
                </span>
              </li>
            </ul>
          </div>

          {/* Interactive Multi-Vendor Order Card */}
          <div ref={orderCardRef} className="flex justify-center">
            <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-xl">
              <div className="flex items-center justify-between pb-4 border-b border-[var(--border-line)] mb-4">
                <div>
                  <h4 className="font-display font-bold text-base text-[var(--text-main)]">Birthday Celebration Plan</h4>
                  <span className="text-xs text-[var(--text-muted)]">Order #WK-9082 · 3 Suborders</span>
                </div>
                <div className="flex -space-x-2">
                  <div className="w-8 h-8 rounded-full bg-[var(--brand-primary)] text-white font-semibold text-xs flex items-center justify-center ring-2 ring-[var(--bg-card)]">
                    R
                  </div>
                  <div className="w-8 h-8 rounded-full bg-amber-500 text-white font-semibold text-xs flex items-center justify-center ring-2 ring-[var(--bg-card)]">
                    A
                  </div>
                  <div className="w-8 h-8 rounded-full bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center ring-2 ring-[var(--bg-card)]">
                    S
                  </div>
                </div>
              </div>

              {/* Suborder 1: Party Palace */}
              <div className="py-3 border-b border-[var(--border-line)] space-y-2">
                <div className="flex justify-between text-xs sm:text-sm font-semibold text-[var(--text-main)]">
                  <span>Party Palace · Decor</span>
                  <span>₹1,240</span>
                </div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                  <span>Rider picked up · Delivery in 12 min</span>
                  <span className="text-[var(--brand-primary)] font-medium">On Way</span>
                </div>
                <div className="w-full bg-[var(--bg-secondary)] h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[var(--brand-primary)] h-full rounded-full transition-all duration-1000 ease-out"
                    style={{ width: isOrderCardVisible ? '78%' : '0%' }}
                  />
                </div>
              </div>

              {/* Suborder 2: Cake Corner */}
              <div className="py-3 border-b border-[var(--border-line)] space-y-2">
                <div className="flex justify-between text-xs sm:text-sm font-semibold text-[var(--text-main)]">
                  <span>Cake Corner · Fresh Bakery</span>
                  <span>₹890</span>
                </div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                  <span>Kitchen baking · Ready in 25 min</span>
                  <span className="text-amber-500 font-medium">Baking</span>
                </div>
                <div className="w-full bg-[var(--bg-secondary)] h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[var(--brand-primary)] h-full rounded-full transition-all duration-1000 ease-out delay-150"
                    style={{ width: isOrderCardVisible ? '42%' : '0%' }}
                  />
                </div>
              </div>

              {/* Suborder 3: Snap Studio */}
              <div className="py-3 border-b border-[var(--border-line)] space-y-2">
                <div className="flex justify-between text-xs sm:text-sm font-semibold text-[var(--text-main)]">
                  <span>Snap Studio · Photographer</span>
                  <span>₹3,000</span>
                </div>
                <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
                  <span>Booking slot confirmed · Saturday 6:00 PM</span>
                  <span className="text-emerald-500 font-medium">Confirmed</span>
                </div>
                <div className="w-full bg-[var(--bg-secondary)] h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[var(--brand-primary)] h-full rounded-full transition-all duration-1000 ease-out delay-300"
                    style={{ width: isOrderCardVisible ? '100%' : '0%' }}
                  />
                </div>
              </div>

              {/* Bill Split Footer */}
              <div className="flex justify-between items-center pt-4 font-semibold text-xs sm:text-sm text-[var(--text-main)]">
                <div>
                  <span>Split 3 ways</span>
                  <span className="block text-[10px] text-[var(--text-muted)] font-normal">
                    Total: ₹5,130
                  </span>
                </div>
                <span className="text-base text-[var(--brand-primary)] font-display font-bold">
                  ₹1,710 each
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. VENDOR PROMOTION BAND ("Run your shop, not five tools") */}
      <section id="vendors" className="py-20 md:py-28 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-center">
          {/* Vendor Dashboard Preview */}
          <div className="order-2 lg:order-1 flex justify-center">
            <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-xl space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
                <div>
                  <h4 className="font-display font-bold text-base text-[var(--text-main)]">Vendor Dashboard</h4>
                  <span className="text-xs text-[var(--text-muted)]">Sharma Electronics & Mobile Hub</span>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 text-xs font-semibold border border-emerald-500/20">
                  Open now
                </span>
              </div>

              {/* Quick KPI stats */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-[var(--bg-secondary)] p-3 rounded-2xl">
                  <span className="text-[11px] text-[var(--text-muted)] block">Orders today</span>
                  <span className="font-display font-bold text-xl text-[var(--text-main)]">48</span>
                </div>
                <div className="bg-[var(--bg-secondary)] p-3 rounded-2xl">
                  <span className="text-[11px] text-[var(--text-muted)] block">Sales</span>
                  <span className="font-display font-bold text-xl text-[var(--text-main)]">₹32,450</span>
                </div>
                <div className="bg-[var(--bg-secondary)] p-3 rounded-2xl">
                  <span className="text-[11px] text-[var(--text-muted)] block">Low stock</span>
                  <span className="font-display font-bold text-xl text-amber-500">6</span>
                </div>
              </div>

              {/* Interactive Bar Chart preview */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[var(--text-muted)]">Weekly Sales Velocity</span>
                <div className="flex items-end gap-2 h-24 pt-2 border-b border-[var(--border-line)] pb-1">
                  <div className="flex-1 bg-[var(--bg-secondary)] rounded-t-lg h-[40%]" />
                  <div className="flex-1 bg-[var(--bg-secondary)] rounded-t-lg h-[62%]" />
                  <div className="flex-1 bg-[var(--bg-secondary)] rounded-t-lg h-[48%]" />
                  <div className="flex-1 bg-[var(--bg-secondary)] rounded-t-lg h-[75%]" />
                  <div className="flex-1 bg-[var(--bg-secondary)] rounded-t-lg h-[58%]" />
                  <div className="flex-1 bg-[var(--brand-primary)] rounded-t-lg h-[92%]" />
                  <div className="flex-1 bg-[var(--brand-primary)] rounded-t-lg h-[70%]" />
                </div>
                <div className="flex justify-between text-[10px] text-[var(--text-muted)] font-mono">
                  <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
                </div>
              </div>

              {/* Live Action Order Rows */}
              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-[var(--bg-secondary)]">
                  <span>Order #2041 · 3 items (₹1,450)</span>
                  <button className="px-3 py-1 rounded-full bg-[var(--brand-primary)] text-white text-[11px] font-semibold hover:opacity-90">
                    Accept
                  </button>
                </div>
                <div className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-[var(--bg-secondary)]">
                  <span>Order #2040 · Ready for pickup</span>
                  <span className="px-3 py-1 rounded-full bg-blue-500/10 text-blue-600 font-semibold text-[11px]">
                    Rider 3 min away
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Text */}
          <div className="order-1 lg:order-2 space-y-6">
            <h2 className="font-display font-bold text-3xl sm:text-5xl tracking-tight leading-tight">
              Run your shop,<br />not five tools.
            </h2>
            <p className="text-base sm:text-lg text-[var(--text-muted)] leading-relaxed">
              Catalogue, branch inventory, incoming orders, service appointments, and rentals handled within one unified panel. Upload a photo or PDF price list, and let AI draft your listings automatically.
            </p>

            <ul className="space-y-4">
              <li className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span className="text-sm sm:text-base font-medium text-[var(--text-main)]">
                  Bulk import listings seamlessly from Excel, CSV, or your existing POS
                </span>
              </li>
              <li className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span className="text-sm sm:text-base font-medium text-[var(--text-main)]">
                  Multi-branch inventory controls with branch-to-branch stock transfers
                </span>
              </li>
              <li className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
                <span className="text-sm sm:text-base font-medium text-[var(--text-main)]">
                  Real-time sales telemetry, top customers, and margin metrics at a glance
                </span>
              </li>
            </ul>

            <div className="pt-2">
              <Link
                to="/discover?mode=vendor"
                className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full font-semibold text-sm bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-lg shadow-[var(--brand-primary)]/20 hover:scale-[1.02] active:scale-[0.98] transition-all"
              >
                <span>Register your shop</span>
                <ChevronRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 5. HOW IT WORKS 5-STEP JOURNEY */}
      <section id="how" className="py-20 md:py-28 bg-[var(--bg-secondary)] border-y border-[var(--border-line)] px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <h2 className="font-display font-bold text-3xl sm:text-5xl tracking-tight">
              From search to doorstep.
            </h2>
            <p className="text-sm sm:text-base text-[var(--text-muted)]">
              How WYNKIE delivers your locality in minutes, end-to-end.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6">
            <div className="border-t-2 border-[var(--brand-primary)] pt-5 space-y-2 bg-[var(--bg-card)] p-5 rounded-2xl shadow-sm">
              <span className="font-display font-extrabold text-3xl text-[var(--brand-primary)]">01</span>
              <h3 className="font-display font-bold text-lg text-[var(--text-main)]">Search</h3>
              <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                Type or speak what you need in natural English, Hindi, or conversational Hinglish.
              </p>
            </div>

            <div className="border-t-2 border-[var(--border-line)] hover:border-[var(--brand-primary)] pt-5 space-y-2 bg-[var(--bg-card)] p-5 rounded-2xl shadow-sm transition-colors">
              <span className="font-display font-extrabold text-3xl text-[var(--text-muted)]">02</span>
              <h3 className="font-display font-bold text-lg text-[var(--text-main)]">Compare</h3>
              <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                See verified local shops ranked by physical distance, transparent pricing, and live inventory.
              </p>
            </div>

            <div className="border-t-2 border-[var(--border-line)] hover:border-[var(--brand-primary)] pt-5 space-y-2 bg-[var(--bg-card)] p-5 rounded-2xl shadow-sm transition-colors">
              <span className="font-display font-extrabold text-3xl text-[var(--text-muted)]">03</span>
              <h3 className="font-display font-bold text-lg text-[var(--text-main)]">Pay once</h3>
              <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                One unified checkout and delivery fee calculation, even when ordering across multiple independent vendors.
              </p>
            </div>

            <div className="border-t-2 border-[var(--border-line)] hover:border-[var(--brand-primary)] pt-5 space-y-2 bg-[var(--bg-card)] p-5 rounded-2xl shadow-sm transition-colors">
              <span className="font-display font-extrabold text-3xl text-[var(--text-muted)]">04</span>
              <h3 className="font-display font-bold text-lg text-[var(--text-main)]">Vendor preps</h3>
              <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                Each vendor instantly accepts the digital suborder, packs your items, and marks them ready.
              </p>
            </div>

            <div className="border-t-2 border-[var(--border-line)] hover:border-[var(--brand-primary)] pt-5 space-y-2 bg-[var(--bg-card)] p-5 rounded-2xl shadow-sm transition-colors">
              <span className="font-display font-extrabold text-3xl text-[var(--text-muted)]">05</span>
              <h3 className="font-display font-bold text-lg text-[var(--text-main)]">Rider delivers</h3>
              <p className="text-xs sm:text-sm text-[var(--text-muted)]">
                Assigned delivery riders track each parcel live until it arrives at your exact location.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 6. SAMPLE TESTIMONIALS (Clearly labelled sample reviews) */}
      <section className="py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="text-center max-w-xl mx-auto space-y-2 mb-12">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--brand-primary)]">
            Community Feedback
          </span>
          <h2 className="font-display font-bold text-3xl sm:text-4xl text-[var(--text-main)]">
            Loved by local shoppers & merchants
          </h2>
          <p className="text-xs text-[var(--text-muted)] italic">
            * Sample preview feedback collected during pilot testing.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] p-6 rounded-3xl space-y-4">
            <div className="flex gap-1 text-amber-500">
              {[...Array(5)].map((_, i) => (
                <Star key={i} className="w-4 h-4 fill-amber-500" />
              ))}
            </div>
            <p className="text-sm text-[var(--text-main)] leading-relaxed">
              "Being able to search 'Mere aas-paas milk' and having it delivered in 15 minutes from the kirana store downstairs without installing three different delivery apps is revolutionary."
            </p>
            <div className="pt-2 border-t border-[var(--border-line)]">
              <span className="block font-semibold text-xs text-[var(--text-main)]">Pooja Verma</span>
              <span className="text-[11px] text-[var(--text-muted)]">Customer · Sector 62, Noida</span>
            </div>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] p-6 rounded-3xl space-y-4">
            <div className="flex gap-1 text-amber-500">
              {[...Array(5)].map((_, i) => (
                <Star key={i} className="w-4 h-4 fill-amber-500" />
              ))}
            </div>
            <p className="text-sm text-[var(--text-main)] leading-relaxed">
              "The multi-vendor cart allowed our friends to order cake, party lights, and snacks together. Everyone paid their own share through UPI and we tracked all riders on one screen."
            </p>
            <div className="pt-2 border-t border-[var(--border-line)]">
              <span className="block font-semibold text-xs text-[var(--text-main)]">Aman Deep Singh</span>
              <span className="text-[11px] text-[var(--text-muted)]">Customer · Indirapuram, Ghaziabad</span>
            </div>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] p-6 rounded-3xl space-y-4">
            <div className="flex gap-1 text-amber-500">
              {[...Array(5)].map((_, i) => (
                <Star key={i} className="w-4 h-4 fill-amber-500" />
              ))}
            </div>
            <p className="text-sm text-[var(--text-main)] leading-relaxed">
              "I used to juggle paper orders, phone calls, and manual inventory. WYNKIE's vendor dashboard brought my mobile repair shop online with real bookings and zero commission hassles."
            </p>
            <div className="pt-2 border-t border-[var(--border-line)]">
              <span className="block font-semibold text-xs text-[var(--text-main)]">Rajesh Sharma</span>
              <span className="text-[11px] text-[var(--text-muted)]">Merchant · FixIt Mobile Hub</span>
            </div>
          </div>
        </div>
      </section>

      {/* 7. FINAL CTA CALLOUT */}
      <section id="get" className="py-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="bg-[var(--text-main)] text-[var(--bg-main)] rounded-[40px] p-10 sm:p-16 text-center relative overflow-hidden shadow-2xl">
          {/* Subtle Warm Glow Gradient in corner */}
          <div className="absolute -right-24 -bottom-24 w-96 h-96 rounded-full bg-[var(--brand-primary)]/25 blur-3xl pointer-events-none" />

          <div className="relative z-10 max-w-2xl mx-auto space-y-6">
            <h2 className="font-display font-extrabold text-3xl sm:text-5xl tracking-tight leading-tight">
              Your local market,<br />finally connected.
            </h2>
            <p className="text-sm sm:text-base opacity-80 leading-relaxed max-w-lg mx-auto">
              Join early access today to discover trusted businesses in your neighborhood or register your own shop on WYNKIE.
            </p>

            <div className="flex flex-wrap justify-center gap-4 pt-2">
              <Link
                to="/discover"
                className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full font-semibold text-sm bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-lg hover:scale-105 transition-all"
              >
                <span>Start exploring now</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#vendors"
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full font-semibold text-sm border border-white/20 bg-white/10 hover:bg-white/20 text-white backdrop-blur-sm transition-all"
              >
                <span>Partner as a vendor</span>
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

