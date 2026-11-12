// =========================================================================
// WYNKIE — Central Brand & Logo Configuration
// Encapsulates the founder-supplied logo assets, color tokens, and theme variants
// =========================================================================

export const BRAND_CONFIG = {
  name: 'WYNKIE',
  tagline: 'Your neighbourhood. Everything you need. One place.',
  colors: {
    primaryOrange: '#FF5A1F',
    secondaryOrange: '#FF9A1F',
    yellow: '#FFC83D',
    gradient: 'linear-gradient(135deg, #FF5A1F 0%, #FF9A1F 50%, #FFC83D 100%)',
    light: {
      bg: '#FCF6F0',
      bg2: '#F5ECE3',
      card: '#FFFDFA',
      text: '#1C1612',
      muted: '#7A6D63',
      border: '#EADFD4',
    },
    dark: {
      bg: '#121214',
      bg2: '#18181B',
      card: '#1D1D21',
      text: '#E9E9EC',
      muted: '#9B9BA3',
      border: '#2A2A2F',
    },
  },
  logo: {
    symbolSrc: '/assets/wynkie-logo-light.webp',
    symbolDarkSrc: '/assets/wynkie-logo-dark.webp',
    symbolLightSrc: '/assets/wynkie-logo-light.webp',
    mascotLightSrc: '/assets/wynkie-mascot-light.webp',
    mascotDarkSrc: '/assets/wynkie-mascot-dark.webp',
    mascotFallbackSrc: '/assets/wynkie-mascot-transparent.webp',
    mascotSpriteLightSrc: '/assets/wynkie-mascot-sprite-light.webp',
    mascotSpriteDarkSrc: '/assets/wynkie-mascot-sprite-dark.webp',
    mascotRunnerLightSrc: '/assets/wynkie-mascot-runner-light.png',
    mascotRunnerDarkSrc: '/assets/wynkie-mascot-runner-dark.png',
    mascotSpriteFrames: 14,
    mascotAspectRatio: '320 / 278',
    mascotVideo: '/assets/wynkie-mascot-loader-540p.mp4',
    mascotVideoFull: '/assets/wynkie-mascot-loader.mp4',
    mascotPoster: '/assets/wynkie-mascot-poster-720p.png',
    mascotPosterFull: '/assets/wynkie-mascot-poster.png',
    altText: 'WYNKIE',
    aspectRatio: '1399 / 1124',
  },
};

/**
 * Returns the appropriate logo symbol URL based on active theme
 * @param {string} [theme='light']
 */
export function getLogoAsset(theme = 'light') {
  return theme === 'dark' ? BRAND_CONFIG.logo.symbolDarkSrc : BRAND_CONFIG.logo.symbolLightSrc;
}

/**
 * Returns transparent mascot loader assets matched to active theme (#27)
 * @param {string} [theme='light']
 */
export function getMascotAssets(theme = 'light') {
  const isDark = theme === 'dark';
  return {
    spriteSrc: isDark ? BRAND_CONFIG.logo.mascotSpriteDarkSrc : BRAND_CONFIG.logo.mascotSpriteLightSrc,
    runnerSrc: isDark ? BRAND_CONFIG.logo.mascotRunnerDarkSrc : BRAND_CONFIG.logo.mascotRunnerLightSrc,
    staticSrc: isDark ? BRAND_CONFIG.logo.mascotDarkSrc : BRAND_CONFIG.logo.mascotLightSrc,
    fallbackSrc: BRAND_CONFIG.logo.mascotFallbackSrc,
    frames: BRAND_CONFIG.logo.mascotSpriteFrames,
    aspectRatio: BRAND_CONFIG.logo.mascotAspectRatio,
  };
}
