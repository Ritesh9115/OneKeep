// =========================================================================
// WYNKIE — Vendor Storefront Standalone Page
// Wraps UnifiedProfileView for canonical vendor routes: /shops/:slug, /v/:slug
// =========================================================================

import React from 'react';
import { useParams } from 'react-router-dom';
import { UnifiedProfileView } from '../profile/components/UnifiedProfileView';

export const ShopDetailPage = () => {
  const { slug, vendorId } = useParams();
  const identifier = slug || vendorId || 'theobroma';

  return (
    <div className="w-full min-h-[100dvh] bg-[var(--bg-main)]">
      <UnifiedProfileView
        identifier={identifier}
        type="VENDOR"
        isModal={false}
      />
    </div>
  );
};

export default ShopDetailPage;
