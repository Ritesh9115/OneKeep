import React, { useState, useEffect, useRef } from 'react';
import { Search, Sparkles, X, ArrowRight, Loader2 } from 'lucide-react';
import { searchService } from '../../../services/api/searchService';
import { useLanguage } from '../../../context/LanguageContext';

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'groceries', label: 'Groceries' },
  { id: 'restaurants', label: 'Restaurants' },
  { id: 'services', label: 'Services' },
  { id: 'rentals', label: 'Rentals' },
  { id: 'electronics', label: 'Electronics' },
];

export const UniversalSearchBar = ({
  query,
  onQueryChange,
  useGenerative,
  onToggleGenerative,
  selectedCategory,
  onSelectCategory,
  onSearchSubmit,
}) => {
  const { language } = useLanguage();
  const [suggestions, setSuggestions] = useState([]);
  const [isOpenSuggestions, setIsOpenSuggestions] = useState(false);
  const [isLoadingAutocomplete, setIsLoadingAutocomplete] = useState(false);
  const containerRef = useRef(null);

  // Debounced autocomplete search
  useEffect(() => {
    if (!query.trim() || query.length < 2) {
      setSuggestions([]);
      setIsOpenSuggestions(false);
      return;
    }

    const abortController = new AbortController();
    setIsLoadingAutocomplete(true);

    const timer = setTimeout(async () => {
      try {
        const items = await searchService.autocomplete(query, 6, abortController.signal);
        setSuggestions(items);
        setIsOpenSuggestions(items.length > 0);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setSuggestions([]);
        }
      } finally {
        setIsLoadingAutocomplete(false);
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      abortController.abort();
    };
  }, [query]);

  // Click outside to dismiss autocomplete
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpenSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      setIsOpenSuggestions(false);
      onSearchSubmit(query);
    }
  };

  const handleSelectSuggestion = (title) => {
    onQueryChange(title);
    setIsOpenSuggestions(false);
    onSearchSubmit(title);
  };

  return (
    <div ref={containerRef} className="w-full space-y-3">
      {/* Search Input Container */}
      <div className="relative flex items-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl shadow-sm focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[var(--brand-primary)]/20 transition-all p-1.5">
        <Search className="w-5 h-5 text-[var(--text-muted)] ml-3 shrink-0" />

        <input
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (suggestions.length > 0) setIsOpenSuggestions(true);
          }}
          placeholder={
            language === 'hi'
              ? 'खोजें: दूध, मोबाइल रिपेयर, कैमरा रेंटल या रेस्टोरेंट...'
              : 'Search nearby: milk, phone repair, DSLR camera or restaurant...'
          }
          className="w-full bg-transparent px-3 py-2 text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none"
        />

        {query && (
          <button
            onClick={() => {
              onQueryChange('');
              setSuggestions([]);
              setIsOpenSuggestions(false);
            }}
            className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] mr-1"
            aria-label="Clear search query"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Integrated AI Search Button */}
        <button
          onClick={onToggleGenerative}
          type="button"
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shrink-0 ${
            useGenerative
              ? 'bg-gradient-to-r from-[#FF5A1F] to-[#FFC83D] text-white shadow-md shadow-[var(--brand-primary)]/20 scale-102'
              : 'border border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
          }`}
          title="Toggle Natural Language AI Search"
        >
          <Sparkles className={`w-3.5 h-3.5 ${useGenerative ? 'animate-spin-slow' : ''}`} />
          <span>Ask AI</span>
        </button>

        {/* Submit Search Button */}
        <button
          onClick={() => {
            setIsOpenSuggestions(false);
            onSearchSubmit(query);
          }}
          className="ml-1 p-2 rounded-xl bg-[var(--brand-primary)] text-white hover:opacity-95 shrink-0"
          aria-label="Submit search"
        >
          {isLoadingAutocomplete ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <ArrowRight className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Autocomplete Typeahead Suggestions Dropdown */}
      {isOpenSuggestions && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 z-30 mt-1 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl shadow-xl overflow-hidden py-1 max-h-64 overflow-y-auto">
          <div className="px-3 py-1.5 text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider">
            Suggested Local Searches
          </div>
          {suggestions.map((item) => (
            <button
              key={item.id}
              onClick={() => handleSelectSuggestion(item.title)}
              className="w-full flex items-center justify-between px-3.5 py-2 text-left text-xs sm:text-sm hover:bg-[var(--bg-secondary)] text-[var(--text-main)] transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Search className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                <span className="font-medium">{item.title}</span>
              </div>
              {item.category && (
                <span className="text-[11px] text-[var(--text-muted)] bg-[var(--bg-secondary)] px-2 py-0.5 rounded-full">
                  {item.category}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Category Suggestion Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            onClick={() => onSelectCategory(cat.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
              selectedCategory === cat.id
                ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                : 'border border-[var(--border-line)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>
    </div>
  );
};

