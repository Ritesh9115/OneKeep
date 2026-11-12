// =========================================================================
// WYNKIE Design System — Modal Component
// Supports Motion entrance, backdrop blur, LIFO ESC dismiss, scroll lock & focus trap
// =========================================================================

import React from 'react';
import { X } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { OverlayPortal } from './OverlayPortal';

export const Modal = ({
  isOpen,
  onClose,
  title = null,
  description = null,
  children,
  maxWidth = 'max-w-lg',
  className = '',
}) => {
  const { zIndex } = useBodyScrollLock(Boolean(isOpen), onClose);

  return (
    <OverlayPortal>
      <AnimatePresence>
        {isOpen && (
          <div
            className="fixed inset-0 flex items-center justify-center p-4 overflow-hidden"
            style={{ zIndex }}
            data-lenis-prevent
          >
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
              onClick={onClose}
              aria-hidden="true"
            />

            {/* Modal Card Surface */}
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className={`
                relative w-full ${maxWidth} bg-[var(--bg-card)] border border-[var(--border-line)]
                rounded-3xl p-6 sm:p-8 shadow-2xl z-10 max-h-[90dvh] overflow-y-auto overscroll-contain no-scrollbar
                ${className}
              `}
              role="dialog"
              aria-modal="true"
            >
              <button
                type="button"
                onClick={onClose}
                className="absolute top-5 right-5 p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors"
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>

              {(title || description) && (
                <div className="mb-5 space-y-1 pr-6 text-left">
                  {title && (
                    <h3 className="font-display font-bold text-xl text-[var(--text-main)]">
                      {title}
                    </h3>
                  )}
                  {description && (
                    <p className="text-xs text-[var(--text-muted)]">
                      {description}
                    </p>
                  )}
                </div>
              )}

              {children}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </OverlayPortal>
  );
};

export default Modal;
