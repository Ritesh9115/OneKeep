import React, { useState, useEffect } from 'react';
import { Package, Store, Film } from 'lucide-react';
import { BRAND_CONFIG, getLogoAsset } from '../../config/branding';
import { useOptionalTheme } from '../../context/ThemeContext';
import { buildImageSrcSet, optimizeImageUrl } from '../../utils/mediaTransform';

/**
 * Branded theme-aware fallback visual when product/store/reel/avatar imagery
 * is absent or fails to load.
 *
 * Rules (#18 & #28):
 * - For `avatar`: displays the approved transparent WYNKIE `W` mark scaled safely
 *   with `object-contain` on a warm neutral / dark charcoal theme surface
 *   without stretching or rectangular backdrop boxes.
 * - For `product` / `store` / `reel`: uses a clean neutral icon placeholder.
 *   Never substitutes unrelated stock/food photos.
 */
export function ProductPlaceholder({
  type = 'product',
  title = '',
  label = '',
  className = 'w-full h-full',
  iconClassName = 'w-6 h-6',
  showLabel = false,
}) {
  const themeCtx = useOptionalTheme();
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  const activeTheme =
    themeCtx?.theme ||
    (typeof document !== 'undefined' &&
    (document.documentElement.getAttribute('data-theme') === 'dark' ||
      document.documentElement.classList.contains('dark'))
      ? 'dark'
      : 'light');

  const Icon = type === 'store' ? Store : type === 'reel' ? Film : Package;

  const initials =
    label ||
    (title && typeof title === 'string'
      ? title
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase())
          .join('')
      : '');

  if (type === 'avatar') {
    const logoSrc = getLogoAsset(activeTheme);
    return (
      <div
        className={`flex items-center justify-center bg-[var(--bg-secondary)] border border-[var(--border-line)] select-none overflow-hidden p-[18%] ${className}`}
        role="img"
        aria-label={title ? `${title} WYNKIE avatar` : 'WYNKIE avatar'}
      >
        {!logoLoadFailed ? (
          <img
            src={logoSrc}
            alt={BRAND_CONFIG.logo.altText}
            onError={() => setLogoLoadFailed(true)}
            className="w-full h-full object-contain pointer-events-none select-none"
            style={{ aspectRatio: BRAND_CONFIG.logo.aspectRatio }}
            loading="eager"
          />
        ) : (
          <span className="font-display font-extrabold text-sm text-[var(--brand-primary)]">
            {initials || 'W'}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] select-none overflow-hidden ${className}`}
      role="img"
      aria-label={title || `${type} placeholder`}
    >
      <Icon className={`${iconClassName} opacity-60`} aria-hidden="true" />
      {showLabel && initials && (
        <span className="mt-1 px-1.5 text-[10px] font-semibold truncate max-w-full opacity-70">
          {initials}
        </span>
      )}
    </div>
  );
}

/**
 * Renders an <img> when a non-empty valid src is provided and seamlessly
 * falls back to ProductPlaceholder if the asset is null or fails to load.
 */
export function SafeImage({
  src,
  alt = '',
  className = '',
  placeholderType = 'product',
  placeholderClassName,
  iconClassName = 'w-6 h-6',
  loading,
  decoding,
  fetchPriority,
  priority = false,
  targetWidth,
  widths,
  sizes,
  quality = 78,
  ...imgProps
}) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const rawSrc = typeof src === 'string' ? src.trim() : '';

  if (!rawSrc || hasError) {
    return (
      <ProductPlaceholder
        type={placeholderType}
        title={alt}
        className={placeholderClassName || className}
        iconClassName={iconClassName}
      />
    );
  }

  const optimizedSrc = targetWidth
    ? optimizeImageUrl(rawSrc, { width: targetWidth, quality })
    : rawSrc;
  const computedSrcSet =
    Array.isArray(widths) && widths.length > 0
      ? buildImageSrcSet(rawSrc, widths, quality)
      : undefined;

  const resolvedLoading = priority ? 'eager' : loading || 'lazy';
  const resolvedDecoding = priority ? decoding || 'sync' : decoding || 'async';
  const resolvedPriority = priority ? 'high' : fetchPriority;

  return (
    <img
      src={optimizedSrc}
      srcSet={computedSrcSet}
      sizes={computedSrcSet ? sizes : undefined}
      alt={alt}
      loading={resolvedLoading}
      decoding={resolvedDecoding}
      {...(resolvedPriority ? { fetchPriority: resolvedPriority } : {})}
      onError={() => setHasError(true)}
      className={className}
      {...imgProps}
    />
  );
}

export default ProductPlaceholder;
