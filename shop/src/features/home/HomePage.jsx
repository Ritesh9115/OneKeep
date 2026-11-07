import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  MapPin,
  Search,
  Sparkles,
  ShoppingBag,
  Bell,
  Film,
  Store,
  ArrowRight,
  TrendingUp,
  Layers,
  ChevronRight,
  ChevronDown,
  Navigation,
  X,
  Plus,
  Heart,
  MessageCircle,
  Share2,
  Users,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { DEMO_SHOPS, DEMO_PRODUCTS, DEMO_REELS } from '../../config/demoData';
import { StoriesBar } from '../discovery/components/StoriesBar';
import { StoryViewerModal } from '../stories/StoryViewerModal';
import { ListingCard } from '../discovery/components/ListingCard';
import { ProductDetailModal } from '../discovery/components/ProductDetailModal';
import { VendorDetailModal } from '../discovery/components/VendorDetailModal';
import { NotificationDrawer } from './components/NotificationDrawer';
import { Logo } from '../../components/common/Logo';

const CATEGORIES = [
  { id: 'groceries', name: 'Groceries', icon: '🛒', count: '15 min' },
  { id: 'electronics', name: 'Electronics', icon: '⚡', count: '30 min' },
  { id: 'restaurants', name: 'Bakery & Cafe', icon: '🥐', count: '20 min' },
  { id: 'rentals', name: 'Rentals', icon: '📸', count: 'Same-day' },
  { id: 'services', name: 'Tech Repairs', icon: '🛠️', count: 'Doorstep' },
  { id: 'fashion', name: 'Streetwear', icon: '👟', count: '1 hour' },
];

const SEARCH_PROMPTS = [
  'iPhone 15 cover under ₹500',
  'Fresh groceries near me',
  'Best cake shop nearby',
  'Camera for rent this weekend',
  'Need a plumber today',
  'Restaurants open nearby',
];

