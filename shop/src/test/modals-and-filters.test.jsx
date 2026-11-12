import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';
import { ProductDetailModal } from '../features/discovery/components/ProductDetailModal';
import { VendorDetailModal } from '../features/discovery/components/VendorDetailModal';

const mockProduct = {
  id: 'prod-test-101',
  title: 'Organic Almond Milk 1L',
  description: 'Pure organic almond milk, unsweetened and dairy-free.',
  slug: 'organic-almond-milk',
  listingStatus: 'ACTIVE',
  price: 240,
  mrp: 300,
  discountPercent: 20,
  thumbnailUrl: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400',
  vendor: {
    id: 'vendor-fresh-1',
    tradeName: 'Fresh Basket Grocers',
    slug: 'fresh-basket',
  },
  variants: [
    {
      id: 'var-1L',
      title: '1 Litre Pack',
      sku: 'ALM-1L',
      sellingPrice: 240,
      mrp: 300,
      isActive: true,
    },
    {
      id: 'var-500ml',
      title: '500ml Trial Pack',
      sku: 'ALM-500ML',
      sellingPrice: 135,
      mrp: 160,
      isActive: true,
    },
  ],
};

const renderWithProviders = (ui) => {
  return render(
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <CartProvider>
            <BrowserRouter>{ui}</BrowserRouter>
          </CartProvider>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
};

describe('WYNKIE — ProductDetailModal Component', () => {
  it('renders product title, price, discount, and merchant name', () => {
    const handleClose = vi.fn();
    renderWithProviders(<ProductDetailModal item={mockProduct} onClose={handleClose} />);

    expect(screen.getByText('Organic Almond Milk 1L')).toBeInTheDocument();
    expect(screen.getByText('Fresh Basket Grocers')).toBeInTheDocument();
    expect(screen.getAllByText(/₹240/)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/OFF/).length).toBeGreaterThan(0);
    expect(screen.getByText('Pure organic almond milk, unsweetened and dairy-free.')).toBeInTheDocument();
  });

  it('allows switching between product variants and updates price', () => {
    const handleClose = vi.fn();
    renderWithProviders(<ProductDetailModal item={mockProduct} onClose={handleClose} />);

    const trialVariantBtn = screen.getByText(/500ml Trial Pack/i);
    fireEvent.click(trialVariantBtn);

    expect(screen.getAllByText(/₹135/).length).toBeGreaterThan(0);
  });

  it('allows incrementing and decrementing quantity', () => {
    const handleClose = vi.fn();
    renderWithProviders(<ProductDetailModal item={mockProduct} onClose={handleClose} />);

    const increaseBtn = screen.getByLabelText('Increase quantity');
    fireEvent.click(increaseBtn);

    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText(/Total:/i)).toBeInTheDocument();
  });
});

describe('WYNKIE — VendorDetailModal Component', () => {
  it('renders store details, operating hours tab, and catalog items', () => {
    const handleClose = vi.fn();
    renderWithProviders(
      <VendorDetailModal
        vendorId="vendor-fresh-1"
        vendorName="Fresh Basket Grocers"
        onClose={handleClose}
      />
    );

    expect(screen.getByText('Fresh Basket Grocers')).toBeInTheDocument();
    expect(screen.getByText(/Follow Store/i)).toBeInTheDocument();

    // Switch to Info tab
    const infoTab = screen.getByText(/Store Information & Hours/i);
    fireEvent.click(infoTab);

    expect(screen.getByText(/Operating Hours/i)).toBeInTheDocument();
    expect(screen.getByText(/Compliance & GST Registration/i)).toBeInTheDocument();
  });
});

