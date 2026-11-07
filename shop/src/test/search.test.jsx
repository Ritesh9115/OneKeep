import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { UniversalSearchBar } from '../features/discovery/components/UniversalSearchBar';
import { LanguageProvider } from '../context/LanguageContext';
import { searchService } from '../services/api/searchService';

vi.mock('../services/api/searchService', () => ({
  searchService: {
    autocomplete: vi.fn().mockResolvedValue([
      { id: '1', title: 'Milk 1 Litre', slug: 'milk-1l', category: 'Groceries' },
      { id: '2', title: 'Mobile screen repair', slug: 'repair-screen', category: 'Services' },
    ]),
    search: vi.fn().mockResolvedValue({
      query: 'milk',
      results: [],
      total: 0,
    }),
  },
}));

function SearchBarWrapper() {
  const [query, setQuery] = useState('');
  const [useGenerative, setUseGenerative] = useState(false);
  const [cat, setCat] = useState('all');

  return (
    <LanguageProvider>
      <UniversalSearchBar
        query={query}
        onQueryChange={setQuery}
        useGenerative={useGenerative}
        onToggleGenerative={() => setUseGenerative(!useGenerative)}
        selectedCategory={cat}
        onSelectCategory={setCat}
        onSearchSubmit={vi.fn()}
      />
    </LanguageProvider>
  );
}

describe('WYNKIE — Universal Search Bar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders search input and category suggestion pills', () => {
    render(<SearchBarWrapper />);

    expect(screen.getByPlaceholderText(/search nearby/i)).toBeInTheDocument();
    expect(screen.getByText('All')).toBeInTheDocument();
    expect(screen.getByText('Groceries')).toBeInTheDocument();
    expect(screen.getByText('Restaurants')).toBeInTheDocument();
    expect(screen.getByText('Services')).toBeInTheDocument();
    expect(screen.getByText('Rentals')).toBeInTheDocument();
  });

  it('toggles natural language AI search mode when Ask AI is clicked', () => {
    render(<SearchBarWrapper />);

    const aiButton = screen.getByTitle(/toggle natural language ai search/i);
    expect(aiButton).toBeInTheDocument();

    // Click Ask AI
    fireEvent.click(aiButton);
    expect(aiButton).toHaveClass('from-[#FF5A1F]');
  });

  it('displays autocomplete dropdown when typing at least 2 characters', async () => {
    render(<SearchBarWrapper />);

    const input = screen.getByPlaceholderText(/search nearby/i);
    fireEvent.change(input, { target: { value: 'mil' } });

    await waitFor(() => {
      expect(searchService.autocomplete).toHaveBeenCalledWith('mil', 6, expect.any(AbortSignal));
      expect(screen.getByText('Milk 1 Litre')).toBeInTheDocument();
      expect(screen.getByText('Mobile screen repair')).toBeInTheDocument();
    });
  });
});

