import React from 'react';
import { Link } from 'react-router-dom';

export const inputClass =
  'w-full min-h-[44px] rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] px-3 text-sm text-[var(--text-main)]';

export function PrimaryButton({ type = 'button', className = '', ...props }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 text-sm font-bold text-white disabled:opacity-50 ${className}`}
      {...props}
    />
  );
}

export function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold">{label}</span>
      {children}
    </label>
  );
}

export function Notice({ tone = 'info', children }) {
  const colours = {
    info: 'border-[var(--border-line)] bg-[var(--bg-secondary)]',
    error: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
    success: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
  };
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl border p-3 text-sm ${colours[tone]}`}>{children}</div>;
}

export function Card({ title, shop, children }) {
  return (
    <article className="space-y-3 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4">
      <header>
        <h2 className="text-base font-bold">{title}</h2>
        {shop?.slug && (
          <Link to={`/shops/${shop.slug}`} className="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--brand-primary)]">
            {shop.tradeName}
          </Link>
        )}
      </header>
      {children}
    </article>
  );
}

export function TabState({ isLoading, isError, onRetry, isEmpty, emptyText, children }) {
  if (isLoading) return <p className="py-10 text-center text-sm text-[var(--text-muted)]">Loading…</p>;
  if (isError) {
    return (
      <div className="space-y-3 py-10 text-center text-sm">
        <p>We could not load this. Please check your internet.</p>
        <PrimaryButton onClick={() => onRetry()}>Try again</PrimaryButton>
      </div>
    );
  }
  if (isEmpty) return <p className="py-10 text-center text-sm text-[var(--text-muted)]">{emptyText}</p>;
  return children;
}