export const HomePage = () => {
  const { cart, openCart, addToCart } = useCart();
  const { user, isAuthenticated, openAuthModal } = useAuth();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [selectedVendorName, setSelectedVendorName] = useState('Local Merchant');

  // Story Viewer state
  const [isStoryOpen, setIsStoryOpen] = useState(false);
  const [storyIndex, setStoryIndex] = useState(0);

  // Notification Drawer state
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);

  // Social Feed Tab: FOLLOWING vs FOR_YOU
  const [activeFeedTab, setActiveFeedTab] = useState('FOR_YOU');
  const [likedPosts, setLikedPosts] = useState({});

  // Delivery Location Management
  const [deliveryLocation, setDeliveryLocation] = useState(() => {
    try {
      return localStorage.getItem('wynkie_user_location') || 'Noida Sector 62 (Demo)';
    } catch {
      return 'Noida Sector 62 (Demo)';
    }
  });
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const isDemoLocation = deliveryLocation.includes('Sector 62') || deliveryLocation.includes('(Demo)');

  const handleSelectLocation = (loc) => {
    setDeliveryLocation(loc);
    try {
      localStorage.setItem('wynkie_user_location', loc);
    } catch {}
    setIsLocationModalOpen(false);
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const locString = `Live GPS (${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)})`;
        handleSelectLocation(locString);
      },
      (err) => {
        setIsLocating(false);
        alert('Unable to retrieve GPS position: ' + err.message);
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  const handleSearchSubmit = (e) => {
    e?.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  const handleSelectPrompt = (prompt) => {
    navigate(`/search?q=${encodeURIComponent(prompt)}`);
  };

  const handleOpenVendor = (vendorId, vendorName) => {
    setSelectedVendorId(vendorId);
    if (vendorName) setSelectedVendorName(vendorName);
  };

  const handleTogglePostLike = (postId) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    setLikedPosts((prev) => ({
      ...prev,
      [postId]: !prev[postId],
    }));
  };

  // Sample Curated Feed Posts for Following / For You
  const FEED_POSTS = [
    {
      id: 'post-1',
      author: 'Indirapuram Artisan Baker',
      handle: '@indirapuram_bakes',
      avatar: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=100',
      time: '15m ago',
      text: 'Fresh out of the stone oven! Our wild fermented Country Sourdough with 72-hour cold retard. Crusty outside, airy pillow inside. 24 loaves available for 20-min dispatch.',
      image: 'https://images.unsplash.com/photo-1549931319-a545dcf3bc73?w=600',
      taggedProduct: {
        id: 'prod-bread',
        title: 'Country Sourdough Boule',
        price: 180,
      },
      likes: 42,
      comments: 6,
      isFollowed: true,
    },
    {
      id: 'post-2',
      author: 'Sharma Electronics Hub',
      handle: '@sharma_electronics',
      avatar: 'https://images.unsplash.com/photo-1550009158-9ebf69173e03?w=100',
      time: '1h ago',
      text: 'New batch of 20W USB-C PD Superchargers just arrived! Tested with iPhone 15 & 16. Same-day 30-min doorstep delivery with 6-month store warranty.',
      image: 'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?w=600',
      taggedProduct: {
        id: 'prod-charger',
        title: '20W PD Supercharger USB-C',
        price: 499,
      },
      likes: 67,
      comments: 14,
      isFollowed: false,
    },
  ];

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] pb-24 md:pb-12">
      {/* 1. Mobile-First Top App Bar */}
      <div className="sticky top-0 z-30 bg-[var(--bg-card)]/90 backdrop-blur-md border-b border-[var(--border-line)] px-4 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          {/* Logo & Location Header */}
          <div className="flex items-center gap-3">
            <Link to="/" className="shrink-0" aria-label="WYNKIE Home">
              <Logo showText={false} className="h-8 w-8" />
            </Link>

            <div
              onClick={() => setIsLocationModalOpen(true)}
              className="flex flex-col cursor-pointer hover:opacity-85 transition-opacity"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--brand-primary)] uppercase tracking-wider">
                <MapPin className="w-3 h-3 text-[var(--brand-primary)]" />
                <span className="truncate max-w-[130px] sm:max-w-none">{deliveryLocation}</span>
                {isDemoLocation ? (
                  <span className="px-1 py-0.2 rounded text-[9px] bg-amber-500/10 text-amber-600 border border-amber-500/30 font-semibold uppercase">
                    Demo
                  </span>
                ) : (
                  <span className="px-1 py-0.2 rounded text-[9px] bg-emerald-500/10 text-emerald-600 border border-emerald-500/30 font-semibold uppercase">
                    GPS
                  </span>
                )}
                <ChevronDown className="w-3 h-3 text-[var(--text-muted)]" />
              </div>
              <span className="text-xs text-[var(--text-muted)] truncate max-w-[170px] sm:max-w-xs font-medium">
                15-20 min hyper-local dispatch
              </span>
            </div>
          </div>

          {/* Header Quick Actions: Notification Bell ONLY here, Cart, Profile */}
          <div className="flex items-center gap-2">
            {/* Notification Bell with unread counter */}
            <button
              onClick={() => setIsNotificationOpen(true)}
              className="p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] relative transition-colors"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              <span className="w-2 h-2 rounded-full bg-[var(--brand-primary)] absolute top-1 right-1" />
            </button>

            <button
              onClick={openCart}
              className="relative p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
              aria-label="Cart"
            >
              <ShoppingBag className="w-4 h-4" />
              {cart?.itemCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[var(--brand-primary)] text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                  {cart.itemCount}
                </span>
              )}
            </button>

            {isAuthenticated ? (
              <Link to="/profile" className="shrink-0" aria-label="My Profile">
                <img
                  src={user?.avatar || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100'}
                  alt={user?.name || 'Profile'}
                  className="w-8 h-8 rounded-full object-cover border border-[var(--border-line)]"
                />
              </Link>
            ) : (
              <button
                onClick={openAuthModal}
                className="px-3.5 py-1.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6 pt-4">
        {/* 2. Natural Language Search Bar with AI Mode */}
        <div className="space-y-2">
          <form onSubmit={handleSearchSubmit} className="relative">
            <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              placeholder="Search shops, groceries, food, repairs, rentals..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-11 pr-28 py-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs sm:text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] shadow-sm focus:outline-none focus:border-[var(--brand-primary)]"
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
              <button
                type="button"
                onClick={() => navigate(`/search?ai=true&q=${encodeURIComponent(searchQuery || '')}`)}
                className="px-2.5 py-1.5 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/20 text-xs font-bold flex items-center gap-1 transition-colors"
                title="AI Conversational Search"
              >
                <Sparkles className="w-3 h-3" />
                <span>AI</span>
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-sm hover:opacity-90"
              >
                Go
              </button>
            </div>
          </form>

          {/* Conversational Prompt Suggestions */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
            <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
              <TrendingUp className="w-3 h-3 text-[var(--brand-primary)]" />
              Try:
            </span>
            {SEARCH_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                onClick={() => handleSelectPrompt(prompt)}
                className="text-[11px] px-3 py-1 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--brand-primary)] hover:border-[var(--brand-primary)] whitespace-nowrap transition-colors shrink-0 shadow-sm"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        {/* 3. Stories Row with Add Story & Profiles */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-3.5 shadow-sm">
          <StoriesBar
            onOpenStory={(index) => {
              setStoryIndex(index);
              setIsStoryOpen(true);
            }}
          />
        </div>

        {/* 4. Social Feed Tabs: Following vs For You */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border-line)] pb-2">
            <div className="flex items-center gap-4">
              <button
                onClick={() => setActiveFeedTab('FOR_YOU')}
                className={`text-sm font-bold pb-2 relative transition-colors ${
                  activeFeedTab === 'FOR_YOU'
                    ? 'text-[var(--brand-primary)] border-b-2 border-[var(--brand-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                For You (Nearby)
              </button>
              <button
                onClick={() => setActiveFeedTab('FOLLOWING')}
                className={`text-sm font-bold pb-2 relative transition-colors ${
                  activeFeedTab === 'FOLLOWING'
                    ? 'text-[var(--brand-primary)] border-b-2 border-[var(--brand-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                Following
              </button>
            </div>

            <Link
              to="/reels"
              className="text-xs font-semibold text-[var(--brand-primary)] hover:underline flex items-center gap-1"
            >
              <Film className="w-3.5 h-3.5" />
              <span>Watch Reels</span>
            </Link>
          </div>

          {/* Feed Content */}
          {activeFeedTab === 'FOLLOWING' && !isAuthenticated ? (
            <div className="p-8 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] text-center space-y-3">
              <Users className="w-10 h-10 text-[var(--brand-primary)] mx-auto opacity-70" />
              <h3 className="font-display font-bold text-base text-[var(--text-main)]">
                Follow your favorite neighborhood shops & creators
              </h3>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                Sign in to see fresh daily updates, newly prepared dishes, and flash discounts from shops you follow.
              </p>
              <button
                onClick={openAuthModal}
                className="px-5 py-2 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold shadow hover:opacity-95"
              >
                Sign In to Follow
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {FEED_POSTS.map((post) => {
                const isLiked = likedPosts[post.id];
                return (
                  <article
                    key={post.id}
                    className="p-4 sm:p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-3 wynkie-card-shadow"
                  >
                    {/* Post Header */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <img
                          src={post.avatar}
                          alt={post.author}
                          className="w-10 h-10 rounded-full object-cover border border-[var(--border-line)]"
                        />
                        <div>
                          <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)]">
                            {post.author}
                          </h4>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {post.handle} · {post.time}
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => navigate(`/search?q=${encodeURIComponent(post.author)}`)}
                        className="text-[11px] font-bold text-[var(--brand-primary)] hover:underline"
                      >
                        View Store
                      </button>
                    </div>

                    {/* Post Text */}
                    <p className="text-xs sm:text-sm text-[var(--text-main)] leading-relaxed">
                      {post.text}
                    </p>

                    {/* Post Media */}
                    {post.image && (
                      <div className="rounded-2xl overflow-hidden aspect-[16/9] bg-neutral-900 border border-[var(--border-line)]">
                        <img
                          src={post.image}
                          alt={post.taggedProduct?.title || 'Post image'}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </div>
                    )}

                    {/* Tagged Product Pill inside Feed Card */}
                    {post.taggedProduct && (
                      <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold text-[var(--brand-primary)] uppercase">
                            Available In Store
                          </span>
                          <h5 className="font-bold text-xs text-[var(--text-main)] truncate">
                            {post.taggedProduct.title}
                          </h5>
                          <span className="text-xs font-extrabold text-[var(--brand-primary)]">
                            ₹{post.taggedProduct.price}
                          </span>
                        </div>

                        <button
                          onClick={() => {
                            addToCart({
                              id: post.taggedProduct.id,
                              title: post.taggedProduct.title,
                              price: post.taggedProduct.price,
                              vendor: { tradeName: post.author },
                              images: [post.image],
                            });
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95 shadow-sm active:scale-95 transition-all"
                        >
                          + Add to Cart
                        </button>
                      </div>
                    )}

                    {/* Post Social Controls */}
                    <div className="pt-2 border-t border-[var(--border-line)] flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <div className="flex items-center gap-4">
                        <button
                          onClick={() => handleTogglePostLike(post.id)}
                          className={`flex items-center gap-1.5 font-semibold transition-colors ${
                            isLiked ? 'text-rose-500' : 'hover:text-rose-500'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${isLiked ? 'fill-rose-500 text-rose-500' : ''}`} />
                          <span>{post.likes + (isLiked ? 1 : 0)}</span>
                        </button>

                        <button
                          onClick={() => navigate('/messages')}
                          className="flex items-center gap-1.5 font-semibold hover:text-[var(--text-main)]"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>{post.comments}</span>
                        </button>

                        <button
                          onClick={() => {
                            if (navigator.share) {
                              navigator.share({ title: post.author, text: post.text, url: window.location.href });
                            }
                          }}
                          className="flex items-center gap-1.5 font-semibold hover:text-[var(--text-main)]"
                        >
                          <Share2 className="w-4 h-4" />
                          <span>Share</span>
                        </button>
                      </div>

                      <span className="text-[11px] text-emerald-600 font-semibold flex items-center gap-1">
                        <Store className="w-3.5 h-3.5" />
                        Verified Merchant
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* 5. Verticals Category Grid Bar */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Explore Verticals</span>
            </h2>
            <Link to="/discover" className="text-xs font-semibold text-[var(--brand-primary)] hover:underline">
              View all
            </Link>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
            {CATEGORIES.map((cat) => (
              <Link
                key={cat.id}
                to={`/search?category=${cat.id}`}
                className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)] text-center transition-all flex flex-col items-center gap-1 group shadow-sm active:scale-95"
              >
                <span className="text-2xl group-hover:scale-110 transition-transform">{cat.icon}</span>
                <span className="font-bold text-xs text-[var(--text-main)] group-hover:text-[var(--brand-primary)] transition-colors">
                  {cat.name}
                </span>
                <span className="text-[10px] text-emerald-600 font-semibold">{cat.count}</span>
              </Link>
            ))}
          </div>
        </div>

        {/* 6. Featured Local Merchants */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
              <Store className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Featured Local Merchants</span>
            </h3>
            <Link to="/search?category=all" className="text-xs font-semibold text-[var(--brand-primary)] hover:underline">
              View all
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {DEMO_SHOPS.slice(0, 4).map((shop) => (
              <div
                key={shop.id}
                onClick={() => handleOpenVendor(shop.id, shop.name)}
                className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)] cursor-pointer transition-all flex items-center gap-3.5 group shadow-sm"
              >
                <img
                  src={shop.avatar}
                  alt={shop.name}
                  className="w-13 h-13 rounded-2xl object-cover border border-[var(--border-line)] shrink-0 group-hover:scale-105 transition-transform"
                />
                <div className="flex-1 min-w-0">
                  <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)] truncate group-hover:text-[var(--brand-primary)] transition-colors">
                    {shop.name}
                  </h4>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">{shop.category}</p>
                  <div className="flex items-center gap-2 pt-1 text-[10px] text-[var(--text-muted)]">
                    <span className="text-amber-500 font-bold">★ {shop.rating}</span>
                    <span>•</span>
                    <span>{shop.distance}</span>
                    <span>•</span>
                    <span className="text-emerald-600 font-semibold">{shop.deliveryTime}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 7. Trending Fast-Delivery Products Grid */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Trending Fast-Delivery Products</span>
            </h3>
            <Link to="/discover" className="text-xs font-semibold text-[var(--brand-primary)] hover:underline">
              See more
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {DEMO_PRODUCTS.slice(0, 8).map((product) => (
              <ListingCard
                key={product.id}
                item={product}
                onOpenDetail={(p) => setSelectedProduct(p)}
                onOpenVendor={(vId) => handleOpenVendor(vId, product.vendor?.name)}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Modals & Overlays */}
      <NotificationDrawer
        isOpen={isNotificationOpen}
        onClose={() => setIsNotificationOpen(false)}
      />

      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          onClose={() => setSelectedProduct(null)}
        />
      )}

      {selectedVendorId && (
        <VendorDetailModal
          vendorId={selectedVendorId}
          vendorName={selectedVendorName}
          onClose={() => setSelectedVendorId(null)}
        />
      )}

      <StoryViewerModal
        isOpen={isStoryOpen}
        initialStoryIndex={storyIndex}
        onClose={() => setIsStoryOpen(false)}
        onSelectVendor={(vId, vName) => handleOpenVendor(vId, vName)}
      />

      {/* Location Selector Modal */}
      {isLocationModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[var(--brand-primary)]" />
                <h3 className="font-bold text-sm text-[var(--text-main)]">Select Delivery Location</h3>
              </div>
              <button
                onClick={() => setIsLocationModalOpen(false)}
                className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <button
                onClick={handleUseCurrentGps}
                disabled={isLocating}
                className="w-full p-3 rounded-2xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border border-[var(--brand-primary)]/30 font-semibold flex items-center justify-between hover:bg-[var(--brand-primary)]/20 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Navigation className={`w-4 h-4 ${isLocating ? 'animate-spin' : ''}`} />
                  <span>{isLocating ? 'Detecting GPS coordinates...' : 'Use Current Live GPS Location'}</span>
                </div>
                <span className="text-[10px] uppercase tracking-wider font-bold">GPS</span>
              </button>

              <div className="py-1 text-[11px] text-[var(--text-muted)] font-medium">Or choose a neighborhood:</div>

              {[
                { name: 'Noida Sector 62 (Demo)', desc: 'Electronic City, Institutional Area' },
                { name: 'Noida Sector 18 (Demo)', desc: 'Atta Market, Mall of India' },
                { name: 'Indirapuram, Ghaziabad (Demo)', desc: 'Vaibhav Khand & Shipra Mall' },
                { name: 'Connaught Place, New Delhi (Demo)', desc: 'Central Delhi Inner Circle' },
              ].map((item) => (
                <div
                  key={item.name}
                  onClick={() => handleSelectLocation(item.name)}
                  className={`p-3 rounded-2xl border cursor-pointer transition-all flex items-start justify-between ${
                    deliveryLocation === item.name
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)]/40 font-semibold text-[var(--text-main)]'
                      : 'border-[var(--border-line)] bg-[var(--bg-secondary)] hover:border-[var(--brand-primary)]/40 text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold">{item.name}</div>
                    <div className="text-[10px] text-[var(--text-muted)]">{item.desc}</div>
                  </div>
                  <span className="px-1 py-0.2 rounded text-[9px] bg-amber-500/10 text-amber-600 border border-amber-500/30 uppercase font-bold shrink-0 mt-0.5">
                    Demo
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HomePage;
