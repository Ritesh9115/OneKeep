// =========================================================================
// WYNKIE — Unified Modal & Overlay Body Scroll Lock Hook
// Completely isolates background scrolling (html + body + Lenis pause),
// assigns dynamic nested z-index layering, enforces LIFO Escape,
// traps keyboard Tab focus inside topmost modal, and restores scroll & focus.
// =========================================================================

import { useEffect, useRef, useState } from 'react';

let lockCount = 0;
let savedScrollY = 0;
let prevStyles = null;
let nextLayerId = 1;

const overlayStack = [];
const lockSubscribers = new Set();
let globalKeydownBound = false;

function notifyLockChange(locked) {
  lockSubscribers.forEach((cb) => {
    try {
      cb(locked);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function isBodyScrollLocked() {
  return lockCount > 0;
}

export function subscribeBodyScrollLock(callback) {
  if (typeof callback !== 'function') return () => {};
  lockSubscribers.add(callback);
  return () => {
    lockSubscribers.delete(callback);
  };
}

function getFocusableElements(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return [];
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  return Array.from(container.querySelectorAll(selector)).filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.closest('[aria-hidden="true"]')) return false;
    return true;
  });
}

function findTopmostDialogElement(topEntry) {
  if (topEntry?.containerRef?.current) {
    return topEntry.containerRef.current;
  }
  if (typeof document === 'undefined') return null;
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]'));
  if (dialogs.length === 0) return null;

  let best = dialogs[dialogs.length - 1];
  let bestZ = -Infinity;
  dialogs.forEach((dlg) => {
    let effectiveZ = 0;
    let node = dlg;
    while (node && node !== document.body && node !== document.documentElement) {
      const inlineZ = Number.parseInt(node.style?.zIndex, 10);
      const computedZ = Number.parseInt(window.getComputedStyle(node)?.zIndex, 10);
      const candidateZ = Number.isFinite(inlineZ)
        ? inlineZ
        : Number.isFinite(computedZ)
        ? computedZ
        : 0;
      if (candidateZ > effectiveZ) {
        effectiveZ = candidateZ;
      }
      node = node.parentElement;
    }
    if (effectiveZ >= bestZ) {
      bestZ = effectiveZ;
      best = dlg;
    }
  });
  return best;
}

function handleGlobalKeyDown(e) {
  if (overlayStack.length === 0) return;
  const top = overlayStack[overlayStack.length - 1];

  if (e.key === 'Escape') {
    if (top && typeof top.onClose === 'function') {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      top.onClose();
    }
    return;
  }

  if (e.key === 'Tab') {
    const dialogEl = findTopmostDialogElement(top);
    if (!dialogEl) return;
    const focusables = getFocusableElements(dialogEl);
    if (focusables.length === 0) {
      e.preventDefault();
      if (!dialogEl.hasAttribute('tabindex')) {
        dialogEl.setAttribute('tabindex', '-1');
      }
      dialogEl.focus?.();
      return;
    }

    const active = document.activeElement;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (!dialogEl.contains(active)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus?.();
      return;
    }

    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus?.();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus?.();
    }
  }
}

function ensureGlobalKeydown() {
  if (typeof window === 'undefined' || globalKeydownBound) return;
  window.addEventListener('keydown', handleGlobalKeyDown, { capture: true });
  globalKeydownBound = true;
}

function cleanupGlobalKeydownIfEmpty() {
  if (typeof window === 'undefined') return;
  if (overlayStack.length === 0 && globalKeydownBound) {
    window.removeEventListener('keydown', handleGlobalKeyDown, { capture: true });
    globalKeydownBound = false;
  }
}

