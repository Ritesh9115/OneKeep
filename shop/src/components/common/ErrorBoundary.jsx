// =========================================================================
// WYNKIE — Root & Subtree React ErrorBoundary
// Catches render exceptions, recovers from stale-chunk Vite deployments,
// logs sanitized diagnostics (PII/secrets redacted), and provides safe retry.
// =========================================================================

import React from 'react';
import { AlertCircle, RotateCcw, Home, ChevronDown, ChevronUp } from 'lucide-react';

function isChunkLoadError(error) {
  if (!error) return false;
  const msg = String(error.message || error || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('importing a module script failed') ||
    msg.includes('dynamically imported module')
  );
}

function sanitizeDiagnostics(err) {
  if (!err) return '';
  let str = String(err.stack || err.message || err);
  str = str.replace(/Bearer\s+[a-zA-Z0-9_\-.]+/gi, 'Bearer [REDACTED]');
  str = str.replace(/ey[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/g, '[REDACTED_JWT]');
  str = str.replace(/[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/g, '[REDACTED_EMAIL]');
  return str;
}

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      showDetails: false,
    };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    // 1. Recover gracefully from stale-bundle / cache drift on new deployments
    if (typeof window !== 'undefined' && isChunkLoadError(error)) {
      try {
        const reloadKey = 'wynkie_chunk_reload_timestamp';
        const lastReload = sessionStorage.getItem(reloadKey);
        const now = Date.now();
        // Allow a single reload attempt every 15 seconds to prevent reload loops
        if (!lastReload || now - Number(lastReload) > 15000) {
          sessionStorage.setItem(reloadKey, String(now));
          window.location.reload();
          return;
        }
      } catch {
        // Fall through to error state if sessionStorage is restricted
      }
    }

    // 2. Sanitized diagnostic logging
    const sanitizedMsg = sanitizeDiagnostics(error);
    const sanitizedStack = errorInfo?.componentStack
      ? sanitizeDiagnostics(errorInfo.componentStack)
      : '';
    console.error(
      '[WYNKIE ErrorBoundary] Render exception caught safely:',
      sanitizedMsg,
      sanitizedStack
    );

    if (typeof this.props.onError === 'function') {
      try {
        this.props.onError(error, errorInfo);
      } catch {}
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, showDetails: false });
    if (typeof this.props.onReset === 'function') {
      try {
        this.props.onReset();
      } catch {}
    }
  };

  handleGoHome = () => {
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        if (typeof this.props.fallback === 'function') {
          return this.props.fallback({
            error: this.state.error,
            resetErrorBoundary: this.handleReset,
          });
        }
        return this.props.fallback;
      }

      const isDev = process.env.NODE_ENV !== 'production';

      return (
        <div
          role="alert"
          aria-live="assertive"
          className="min-safe-h flex flex-col items-center justify-center p-4 sm:p-6 bg-[var(--bg-main)] text-[var(--text-main)] transition-colors select-none"
        >
          <div className="w-full max-w-md p-6 sm:p-8 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-xl text-center space-y-5 animate-in fade-in duration-200">
            {/* Branded Alert Icon */}
            <div className="w-14 h-14 sm:w-16 sm:h-16 mx-auto rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center shadow-xs">
              <AlertCircle className="w-7 h-7 sm:w-8 sm:h-8" />
            </div>

            {/* Header & User Explanation */}
            <div className="space-y-1.5">
              <h2 className="font-display font-extrabold text-lg sm:text-xl text-[var(--text-main)]">
                Something went wrong
              </h2>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                An unexpected view error occurred. Your account and data remain safe.
              </p>
            </div>

            {/* Recovery Action Buttons */}
            <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="w-full sm:flex-1 py-2.5 px-4 rounded-full bg-[var(--brand-primary)] text-white text-xs sm:text-sm font-bold hover:opacity-90 active:scale-98 transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Try Again</span>
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                className="w-full sm:flex-1 py-2.5 px-4 rounded-full bg-[var(--bg-secondary)] text-[var(--text-main)] border border-[var(--border-line)] text-xs sm:text-sm font-semibold hover:bg-[var(--bg-secondary)]/80 active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span>Return Home</span>
              </button>
            </div>

            {/* Optional Collapsible Technical Details */}
            {this.state.error && (
              <div className="pt-2 text-left">
                <button
                  type="button"
                  onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
                  className="flex items-center justify-between w-full text-[11px] text-[var(--text-muted)] hover:text-[var(--text-main)] font-semibold transition-colors py-1 cursor-pointer"
                >
                  <span>Technical details</span>
                  {this.state.showDetails ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {this.state.showDetails && (
                  <pre className="mt-2 p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[10px] text-[var(--text-muted)] font-mono overflow-x-auto whitespace-pre-wrap break-all max-h-36">
                    {isDev
                      ? sanitizeDiagnostics(this.state.error)
                      : String(this.state.error.message || 'Render evaluation error')}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export function withErrorBoundary(Component, errorBoundaryProps = {}) {
  const WrappedComponent = (props) => (
    <ErrorBoundary {...errorBoundaryProps}>
      <Component {...props} />
    </ErrorBoundary>
  );
  WrappedComponent.displayName = `withErrorBoundary(${Component.displayName || Component.name || 'Component'})`;
  return WrappedComponent;
}

export default ErrorBoundary;
