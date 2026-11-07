// =========================================================================
// WYNKIE — Multilingual Translation Context
// Supports English & Hindi with robust fallbacks preventing raw translation keys
// =========================================================================

import React, { createContext, useContext, useState } from 'react';

const TRANSLATIONS = {
  en: {
    nav: {
      explore: 'Explore',
      howItWorks: 'How It Works',
      forVendors: 'For Businesses',
      about: 'About',
      signIn: 'Sign In',
      getStarted: 'Get Started',
      searchPlaceholder: 'Search shops, groceries, food, repairs...',
      feed: 'Feed',
      reels: 'Reels',
      messages: 'Messages',
      orders: 'Orders',
      cart: 'Cart',
      profile: 'Profile',
      saved: 'Saved Items',
    },
    hero: {
      headlineStart: 'Your whole neighbourhood.',
      headlineEnd: 'One search.',
      subheadline:
        'Shops, food, repairs, rentals and bookings from businesses near you. Search the way you talk, pay once and track every delivery.',
      exploreNearby: 'Explore Nearby',
      sellOnWynkie: 'Sell on WYNKIE',
      ctaExplore: 'Explore Nearby',
      ctaVendor: 'Join as a Business',
      proof1: '5 in 1 local platform',
      proof2: 'AI natural search',
      proof3: 'Single multi-vendor cart',
    },
    discovery: {
      stories: 'Local Stories',
      searchPrompt: 'Search in English, हिन्दी, or Hinglish...',
      aiSearch: 'AI Assist',
      following: 'Following',
      discoverMore: 'Discover More Near You',
      nearYou: 'Near You',
      allCategories: 'All Categories',
      openNow: 'Open Now',
    },
    cart: {
      title: 'Your Shopping Cart',
      emptyMessage: 'Your cart is empty. Add products from neighbourhood shops.',
      itemCount: 'items',
      subtotal: 'Subtotal',
      checkout: 'Proceed to Checkout',
      groupCart: 'Group Shopping',
      estimatedDelivery: 'Estimated Delivery',
    },
    common: {
      loading: 'Loading...',
      error: 'Something went wrong',
      retry: 'Try again',
      viewAll: 'View All',
      close: 'Close',
      exploreNearby: 'Explore Nearby',
      sellOnWynkie: 'Sell on WYNKIE',
    },
  },
  hi: {
    nav: {
      explore: 'खोजें',
      howItWorks: 'यह कैसे काम करता है',
      forVendors: 'व्यापारियों के लिए',
      about: 'हमारे बारे में',
      signIn: 'लॉग इन करें',
      getStarted: 'शुरू करें',
      searchPlaceholder: 'दुकानें, किराना, खाना, रिपेयरिंग खोजें...',
      feed: 'फ़ीड',
      reels: 'रील्स',
      messages: 'संदेश',
      orders: 'ऑर्डर्स',
      cart: 'कार्ट',
      profile: 'प्रोफ़ाइल',
      saved: 'सेव किए गए',
    },
    hero: {
      headlineStart: 'आपका पूरा मोहल्ला।',
      headlineEnd: 'सिर्फ एक खोज।',
      subheadline:
        'दुकानें, खाना, रिपेयरिंग, रेंटल और बुकिंग्स — सब कुछ आपके नज़दीकी व्यापारियों से। अपनी भाषा में बोलें या टाइप करें, एक साथ ऑर्डर करें।',
      exploreNearby: 'आस-पास खोजें',
      sellOnWynkie: 'WYNKIE पर बेचें',
      ctaExplore: 'आस-पास खोजें',
      ctaVendor: 'व्यापारी के रूप में जुड़ें',
      proof1: '5 इन 1 लोकल प्लेटफॉर्म',
      proof2: 'AI नेचुरल सर्च',
      proof3: 'एक कार्ट कई विक्रेता',
    },
    discovery: {
      stories: 'लोकल स्टोरीज़',
      searchPrompt: 'हिंदी, English या Hinglish में खोजें...',
      aiSearch: 'AI सहायता',
      following: 'फॉलोइंग',
      discoverMore: 'अपने आस-पास और देखें',
      nearYou: 'आपके पास',
      allCategories: 'सभी श्रेणियां',
      openNow: 'अभी खुला है',
    },
    cart: {
      title: 'आपकी शॉपिंग कार्ट',
      emptyMessage: 'आपकी कार्ट खाली है। मोहल्ले की दुकानों से सामान जोड़ें।',
      itemCount: 'सामान',
      subtotal: 'कुल राशि',
      checkout: 'चेकआउट के लिए आगे बढ़ें',
      groupCart: 'ग्रुप शॉपिंग',
      estimatedDelivery: 'अनुमानित डिलीवरी',
    },
    common: {
      loading: 'लोड हो रहा है...',
      error: 'कुछ गलत हो गया',
      retry: 'पुनः प्रयास करें',
      viewAll: 'सभी देखें',
      close: 'बंद करें',
      exploreNearby: 'आस-पास खोजें',
      sellOnWynkie: 'WYNKIE पर बेचें',
    },
  },
};

/**
 * Humanizes camelCase or dot-separated keys to avoid displaying raw keys on screen
 */
function humanizeKey(path) {
  const lastPart = path.split('.').pop() || '';
  return lastPart
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (str) => str.toUpperCase())
    .trim();
}

function createTranslator(translations) {
  const fn = (path, fallback = null) => {
    if (!path || typeof path !== 'string') return '';
    const parts = path.split('.');
    let cur = translations;
    for (const part of parts) {
      if (cur && typeof cur === 'object' && part in cur) {
        cur = cur[part];
      } else {
        return fallback || humanizeKey(path);
      }
    }
    return typeof cur === 'string' ? cur : (fallback || humanizeKey(path));
  };
  return Object.assign(fn, translations);
}

const LanguageContext = createContext(undefined);

export const LANGUAGE_STORAGE_KEY = 'wynkie-language';

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(() => {
    try {
      const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (stored === 'en' || stored === 'hi') {
        return stored;
      }
      return 'en';
    } catch {
      return 'en';
    }
  });

  const setLanguage = (lang) => {
    setLanguageState(lang);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  };

  const toggleLanguage = () => {
    setLanguage(language === 'en' ? 'hi' : 'en');
  };

  return (
    <LanguageContext.Provider
      value={{
        language,
        setLanguage,
        toggleLanguage,
        t: createTranslator(TRANSLATIONS[language] || TRANSLATIONS.en),
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