function lockBody() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (lockCount === 0) {
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    const scrollBarWidth = Math.max(
      0,
      (window.innerWidth || 0) - (document.documentElement?.clientWidth || 0)
    );

    const html = document.documentElement;
    const body = document.body;

    prevStyles = {
      htmlOverflow: html.style.overflow,
      htmlOverscrollBehavior: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscrollBehavior: body.style.overscrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyWidth: body.style.width,
      bodyPaddingRight: body.style.paddingRight,
    };

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${savedScrollY}px`;
    body.style.width = '100%';
    if (scrollBarWidth > 0) {
      body.style.paddingRight = `${scrollBarWidth}px`;
    }
    notifyLockChange(true);
  }
  lockCount++;
}

function unlockBody() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount === 0 && prevStyles) {
    const html = document.documentElement;
    const body = document.body;

    html.style.overflow = prevStyles.htmlOverflow;
    html.style.overscrollBehavior = prevStyles.htmlOverscrollBehavior;
    body.style.overflow = prevStyles.bodyOverflow;
    body.style.overscrollBehavior = prevStyles.bodyOverscrollBehavior;
    body.style.position = prevStyles.bodyPosition;
    body.style.top = prevStyles.bodyTop;
    body.style.width = prevStyles.bodyWidth;
    body.style.paddingRight = prevStyles.bodyPaddingRight;

    const prevHtmlScrollBehavior = html.style.scrollBehavior;
    html.style.scrollBehavior = 'auto';
    try {
      window.scrollTo(0, savedScrollY);
    } catch {
      // Ignore in test environments implementing read-only scrollTo
    }
    html.style.scrollBehavior = prevHtmlScrollBehavior;

    prevStyles = null;
    notifyLockChange(false);
  }
}

function restorePreviousFocus(prevFocus) {
  if (!prevFocus || typeof prevFocus.focus !== 'function') return;
  const run = () => {
    if (prevFocus.isConnected) {
      try {
        prevFocus.focus({ preventScroll: true });
      } catch {
        prevFocus.focus?.();
      }
    }
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(run);
  } else {
    run();
  }
}

/**
 * Custom hook to lock document scrolling when an overlay/dialog is open,
 * handle nested stacking z-index, LIFO Escape, Tab focus containment, and focus restoration.
 *
 * @param {boolean} isOpen - Whether the overlay is visible
 * @param {Function} [onClose] - Dismiss callback invoked ONLY when this overlay is topmost
 * @param {Object|Object} [optionsOrRef] - `{ minZIndex, containerRef }` or React ref to dialog element
 * @returns {{ zIndex: number }}
 */
export function useBodyScrollLock(isOpen, onClose = null, optionsOrRef = null) {
  const opts =
    optionsOrRef && typeof optionsOrRef === 'object' && 'current' in optionsOrRef
      ? { containerRef: optionsOrRef }
      : optionsOrRef || {};

  const minZIndex = Number.isFinite(opts.minZIndex) ? opts.minZIndex : 60;
  const containerRef = opts.containerRef || null;

  const [zIndex, setZIndex] = useState(() =>
    Math.max(minZIndex, 60 + overlayStack.length * 10)
  );
  const isLockedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      if (isLockedRef.current) {
        unlockBody();
        isLockedRef.current = false;
      }
      return undefined;
    }

    const prevFocus =
      typeof document !== 'undefined' ? document.activeElement : null;
    const assignedZ = Math.max(minZIndex, 60 + overlayStack.length * 10);
    setZIndex(assignedZ);

    const id = nextLayerId++;
    const entry = {
      id,
      zIndex: assignedZ,
      containerRef,
      onClose: () => onCloseRef.current?.(),
      prevFocus,
    };

    overlayStack.push(entry);
    ensureGlobalKeydown();
    lockBody();
    isLockedRef.current = true;

    return () => {
      const idx = overlayStack.findIndex((item) => item.id === id);
      const removed = idx !== -1 ? overlayStack.splice(idx, 1)[0] : entry;
      cleanupGlobalKeydownIfEmpty();

      if (isLockedRef.current) {
        unlockBody();
        isLockedRef.current = false;
      }

      if (removed?.prevFocus) {
        restorePreviousFocus(removed.prevFocus);
      }
    };
  }, [isOpen, minZIndex, containerRef]);

  return { zIndex };
}

export function _resetScrollLockForTests() {
  overlayStack.length = 0;
  lockCount = 0;
  prevStyles = null;
  savedScrollY = 0;
  cleanupGlobalKeydownIfEmpty();
}

export default useBodyScrollLock;
