import React, { useState } from 'react';
import { ArrowRight, Sparkles, Store, ShieldCheck, Zap, MapPin, Crosshair } from 'lucide-react';
import { ProductPreviewVisual } from './ProductPreviewVisual';

export const Hero = () => {
  const shopUrl = import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in';
  const [areaQuery, setAreaQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');

  const handleUseLocation = () => {
    setLocationMessage('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationMessage('Location detection is unavailable on this browser. Enter your city or PIN code to explore.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lat = Number(pos?.coords?.latitude);
        const lng = Number(pos?.coords?.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          window.location.assign(`${shopUrl}?lat=${encodeURIComponent(lat.toFixed(5))}&lng=${encodeURIComponent(lng.toFixed(5))}`);
        } else {
          setLocationMessage('Received invalid coordinates. Enter your city or PIN code manually.');
        }
      },
      (err) => {
        setLocating(false);
        if (err?.code === 1) {
          setLocationMessage('Location permission declined. Enter your city or PIN code to check availability.');
        } else if (err?.code === 3) {
          setLocationMessage('Location request timed out. Enter your city or PIN code manually.');
        } else {
          setLocationMessage('Unable to detect location. Enter your city or PIN code manually.');
        }
      },
      { timeout: 8000, maximumAge: 60_000 }
    );
  };

  const handleManualCheck = (e) => {
    e.preventDefault();
    const q = areaQuery.trim();
    if (!q) {
      window.location.assign(shopUrl);
      return;
    }
    window.location.assign(`${shopUrl}?q=${encodeURIComponent(q)}`);
  };

  return (
    <section className="relative pt-28 sm:pt-36 pb-20 overflow-hidden bg-gradient-blush-hero">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Main Headline & Supporting Text */}
        <div className="text-center max-w-3xl mx-auto space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--brand-primary)]/10 border border-[var(--brand-primary)]/20 text-[var(--brand-primary)] text-xs font-bold uppercase tracking-wider shadow-sm animate-in fade-in slide-in-from-bottom-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Hyperlocal Social Commerce</span>
          </div>

          <h1 className="text-4xl sm:text-6xl font-display font-extrabold tracking-tight text-[var(--text-main)] leading-[1.12]">
            Your whole neighbourhood.{' '}
            <span className="text-brand-gradient">One search.</span>
          </h1>

          <p className="text-base sm:text-lg text-[var(--text-muted)] font-normal leading-relaxed max-w-2xl mx-auto">
            Discover nearby shops, food, groceries, repairs, rentals and services. Connect with local businesses and shop your neighbourhood in one place.
          </p>

          {/* CTAs */}
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-4">
            <a
              href={shopUrl}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-full bg-gradient-to-r from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] text-white font-bold text-sm sm:text-base shadow-lg hover:shadow-xl hover:opacity-95 active:scale-98 transition-all"
            >
              <span>Explore WYNKIE</span>
              <ArrowRight className="w-4 h-4" />
            </a>

            <a
              href="#for-businesses"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)] font-semibold text-sm hover:bg-[var(--bg-secondary)] hover:border-[var(--text-muted)] transition-all"
            >
              <Store className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>For Businesses</span>
            </a>
          </div>

          {/* Neighbourhood Availability Checker (Explicit Consent + Manual Fallback) */}
          <form onSubmit={handleManualCheck} className="pt-2 max-w-xl mx-auto">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-1.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm">
              <div className="relative flex-1">
                <MapPin className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-3" />
                <input
                  type="text"
                  aria-label="Enter city or PIN code"
                  value={areaQuery}
                  onChange={(e) => setAreaQuery(e.target.value)}
                  placeholder="Enter city or PIN code to check local availability"
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-transparent text-[var(--text-main)] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUseLocation}
                  disabled={locating}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] hover:border-[#FF5722]/40 border border-[var(--border-line)] text-xs font-semibold inline-flex items-center gap-1.5 text-[var(--text-main)] disabled:opacity-50"
                >
                  <Crosshair className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>{locating ? 'Locating...' : 'Use my location'}</span>
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95"
                >
                  Check
                </button>
              </div>
            </div>
            {locationMessage && (
              <p role="status" className="mt-2 text-xs text-[var(--text-muted)]">
                {locationMessage}
              </p>
            )}
          </form>

          {/* Micro Trust Proof */}
          <div className="pt-3 flex flex-wrap items-center justify-center gap-6 text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Zap className="w-4 h-4 text-amber-500" />
              Instant 30-min local dispatch
            </span>
            <span className="flex items-center gap-1.5 font-medium">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              100% Digital Pay on Delivery (UPI QR)
            </span>
            <span className="flex items-center gap-1.5 font-medium">
              <Store className="w-4 h-4 text-[var(--brand-primary)]" />
              Direct local vendor connection
            </span>
          </div>
        </div>

        {/* Custom Interactive Product Preview Visual */}
        <div className="mt-14 sm:mt-18">
          <ProductPreviewVisual />
        </div>
      </div>
    </section>
  );
};

