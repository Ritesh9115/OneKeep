import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import IconButton from './IconButton';

export function Toast({
  isOpen,
  onClose,
  title,
  message,
  variant = 'info',
  className = '',
}) {
  const icons = {
    info: <Info className="w-5 h-5 text-[var(--brand-primary)]" />,
    success: <CheckCircle2 className="w-5 h-5 text-emerald-500" />,
    warning: <AlertTriangle className="w-5 h-5 text-amber-500" />,
    error: <AlertCircle className="w-5 h-5 text-rose-500" />,
  };

  const borders = {
    info: 'border-l-4 border-l-[var(--brand-primary)]',
    success: 'border-l-4 border-l-emerald-500',
    warning: 'border-l-4 border-l-amber-500',
    error: 'border-l-4 border-l-rose-500',
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.96 }}
          transition={{ duration: 0.2 }}
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm w-full bg-[var(--bg-card)] border border-[var(--border-line)] ${borders[variant]} rounded-xl shadow-xl p-4 flex items-start gap-3 ${className}`}
        >
          <div className="flex-shrink-0 mt-0.5">{icons[variant]}</div>
          <div className="flex-1 min-w-0">
            {title && (
              <h4 className="text-sm font-semibold text-[var(--text-main)]">
                {title}
              </h4>
            )}
            {message && (
              <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                {message}
              </p>
            )}
          </div>
          {onClose && (
            <IconButton
              icon={X}
              variant="ghost"
              size="sm"
              label="Dismiss notification"
              onClick={onClose}
              className="-mr-1.5 -mt-1.5"
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default Toast;
