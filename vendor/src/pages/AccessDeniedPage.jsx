import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, ArrowRight, ExternalLink } from 'lucide-react';
import { Logo } from '../components/Logo';

export function AccessDeniedPage({ reason }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4">
      <div className="w-full max-w-lg rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center shadow-xl">
        <div className="flex justify-center">
          <Logo size="md" />
        </div>
        <div className="mt-5 w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="mt-4 font-display font-bold text-2xl text-[var(--text-main)]">
          Vendor Portal Access Restricted
        </h1>
        <p className="mt-2 text-sm text-[var(--text-muted)] leading-relaxed">
          {reason ||
            'Full Vendor Hub operations are available only after your store application and KYC compliance documents are verified and activated by WYNKIE Admin.'}
        </p>

        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            to="/onboarding"
            className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-sm font-bold inline-flex items-center justify-center gap-2"
          >
            <span>Go to Store Onboarding</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
          <a
            href="https://shop.wynkie.in"
            className="w-full sm:w-auto px-5 py-2.5 rounded-2xl border border-[var(--border-line)] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[var(--bg-secondary)]"
          >
            <span>Return to WYNKIE Shop</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </div>
    </div>
  );
}
