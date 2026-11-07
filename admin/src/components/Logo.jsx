import React from 'react';

export const Logo = ({ size = 'md', className = '' }) => {
  const sizeMap = {
    sm: 'w-7 h-7',
    md: 'w-9 h-9',
    lg: 'w-11 h-11',
  };

  return (
    <div className={`relative flex items-center justify-center shrink-0 ${sizeMap[size] || sizeMap.md} ${className}`}>
      <svg
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-sm"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="adminLogoGrad" x1="10" y1="10" x2="90" y2="90" gradientUnits="userSpaceOnUse">
            <stop stopColor="#9C27B0" />
            <stop offset="0.5" stopColor="#673AB7" />
            <stop offset="1" stopColor="#3F51B5" />
          </linearGradient>
          <radialGradient id="adminGlow" cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse">
            <stop stopColor="#BA68C8" stopOpacity="0.4" />
            <stop offset="1" stopColor="#673AB7" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="100" height="100" rx="28" fill="url(#adminLogoGrad)" />
        <rect width="100" height="100" rx="28" fill="url(#adminGlow)" />

        <path
          d="M26 34 C 27 34, 30 38, 33 55 C 35 65, 37 70, 41 70 C 45 70, 48 64, 50 54 C 52 44, 54 38, 56 38 C 58 38, 60 44, 62 54 C 64 64, 67 70, 71 70 C 75 70, 77 65, 79 55 C 82 38, 85 34, 86 34"
          stroke="white"
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="28" cy="34" r="3.5" fill="white" />
        <circle cx="84" cy="34" r="3.5" fill="white" />
      </svg>
    </div>
  );
};

export default Logo;

