import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import IconButton from './IconButton';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { OverlayPortal } from './OverlayPortal';

export function Drawer({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  position = 'right',
  width = 'max-w-md',
  className = '',
  showClose = true,
}) {
  const { zIndex } = useBodyScrollLock(Boolean(isOpen), onClose);

  const isBottom = position === 'bottom';

  const variants = isBottom
    ? {
        initial: { y: '100%' },
        animate: { y: 0 },
        exit: { y: '100%' },
      }
    : {
        initial: { x: '100%' },
        animate: { x: 0 },
        exit: { x: '100%' },
      };

  return (
    <OverlayPortal>
      <AnimatePresence>
        {isOpen && (
          <div
            className="fixed inset-0 flex overflow-hidden"
            style={{ zIndex }}
            role="dialog"
            aria-modal="true"
            aria-label={title || 'Drawer'}
            data-lenis-prevent
          >
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={onClose}
              className="fixed inset-0 bg-black/45 backdrop-blur-sm"
              aria-hidden="true"
            />

            {/* Drawer container */}
            <div
              className={`fixed inset-0 pointer-events-none flex ${
                isBottom ? 'items-end' : 'justify-end'
              }`}
            >
              <motion.div
                variants={variants}
                initial="initial"
                animate="animate"
                exit="exit"
                transition={{ type: 'spring', damping: 28, stiffness: 280 }}
                className={`pointer-events-auto w-full ${
                  isBottom ? 'rounded-t-2xl max-h-[85dvh]' : `${width} h-full`
                } bg-[var(--bg-card)] border-l border-[var(--border-line)] shadow-2xl flex flex-col overflow-hidden ${className}`}
              >
                {/* Header */}
                {(title || showClose) && (
                  <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-line)] bg-[var(--bg-main)]/60 shrink-0">
                    <div>
                      {title && (
                        <h3 className="text-base font-semibold text-[var(--text-main)]">
                          {title}
                        </h3>
                      )}
                      {subtitle && (
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          {subtitle}
                        </p>
                      )}
                    </div>
                    {showClose && (
                      <IconButton
                        icon={X}
                        variant="ghost"
                        size="sm"
                        label="Close drawer"
                        onClick={onClose}
                      />
                    )}
                  </div>
                )}

                {/* Body */}
                <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">
                  {children}
                </div>
              </motion.div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </OverlayPortal>
  );
}

export default Drawer;
