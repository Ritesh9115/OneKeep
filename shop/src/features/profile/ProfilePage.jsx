// =========================================================================
// WYNKIE — Customer Profile Page
// Clean Instagram-style customer profile with posts, reels, bookmarks, and settings entry
// =========================================================================

import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Settings,
  Grid,
  Film,
  Bookmark,
  Package,
  MapPin,
  Heart,
  MessageCircle,
  Play,
  LogOut,
  X,
  Check,
  ChevronRight,
  ShieldCheck,
  Store,
  Share2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { socialService } from '../../services/api/socialService';
import { DEMO_POSTS, DEMO_REELS } from '../../config/demoData';

export const ProfilePage = () => {
  const { user, setUser, logout, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  // Active Tab: POSTS, REELS, SAVED, ORDERS
  const [activeTab, setActiveTab] = useState('POSTS');
  const [isEditOpen, setIsEditOpen] = useState(false);

  // Profile data
  const [fullName, setFullName] = useState(user?.fullName || user?.name || 'Pooja Verma');
  const [username, setUsername] = useState(user?.username || 'pooja_verma');
  const [bio, setBio] = useState(user?.bio || 'Hyperlocal explorer & foodie 📍 Sector 62, Noida');
  const [email, setEmail] = useState(user?.email || 'pooja.verma@example.com');
  const [phone, setPhone] = useState(user?.phone || '+91 98765 43210');
  const [successNotice, setSuccessNotice] = useState('');

  // Authoritative Saved/Bookmarked posts
  const [savedPosts, setSavedPosts] = useState(DEMO_POSTS.slice(0, 3));
  const [isLoadingBookmarks, setIsLoadingBookmarks] = useState(false);

  // Sync saved bookmarks from backend
  useEffect(() => {
    if (isAuthenticated) {
      setIsLoadingBookmarks(true);
      socialService
        .getBookmarks()
        .then((data) => {
          if (Array.isArray(data) && data.length > 0) {
            setSavedPosts(data);
          }
        })
        .catch(() => {})
        .finally(() => setIsLoadingBookmarks(false));
    }
  }, [isAuthenticated]);

  const handleSaveProfile = (e) => {
    e?.preventDefault();
    setIsEditOpen(false);
    if (setUser && user) {
      setUser({ ...user, fullName, name: fullName, username, bio, email, phone });
    }
    setSuccessNotice('Profile updated successfully');
    setTimeout(() => setSuccessNotice(''), 2500);
  };

  const handleShareProfile = () => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(window.location.href);
      setSuccessNotice('Profile link copied to clipboard!');
      setTimeout(() => setSuccessNotice(''), 2500);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const avatarUrl =
    user?.avatar ||
    'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&auto=format&fit=crop&q=80';

  const userPosts = DEMO_POSTS.slice(0, 6);
  const userReels = DEMO_REELS.slice(0, 6);

  const mockOrders = [
    {
      id: 'ord-101',
      orderNumber: 'WYN-84291',
      date: 'Today, 2:15 PM',
      vendor: 'Sharma Supermarket',
      total: 340,
      status: 'CONFIRMED',
      itemsCount: 3,
    },
    {
      id: 'ord-102',
      orderNumber: 'WYN-79104',
      date: 'Yesterday, 6:40 PM',
      vendor: 'Indirapuram Artisan Bakery',
      total: 540,
      status: 'DELIVERED',
      itemsCount: 2,
    },
  ];

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-3 sm:py-8 px-2.5 sm:px-6 pb-28 sm:pb-12 transition-colors">
      <div className="max-w-4xl mx-auto space-y-4 sm:space-y-6">
        {/* Success Alert */}
        {successNotice && (
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
            <Check className="w-4 h-4" />
            <span>{successNotice}</span>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 1. INSTAGRAM-STYLE PROFILE HEADER                                         */}
        {/* ========================================================================= */}

        {/* Mobile Top App Bar (Instagram-style compact header) */}
        <div className="sm:hidden flex items-center justify-between px-1 py-1 border-b border-[var(--border-line)] pb-2.5">
          <div className="flex items-center gap-1.5">
            <h2 className="font-display font-extrabold text-base text-[var(--text-main)]">
              @{username}
            </h2>
            <ShieldCheck className="w-4 h-4 text-[var(--brand-primary)]" />
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={handleShareProfile}
              className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
              title="Share profile"
              aria-label="Share profile"
            >
              <Share2 className="w-4 h-4" />
            </button>
            <Link
              to="/settings"
              className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
              title="Account Settings"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </Link>
            <button
              onClick={handleLogout}
              className="p-2 rounded-full text-red-500 hover:bg-red-500/10"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Profile Card Header (Dual Mobile/Desktop Layout) */}
        <header className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-4 sm:p-7 shadow-xs">
          {/* Mobile Profile Layout */}
          <div className="sm:hidden space-y-3.5">
            {/* Row 1: Avatar Left + Stats Horizontal Right */}
            <div className="flex items-center gap-4">
              {/* Circular Avatar */}
              <div className="relative shrink-0">
                <div className="w-20 h-20 rounded-full p-0.5 bg-gradient-to-tr from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D]">
                  <img
                    src={avatarUrl}
                    alt={fullName}
                    className="w-full h-full rounded-full object-cover border-2 border-[var(--bg-card)]"
                    loading="eager"
                  />
                </div>
              </div>

              {/* Stats Horizontal Row */}
              <div className="flex-1 flex justify-around items-center text-center">
                <div>
                  <div className="font-extrabold text-base text-[var(--text-main)] leading-tight">
                    {userPosts.length}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Posts</div>
                </div>
                <div>
                  <div className="font-extrabold text-base text-[var(--text-main)] leading-tight">
                    184
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Followers</div>
                </div>
                <div>
                  <div className="font-extrabold text-base text-[var(--text-main)] leading-tight">
                    142
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Following</div>
                </div>
              </div>
            </div>

            {/* Row 2: Name, Bio, Location */}
            <div className="space-y-1 text-xs">
              <div className="font-bold text-[var(--text-main)] text-sm">{fullName}</div>
              <p className="text-[var(--text-muted)] leading-relaxed">{bio}</p>
              <div className="flex items-center gap-1 text-[11px] text-[var(--brand-primary)] font-medium pt-0.5">
                <MapPin className="w-3 h-3" />
                <span>Sector 62, Noida Customer Hub</span>
              </div>
            </div>

            {/* Row 3: Action Buttons (Equal Width, Instagram-style) */}
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => setIsEditOpen(true)}
                className="flex-1 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-card)] transition-colors shadow-2xs"
              >
                Edit profile
              </button>
              <button
                onClick={handleShareProfile}
                className="flex-1 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-card)] transition-colors shadow-2xs"
              >
                Share profile
              </button>
            </div>
          </div>

          {/* Desktop Profile Layout */}
          <div className="hidden sm:flex items-start gap-8">
            {/* Circular Profile Avatar */}
            <div className="relative shrink-0">
              <div className="w-28 h-28 rounded-full p-1 bg-gradient-to-tr from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D]">
                <img
                  src={avatarUrl}
                  alt={fullName}
                  className="w-full h-full rounded-full object-cover border-2 border-[var(--bg-card)]"
                  loading="eager"
                />
              </div>
            </div>

            {/* Profile Identity & Stats */}
            <div className="flex-1 space-y-3.5 min-w-0">
              {/* Top Handle & Action Buttons */}
              <div className="flex items-center gap-4">
                <h1 className="font-display font-extrabold text-2xl text-[var(--text-main)] flex items-center gap-2">
                  <span>@{username}</span>
                  <ShieldCheck className="w-5 h-5 text-[var(--brand-primary)]" />
                </h1>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setIsEditOpen(true)}
                    className="px-4 py-1.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-card)] hover:border-[var(--brand-primary)]/40 transition-colors shadow-2xs"
                  >
                    Edit Profile
                  </button>

                  <button
                    onClick={handleShareProfile}
                    className="p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 transition-colors"
                    title="Share Profile"
                    aria-label="Share Profile"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>

                  <Link
                    to="/settings"
                    className="p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 transition-colors"
                    title="Account Settings"
                    aria-label="Settings"
                  >
                    <Settings className="w-4 h-4" />
                  </Link>

                  <button
                    onClick={handleLogout}
                    className="p-2 rounded-full border border-red-500/20 text-red-500 hover:bg-red-500/10 transition-colors"
                    title="Sign Out"
                    aria-label="Sign Out"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Follower / Post Counter Stats */}
              <div className="flex items-center gap-8 text-sm">
                <div>
                  <span className="font-extrabold text-[var(--text-main)]">{userPosts.length}</span>{' '}
                  <span className="text-[var(--text-muted)]">posts</span>
                </div>
                <div>
                  <span className="font-extrabold text-[var(--text-main)]">184</span>{' '}
                  <span className="text-[var(--text-muted)]">followers</span>
                </div>
                <div>
                  <span className="font-extrabold text-[var(--text-main)]">142</span>{' '}
                  <span className="text-[var(--text-muted)]">following</span>
                </div>
              </div>

              {/* Bio & Details */}
              <div className="space-y-1 text-xs">
                <div className="font-bold text-[var(--text-main)] text-sm">{fullName}</div>
                <p className="text-[var(--text-muted)] leading-relaxed max-w-md">{bio}</p>
                <div className="flex items-center gap-1 text-[11px] text-[var(--brand-primary)] font-medium pt-0.5">
                  <MapPin className="w-3 h-3" />
                  <span>Sector 62, Noida Customer Hub</span>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* ========================================================================= */}
        {/* 2. INSTAGRAM-STYLE CONTENT TABS (4 Equal-Width Tabs)                      */}
        {/* ========================================================================= */}
        <div className="border-b border-[var(--border-line)] grid grid-cols-4">
          {[
            { id: 'POSTS', label: 'Posts', icon: Grid },
            { id: 'REELS', label: 'Reels', icon: Film },
            { id: 'SAVED', label: 'Saved', icon: Bookmark },
            { id: 'ORDERS', label: 'Orders', icon: Package },
          ].map((tab) => {
            const IconComponent = tab.icon;
            const isActive = activeTab === tab.id;

            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 px-1 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 text-[11px] sm:text-xs font-bold tracking-wider uppercase border-b-2 transition-all ${
                  isActive
                    ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <IconComponent className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* ========================================================================= */}
        {/* 3. TAB CONTENT VIEWS (Strict 3-Column Square Grid)                        */}
        {/* ========================================================================= */}

        {/* Tab 1: Posts (3-column photo grid) */}
        {activeTab === 'POSTS' && (
          <div className="grid grid-cols-3 gap-1 sm:gap-3">
            {userPosts.map((post) => (
              <div
                key={post.id}
                className="group relative aspect-square bg-[var(--bg-secondary)] rounded-xl sm:rounded-2xl overflow-hidden border border-[var(--border-line)] cursor-pointer"
              >
                <img
                  src={post.image || 'https://images.unsplash.com/photo-1549931319-a545dcf3bc73?w=400'}
                  alt={post.caption || 'Post image'}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  loading="lazy"
                />
                {/* Hover overlay with likes/comments */}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3 sm:gap-4 text-white text-xs font-bold">
                  <span className="flex items-center gap-1">
                    <Heart className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-white" />
                    {post.likes || 12}
                  </span>
                  <span className="flex items-center gap-1">
                    <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    {post.comments || 3}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tab 2: Reels (3-column portrait video grid) */}
        {activeTab === 'REELS' && (
          <div className="grid grid-cols-3 gap-1 sm:gap-3">
            {userReels.map((reel) => (
              <div
                key={reel.id}
                onClick={() => navigate('/reels')}
                className="group relative aspect-[9/16] bg-[var(--bg-secondary)] rounded-xl sm:rounded-2xl overflow-hidden border border-[var(--border-line)] cursor-pointer"
              >
                <img
                  src={reel.thumbnail || 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=400'}
                  alt={reel.creator}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  loading="lazy"
                />
                <div className="absolute bottom-1.5 left-1.5 sm:bottom-2 sm:left-2 flex items-center gap-1 text-white text-[11px] sm:text-xs font-bold drop-shadow">
                  <Play className="w-3 h-3 fill-white" />
                  <span>{reel.views || '1.2k'}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Tab 3: Saved / Bookmarks (3-column square grid) */}
        {activeTab === 'SAVED' && (
          <div className="space-y-4">
            {savedPosts.length === 0 ? (
              <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-12 text-center text-xs text-[var(--text-muted)] space-y-2">
                <Bookmark className="w-8 h-8 mx-auto opacity-40 text-[var(--brand-primary)]" />
                <p className="font-bold text-sm text-[var(--text-main)]">No Saved Posts</p>
                <p>Bookmark recipes, reels, and local store finds to quickly view them later.</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1 sm:gap-3">
                {savedPosts.map((post) => (
                  <div
                    key={post.id}
                    className="group relative aspect-square bg-[var(--bg-secondary)] rounded-xl sm:rounded-2xl overflow-hidden border border-[var(--border-line)] cursor-pointer"
                  >
                    <img
                      src={
                        post.image ||
                        post.mediaItems?.[0]?.mediaAsset?.url ||
                        'https://images.unsplash.com/photo-1550009158-9ebf69173e03?w=400'
                      }
                      alt="Saved item"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      loading="lazy"
                    />
                    <div className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 p-1 sm:p-1.5 rounded-full bg-black/60 text-[var(--brand-primary)]">
                      <Bookmark className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-[var(--brand-primary)]" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Orders History */}
        {activeTab === 'ORDERS' && (
          <div className="space-y-3">
            {mockOrders.map((ord) => (
              <div
                key={ord.id}
                className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-4 flex items-center justify-between gap-3 shadow-2xs hover:border-[var(--brand-primary)]/40 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center font-bold">
                    <Store className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)]">
                        {ord.vendor}
                      </h4>
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                        {ord.status}
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Order {ord.orderNumber} • {ord.date} • ₹{ord.total}
                    </span>
                  </div>
                </div>

                <Link
                  to="/orders"
                  className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                  aria-label="View order details"
                >
                  <ChevronRight className="w-5 h-5" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* EDIT PROFILE MODAL                                                        */}
      {/* ========================================================================= */}
      {isEditOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setIsEditOpen(false)}
        >
          <div
            className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
              <h3 className="font-display font-bold text-base text-[var(--text-main)]">
                Edit Profile
              </h3>
              <button
                onClick={() => setIsEditOpen(false)}
                className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-[var(--text-muted)] mb-1">Full Name</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-xl px-3 py-2 text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-muted)] mb-1">Username</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-xl px-3 py-2 text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-muted)] mb-1">Bio</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-xl px-3 py-2 text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              <div>
                <label className="block font-bold text-[var(--text-muted)] mb-1">Phone Number</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-xl px-3 py-2 text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold hover:opacity-90 shadow-sm"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfilePage;
