import React, { useEffect, useState } from 'react';

export const Logo = ({ size = 'md', className = '' }) => {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const sizeMap = {
    sm: 'h-7 w-auto max-w-[34px]',
    md: 'h-9 w-auto max-w-[42px]',
    lg: 'h-12 w-auto max-w-[54px]',
  };

  return (
    <div
      className={`relative flex items-center justify-center shrink-0 ${className}`}
    >
      <img
        src={isDark ? '/assets/wynkie-logo-dark.webp' : '/assets/wynkie-logo-light.webp'}
        alt="WYNKIE"
        className={`${sizeMap[size] || sizeMap.md} object-contain select-none`}
        style={{ aspectRatio: '1399 / 1124' }}
        loading="eager"
        draggable={false}
      />
    </div>
  );
};

export default Logo;
