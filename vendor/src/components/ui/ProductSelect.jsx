import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { catalogService } from '../../services/api/catalogService';

// Pick a product by name. `pick="variant"` returns the size/type id used for
// stock; the default returns the product id used by menus, services and rentals.
export function ProductSelect({ vendorId, value, onChange, pick = 'product', id, className = '', label = 'Choose a product' }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['vendor-listings', vendorId, 'picker'],
    queryFn: ({ signal }) => catalogService.getVendorListings({ vendorId, limit: 100, signal }),
    enabled: Boolean(vendorId),
  });

  const options = useMemo(() => {
    const products = (data?.listings || []).filter((p) => p.listingStatus !== 'ARCHIVED');
    if (pick !== 'variant') return products.map((p) => ({ id: p.id, name: p.title }));
    return products.flatMap((p) =>
      (p.variants || []).map((v) => {
        const size = v.variantTitle || v.title || '';
        return { id: v.id, name: size && size !== p.title ? `${p.title} – ${size}` : p.title };
      })
    );
  }, [data, pick]);

  const first = isLoading ? 'Loading your products…' : isError ? 'Products could not be loaded' : options.length === 0 ? 'Add a product first' : label;
  return (
    <select id={id} required aria-label={id ? undefined : label} value={value} onChange={(e) => onChange(e.target.value)} className={className}>
      <option value="">{first}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>{o.name}</option>
      ))}
    </select>
  );
}
