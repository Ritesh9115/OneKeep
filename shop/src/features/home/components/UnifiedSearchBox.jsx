// =========================================================================
// WYNKIE — Unified AI Discovery & Search Box
// Premium, Instagram-inspired single container supporting Text, Voice, AI Mode & Image Search
// =========================================================================

import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Sparkles,
  Mic,
  MicOff,
  Camera,
  X,
  ArrowRight,
  Loader2,
  AlertCircle,
  Image as ImageIcon,
} from 'lucide-react';
import { searchService } from '../../../services/api/searchService';

export const UnifiedSearchBox = ({
  initialQuery = '',
  onSearch,
  className = '',
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [aiMode, setAiMode] = useState(false);
  const [selectedImage, setSelectedImage] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);

  // Voice Search states
  const [isListening, setIsListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(true);
  const [voiceNotice, setVoiceNotice] = useState(null);
  const recognitionRef = useRef(null);

  // Autocomplete states
  const [suggestions, setSuggestions] = useState([]);
  const [isOpenSuggestions, setIsOpenSuggestions] = useState(false);
  const [isLoadingAutocomplete, setIsLoadingAutocomplete] = useState(false);

  const containerRef = useRef(null);
  const fileInputRef = useRef(null);
  const inputRef = useRef(null);

  // Check Web Speech API availability on mount
  useEffect(() => {
    const SpeechRecognition =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRecognition) {
      setVoiceSupported(false);
    }
  }, []);

  // Debounced autocomplete suggestions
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
        const items = await searchService.autocomplete(query, 5, abortController.signal);
        setSuggestions(items || []);
        setIsOpenSuggestions(items && items.length > 0);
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

  // Click outside listener for suggestions dismiss
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpenSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Voice Search Handler
  const handleToggleVoice = () => {
    if (isListening) {
      // Stop recording
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setVoiceNotice('Voice search is not supported in this browser.');
      setTimeout(() => setVoiceNotice(null), 3500);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-IN'; // Default to Indian English, compatible with Hindi queries too

      recognition.onstart = () => {
        setIsListening(true);
        setVoiceNotice('Listening... Speak now');
      };

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        if (transcript) {
          setQuery(transcript);
          setVoiceNotice(`Recognized: "${transcript}"`);
          setTimeout(() => setVoiceNotice(null), 2500);
          inputRef.current?.focus();
        }
        setIsListening(false);
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        if (event.error === 'not-allowed') {
          setVoiceNotice('Microphone access denied. Please check permissions.');
        } else if (event.error === 'no-speech') {
          setVoiceNotice('No speech detected. Please try again.');
        } else {
          setVoiceNotice(`Voice error: ${event.error}`);
        }
        setTimeout(() => setVoiceNotice(null), 4000);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      setIsListening(false);
      setVoiceNotice('Unable to access microphone.');
      setTimeout(() => setVoiceNotice(null), 3000);
    }
  };

  // Image Selection Handler
  const handleImageFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setVoiceNotice('Please select an image file (PNG, JPG, WebP).');
      setTimeout(() => setVoiceNotice(null), 3000);
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setVoiceNotice('Image size should be less than 5MB.');
      setTimeout(() => setVoiceNotice(null), 3000);
      return;
    }

    setSelectedImage(file);
    const url = URL.createObjectURL(file);
    setImagePreviewUrl(url);
    setVoiceNotice('Image attached for visual search');
    setTimeout(() => setVoiceNotice(null), 2000);
  };

  const handleRemoveImage = () => {
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
    }
    setSelectedImage(null);
    setImagePreviewUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e) => {
    e?.preventDefault();
    setIsOpenSuggestions(false);
    if (query.trim() || selectedImage) {
      onSearch?.({
        query: query.trim(),
        aiMode,
        imageFile: selectedImage,
      });
    }
  };

  const handleSelectSuggestion = (suggestionTitle) => {
    setQuery(suggestionTitle);
    setIsOpenSuggestions(false);
    onSearch?.({
      query: suggestionTitle,
      aiMode,
      imageFile: selectedImage,
    });
  };

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      {/* Hidden File Input for Image Search */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleImageFileChange}
        className="hidden"
        aria-hidden="true"
      />

      {/* Unified Search Container */}
      <form
        onSubmit={handleSubmit}
        className="w-full bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-2 sm:p-2.5 shadow-sm hover:border-[var(--brand-primary)]/40 focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[var(--brand-primary)]/15 transition-all"
        role="search"
      >
        {/* Main Row: Input and Controls */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          {/* Left: Search Input & Image Attachment Preview */}
          <div className="flex-1 flex items-center gap-2 min-w-0 px-2">
            <Search className="w-5 h-5 text-[var(--text-muted)] shrink-0" />

            {/* Attached Image Thumbnail inside the box */}
            {imagePreviewUrl && (
              <div className="relative shrink-0 w-8 h-8 rounded-lg overflow-hidden border border-[var(--border-line)] group">
                <img
                  src={imagePreviewUrl}
                  alt="Search attachment preview"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={handleRemoveImage}
                  className="absolute inset-0 bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                  aria-label="Remove attached image"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => {
                if (suggestions.length > 0) setIsOpenSuggestions(true);
              }}
              placeholder={
                aiMode
                  ? 'Ask anything: "Find a cozy cafe nearby with fast wifi"...'
                  : 'Search products, services, shops...'
              }
              className="w-full bg-transparent text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none py-1.5 font-medium"
              aria-label="Search query"
            />

            {/* Clear Query Button */}
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSuggestions([]);
                  setIsOpenSuggestions(false);
                }}
                className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] shrink-0"
                aria-label="Clear query"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Right: Unified Controls Strip (AI Mode, Mic, Image, Submit) */}
          <div className="flex items-center justify-end gap-1.5 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--border-line)]/60 shrink-0">
            {/* 1. AI Search Mode Toggle */}
            <button
              type="button"
              onClick={() => setAiMode((prev) => !prev)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-semibold transition-all shrink-0 select-none ${
                aiMode
                  ? 'bg-gradient-to-r from-[#FF5A1F] to-[#FFC83D] text-white shadow-xs scale-102 font-bold'
                  : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-line)]'
              }`}
              title="Toggle natural-language AI mode"
              aria-pressed={aiMode}
            >
              <Sparkles className={`w-3.5 h-3.5 ${aiMode ? 'animate-spin-slow fill-white' : ''}`} />
              <span>AI Mode</span>
            </button>

            {/* 2. Microphone / Voice Input */}
            <button
              type="button"
              onClick={handleToggleVoice}
              className={`p-2 rounded-2xl transition-all shrink-0 relative ${
                isListening
                  ? 'bg-red-500 text-white animate-pulse shadow-sm'
                  : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-line)] hover:bg-[var(--bg-card)]'
              }`}
              title={isListening ? 'Stop listening' : 'Search with voice (Microphone)'}
              aria-label={isListening ? 'Stop voice recording' : 'Start voice search'}
            >
              {isListening ? (
                <MicOff className="w-4 h-4 animate-bounce" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            {/* 3. Image Search / File Attachment */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`p-2 rounded-2xl transition-all shrink-0 ${
                selectedImage
                  ? 'bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/40 font-bold'
                  : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-line)] hover:bg-[var(--bg-card)]'
              }`}
              title="Search by image (upload photo)"
              aria-label="Attach image for visual search"
            >
              <Camera className="w-4 h-4" />
            </button>

            {/* 4. Submit Arrow Button */}
            <button
              type="submit"
              className="p-2 rounded-2xl bg-[var(--brand-primary)] text-white hover:opacity-90 active:scale-95 transition-all shrink-0 shadow-xs"
              aria-label="Submit search"
            >
              {isLoadingAutocomplete ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowRight className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Temporary Notification Banner (Voice or Image status) */}
        {voiceNotice && (
          <div className="mt-2 pt-2 border-t border-[var(--border-line)]/50 flex items-center justify-between text-xs px-2 animate-in fade-in">
            <span className="flex items-center gap-1.5 text-[var(--brand-primary)] font-medium">
              <AlertCircle className="w-3.5 h-3.5" />
              {voiceNotice}
            </span>
            <button
              type="button"
              onClick={() => setVoiceNotice(null)}
              className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </form>

      {/* Autocomplete Suggestions Dropdown (Natural Page Flow) */}
      {isOpenSuggestions && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 z-30 mt-2 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl shadow-xl overflow-hidden py-1.5 max-h-64 overflow-y-auto animate-in fade-in slide-in-from-top-1">
          <div className="px-4 py-1.5 text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
            Suggested Local Discoveries
          </div>
          {suggestions.map((item, idx) => (
            <button
              key={item.id || `sugg-${idx}`}
              type="button"
              onClick={() => handleSelectSuggestion(item.title)}
              className="w-full flex items-center justify-between px-4 py-2.5 text-left text-xs sm:text-sm hover:bg-[var(--bg-secondary)] text-[var(--text-main)] transition-colors group"
            >
              <div className="flex items-center gap-2.5">
                <Search className="w-3.5 h-3.5 text-[var(--brand-primary)] group-hover:scale-110 transition-transform shrink-0" />
                <span className="font-medium">{item.title}</span>
              </div>
              {item.category && (
                <span className="text-[10px] font-semibold text-[var(--text-muted)] bg-[var(--bg-secondary)] px-2 py-0.5 rounded-full border border-[var(--border-line)]">
                  {item.category}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default UnifiedSearchBox;
