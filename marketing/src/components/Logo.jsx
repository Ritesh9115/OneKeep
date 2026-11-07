import React from 'react';

export const Logo = ({ size = 'md', className = '' }) => {
  const sizeClasses = {
    sm: 'h-8 max-w-[36px]',
    md: 'h-10 max-w-[44px]',
    lg: 'h-14 max-w-[60px]',
  };

  return (
    <a
      href="/"
      className={`inline-flex items-center gap-2 group transition-transform duration-150 active:scale-95 ${className}`}
      aria-label="WYNKIE home"
    >
      <img
        src="/assets/Bubbly Orange-Yellow W Logo.png"
        alt="WYNKIE Logo"
        className={`${sizeClasses[size] || sizeClasses.md} w-auto object-contain transition-transform duration-300 group-hover:scale-105`}
        loading="eager"
      />
    </a>
  );
};

