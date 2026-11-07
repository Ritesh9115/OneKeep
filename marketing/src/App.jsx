import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { WhatIsWynkie } from './components/WhatIsWynkie';
import { FiveInOneSection } from './components/FiveInOneSection';
import { AiSearchSection } from './components/AiSearchSection';
import { SocialDiscoverySection } from './components/SocialDiscoverySection';
import { MultiVendorCartSection } from './components/MultiVendorCartSection';
import { HowItWorksSection } from './components/HowItWorksSection';
import { BenefitsSection } from './components/BenefitsSection';
import { VendorOnboardingSection } from './components/VendorOnboardingSection';
import { TrustSafetySection } from './components/TrustSafetySection';
import { FinalCtaSection } from './components/FinalCtaSection';
import { Footer } from './components/Footer';

export const App = () => {
  const [isDark, setIsDark] = useState(() => {
    try {
      return localStorage.getItem('wynkie_marketing_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.setAttribute('data-theme', 'dark');
      root.classList.add('dark');
      try {
        localStorage.setItem('wynkie_marketing_theme', 'dark');
      } catch {}
    } else {
      root.setAttribute('data-theme', 'light');
      root.classList.remove('dark');
      try {
        localStorage.setItem('wynkie_marketing_theme', 'light');
      } catch {}
    }
  }, [isDark]);

  const toggleTheme = () => setIsDark((prev) => !prev);

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] font-body transition-colors duration-200">
      <Navbar isDark={isDark} onToggleTheme={toggleTheme} />
      <main>
        <Hero />
        <WhatIsWynkie />
        <FiveInOneSection />
        <AiSearchSection />
        <SocialDiscoverySection />
        <MultiVendorCartSection />
        <HowItWorksSection />
        <BenefitsSection />
        <VendorOnboardingSection />
        <div id="trust">
          <TrustSafetySection />
        </div>
        <FinalCtaSection />
      </main>
      <Footer />
    </div>
  );
};

export default App;

