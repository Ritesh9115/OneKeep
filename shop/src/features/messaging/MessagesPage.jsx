// =========================================================================
// WYNKIE — Direct Messages (DMs) Page
// Instagram Direct-inspired messaging between shoppers and local merchants
// =========================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  MessageSquare,
  Send,
  Store,
  Clock,
  Loader2,
  ChevronLeft,
  Check,
  CheckCheck,
  Radio,
  Search,
  Image as ImageIcon,
  Compass,
  X,
  MoreVertical,
  Info,
  Trash2,
  CornerUpLeft,
  Copy,
  Undo2,
  ShieldCheck,
} from 'lucide-react';
import { messagingService } from '../../services/api/messagingService';
import { useAuth } from '../../context/AuthContext';
import { useProfileModal } from '../../context/ProfileModalContext';

export const MessagesPage = () => {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated, user, openAuthModal } = useAuth();
  const { openProfile } = useProfileModal();
  const userId = user?.id || null;

  const [conversations, setConversations] = useState([]);
  const [messages, setMessages] = useState([]);
  const [newMessageText, setNewMessageText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingConversations, setIsLoadingConversations] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState(null);
  const [toastMessage, setToastMessage] = useState('');

  // Replying to state
  const [replyingTo, setReplyingTo] = useState(null);

  // Message Action Menu & Message Info Modal State
  const [activeMenuMessageId, setActiveMenuMessageId] = useState(null);
  const [infoModalMessage, setInfoModalMessage] = useState(null);

  // Locally deleted messages (Delete for me)
  const [deletedMessageIds, setDeletedMessageIds] = useState(() => {
    try {
      const key = `wynkie_deleted_msgs_${userId || 'anon'}`;
      const stored = localStorage.getItem(key);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  // Image attachment state
  const [attachedImage, setAttachedImage] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);
  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);

  // Auto-clear toast
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(''), 2500);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  // Load conversations list
  useEffect(() => {
    if (!isAuthenticated) {
      setIsLoadingConversations(false);
      return;
    }

    const abortController = new AbortController();
    setIsLoadingConversations(true);

    messagingService
      .listConversations(abortController.signal)
      .then((data) => {
        setConversations(data || []);
        setIsLoadingConversations(false);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message || 'Failed to fetch conversations');
          setIsLoadingConversations(false);
        }
      });

    return () => abortController.abort();
  }, [isAuthenticated]);

  // Load messages & subscribe to real-time SSE when active conversationId changes
  useEffect(() => {
    if (!conversationId || !isAuthenticated) {
      setMessages([]);
      return;
    }

    const abortController = new AbortController();
    setIsLoadingMessages(true);

    messagingService
      .getMessages(conversationId, undefined, 50, abortController.signal)
      .then((res) => {
        const loadedMessages = res?.messages || [];
        setMessages(loadedMessages);
        setIsLoadingMessages(false);

        // Auto acknowledge delivery and read for incoming messages
        const unreadIncoming = loadedMessages.filter(
          (m) =>
            m.senderRole !== 'CUSTOMER' &&
            m.senderType !== 'CUSTOMER' &&
            m.senderUserId !== userId &&
            (!m.isRead || !m.deliveredAt)
        );

        if (unreadIncoming.length > 0) {
          const ids = unreadIncoming.map((m) => m.id).filter(Boolean);
          if (ids.length > 0) {
            messagingService.markDelivered(conversationId, ids);
            messagingService.markRead(conversationId, ids);
          }
        }
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message);
          setIsLoadingMessages(false);
        }
      });

    // Real-time SSE subscription with event dispatching
    const unsubscribe = messagingService.subscribeToStream(
      conversationId,
      {
        onMessage: (incomingMsg) => {
          setMessages((prev) => {
            const exists = prev.some(
              (m) =>
                m.id === incomingMsg.id ||
                (incomingMsg.clientMessageId && m.clientMessageId === incomingMsg.clientMessageId)
            );
            if (exists) {
              return prev.map((m) =>
                m.id === incomingMsg.id ||
                (incomingMsg.clientMessageId && m.clientMessageId === incomingMsg.clientMessageId)
                  ? { ...m, ...incomingMsg }
                  : m
              );
            }
            return [...prev, incomingMsg];
          });

          // If incoming from vendor, mark delivered and read
          const isMe =
            incomingMsg.senderRole === 'CUSTOMER' ||
            incomingMsg.senderType === 'CUSTOMER' ||
            incomingMsg.senderUserId === userId;

          if (!isMe && incomingMsg.id) {
            messagingService.markDelivered(conversationId, [incomingMsg.id]);
            messagingService.markRead(conversationId, [incomingMsg.id]);
          }
        },
        onDelivered: (evt) => {
          const deliveredIds = Array.isArray(evt?.messageIds)
            ? evt.messageIds
            : evt?.messageId
            ? [evt.messageId]
            : [];
          if (deliveredIds.length === 0) return;

          setMessages((prev) =>
            prev.map((m) =>
              deliveredIds.includes(m.id)
                ? { ...m, deliveredAt: evt.deliveredAt || new Date().toISOString() }
                : m
            )
          );
        },
        onRead: (evt) => {
          const readIds = Array.isArray(evt?.messageIds)
            ? evt.messageIds
            : evt?.messageId
            ? [evt.messageId]
            : [];
          if (readIds.length === 0) return;

          setMessages((prev) =>
            prev.map((m) =>
              readIds.includes(m.id)
                ? {
                    ...m,
                    isRead: true,
                    readAt: evt.readAt || new Date().toISOString(),
                    deliveredAt: m.deliveredAt || evt.readAt || new Date().toISOString(),
                  }
                : m
            )
          );
        },
        onDeleted: (evt) => {
          if (!evt?.messageId) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === evt.messageId
                ? {
                    ...m,
                    content: 'This message was unsent',
                    messageText: 'This message was unsent',
                    isUnsent: true,
                    deletedAt: evt.deletedAt || new Date().toISOString(),
                  }
                : m
            )
          );
        },
      },
      (streamErr) => {
        // SSE error handled gracefully
      }
    );

    return () => {
      abortController.abort();
      unsubscribe();
    };
  }, [conversationId, isAuthenticated, userId]);

  // Scroll to bottom on new message
  useEffect(() => {
    if (typeof messagesEndRef.current?.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  // Close message action menu on click outside
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (!e.target.closest('.message-action-menu-container')) {
        setActiveMenuMessageId(null);
      }
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  // Handle Image attachment
  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setAttachedImage(file);
      setImagePreviewUrl(URL.createObjectURL(file));
    }
  };

  const handleRemoveAttachedImage = () => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setAttachedImage(null);
    setImagePreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if ((!newMessageText.trim() && !attachedImage) || !conversationId || isSending) return;

    const content = newMessageText.trim();
    const replyMeta = replyingTo ? { replyToMessageId: replyingTo.id } : {};
    setNewMessageText('');
    setReplyingTo(null);
    handleRemoveAttachedImage();
    setIsSending(true);

    const clientMessageId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    // Optimistic message
    const optimisticMessage = {
      id: clientMessageId,
      conversationId,
      senderUserId: userId,
      senderRole: 'CUSTOMER',
      senderType: 'CUSTOMER',
      content: content || '📷 Photo message',
      messageText: content || '📷 Photo message',
      clientMessageId,
      createdAt: new Date().toISOString(),
      deliveredAt: null,
      readAt: null,
      isRead: false,
      replyToMessageId: replyMeta.replyToMessageId || null,
    };
    setMessages((prev) => [...prev, optimisticMessage]);

    try {
      const delivered = await messagingService.sendMessage(
        conversationId,
        content || 'Photo message',
        clientMessageId
      );
      if (delivered) {
        setMessages((prev) =>
          prev.map((m) => (m.clientMessageId === clientMessageId ? { ...m, ...delivered } : m))
        );
      }
    } catch {
      // Revert or mark error
    } finally {
      setIsSending(false);
    }
  };

  // Message Actions
  const handleCopyText = (text) => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text);
      setToastMessage('Copied to clipboard');
    }
    setActiveMenuMessageId(null);
  };

  const handleDeleteForMe = (messageId) => {
    const updated = [...new Set([...deletedMessageIds, messageId])];
    setDeletedMessageIds(updated);
    try {
      localStorage.setItem(`wynkie_deleted_msgs_${userId || 'anon'}`, JSON.stringify(updated));
    } catch {}
    setToastMessage('Deleted for you');
    setActiveMenuMessageId(null);
  };

  const handleUnsendForEveryone = async (message) => {
    setActiveMenuMessageId(null);
    if (!message.id) return;
    try {
      await messagingService.unsendMessage(conversationId, message.id);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === message.id
            ? {
                ...m,
                content: 'This message was unsent',
                messageText: 'This message was unsent',
                isUnsent: true,
                deletedAt: new Date().toISOString(),
              }
            : m
        )
      );
      setToastMessage('Message unsent');
    } catch (err) {
      setToastMessage(err.message || 'Failed to unsend message');
    }
  };

  // Filter conversations by search query
  const filteredConversations = useMemo(() => {
    if (!searchQuery.trim()) return conversations;
    const q = searchQuery.toLowerCase();
    return conversations.filter((c) => {
      const name = c.vendor?.tradeName || c.vendor?.name || '';
      const last = c.lastMessage?.content || c.lastMessage?.messageText || c.subject || '';
      return name.toLowerCase().includes(q) || last.toLowerCase().includes(q);
    });
  }, [conversations, searchQuery]);

  const activeConversation = conversations.find((c) => c.id === conversationId);

  // Visible messages (excluding those deleted for current user)
  const visibleMessages = useMemo(() => {
    return messages.filter((m) => !deletedMessageIds.includes(m.id));
  }, [messages, deletedMessageIds]);

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] transition-colors py-3 sm:py-6 px-2 sm:px-6 lg:px-8">
      {/* Toast Notice */}
      {toastMessage && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-neutral-900/90 text-white text-xs font-semibold backdrop-blur shadow-2xl animate-in fade-in slide-in-from-top-2 border border-white/10">
          {toastMessage}
        </div>
      )}

      {/* Message Info Modal */}
      {infoModalMessage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-line)] pb-3">
              <div className="flex items-center gap-2">
                <Info className="w-4 h-4 text-[var(--brand-primary)]" />
                <h3 className="font-display font-bold text-sm text-[var(--text-main)]">
                  Message Details
                </h3>
              </div>
              <button
                onClick={() => setInfoModalMessage(null)}
                className="p-1.5 rounded-full hover:bg-[var(--bg-secondary)] text-[var(--text-muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Message Bubble Preview */}
            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-main)] italic">
              "{infoModalMessage.content || infoModalMessage.messageText}"
            </div>

            {/* Status Timeline */}
            <div className="space-y-3 pt-1">
              {/* Read / Seen Status */}
              <div className="flex items-start gap-3 text-xs">
                <div
                  className={`p-1.5 rounded-full shrink-0 ${
                    infoModalMessage.isRead || infoModalMessage.readAt
                      ? 'bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]'
                      : 'bg-neutral-500/10 text-neutral-400'
                  }`}
                >
                  <CheckCheck className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[var(--text-main)]">Read</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {infoModalMessage.readAt
                      ? new Date(infoModalMessage.readAt).toLocaleString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })
                      : 'Not read yet'}
                  </div>
                </div>
              </div>

              {/* Delivered Status */}
              <div className="flex items-start gap-3 text-xs">
                <div
                  className={`p-1.5 rounded-full shrink-0 ${
                    infoModalMessage.deliveredAt || infoModalMessage.readAt
                      ? 'bg-neutral-500/10 text-[var(--text-main)]'
                      : 'bg-neutral-500/10 text-neutral-400'
                  }`}
                >
                  <CheckCheck className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[var(--text-main)]">Delivered</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {infoModalMessage.deliveredAt || infoModalMessage.readAt
                      ? new Date(
                          infoModalMessage.deliveredAt || infoModalMessage.readAt
                        ).toLocaleString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })
                      : 'Waiting for merchant device'}
                  </div>
                </div>
              </div>

              {/* Sent Status */}
              <div className="flex items-start gap-3 text-xs">
                <div className="p-1.5 rounded-full shrink-0 bg-neutral-500/10 text-[var(--text-main)]">
                  <Check className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-[var(--text-main)]">Sent</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {infoModalMessage.createdAt
                      ? new Date(infoModalMessage.createdAt).toLocaleString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })
                      : 'Just now'}
                  </div>
                </div>
              </div>
            </div>

            {/* Recipient Details */}
            {activeConversation && (
              <div className="pt-2 border-t border-[var(--border-line)] flex items-center gap-2.5 text-xs">
                <div className="w-7 h-7 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/20 flex items-center justify-center font-bold text-[10px]">
                  {activeConversation.vendor?.tradeName?.charAt(0) || 'V'}
                </div>
                <div className="truncate">
                  <span className="text-[var(--text-muted)]">Recipient: </span>
                  <span className="font-semibold text-[var(--text-main)]">
                    {activeConversation.vendor?.tradeName}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Card Container */}
      <div className="max-w-5xl mx-auto h-[calc(100vh-100px)] sm:h-[calc(100vh-140px)] min-h-[500px] flex flex-col bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-sm">
        {/* Unauthenticated View */}
        {!isAuthenticated ? (
          <div className="m-auto p-8 text-center space-y-4 max-w-sm">
            <div className="w-16 h-16 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center mx-auto">
              <MessageSquare className="w-8 h-8" />
            </div>
            <h3 className="font-display font-bold text-xl text-[var(--text-main)]">
              Direct Messages
            </h3>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Sign in to chat directly with local stores, ask about product availability, and track deliveries.
            </p>
            <button
              onClick={openAuthModal}
              className="px-6 py-2.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 shadow-sm"
            >
              Sign In to Chat
            </button>
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 md:grid-cols-12 h-full overflow-hidden">
            {/* ========================================================================= */}
            {/* 1. Conversations List (Left Rail / Mobile Inbox)                          */}
            {/* ========================================================================= */}
            <div
              className={`md:col-span-5 lg:col-span-4 border-r border-[var(--border-line)] flex flex-col h-full bg-[var(--bg-secondary)]/30 ${
                conversationId ? 'hidden md:flex' : 'flex'
              }`}
            >
              {/* Header */}
              <div className="p-3.5 sm:p-4 border-b border-[var(--border-line)] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-bold text-base text-[var(--text-main)] flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[var(--brand-primary)]" />
                    <span>Direct Messages</span>
                  </h3>
                  <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-600 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                    <Radio className="w-2.5 h-2.5 animate-pulse" />
                    <span>Live</span>
                  </span>
                </div>

                {/* Search Conversations Input */}
                <div className="relative">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search chats or merchants..."
                    className="w-full bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl pl-9 pr-3 py-1.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Conversations List */}
              <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-line)]/50">
                {isLoadingConversations ? (
                  <div className="py-12 text-center space-y-2">
                    <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)] mx-auto" />
                    <p className="text-xs text-[var(--text-muted)]">Loading conversations...</p>
                  </div>
                ) : filteredConversations.length === 0 ? (
                  /* Empty State with Connect/Discover Action */
                  <div className="p-8 text-center text-xs text-[var(--text-muted)] space-y-3 m-auto">
                    <div className="w-12 h-12 rounded-2xl bg-[var(--bg-secondary)] text-[var(--text-muted)] flex items-center justify-center mx-auto border border-[var(--border-line)]">
                      <Store className="w-6 h-6 opacity-60" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="font-bold text-xs text-[var(--text-main)]">
                        {searchQuery ? 'No matching conversations' : 'No messages yet'}
                      </h4>
                      <p className="text-[11px] leading-relaxed max-w-[200px] mx-auto">
                        Connect with verified neighborhood merchants to inquire about products or custom orders.
                      </p>
                    </div>
                    <Link
                      to="/discover"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-primary)] text-white font-bold text-[11px] hover:opacity-90 transition-opacity"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Discover Shops</span>
                    </Link>
                  </div>
                ) : (
                  filteredConversations.map((c) => {
                    const isSelected = conversationId === c.id;
                    const vendorName = c.vendor?.tradeName || c.vendor?.name || 'Local Store';
                    const hasUnread = Boolean(c.unreadCount && c.unreadCount > 0);

                    return (
                      <button
                        key={c.id}
                        onClick={() => navigate(`/messages/${c.id}`)}
                        className={`w-full p-3.5 sm:p-4 flex items-start gap-3 text-left transition-colors ${
                          isSelected
                            ? 'bg-[var(--bg-card)] border-l-4 border-l-[var(--brand-primary)]'
                            : 'hover:bg-[var(--bg-secondary)]'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-2xl bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/20 flex items-center justify-center font-bold text-sm shrink-0">
                          {vendorName.charAt(0) || 'V'}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-0.5">
                            <h4
                              className={`text-xs truncate ${
                                hasUnread
                                  ? 'font-extrabold text-[var(--text-main)]'
                                  : 'font-bold text-[var(--text-main)]'
                              }`}
                            >
                              {vendorName}
                            </h4>
                            <span className="text-[10px] text-[var(--text-muted)]">Recent</span>
                          </div>
                          <p
                            className={`text-[11px] truncate ${
                              hasUnread
                                ? 'font-semibold text-[var(--text-main)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {c.lastMessage?.content ||
                              c.lastMessage?.messageText ||
                              c.subject ||
                              'Click to view conversation'}
                          </p>
                        </div>
                        {hasUnread && (
                          <div className="w-2 h-2 rounded-full bg-[var(--brand-primary)] shrink-0 self-center" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* ========================================================================= */}
            {/* 2. Conversation Active Thread (Right Rail / Mobile Thread)                */}
            {/* ========================================================================= */}
            <div
              className={`md:col-span-7 lg:col-span-8 flex flex-col h-full bg-[var(--bg-card)] ${
                !conversationId ? 'hidden md:flex' : 'flex'
              }`}
            >
              {conversationId && activeConversation ? (
                <>
                  {/* Thread Header */}
                  <div className="p-3.5 sm:p-4 border-b border-[var(--border-line)] flex items-center justify-between bg-[var(--bg-card)]/90 backdrop-blur">
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Mobile Back to Inbox button */}
                      <button
                        onClick={() => navigate('/messages')}
                        className="md:hidden p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] shrink-0"
                        aria-label="Back to conversations list"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>

                      <div
                        className="flex items-center gap-3 cursor-pointer min-w-0"
                        onClick={() =>
                          openProfile(
                            activeConversation.vendorId ||
                              activeConversation.vendor?.id ||
                              activeConversation.vendor?.tradeName ||
                              'theobroma',
                            'VENDOR'
                          )
                        }
                      >
                        <div className="w-9 h-9 rounded-2xl bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/20 flex items-center justify-center font-bold text-xs shrink-0">
                          {activeConversation.vendor?.tradeName?.charAt(0) || 'V'}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)] leading-tight flex items-center gap-1.5 hover:text-[var(--brand-primary)] transition-colors truncate">
                            <span>{activeConversation.vendor?.tradeName || 'Vendor Merchant'}</span>
                            <ShieldCheck className="w-3.5 h-3.5 text-[var(--brand-primary)] inline shrink-0" />
                          </h4>
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                            Verified Local Store
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        openProfile(
                          activeConversation.vendorId ||
                            activeConversation.vendor?.id ||
                            activeConversation.vendor?.tradeName ||
                            'theobroma',
                          'VENDOR'
                        )
                      }
                      className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline hidden sm:block shrink-0"
                    >
                      View Shop
                    </button>
                  </div>

                  {/* Message Thread Scroll View */}
                  <div className="flex-1 p-3 sm:p-4 overflow-y-auto space-y-3">
                    {isLoadingMessages ? (
                      <div className="py-12 text-center space-y-2">
                        <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)] mx-auto" />
                        <p className="text-xs text-[var(--text-muted)]">Loading messages...</p>
                      </div>
                    ) : visibleMessages.length === 0 ? (
                      <div className="text-center py-12 text-xs text-[var(--text-muted)] space-y-1">
                        <p className="font-semibold text-[var(--text-main)]">
                          No messages in this chat yet
                        </p>
                        <p>Ask questions about stock, delivery speed, or custom requirements.</p>
                      </div>
                    ) : (
                      visibleMessages.map((m) => {
                        const isMe =
                          m.senderRole === 'CUSTOMER' ||
                          m.senderType === 'CUSTOMER' ||
                          m.senderUserId === userId;

                        const isPending = !m.createdAt || m.id?.startsWith?.('msg_');
                        const isSent = Boolean(m.createdAt) && !m.deliveredAt && !m.isRead;
                        const isDelivered = Boolean(m.deliveredAt) && !m.isRead;
                        const isRead = Boolean(m.isRead || m.readAt);
                        const isUnsent = Boolean(m.isUnsent || m.deletedAt);

                        const isMenuOpen = activeMenuMessageId === m.id;

                        return (
                          <div
                            key={m.id || m.clientMessageId}
                            className={`group relative flex items-end gap-1.5 ${
                              isMe ? 'justify-end' : 'justify-start'
                            }`}
                          >
                            {/* Action Menu Trigger (Outbound left, Inbound right) */}
                            {isMe && !isUnsent && (
                              <div className="relative message-action-menu-container opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveMenuMessageId(isMenuOpen ? null : m.id);
                                  }}
                                  className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                                  title="Message actions"
                                >
                                  <MoreVertical className="w-3.5 h-3.5" />
                                </button>

                                {isMenuOpen && (
                                  <div className="absolute right-0 bottom-full mb-1 z-30 w-36 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl shadow-xl py-1 text-xs">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setReplyingTo(m);
                                        setActiveMenuMessageId(null);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-secondary)] text-[var(--text-main)] text-left"
                                    >
                                      <CornerUpLeft className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                      <span>Reply</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleCopyText(m.content || m.messageText);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-secondary)] text-[var(--text-main)] text-left"
                                    >
                                      <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                      <span>Copy</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setInfoModalMessage(m);
                                        setActiveMenuMessageId(null);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-secondary)] text-[var(--text-main)] text-left"
                                    >
                                      <Info className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                                      <span>Message Info</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteForMe(m.id);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-secondary)] text-[var(--text-main)] text-left"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 text-neutral-400" />
                                      <span>Delete for me</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleUnsendForEveryone(m);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-red-500/10 text-red-500 text-left font-semibold"
                                    >
                                      <Undo2 className="w-3.5 h-3.5" />
                                      <span>Unsend</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Message Bubble */}
                            <div
                              className={`max-w-[80%] sm:max-w-md p-3 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-2xs ${
                                isUnsent
                                  ? 'bg-[var(--bg-secondary)]/60 text-[var(--text-muted)] italic border border-[var(--border-line)]'
                                  : isMe
                                  ? 'bg-[var(--brand-primary)] text-white rounded-br-none'
                                  : 'bg-[var(--bg-secondary)] text-[var(--text-main)] rounded-bl-none border border-[var(--border-line)]'
                              }`}
                            >
                              <p className={isUnsent ? 'italic' : ''}>
                                {m.content || m.messageText}
                              </p>

                              {/* Timestamps & Checkmarks */}
                              <div
                                className={`flex items-center justify-end gap-1 text-[9px] mt-1 ${
                                  isMe ? 'text-white/85' : 'text-[var(--text-muted)]'
                                }`}
                              >
                                <span>
                                  {m.createdAt
                                    ? new Date(m.createdAt).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })
                                    : 'Sending...'}
                                </span>

                                {/* Status indicators for sender */}
                                {isMe && !isUnsent && (
                                  <span className="inline-flex items-center ml-0.5">
                                    {isPending ? (
                                      <Clock className="w-3 h-3 text-white/70 animate-pulse" />
                                    ) : isRead ? (
                                      /* Read / Seen: Double check in WYNKIE Orange */
                                      <CheckCheck className="w-3.5 h-3.5 text-[#FFC83D] drop-shadow-xs font-bold" />
                                    ) : isDelivered ? (
                                      /* Delivered: Double check in light neutral */
                                      <CheckCheck className="w-3.5 h-3.5 text-white/90" />
                                    ) : (
                                      /* Sent: Single check */
                                      <Check className="w-3 h-3 text-white/80" />
                                    )}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Inbound Action Menu Trigger */}
                            {!isMe && !isUnsent && (
                              <div className="relative message-action-menu-container opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveMenuMessageId(isMenuOpen ? null : m.id);
                                  }}
                                  className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                                  title="Message actions"
                                >
                                  <MoreVertical className="w-3.5 h-3.5" />
                                </button>

                                {isMenuOpen && (
                                  <div className="absolute left-0 bottom-full mb-1 z-30 w-36 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl shadow-xl py-1 text-xs">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setReplyingTo(m);
                                        setActiveMenuMessageId(null);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-secondary)] text-[var(--text-main)] text-left"
                                    >
                                      <CornerUpLeft className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                      <span>Reply</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleCopyText(m.content || m.messageText);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-secondary)] text-[var(--text-main)] text-left"
                                    >
                                      <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                      <span>Copy</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteForMe(m.id);
                                      }}
                                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-secondary)] text-[var(--text-main)] text-left"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 text-neutral-400" />
                                      <span>Delete for me</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                    <div ref={messagesEndRef} />
                  </div>

                  {/* Message Composer */}
                  <div className="p-3 border-t border-[var(--border-line)] bg-[var(--bg-card)] space-y-2">
                    {/* Reply Preview Banner */}
                    {replyingTo && (
                      <div className="flex items-center justify-between p-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <CornerUpLeft className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                          <span className="text-[var(--text-muted)] truncate">
                            Replying to: "
                            <span className="text-[var(--text-main)] font-medium">
                              {replyingTo.content || replyingTo.messageText}
                            </span>
                            "
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReplyingTo(null)}
                          className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {/* Image Attachment Preview */}
                    {imagePreviewUrl && (
                      <div className="relative inline-block">
                        <img
                          src={imagePreviewUrl}
                          alt="Attachment preview"
                          className="w-16 h-16 rounded-xl object-cover border border-[var(--border-line)]"
                        />
                        <button
                          type="button"
                          onClick={handleRemoveAttachedImage}
                          className="absolute -top-1.5 -right-1.5 p-1 rounded-full bg-black/75 text-white"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleImageChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                        title="Attach Photo"
                        aria-label="Attach Photo"
                      >
                        <ImageIcon className="w-5 h-5" />
                      </button>

                      <input
                        type="text"
                        value={newMessageText}
                        onChange={(e) => setNewMessageText(e.target.value)}
                        placeholder="Message store..."
                        className="flex-1 bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs sm:text-sm text-[var(--text-main)] rounded-full px-4 py-2.5 focus:outline-none focus:border-[var(--brand-primary)]"
                      />
                      <button
                        type="submit"
                        disabled={isSending || (!newMessageText.trim() && !attachedImage)}
                        className="p-2.5 rounded-full bg-[var(--brand-primary)] text-white hover:opacity-90 shadow-sm disabled:opacity-40 transition-opacity"
                        aria-label="Send message"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                </>
              ) : (
                /* Intentional Empty State when no conversation is selected (Desktop right panel) */
                <div className="m-auto text-center max-w-sm p-8 space-y-4">
                  <div className="w-20 h-20 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center mx-auto border border-[var(--brand-primary)]/20 shadow-inner">
                    <MessageSquare className="w-9 h-9" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="font-display font-extrabold text-lg text-[var(--text-main)]">
                      Your Messages
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                      Send private inquiries, ask about real-time shelf stock, or track delivery details with verified neighborhood stores.
                    </p>
                  </div>
                  <div className="pt-2">
                    <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-muted)] font-medium">
                      Select a conversation from the left to start chatting
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MessagesPage;
