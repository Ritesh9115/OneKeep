import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import App from '../App';

describe('WYNKIE Marketing Website (wynkie.in)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.setAttribute('data-theme', 'light');
    document.documentElement.classList.remove('dark');
  });

  it('renders authentic standalone W logo symbol and primary navigation links', () => {
    render(<App />);
    const logoImgs = screen.getAllByAltText('WYNKIE Logo');
    expect(logoImgs.length).toBeGreaterThanOrEqual(1);

    expect(screen.getByText('Explore')).toBeInTheDocument();
    expect(screen.getByText('5-in-1')).toBeInTheDocument();
    expect(screen.getByText('How It Works')).toBeInTheDocument();
    const businessLinks = screen.getAllByText('For Businesses');
    expect(businessLinks.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Sign In')).toBeInTheDocument();
  });

  it('renders hero headline and primary CTA to shop.wynkie.in', () => {
    render(<App />);
    const headlines = screen.getAllByText(/Your whole neighbourhood\./i);
    expect(headlines.length).toBeGreaterThanOrEqual(1);

    const searchSpans = screen.getAllByText(/One search\./i);
    expect(searchSpans.length).toBeGreaterThanOrEqual(1);

    const exploreBtns = screen.getAllByRole('link', { name: /Explore WYNKIE/i });
    expect(exploreBtns.length).toBeGreaterThanOrEqual(1);
    expect(exploreBtns[0].getAttribute('href')).toContain('shop.wynkie.in');
  });

  it('renders all key marketing sections', () => {
    render(<App />);
    // Section 1: What is WYNKIE?
    expect(screen.getByText('What is WYNKIE?')).toBeInTheDocument();

    // Section 2: Five-in-One Local Experience
    expect(screen.getByText('Five-in-One Local Experience')).toBeInTheDocument();

    // Section 3: AI-Powered Local Discovery
    expect(screen.getByText('AI-Powered Local Discovery')).toBeInTheDocument();

    // Section 4: Social Discovery Through Shops, Stories & Reels
    expect(screen.getByText(/Social Discovery Through Shops, Stories & Reels/i)).toBeInTheDocument();

    // Section 5: One Multi-Vendor Shopping Cart
    expect(screen.getByText('One Multi-Vendor Shopping Cart')).toBeInTheDocument();

    // Section 6: How WYNKIE Works
    expect(screen.getByText('How WYNKIE Works')).toBeInTheDocument();

    // Section 7 & 8: Benefits
    expect(screen.getByText('Why Shoppers Love WYNKIE')).toBeInTheDocument();
    expect(screen.getByText('Empowering Independent Merchants')).toBeInTheDocument();

    // Section 9: Vendor Onboarding
    expect(screen.getByText('Get Your Store Online in Minutes')).toBeInTheDocument();

    // Section 10: Safety, Payments & Privacy
    expect(screen.getByText('Safety, Payments & Privacy')).toBeInTheDocument();

    // Section 11: Final CTA
    expect(screen.getByText('Explore WYNKIE Now')).toBeInTheDocument();

    // Section 12: Footer with domain identifiers
    expect(screen.getByText(/wynkie\.in \(Marketing\)/i)).toBeInTheDocument();
    expect(screen.getByText(/shop\.wynkie\.in \(Application\)/i)).toBeInTheDocument();
  });

  it('interacts with AI search sample prompts in the interactive preview', () => {
    render(<App />);
    const promptBtn = screen.getByText('Fresh organic paneer near me');
    expect(promptBtn).toBeInTheDocument();
    fireEvent.click(promptBtn);

    // Verify intent classification or query updates
    expect(screen.getByText(/Indirapuram, Sector 4 · 34 Shops Online/i)).toBeInTheDocument();
  });

  it('toggles dark theme and updates document attribute', () => {
    render(<App />);
    const themeBtns = screen.getAllByLabelText('Toggle color theme');
    expect(themeBtns.length).toBeGreaterThanOrEqual(1);

    // Initial state is light
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');

    // Toggle to dark
    fireEvent.click(themeBtns[0]);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    // Toggle back to light
    fireEvent.click(themeBtns[0]);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('handles denied browser geolocation gracefully and preserves manual availability check', () => {
    const origGeo = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_success, error) => error({ code: 1 }),
      },
    });

    render(<App />);
    const locBtn = screen.getByRole('button', { name: /Use my location/i });
    fireEvent.click(locBtn);
    expect(screen.getByText(/Location permission declined/i)).toBeInTheDocument();

    const cityInput = screen.getByLabelText(/Enter city or PIN code/i);
    fireEvent.change(cityInput, { target: { value: '141001' } });
    expect(cityInput.value).toBe('141001');

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: origGeo,
    });
  });
});
