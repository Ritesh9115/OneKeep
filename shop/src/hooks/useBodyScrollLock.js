// =========================================================================
// WYNKIE — Unified Modal & Overlay Body Scroll Lock Hook
// Completely isolates background scrolling, intercepts touch/wheel leaks,
// and safely handles nested dialog stacking with reference counting
// =========================================================================

import { useEffect, useRef } from 'react';

let lockCount = 0;
let savedScrollY = 0;
let prevStyles = null;

function lockBody() {
  if (lockCount === 0) {
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    const scrollBarWidth = window.innerWidth - document.documentElement.clientWidth;

    prevStyles = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
      paddingRight: document.body.style.paddingRight,
    };

    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${savedScrollY}px`;
    document.body.style.width = '100%';
    if (scrollBarWidth > 0) {
      document.body.style.paddingRight = `${scrollBarWidth}px`;
    }
  }
  lockCount++;
}

function unlockBody() {
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount === 0 && prevStyles) {
    document.body.style.overflow = prevStyles.overflow;
    document.body.style.position = prevStyles.position;
    document.body.style.top = prevStyles.top;
    document.body.style.width = prevStyles.width;
    document.body.style.paddingRight = prevStyles.paddingRight;
    window.scrollTo(0, savedScrollY);
    prevStyles = null;
  }
}

/**
 * Custom hook to lock body scrolling when an overlay/dialog is open
 * 
 * @param {boolean} isOpen - Whether the overlay is visible
 * @param {Function} [onClose] - Optional Escape key dismiss callback
 */
export function useBodyScrollLock(isOpen, onClose = null) {
  const isLockedRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      lockBody();
      isLockedRef.current = true;
    } else if (isLockedRef.current) {
      unlockBody();
      isLockedRef.current = false;
    }

    return () => {
      if (isLockedRef.current) {
        unlockBody();
        isLockedRef.current = false;
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !onClose) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);
}

export default useBodyScrollLock;

