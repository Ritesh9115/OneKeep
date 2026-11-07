import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { HomePage } from '../features/marketing/HomePage';
import { LanguageProvider } from '../context/LanguageContext';

describe('WYNKIE — Public Marketing Homepage', () => {
  it('renders hero headline, proof points, and interactive search phone frame', () => {
    render(
      <LanguageProvider>
        <BrowserRouter>
          <HomePage />
        </BrowserRouter>
      </LanguageProvider>
    );

    // Headline
    expect(screen.getByText(/Your whole neighbourhood/i)).toBeInTheDocument();
    expect(screen.getByText(/One search/i)).toBeInTheDocument();

    // Proof points
    expect(screen.getByText('5 in 1')).toBeInTheDocument();
    expect(screen.getByText('Hinglish')).toBeInTheDocument();
    expect(screen.getByText('1 cart')).toBeInTheDocument();

    // Interactive chips
    expect(screen.getByText('Repair')).toBeInTheDocument();
    expect(screen.getByText('Shop')).toBeInTheDocument();
    expect(screen.getByText('Grocery')).toBeInTheDocument();
    expect(screen.getByText('Rent')).toBeInTheDocument();
  });

  it('renders 5 local commerce vertical tiles', () => {
    render(
      <LanguageProvider>
        <BrowserRouter>
          <HomePage />
        </BrowserRouter>
      </LanguageProvider>
    );

    expect(screen.getByText('Shop nearby')).toBeInTheDocument();
    expect(screen.getByText('Order food')).toBeInTheDocument();
    expect(screen.getByText('Book services')).toBeInTheDocument();
    expect(screen.getByText('Rent anything')).toBeInTheDocument();
    expect(screen.getByText('Shop with friends')).toBeInTheDocument();
  });

  it('renders multi-vendor order decomposition and progress cards', () => {
    render(
      <LanguageProvider>
        <BrowserRouter>
          <HomePage />
        </BrowserRouter>
      </LanguageProvider>
    );

    expect(screen.getByText(/One checkout/i)).toBeInTheDocument();
    expect(screen.getByText(/Every vendor tracked/i)).toBeInTheDocument();
    expect(screen.getByText('Birthday Celebration Plan')).toBeInTheDocument();
    expect(screen.getByText(/Party Palace · Decor/i)).toBeInTheDocument();
    expect(screen.getByText(/Cake Corner · Fresh Bakery/i)).toBeInTheDocument();
    expect(screen.getByText(/Snap Studio · Photographer/i)).toBeInTheDocument();
  });

  it('renders 5-step journey from search to doorstep', () => {
    render(
      <LanguageProvider>
        <BrowserRouter>
          <HomePage />
        </BrowserRouter>
      </LanguageProvider>
    );

    expect(screen.getByText('From search to doorstep.')).toBeInTheDocument();
    expect(screen.getByText('Search')).toBeInTheDocument();
    expect(screen.getByText('Compare')).toBeInTheDocument();
    expect(screen.getByText('Pay once')).toBeInTheDocument();
    expect(screen.getByText('Vendor preps')).toBeInTheDocument();
    expect(screen.getByText('Rider delivers')).toBeInTheDocument();
  });
});

