import React from 'react';
import { Link } from 'react-router-dom';
import { BRAND_CONFIG, getLogoAsset } from '../../config/branding';
import { useTheme } from '../../context/ThemeContext';

/**
 * Official WYNKIE Brand Logo Symbol Component
 * Strictly displays ONLY the official bubbly W logo symbol in the navbar without text.
 * Dynamically switches between light and dark theme assets.
 */
export const Logo = ({
  className = '',
  size = 'md',
  showText = false, // Default to FALSE to ensure symbol-only branding in navbar
  to = '/',
}) => {
  const { theme } = useTheme();
  const logoSrc = getLogoAsset(theme);

  const sizeClasses = {
    sm: 'h-8 w-auto max-w-[36px]',
    md: 'h-10 w-auto max-w-[44px]',
    lg: 'h-14 w-auto max-w-[60px]',
  };

  const textClasses = {
    sm: 'text-xl font-extrabold',
    md: 'text-2xl font-extrabold',
    lg: 'text-3xl font-extrabold',
  };

  return (
    <Link
      to={to}
      className={`inline-flex items-center gap-2.5 group transition-transform duration-150 active:scale-95 ${className}`}
      aria-label="WYNKIE home"
    >
      <img
        src={logoSrc}
        alt={BRAND_CONFIG.logo.altText}
        className={`${sizeClasses[size] || sizeClasses.md} object-contain transition-transform duration-300 group-hover:scale-105`}
        style={{ aspectRatio: BRAND_CONFIG.logo.aspectRatio }}
        loading="eager"
      />
      {showText && (
        <span className={`font-display tracking-tight text-[var(--text-main)] flex items-center ${textClasses[size] || textClasses.md}`}>
          wynkie
          <span className="inline-block w-2 h-2 rounded-full bg-[var(--brand-primary)] ml-1 shadow-sm animate-pulse" />
        </span>
      )}
    </Link>
  );
};
