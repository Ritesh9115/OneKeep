import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import Button from './Button';

export function ErrorState({
  title = 'Something went wrong',
  message = 'We could not load this content right now. Please try again.',
  onRetry,
  retryLabel = 'Try Again',
  className = '',
}) {
  return (
    <div className={`flex flex-col items-center justify-center text-center p-8 md:p-12 rounded-2xl bg-[var(--bg-card)] border border-rose-500/20 ${className}`}>
      <div className="w-14 h-14 rounded-2xl bg-rose-500/10 flex items-center justify-center text-rose-500 mb-4">
        <AlertCircle className="w-7 h-7" />
      </div>
      <h3 className="text-base md:text-lg font-semibold text-[var(--text-main)] mb-1.5">
        {title}
      </h3>
      <p className="text-xs md:text-sm text-[var(--text-muted)] max-w-sm mb-6 leading-relaxed">
        {message}
      </p>
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          leftIcon={<RotateCcw className="w-4 h-4" />}
        >
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

export default ErrorState;
