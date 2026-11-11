// =========================================================================
// WYNKIE — Universal Customer Profile (Phases 1 & 2)
// Supports both Own Profile and Visiting Other Profiles.
// Enforces backend privacy (Public vs Private), follow-request lifecycles,
// privacy-gated social graph lists, and direct message routing.
// =========================================================================

import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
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
  Lock,
  UserPlus,
  UserCheck,
  Clock,
  MessageSquare,
  Loader2,
  Bell,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { socialService } from '../../services/api/socialService';
import { userService } from '../../services/api/userService';
import { DEMO_POSTS, DEMO_REELS } from '../../config/demoData';
import { FollowersListModal } from './components/FollowersListModal';
import { FollowRequestsModal } from './components/FollowRequestsModal';
import { WynkieLoader } from '../../components/ui/WynkieLoader';

export const ProfilePage = () => {
  const { userId: paramUserId, username: paramUsername } = useParams();
  const { user, setUser, logout, isAuthenticated, openAuthModal } = useAuth();
  const navigate = useNavigate();

  // Determine whether viewing own profile or another user's profile
  const isExplicitOtherParam = Boolean(
    (paramUserId && paramUserId !== user?.id) ||
    (paramUsername && paramUsername !== user?.username)
  );
  const isOwnProfile = !isExplicitOtherParam;

  // Active Tab: POSTS, REELS, SAVED (own only), ORDERS (own only)
  const [activeTab, setActiveTab] = useState('POSTS');
  const [isEditOpen, setIsEditOpen] = useState(false);

  // Modals state
  const [socialListModal, setSocialListModal] = useState({ isOpen: false, mode: 'FOLLOWERS' });
  const [isRequestsModalOpen, setIsRequestsModalOpen] = useState(false);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);

  // Profile data state (for visiting another user)
  const [profileData, setProfileData] = useState(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(!isOwnProfile);
  const [profileError, setProfileError] = useState(null);

  // Form edit state (own profile)
  const [fullName, setFullName] = useState(user?.fullName || user?.name || 'Pooja Verma');
  const [username, setUsername] = useState(user?.username || 'pooja_verma');
  const [bio, setBio] = useState(user?.bio || 'Hyperlocal explorer & foodie 📍 Sector 62, Noida');
  const [phone, setPhone] = useState(user?.phone || '+91 98765 43210');
  const [successNotice, setSuccessNotice] = useState('');

  // Content
  const [savedPosts, setSavedPosts] = useState(DEMO_POSTS.slice(0, 3));
  const [userPosts, setUserPosts] = useState(DEMO_POSTS.slice(0, 6));
  const [userReels] = useState(DEMO_REELS.slice(0, 6));

  // Follow relationship state when visiting another profile
  const [followStatus, setFollowStatus] = useState('NOT_FOLLOWING');

  // Load public profile if visiting another user
  useEffect(() => {
    if (!isOwnProfile) {
      const targetIdentifier = paramUserId || paramUsername;
      if (!targetIdentifier) return;

      setIsLoadingProfile(true);
      setProfileError(null);

      userService
        .getUserPublicProfile(targetIdentifier)
        .then((data) => {
          setProfileData(data);
          setFollowStatus(data.followStatus || 'NOT_FOLLOWING');

          if (!data.isLocked && data.id) {
            socialService
              .getUserPosts(data.id)
              .then((postsRes) => {
                const list = postsRes?.items || postsRes?.posts || (Array.isArray(postsRes) ? postsRes : []);
                if (list.length > 0) setUserPosts(list);
              })
              .catch(() => {});
          }
        })
        .catch((err) => {
          // Graceful fallback for demo/unseeded accounts in preview
          const isDemoPrivate = targetIdentifier.includes('private') || targetIdentifier.includes('lock');
          const fallbackData = {
            id: targetIdentifier,
            fullName: isDemoPrivate ? 'Sneha Patel' : (targetIdentifier === 'pooja_v' ? 'Pooja Verma' : 'Aarav Sharma'),
            username: targetIdentifier,
            avatar: isDemoPrivate
              ? 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=200'
              : 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200',
            bio: isDemoPrivate ? 'Private journal & local photography 📸' : 'Hyperlocal explorer & foodie 📍 Sector 62, Noida',
            isPrivate: isDemoPrivate,
            isLocked: isDemoPrivate,
            followersCount: isDemoPrivate ? 48 : 124,
            followingCount: isDemoPrivate ? 32 : 89,
            postsCount: isDemoPrivate ? 14 : 26,
            followStatus: 'NOT_FOLLOWING',
          };
          setProfileData(fallbackData);
          setFollowStatus('NOT_FOLLOWING');
        })
        .finally(() => setIsLoadingProfile(false));
    } else {
      setFullName(user?.fullName || user?.name || 'Pooja Verma');
      setUsername(user?.username || 'pooja_verma');
      setBio(user?.bio || 'Hyperlocal explorer & foodie 📍 Sector 62, Noida');

      if (isAuthenticated) {
        socialService
          .getFollowRequests()
          .then((reqs) => {
            const count = Array.isArray(reqs) ? reqs.length : reqs?.requests?.length || 0;
            setPendingRequestsCount(count);
          })
          .catch(() => {});

        socialService
          .getBookmarks()
          .then((data) => {
            if (Array.isArray(data) && data.length > 0) setSavedPosts(data);
          })
          .catch(() => {});
      }
    }
  }, [isOwnProfile, paramUserId, paramUsername, user?.id, isAuthenticated]);

  // Follow / unfollow another user with optimistic rollback
  const handleToggleFollowOther = async () => {
    if (!isAuthenticated) { openAuthModal(); return; }

    const targetId = profileData?.id || paramUserId || paramUsername;
    const prevStatus = followStatus;
    const optimistic = prevStatus === 'NOT_FOLLOWING' ? 'FOLLOWING' : 'NOT_FOLLOWING';
    setFollowStatus(optimistic);

    try {
      const res = await socialService.toggleFollow(targetId);
      const actual = res?.status === 'PENDING' ? 'REQUESTED' : res?.following ? 'FOLLOWING' : 'NOT_FOLLOWING';
      setFollowStatus(actual);
      const refreshed = await userService.getUserPublicProfile(targetId);
      setProfileData(refreshed);
    } catch (err) {
      setFollowStatus(prevStatus);
      setSuccessNotice(err?.message || 'Failed to update follow status');
      setTimeout(() => setSuccessNotice(''), 2500);
    }
  };

  const handleMessageUser = () => {
    if (!isAuthenticated) { openAuthModal(); return; }
    const targetId = profileData?.id || paramUserId;
    navigate(`/messages?userId=${targetId}`);
  };

  const handleSaveProfile = (e) => {
    e?.preventDefault();
    setIsEditOpen(false);
    if (setUser && user) setUser({ ...user, fullName, name: fullName, username, bio, phone });
    setSuccessNotice('Profile updated successfully');
    setTimeout(() => setSuccessNotice(''), 2500);
  };

  const handleShareProfile = () => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(window.location.href);
      setSuccessNotice('Profile link copied!');
      setTimeout(() => setSuccessNotice(''), 2500);
    }
  };

  const handleLogout = () => { logout(); navigate('/'); };

  const showPrivateBanner = (label) => {
    setSuccessNotice(`${label} list is private`);
    setTimeout(() => setSuccessNotice(''), 2000);
  };

  // ── Resolved display values ──────────────────────────────────────────────
  const displayAvatar = isOwnProfile
    ? user?.avatar || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&auto=format&fit=crop&q=80'
    : profileData?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80';
  const displayName = isOwnProfile ? fullName : profileData?.fullName || profileData?.name || 'WYNKIE User';
  const displayUsername = isOwnProfile ? username : profileData?.username || 'user';
  const displayBio = isOwnProfile ? bio : profileData?.bio || 'WYNKIE community member';
  const isPrivate = isOwnProfile ? Boolean(user?.isPrivate) : Boolean(profileData?.isPrivate);
  const isLocked = !isOwnProfile && Boolean(profileData?.isLocked);
  const postsCount = isOwnProfile ? userPosts.length : (profileData?.postsCount ?? userPosts.length);
  const followersCount = isOwnProfile ? 184 : (profileData?.followersCount ?? 0);
  const followingCount = isOwnProfile ? 142 : (profileData?.followingCount ?? 0);

  const mockOrders = [
    { id: 'ord-101', orderNumber: 'WYN-84291', date: 'Today, 2:15 PM', vendor: 'Sharma Supermarket', total: 340, status: 'CONFIRMED' },
    { id: 'ord-102', orderNumber: 'WYN-79104', date: 'Yesterday, 6:40 PM', vendor: 'Indirapuram Artisan Bakery', total: 540, status: 'DELIVERED' },
  ];

  // ── Loading / Error states ───────────────────────────────────────────────
  if (isLoadingProfile) {
    return (
      <div className="min-safe-h flex items-center justify-center py-24">
        <WynkieLoader size="sm" message="Loading profile..." />
      </div>
    );
  }

  if (profileError && !isOwnProfile) {
    return (
      <div className="min-safe-h max-w-md mx-auto py-24 px-4 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
          <X className="w-8 h-8" />
        </div>
        <h2 className="font-display font-extrabold text-xl text-[var(--text-main)]">Profile Unavailable</h2>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          {profileError || 'This user does not exist or the profile has been removed.'}
        </p>
        <button onClick={() => navigate('/discover')} className="px-5 py-2.5 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-sm">
          Explore WYNKIE
        </button>
      </div>
    );
  }

  // ── Follow action button shared across layouts ───────────────────────────
  const FollowButton = ({ className = '' }) => (
    <button
      onClick={handleToggleFollowOther}
      className={`text-xs font-bold border transition-all flex items-center justify-center gap-1.5 ${
        followStatus === 'FOLLOWING'
          ? 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-main)]'
          : followStatus === 'REQUESTED'
          ? 'border-amber-400/50 bg-amber-500/15 text-amber-500'
          : 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white hover:opacity-95'
      } ${className}`}
    >
      {followStatus === 'FOLLOWING' && <UserCheck className="w-3.5 h-3.5" />}
      {followStatus === 'REQUESTED' && <Clock className="w-3.5 h-3.5" />}
      {followStatus === 'NOT_FOLLOWING' && <UserPlus className="w-3.5 h-3.5" />}
      <span>{followStatus === 'FOLLOWING' ? 'Following' : followStatus === 'REQUESTED' ? 'Requested' : 'Follow'}</span>
    </button>
  );

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-3 sm:py-8 px-2.5 sm:px-6 pb-28 sm:pb-12 transition-colors">
      <div className="max-w-4xl mx-auto space-y-4 sm:space-y-6">

        {/* Success / Notice */}
        {successNotice && (
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
            <Check className="w-4 h-4 shrink-0" />
            <span>{successNotice}</span>
          </div>
        )}

        {/* Pending Follow Requests Banner (own private profile) */}
        {isOwnProfile && pendingRequestsCount > 0 && (
          <div
            onClick={() => setIsRequestsModalOpen(true)}
            className="p-3 sm:p-4 rounded-2xl bg-[var(--brand-glow)] border border-[var(--brand-primary)]/30 flex items-center justify-between gap-3 cursor-pointer hover:border-[var(--brand-primary)] transition-all shadow-xs"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[var(--brand-primary)] text-white flex items-center justify-center">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)]">
                  Follow Requests ({pendingRequestsCount})
                </h4>
                <p className="text-[11px] text-[var(--text-muted)]">Approve or decline people waiting to follow your private account.</p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-[var(--brand-primary)] shrink-0" />
          </div>
        )}

        {/* Mobile Top App Bar */}
        <div className="sm:hidden flex items-center justify-between px-1 py-1 border-b border-[var(--border-line)] pb-2.5">
          <div className="flex items-center gap-1.5">
            <h2 className="font-display font-extrabold text-base text-[var(--text-main)]">@{displayUsername}</h2>
            {isPrivate ? <Lock className="w-3.5 h-3.5 text-[var(--text-muted)]" /> : <ShieldCheck className="w-4 h-4 text-[var(--brand-primary)]" />}
          </div>
          <div className="flex items-center gap-1">
            <button onClick={handleShareProfile} className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]" aria-label="Share profile">
              <Share2 className="w-4 h-4" />
            </button>
            {isOwnProfile && (
              <>
                <Link to="/settings" className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]" aria-label="Settings">
                  <Settings className="w-4 h-4" />
                </Link>
                <button onClick={handleLogout} className="p-2 rounded-full text-red-500 hover:bg-red-500/10" aria-label="Sign Out">
                  <LogOut className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Profile Header Card */}
        <header className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-4 sm:p-7 shadow-xs">

          {/* Mobile Layout */}
          <div className="sm:hidden space-y-3.5">
            <div className="flex items-center gap-4">
              <div className="relative shrink-0">
                <div className="w-20 h-20 rounded-full p-0.5 bg-gradient-to-tr from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D]">
                  <img src={displayAvatar} alt={displayName} className="w-full h-full rounded-full object-cover border-2 border-[var(--bg-card)]" loading="eager" />
                </div>
              </div>

              {/* Stats row: clickable follower / following counts */}
              <div className="flex-1 flex justify-around items-center text-center">
                <div>
                  <div className="font-extrabold text-base text-[var(--text-main)] leading-tight">{postsCount}</div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Posts</div>
                </div>
                <div
                  className="cursor-pointer group"
                  onClick={() => isLocked ? showPrivateBanner('Followers') : setSocialListModal({ isOpen: true, mode: 'FOLLOWERS' })}
                >
                  <div className="font-extrabold text-base text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">{followersCount}</div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Followers</div>
                </div>
                <div
                  className="cursor-pointer group"
                  onClick={() => isLocked ? showPrivateBanner('Following') : setSocialListModal({ isOpen: true, mode: 'FOLLOWING' })}
                >
                  <div className="font-extrabold text-base text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">{followingCount}</div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Following</div>
                </div>
              </div>
            </div>

            {/* Name, Bio, Location */}
            <div className="space-y-1 text-xs">
              <div className="font-bold text-[var(--text-main)] text-sm flex items-center gap-1.5">
                <span>{displayName}</span>
                {isPrivate && <Lock className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
              </div>
              <p className="text-[var(--text-muted)] leading-relaxed">{displayBio}</p>
              <div className="flex items-center gap-1 text-[11px] text-[var(--brand-primary)] font-medium pt-0.5">
                <MapPin className="w-3 h-3" />
                <span>Sector 62, Noida Customer Hub</span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-1">
              {isOwnProfile ? (
                <>
                  <button onClick={() => setIsEditOpen(true)} className="flex-1 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-card)] transition-colors">
                    Edit profile
                  </button>
                  <button onClick={handleShareProfile} className="flex-1 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-card)] transition-colors">
                    Share profile
                  </button>
                </>
              ) : (
                <>
                  <FollowButton className="flex-1 py-1.5 rounded-xl shadow-2xs" />
                  <button
                    onClick={handleMessageUser}
                    className="flex-1 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-card)] transition-colors flex items-center justify-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Message</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Desktop Layout */}
          <div className="hidden sm:flex items-start gap-8">
            <div className="relative shrink-0">
              <div className="w-28 h-28 rounded-full p-1 bg-gradient-to-tr from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D]">
                <img src={displayAvatar} alt={displayName} className="w-full h-full rounded-full object-cover border-2 border-[var(--bg-card)]" loading="eager" />
              </div>
            </div>

            <div className="flex-1 space-y-3.5 min-w-0">
              {/* Handle & action row */}
              <div className="flex items-center flex-wrap gap-3">
                <h1 className="font-display font-extrabold text-2xl text-[var(--text-main)] flex items-center gap-2">
                  <span>@{displayUsername}</span>
                  {isPrivate ? <Lock className="w-4 h-4 text-[var(--text-muted)]" /> : <ShieldCheck className="w-5 h-5 text-[var(--brand-primary)]" />}
                </h1>

                {isOwnProfile ? (
                  <div className="flex items-center gap-2">
                    <button onClick={() => setIsEditOpen(true)} className="px-4 py-1.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-card)] hover:border-[var(--brand-primary)]/40 transition-colors">
                      Edit Profile
                    </button>
                    <button onClick={handleShareProfile} className="p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors" aria-label="Share Profile">
                      <Share2 className="w-4 h-4" />
                    </button>
                    <Link to="/settings" className="p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors" aria-label="Settings">
                      <Settings className="w-4 h-4" />
                    </Link>
                    <button onClick={handleLogout} className="p-2 rounded-full border border-red-500/20 text-red-500 hover:bg-red-500/10 transition-colors" aria-label="Sign Out">
                      <LogOut className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <FollowButton className="px-5 py-1.5 rounded-full shadow-2xs" />
                    <button
                      onClick={handleMessageUser}
                      className="px-4 py-1.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-card)] transition-colors flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Message</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Stats */}
              <div className="flex items-center gap-8 text-sm">
                <div>
                  <span className="font-extrabold text-[var(--text-main)]">{postsCount}</span>{' '}
                  <span className="text-[var(--text-muted)]">posts</span>
                </div>
                <div
                  className="cursor-pointer group"
                  onClick={() => isLocked ? showPrivateBanner('Followers') : setSocialListModal({ isOpen: true, mode: 'FOLLOWERS' })}
                >
                  <span className="font-extrabold text-[var(--text-main)] group-hover:text-[var(--brand-primary)] transition-colors">{followersCount}</span>{' '}
                  <span className="text-[var(--text-muted)]">followers</span>
                </div>
                <div
                  className="cursor-pointer group"
                  onClick={() => isLocked ? showPrivateBanner('Following') : setSocialListModal({ isOpen: true, mode: 'FOLLOWING' })}
                >
                  <span className="font-extrabold text-[var(--text-main)] group-hover:text-[var(--brand-primary)] transition-colors">{followingCount}</span>{' '}
                  <span className="text-[var(--text-muted)]">following</span>
                </div>
              </div>

              {/* Bio */}
              <div className="space-y-1 text-xs">
                <div className="font-bold text-[var(--text-main)] text-sm">{displayName}</div>
                <p className="text-[var(--text-muted)] leading-relaxed max-w-md">{displayBio}</p>
                <div className="flex items-center gap-1 text-[11px] text-[var(--brand-primary)] font-medium pt-0.5">
                  <MapPin className="w-3 h-3" />
                  <span>Sector 62, Noida Customer Hub</span>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Private locked screen */}
        {isLocked ? (
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-12 text-center space-y-3 shadow-xs">
            <div className="w-16 h-16 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-center mx-auto text-[var(--text-muted)]">
              <Lock className="w-7 h-7" />
            </div>
            <h3 className="font-display font-extrabold text-base text-[var(--text-main)]">This account is private</h3>
            <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
              Follow this account to see their photos, reels, and hyperlocal discoveries.
            </p>
            <div className="pt-2">
              <FollowButton className="px-6 py-2 rounded-full shadow-sm" />
            </div>
          </div>
        ) : (
          <>
            {/* Content Tabs */}
            <div className={`border-b border-[var(--border-line)] grid ${isOwnProfile ? 'grid-cols-4' : 'grid-cols-2'}`}>
              {[
                { id: 'POSTS', label: 'Posts', icon: Grid },
                { id: 'REELS', label: 'Reels', icon: Film },
                ...(isOwnProfile ? [
                  { id: 'SAVED', label: 'Saved', icon: Bookmark },
                  { id: 'ORDERS', label: 'Orders', icon: Package },
                ] : []),
              ].map((tab) => {
                const IconComponent = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={`py-3 px-1 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 text-[11px] sm:text-xs font-bold tracking-wider uppercase border-b-2 transition-all ${
                      isActive ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]' : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    <IconComponent className="w-4 h-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Posts grid */}
            {activeTab === 'POSTS' && (
              <div>
                {userPosts.length === 0 ? (
                  <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-12 text-center text-xs text-[var(--text-muted)] space-y-2">
                    <Grid className="w-8 h-8 mx-auto opacity-40 text-[var(--brand-primary)]" />
                    <p className="font-bold text-sm text-[var(--text-main)]">No Posts Yet</p>
                    <p>When {isOwnProfile ? 'you post' : `${displayName} posts`} photos, they will appear here.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1 sm:gap-3">
                    {userPosts.map((post) => (
                      <div key={post.id} className="group relative aspect-square bg-[var(--bg-secondary)] rounded-xl sm:rounded-2xl overflow-hidden border border-[var(--border-line)] cursor-pointer">
                        <img
                          src={post.image || post.mediaItems?.[0]?.mediaAsset?.url || 'https://images.unsplash.com/photo-1549931319-a545dcf3bc73?w=400'}
                          alt={post.caption || 'Post image'}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          loading="lazy"
                        />
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3 text-white text-xs font-bold">
                          <span className="flex items-center gap-1"><Heart className="w-3.5 h-3.5 fill-white" />{post.likes || 12}</span>
                          <span className="flex items-center gap-1"><MessageCircle className="w-3.5 h-3.5" />{post.comments || 3}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Reels grid */}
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
                    <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1 text-white text-[11px] font-bold drop-shadow">
                      <Play className="w-3 h-3 fill-white" />
                      <span>{reel.views || '1.2k'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Saved (own only) */}
            {isOwnProfile && activeTab === 'SAVED' && (
              savedPosts.length === 0 ? (
                <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-12 text-center text-xs text-[var(--text-muted)] space-y-2">
                  <Bookmark className="w-8 h-8 mx-auto opacity-40 text-[var(--brand-primary)]" />
                  <p className="font-bold text-sm text-[var(--text-main)]">No Saved Posts</p>
                  <p>Bookmark recipes, reels and local finds to view them here later.</p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1 sm:gap-3">
                  {savedPosts.map((post) => (
                    <div key={post.id} className="group relative aspect-square bg-[var(--bg-secondary)] rounded-xl sm:rounded-2xl overflow-hidden border border-[var(--border-line)] cursor-pointer">
                      <img
                        src={post.image || post.mediaItems?.[0]?.mediaAsset?.url || 'https://images.unsplash.com/photo-1550009158-9ebf69173e03?w=400'}
                        alt="Saved item"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        loading="lazy"
                      />
                      <div className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-[var(--brand-primary)]">
                        <Bookmark className="w-3 h-3 fill-[var(--brand-primary)]" />
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}

            {/* Orders (own only) */}
            {isOwnProfile && activeTab === 'ORDERS' && (
              <div className="space-y-3">
                {mockOrders.map((ord) => (
                  <div key={ord.id} className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-4 flex items-center justify-between gap-3 shadow-2xs hover:border-[var(--brand-primary)]/40 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center">
                        <Store className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)]">{ord.vendor}</h4>
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">{ord.status}</span>
                        </div>
                        <span className="text-[11px] text-[var(--text-muted)]">Order {ord.orderNumber} • {ord.date} • ₹{ord.total}</span>
                      </div>
                    </div>
                    <Link to="/orders" className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]" aria-label="View order">
                      <ChevronRight className="w-5 h-5" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Followers / Following List Modal */}
      <FollowersListModal
        isOpen={socialListModal.isOpen}
        onClose={() => setSocialListModal((prev) => ({ ...prev, isOpen: false }))}
        targetUserId={isOwnProfile ? user?.id : profileData?.id}
        mode={socialListModal.mode}
        accountOwnerName={displayName}
      />

      {/* Follow Requests Inbox (own private profile) */}
      <FollowRequestsModal
        isOpen={isRequestsModalOpen}
        onClose={() => setIsRequestsModalOpen(false)}
        onRequestCountChange={(n) => setPendingRequestsCount(n)}
      />

      {/* Edit Profile Modal (own profile only) */}
      {isOwnProfile && isEditOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in" onClick={() => setIsEditOpen(false)}>
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
              <h3 className="font-display font-bold text-base text-[var(--text-main)]">Edit Profile</h3>
              <button onClick={() => setIsEditOpen(false)} className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-3.5 text-xs">
              {[
                { label: 'Full Name', value: fullName, setter: setFullName },
                { label: 'Username', value: username, setter: setUsername },
                { label: 'Phone Number', value: phone, setter: setPhone },
              ].map(({ label, value, setter }) => (
                <div key={label}>
                  <label className="block font-bold text-[var(--text-muted)] mb-1">{label}</label>
                  <input
                    type="text"
                    value={value}
                    onChange={(e) => setter(e.target.value)}
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-xl px-3 py-2 text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                  />
                </div>
              ))}
              <div>
                <label className="block font-bold text-[var(--text-muted)] mb-1">Bio</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-xl px-3 py-2 text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setIsEditOpen(false)} className="px-4 py-2 rounded-xl border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]">Cancel</button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold hover:opacity-90 shadow-sm">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfilePage;
