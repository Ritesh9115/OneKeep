import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  User,
  Package,
  Bookmark,
  MapPin,
  Settings,
  LogOut,
  Edit3,
  Phone,
  Mail,
  CheckCircle2,
  ChevronRight,
  ShieldCheck,
  X,
  Save,
  Plus,
  Video,
  Image as ImageIcon,
  Play,
  Eye,
  Heart,
  MessageCircle,
  Store,
  Shield,
  Cpu,
  Headphones,
  ExternalLink,
  QrCode,
  TrendingUp,
  AlertTriangle,
  RefreshCw,
  Sparkles,
  Lock,
  Globe,
  FileText,
  Check,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { DEMO_PRODUCTS, DEMO_REELS, DEMO_STORIES, DEMO_POSTS, DEMO_SHOPS } from '../../config/demoData';
import { resolveDemoUser } from '../../services/api/authService';

export const ProfilePage = () => {
  const { user, setUser, logout, login } = useAuth();
  const navigate = useNavigate();

  // Content Tabs: POSTS, REELS, STORIES, SAVED, ORDERS
  const [activeTab, setActiveTab] = useState('POSTS');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createType, setCreateType] = useState('POST'); // POST, REEL, STORY

  // Profile fields state
  const [name, setName] = useState(user?.fullName || user?.name || 'Pooja Verma');
  const [email, setEmail] = useState(user?.email || 'pooja.verma@example.com');
  const [phone, setPhone] = useState(user?.phone || '+91 98765 43210');
  const [successMsg, setSuccessMsg] = useState('');

  // Create Form State
  const [createCaption, setCreateCaption] = useState('');
  const [createMediaUrl, setCreateMediaUrl] = useState('');
  const [createStoryPrivacy, setCreateStoryPrivacy] = useState('PUBLIC'); // PUBLIC, PRIVATE
  const [createTaggedProductId, setCreateTaggedProductId] = useState(DEMO_PRODUCTS[0]?.id || '');
  const [userPosts, setUserPosts] = useState(DEMO_POSTS.slice(0, 3));
  const [userReels, setUserReels] = useState(DEMO_REELS.slice(0, 3));

  const savedProducts = DEMO_PRODUCTS.slice(0, 4);

  const mockOrders = [
    {
      id: 'ord-1',
      orderNumber: 'WYN-84291',
      date: 'Today, 2:15 PM',
      vendor: 'Sharma Supermarket',
      total: 341,
      status: 'CONFIRMED',
      itemsCount: 3,
    },
    {
      id: 'ord-2',
      orderNumber: 'WYN-79104',
      date: 'Yesterday, 6:40 PM',
      vendor: 'Theobroma Artisanal Bakery',
      total: 599,
      status: 'DELIVERED',
      itemsCount: 1,
    },
  ];

  const handleSaveProfile = (e) => {
    e.preventDefault();
    setIsEditOpen(false);
    if (setUser && user) {
      setUser({ ...user, fullName: name, name, email, phone });
    }
    setSuccessMsg('Profile updated successfully!');
    setTimeout(() => setSuccessMsg(''), 3000);
  };

  const handleSwitchRole = (token) => {
    const demoUser = resolveDemoUser(token);
    setUser(demoUser);
    setName(demoUser.fullName);
    setEmail(demoUser.email);
    setPhone(demoUser.phone);
    setSuccessMsg(`Switched role to ${demoUser.role}: ${demoUser.fullName}`);
    setTimeout(() => setSuccessMsg(''), 3000);
  };

  const handleCreateSubmit = (e) => {
    e.preventDefault();
    if (createType === 'POST') {
      const newPost = {
        id: `post-${Date.now()}`,
        author: {
          name: user?.fullName || name,
          handle: `@${(user?.fullName || name).toLowerCase().replace(/\s+/g, '_')}`,
          avatar: user?.avatar || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80',
          badge: 'Verified Creator',
        },
        content: createCaption || 'Just explored a new local gem on WYNKIE! Highly recommended to everyone nearby. ✨🛍️',
        image: createMediaUrl || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=600&auto=format&fit=crop&q=80',
        likes: 1,
        comments: 0,
        timeAgo: 'Just now',
        shopTag: { name: 'Sharma Supermarket', id: 'shop-1' },
        isLiked: false,
      };
      setUserPosts([newPost, ...userPosts]);
      setActiveTab('POSTS');
    } else if (createType === 'REEL') {
      const taggedProd = DEMO_PRODUCTS.find((p) => p.id === createTaggedProductId) || DEMO_PRODUCTS[0];
      const newReel = {
        id: `reel-${Date.now()}`,
        title: createCaption || 'Hyperlocal Shopping Find',
        videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-hands-holding-a-smartphone-with-a-green-screen-41151-large.mp4',
        poster: createMediaUrl || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=800&auto=format&fit=crop&q=80',
        author: {
          name: user?.fullName || name,
          handle: `@${(user?.fullName || name).toLowerCase().replace(/\s+/g, '_')}`,
          avatar: user?.avatar || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80',
        },
        likes: 12,
        views: '128',
        comments: 2,
        bookmarks: 4,
        taggedProducts: [taggedProd],
      };
      setUserReels([newReel, ...userReels]);
      setActiveTab('REELS');
    }

    setIsCreateOpen(false);
    setCreateCaption('');
    setCreateMediaUrl('');
    setSuccessMsg(`Your ${createType.toLowerCase()} has been published!`);
    setTimeout(() => setSuccessMsg(''), 3000);
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const currentRole = user?.role || 'CUSTOMER';

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Alerts / Feedback Banner */}
        {successMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* REVIEWER ROLE-SWITCH SIMULATOR (Demonstrating RBAC & Business Portals) */}
        <div className="p-4 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <Sparkles className="w-4 h-4 text-[var(--brand-primary)]" />
              <span className="font-bold text-[var(--text-main)]">Reviewer RBAC Simulator:</span>
              <span className="text-[var(--text-muted)] text-[11px]">
                Switch identities to test role-specific portals and branch scopes:
              </span>
            </div>
            <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)]">
              Active: {currentRole}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              onClick={() => handleSwitchRole('demo_customer_pooja_verma')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                currentRole === 'CUSTOMER'
                  ? 'bg-[var(--brand-primary)] text-white border-transparent shadow-sm'
                  : 'bg-[var(--bg-secondary)] border-[var(--border-line)] text-[var(--text-main)] hover:border-[var(--brand-primary)]'
              }`}
            >
              Shopper (Pooja)
            </button>
            <button
              onClick={() => handleSwitchRole('demo_vendor_sharma_electronics')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                currentRole === 'VENDOR'
                  ? 'bg-[var(--brand-primary)] text-white border-transparent shadow-sm'
                  : 'bg-[var(--bg-secondary)] border-[var(--border-line)] text-[var(--text-main)] hover:border-[var(--brand-primary)]'
              }`}
            >
              Vendor (Sharma Electronics)
            </button>
            <button
              onClick={() => handleSwitchRole('demo_district_admin')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                currentRole === 'DISTRICT_ADMIN'
                  ? 'bg-[var(--brand-primary)] text-white border-transparent shadow-sm'
                  : 'bg-[var(--bg-secondary)] border-[var(--border-line)] text-[var(--text-main)] hover:border-[var(--brand-primary)]'
              }`}
            >
              District Admin (Amit)
            </button>
            <button
              onClick={() => handleSwitchRole('demo_core_admin')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                currentRole === 'CORE_ADMIN'
                  ? 'bg-[var(--brand-primary)] text-white border-transparent shadow-sm'
                  : 'bg-[var(--bg-secondary)] border-[var(--border-line)] text-[var(--text-main)] hover:border-[var(--brand-primary)]'
              }`}
            >
              Core Admin (Neha)
            </button>
            <button
              onClick={() => handleSwitchRole('demo_customer_care')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                currentRole === 'CUSTOMER_CARE'
                  ? 'bg-[var(--brand-primary)] text-white border-transparent shadow-sm'
                  : 'bg-[var(--bg-secondary)] border-[var(--border-line)] text-[var(--text-main)] hover:border-[var(--brand-primary)]'
              }`}
            >
              Customer Care (Vikram)
            </button>
          </div>
        </div>

        {/* Profile Card Header */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="relative">
                <img
                  src={
                    user?.avatar ||
                    'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&auto=format&fit=crop&q=80'
                  }
                  alt={name}
                  className="w-18 h-18 sm:w-20 sm:h-20 rounded-3xl object-cover border-2 border-[var(--brand-primary)] shadow-sm"
                />
                <button
                  onClick={() => setIsEditOpen(true)}
                  className="absolute -bottom-1 -right-1 p-1.5 rounded-xl bg-[var(--brand-primary)] text-white shadow-sm hover:opacity-90"
                  title="Edit profile photo"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display font-bold text-xl text-[var(--text-main)]">{name}</h1>

                  {/* Dynamic Role Badge */}
                  {currentRole === 'VENDOR' && (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 border border-amber-500/20 flex items-center gap-1">
                      <Store className="w-3 h-3" />
                      VENDOR PARTNER
                    </span>
                  )}
                  {currentRole === 'DISTRICT_ADMIN' && (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 border border-blue-500/20 flex items-center gap-1">
                      <Shield className="w-3 h-3" />
                      DISTRICT ADMIN
                    </span>
                  )}
                  {currentRole === 'CORE_ADMIN' && (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-purple-500/10 text-purple-600 border border-purple-500/20 flex items-center gap-1">
                      <Cpu className="w-3 h-3" />
                      CORE ADMIN
                    </span>
                  )}
                  {currentRole === 'CUSTOMER_CARE' && (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 flex items-center gap-1">
                      <Headphones className="w-3 h-3" />
                      CUSTOMER CARE
                    </span>
                  )}
                  {currentRole === 'CUSTOMER' && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3" />
                      VERIFIED SHOPPER
                    </span>
                  )}
                </div>

                {/* Branch / Jurisdiction Scope */}
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                  <span className="font-medium">
                    {user?.branchScope || user?.district || 'Sector 62, Noida Customer Hub'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)] pt-0.5">
                  <span className="flex items-center gap-1">
                    <Phone className="w-3 h-3" />
                    <span>{phone}</span>
                  </span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Mail className="w-3 h-3" />
                    <span>{email}</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Create Content Trigger Button */}
              <button
                onClick={() => setIsCreateOpen(true)}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[var(--brand-primary)] text-white hover:opacity-90 text-xs font-semibold shadow-sm transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>Create</span>
              </button>

              <Link
                to="/settings"
                className="p-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] hover:text-[var(--brand-primary)] transition-colors"
                title="Settings"
              >
                <Settings className="w-4 h-4" />
              </Link>

              <button
                onClick={handleLogout}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl border border-red-500/20 text-red-500 hover:bg-red-500/10 text-xs font-semibold transition-colors"
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          </div>

          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-4 gap-2.5 pt-4 border-t border-[var(--border-line)] text-center text-xs">
            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] space-y-0.5">
              <span className="font-bold text-base text-[var(--text-main)] block">{userPosts.length}</span>
              <span className="text-[11px] text-[var(--text-muted)]">Posts</span>
            </div>
            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] space-y-0.5">
              <span className="font-bold text-base text-[var(--text-main)] block">{userReels.length}</span>
              <span className="text-[11px] text-[var(--text-muted)]">Reels</span>
            </div>
            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] space-y-0.5">
              <span className="font-bold text-base text-[var(--text-main)] block">{savedProducts.length}</span>
              <span className="text-[11px] text-[var(--text-muted)]">Saved</span>
            </div>
            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] space-y-0.5">
              <span className="font-bold text-base text-[var(--text-main)] block">{mockOrders.length}</span>
              <span className="text-[11px] text-[var(--text-muted)]">Orders</span>
            </div>
          </div>
        </div>

        {/* ROLE-BASED BUSINESS PORTAL (Conditionally Expose based on user.role) */}
        {currentRole === 'VENDOR' && (
          <div className="p-5 rounded-3xl bg-[var(--bg-card)] border-2 border-amber-500/30 shadow-md space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-line)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-2xl bg-amber-500/10 text-amber-600">
                  <Store className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[var(--text-main)]">Vendor Partner Hub</h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {user?.vendorName || 'Sharma Electronics & Mobile Hub'} • {user?.branchScope || 'Indirapuram Branch'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-xl bg-amber-500/10 text-amber-600 w-fit">
                Merchant Store Active
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Live Orders</span>
                  <Package className="w-4 h-4 text-amber-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">14 Pending</div>
                <div className="text-[10px] text-amber-600 font-medium">4 Ready for 3PL Pickup</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Branch Inventory</span>
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">182 SKUs</div>
                <div className="text-[10px] text-emerald-600 font-medium">98.2% in stock</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Digital POD QR</span>
                  <QrCode className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">Active Dynamic</div>
                <div className="text-[10px] text-blue-600 font-medium">Cashfree Doorstep Enabled</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Settlement Balance</span>
                  <Sparkles className="w-4 h-4 text-purple-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">₹42,850</div>
                <div className="text-[10px] text-purple-600 font-medium">Next payout tomorrow 6 AM</div>
              </div>
            </div>
          </div>
        )}

        {currentRole === 'DISTRICT_ADMIN' && (
          <div className="p-5 rounded-3xl bg-[var(--bg-card)] border-2 border-blue-500/30 shadow-md space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-line)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-2xl bg-blue-500/10 text-blue-600">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[var(--text-main)]">District Admin Console</h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {user?.district || 'District Zone 102 - Gautam Buddha Nagar'} • Regional Regulatory Jurisdiction
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-xl bg-blue-500/10 text-blue-600 w-fit">
                District Overseer
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Merchant Compliance</span>
                  <CheckCircle2 className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">6 Pending</div>
                <div className="text-[10px] text-blue-600 font-medium">FSSAI & GST inspections</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Dispute Arbitration</span>
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">2 Active</div>
                <div className="text-[10px] text-amber-600 font-medium">1 POD refusal review</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Geo-Fence Delivery</span>
                  <Globe className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">4.5 km Radius</div>
                <div className="text-[10px] text-emerald-600 font-medium">8 Hyperlocal Hubs</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Daily GMV</span>
                  <TrendingUp className="w-4 h-4 text-purple-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">₹3,41,200</div>
                <div className="text-[10px] text-purple-600 font-medium">+14.2% week-on-week</div>
              </div>
            </div>
          </div>
        )}

        {currentRole === 'CORE_ADMIN' && (
          <div className="p-5 rounded-3xl bg-[var(--bg-card)] border-2 border-purple-500/30 shadow-md space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-line)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-2xl bg-purple-500/10 text-purple-600">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[var(--text-main)]">Core Platform Admin Console</h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Root Platform Control • PostgreSQL pgvector & Cashfree Pod Cluster
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-xl bg-purple-500/10 text-purple-600 w-fit">
                Tier-1 Superadmin
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>System Telemetry</span>
                  <Cpu className="w-4 h-4 text-purple-600" />
                </div>
                <div className="text-lg font-bold text-emerald-500">99.98% Health</div>
                <div className="text-[10px] text-emerald-600 font-medium">All 14 micro-services active</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Double-Entry Ledger</span>
                  <FileText className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">Audited</div>
                <div className="text-[10px] text-blue-600 font-medium">Zero imbalance detected</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Cashfree Gateway</span>
                  <Lock className="w-4 h-4 text-amber-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">Live POD QR</div>
                <div className="text-[10px] text-amber-600 font-medium">AES-256 Webhook Verification</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Active Merchants</span>
                  <Store className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">1,248 Hubs</div>
                <div className="text-[10px] text-emerald-600 font-medium">NCR Expansion Active</div>
              </div>
            </div>
          </div>
        )}

        {currentRole === 'CUSTOMER_CARE' && (
          <div className="p-5 rounded-3xl bg-[var(--bg-card)] border-2 border-emerald-500/30 shadow-md space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-line)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-2xl bg-emerald-500/10 text-emerald-600">
                  <Headphones className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-[var(--text-main)]">Customer Care Portal</h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    NCR Regional Escalations Desk • 24/7 Doorstep Resolution Hub
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-600 w-fit">
                Resolution Officer
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Active Ticket Queue</span>
                  <Headphones className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">8 Inquiries</div>
                <div className="text-[10px] text-emerald-600 font-medium">Avg response 2.4 min</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Refund Dispatches</span>
                  <RefreshCw className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">Instant UPI</div>
                <div className="text-[10px] text-blue-600 font-medium">Zero-fee ledger reverser</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Rider Intercept</span>
                  <MapPin className="w-4 h-4 text-amber-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">3 Dispatched</div>
                <div className="text-[10px] text-amber-600 font-medium">Doorstep assistance active</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1">
                <div className="flex items-center justify-between text-[var(--text-muted)]">
                  <span>Customer CSAT</span>
                  <Sparkles className="w-4 h-4 text-purple-600" />
                </div>
                <div className="text-lg font-bold text-[var(--text-main)]">4.92 / 5.0</div>
                <div className="text-[10px] text-purple-600 font-medium">Top tier satisfaction</div>
              </div>
            </div>
          </div>
        )}

        {/* 4 CONTENT TABS (PART 8: Posts, Reels, Stories, Saved) + Orders */}
        <div className="flex items-center gap-1 sm:gap-2 border-b border-[var(--border-line)] pb-2 overflow-x-auto text-xs font-semibold">
          <button
            onClick={() => setActiveTab('POSTS')}
            className={`flex items-center gap-1.5 pb-2 -mb-2.5 border-b-2 transition-colors whitespace-nowrap px-2 ${
              activeTab === 'POSTS'
                ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            <span>Posts ({userPosts.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('REELS')}
            className={`flex items-center gap-1.5 pb-2 -mb-2.5 border-b-2 transition-colors whitespace-nowrap px-2 ${
              activeTab === 'REELS'
                ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <Video className="w-4 h-4" />
            <span>Reels ({userReels.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('STORIES')}
            className={`flex items-center gap-1.5 pb-2 -mb-2.5 border-b-2 transition-colors whitespace-nowrap px-2 ${
              activeTab === 'STORIES'
                ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Stories ({DEMO_STORIES.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('SAVED')}
            className={`flex items-center gap-1.5 pb-2 -mb-2.5 border-b-2 transition-colors whitespace-nowrap px-2 ${
              activeTab === 'SAVED'
                ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            <span>Saved ({savedProducts.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('ORDERS')}
            className={`flex items-center gap-1.5 pb-2 -mb-2.5 border-b-2 transition-colors whitespace-nowrap px-2 ${
              activeTab === 'ORDERS'
                ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>Orders ({mockOrders.length})</span>
          </button>
        </div>

        {/* TAB 1: POSTS */}
        {activeTab === 'POSTS' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {userPosts.map((post) => (
              <div
                key={post.id}
                className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-4 shadow-sm space-y-3"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <img
                      src={post.author.avatar}
                      alt={post.author.name}
                      className="w-7 h-7 rounded-full object-cover"
                    />
                    <div>
                      <span className="font-bold text-[var(--text-main)] block">{post.author.name}</span>
                      <span className="text-[10px] text-[var(--text-muted)]">{post.timeAgo}</span>
                    </div>
                  </div>
                  {post.shopTag && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)]">
                      {post.shopTag.name}
                    </span>
                  )}
                </div>

                {post.image && (
                  <div className="relative rounded-2xl overflow-hidden aspect-[4/3] bg-black/5">
                    <img src={post.image} alt={post.content} className="w-full h-full object-cover" />
                  </div>
                )}

                <p className="text-xs text-[var(--text-main)] leading-relaxed">{post.content}</p>

                <div className="flex items-center gap-4 pt-2 border-t border-[var(--border-line)] text-xs text-[var(--text-muted)]">
                  <span className="flex items-center gap-1 font-medium">
                    <Heart className="w-3.5 h-3.5 text-rose-500 fill-rose-500/20" />
                    <span>{post.likes}</span>
                  </span>
                  <span className="flex items-center gap-1 font-medium">
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{post.comments}</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 2: REELS */}
        {activeTab === 'REELS' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {userReels.map((reel) => (
              <div
                key={reel.id}
                className="group relative rounded-3xl overflow-hidden aspect-[9/16] bg-black/90 shadow-md border border-[var(--border-line)]"
              >
                <img
                  src={reel.poster}
                  alt={reel.title}
                  className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent p-3 flex flex-col justify-between">
                  <div className="flex justify-end">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/60 text-white backdrop-blur-md flex items-center gap-1">
                      <Play className="w-3 h-3 fill-white" />
                      <span>{reel.views}</span>
                    </span>
                  </div>

                  <div className="space-y-1 text-white">
                    <p className="text-xs font-bold line-clamp-2 leading-tight">{reel.title}</p>
                    {reel.taggedProducts?.[0] && (
                      <div className="p-1.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/20 text-[10px] flex items-center gap-1.5 truncate">
                        <Package className="w-3 h-3 text-[var(--brand-primary)] shrink-0" />
                        <span className="truncate">{reel.taggedProducts[0].title}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: STORIES */}
        {activeTab === 'STORIES' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {DEMO_STORIES.map((story) => (
              <div
                key={story.id}
                className="relative rounded-3xl overflow-hidden aspect-[9/16] bg-black/90 border border-[var(--border-line)] shadow-sm group"
              >
                <img
                  src={story.mediaUrl}
                  alt={story.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/40 p-3 flex flex-col justify-between text-white">
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[9px] font-bold px-2 py-0.5 rounded-full backdrop-blur-md flex items-center gap-1 ${
                        story.isPrivate ? 'bg-amber-500/80 text-white' : 'bg-emerald-500/80 text-white'
                      }`}
                    >
                      {story.isPrivate ? <Lock className="w-2.5 h-2.5" /> : <Globe className="w-2.5 h-2.5" />}
                      {story.isPrivate ? 'Private' : 'Public'}
                    </span>
                    <span className="text-[10px] text-white/80">{story.timeAgo}</span>
                  </div>

                  <div className="space-y-1">
                    <p className="text-xs font-bold line-clamp-2 leading-tight">{story.title}</p>
                    <div className="flex items-center gap-2 text-[10px] text-white/70">
                      <span className="flex items-center gap-0.5">
                        <Eye className="w-3 h-3" />
                        <span>{story.viewsCount || 42}</span>
                      </span>
                      <span>•</span>
                      <span>24h Expiry</span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 4: SAVED ITEMS */}
        {activeTab === 'SAVED' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {savedProducts.map((p) => (
              <div
                key={p.id}
                className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-3 space-y-2 shadow-sm text-xs"
              >
                <img src={p.images?.[0]} alt={p.title} className="w-full h-28 object-cover rounded-xl" />
                <h4 className="font-semibold text-[var(--text-main)] truncate">{p.title}</h4>
                <div className="flex justify-between items-center font-bold">
                  <span>₹{p.price}</span>
                  <Link to="/discover" className="text-[11px] text-[var(--brand-primary)] hover:underline">
                    View
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 5: ORDERS */}
        {activeTab === 'ORDERS' && (
          <div className="space-y-3">
            {mockOrders.map((ord) => (
              <div
                key={ord.id}
                className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] flex items-center justify-between shadow-sm text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[var(--text-main)]">{ord.orderNumber}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600">
                      {ord.status}
                    </span>
                  </div>
                  <p className="text-[var(--text-muted)]">
                    {ord.vendor} • {ord.itemsCount} items • ₹{ord.total}
                  </p>
                  <span className="text-[10px] text-[var(--text-muted)]">{ord.date}</span>
                </div>

                <Link
                  to="/orders"
                  className="p-2 rounded-xl bg-[var(--bg-secondary)] hover:bg-[var(--brand-glow)] hover:text-[var(--brand-primary)] transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* CREATE CONTENT MODAL (Post, Reel, Story) */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in"
          onClick={() => setIsCreateOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-[var(--brand-primary)]" />
                <h3 className="font-bold text-sm text-[var(--text-main)]">Create Content</h3>
              </div>
              <button
                onClick={() => setIsCreateOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Type Switcher */}
            <div className="grid grid-cols-3 gap-2 bg-[var(--bg-secondary)] p-1 rounded-2xl text-xs font-semibold">
              <button
                onClick={() => setCreateType('POST')}
                className={`py-2 rounded-xl transition-all ${
                  createType === 'POST'
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                Feed Post
              </button>
              <button
                onClick={() => setCreateType('REEL')}
                className={`py-2 rounded-xl transition-all ${
                  createType === 'REEL'
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                Video Reel
              </button>
              <button
                onClick={() => setCreateType('STORY')}
                className={`py-2 rounded-xl transition-all ${
                  createType === 'STORY'
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                24h Story
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="font-semibold block mb-1">
                  {createType === 'REEL' ? 'Reel Title & Description' : 'Caption / Review'}
                </label>
                <textarea
                  rows={3}
                  value={createCaption}
                  onChange={(e) => setCreateCaption(e.target.value)}
                  placeholder={
                    createType === 'REEL'
                      ? 'e.g. Unboxing fresh Belgian truffles from Sector 62 bakery! #localfind'
                      : 'Share your shopping discovery, review, or local recommendation...'
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                  required
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Media / Image URL (or Unsplash sample)</label>
                <input
                  type="url"
                  value={createMediaUrl}
                  onChange={(e) => setCreateMediaUrl(e.target.value)}
                  placeholder="https://images.unsplash.com/photo-..."
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              {createType === 'REEL' && (
                <div>
                  <label className="font-semibold block mb-1">Tag Hyperlocal Product (In-Reel Checkout)</label>
                  <select
                    value={createTaggedProductId}
                    onChange={(e) => setCreateTaggedProductId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                  >
                    {DEMO_PRODUCTS.slice(0, 10).map((prod) => (
                      <option key={prod.id} value={prod.id}>
                        {prod.title} — ₹{prod.price} ({prod.vendorName})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {createType === 'STORY' && (
                <div>
                  <label className="font-semibold block mb-1">Story Privacy</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCreateStoryPrivacy('PUBLIC')}
                      className={`p-2.5 rounded-xl border flex items-center justify-center gap-1.5 font-semibold text-xs transition-all ${
                        createStoryPrivacy === 'PUBLIC'
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)] text-[var(--brand-primary)]'
                          : 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>Public Neighbourhood</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateStoryPrivacy('PRIVATE')}
                      className={`p-2.5 rounded-xl border flex items-center justify-center gap-1.5 font-semibold text-xs transition-all ${
                        createStoryPrivacy === 'PRIVATE'
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)] text-[var(--brand-primary)]'
                          : 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Followers Only (Private)</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2 border-t border-[var(--border-line)]">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-secondary)] text-[var(--text-muted)] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold hover:opacity-90 shadow-sm"
                >
                  Publish {createType === 'POST' ? 'Post' : createType === 'REEL' ? 'Reel' : 'Story'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT PROFILE MODAL */}
      {isEditOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in"
          onClick={() => setIsEditOpen(false)}
        >
          <div
            className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
              <h3 className="font-bold text-sm text-[var(--text-main)]">Edit Profile</h3>
              <button
                onClick={() => setIsEditOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold block mb-1">Full Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                  required
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                  required
                />
              </div>

              <div>
                <label className="font-semibold block mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                  required
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-secondary)] text-[var(--text-muted)] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold hover:opacity-90"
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
