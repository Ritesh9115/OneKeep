// =========================================================================
// WYNKIE — Direct Messages (DMs) Page
// Instagram Direct-inspired messaging between shoppers and local merchants
// =========================================================================

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  MessageSquare,
  Send,
  Store,
  Clock,
  Loader2,
  ChevronLeft,
  CheckCheck,
  Radio,
  Search,
  Image as ImageIcon,
  Compass,
  ArrowRight,
  X,
} from 'lucide-react';
import { messagingService } from '../../services/api/messagingService';
import { useAuth } from '../../context/AuthContext';

export const MessagesPage = () => {
  const { isAuthenticated, user, openAuthModal } = useAuth();

  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessageText, setNewMessageText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingConversations, setIsLoadingConversations] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState(null);

  // Image attachment state
  const [attachedImage, setAttachedImage] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);
  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);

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
        if (data && data.length > 0 && !activeConversationId) {
          setActiveConversationId(data[0].id);
        }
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

  // Load messages & subscribe to real-time SSE when active conversation changes
  useEffect(() => {
    if (!activeConversationId) return;

    const abortController = new AbortController();
    setIsLoadingMessages(true);

    messagingService
      .getMessages(activeConversationId, undefined, 40, abortController.signal)
      .then((res) => {
        setMessages(res?.messages || []);
        setIsLoadingMessages(false);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message);
          setIsLoadingMessages(false);
        }
      });

    // Real-time SSE / polling fallback subscription
    const unsubscribe = messagingService.subscribeToConversation(
      activeConversationId,
      (incomingMsg) => {
        setMessages((prev) => {
          if (prev.some((m) => m.id === incomingMsg.id || m.clientMessageId === incomingMsg.clientMessageId)) {
            return prev;
          }
          return [...prev, incomingMsg];
        });
      }
    );

    return () => {
      abortController.abort();
      unsubscribe();
    };
  }, [activeConversationId]);

  // Scroll to bottom on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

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
    if ((!newMessageText.trim() && !attachedImage) || !activeConversationId || isSending) return;

    const content = newMessageText.trim();
    setNewMessageText('');
    handleRemoveAttachedImage();
    setIsSending(true);

    const clientMessageId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    // Optimistic message
    const optimisticMessage = {
      id: clientMessageId,
      conversationId: activeConversationId,
      senderId: user?.id || 'me',
      senderRole: 'CUSTOMER',
      content: content || '📷 Photo message',
      clientMessageId,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMessage]);

    try {
      const delivered = await messagingService.sendMessage(activeConversationId, content || 'Photo message', clientMessageId);
      // Replace optimistic
      setMessages((prev) =>
        prev.map((m) => (m.clientMessageId === clientMessageId ? delivered : m))
      );
    } catch {
      // Revert or mark error
    } finally {
      setIsSending(false);
    }
  };

  // Filter conversations by search query
  const filteredConversations = useMemo(() => {
    if (!searchQuery.trim()) return conversations;
    const q = searchQuery.toLowerCase();
    return conversations.filter((c) => {
      const name = c.vendor?.tradeName || c.vendor?.name || '';
      const last = c.lastMessage?.content || c.subject || '';
      return name.toLowerCase().includes(q) || last.toLowerCase().includes(q);
    });
  }, [conversations, searchQuery]);

  const activeConversation = conversations.find((c) => c.id === activeConversationId);

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] transition-colors py-4 sm:py-6 px-3 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto h-[calc(100vh-140px)] min-h-[500px] flex flex-col bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-sm">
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
            {/* 1. Conversations List (Left Rail) */}
            <div
              className={`md:col-span-5 lg:col-span-4 border-r border-[var(--border-line)] flex flex-col h-full bg-[var(--bg-secondary)]/30 ${
                activeConversationId ? 'hidden md:flex' : 'flex'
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
                    const isSelected = activeConversationId === c.id;
                    const vendorName = c.vendor?.tradeName || c.vendor?.name || 'Local Store';

                    return (
                      <button
                        key={c.id}
                        onClick={() => setActiveConversationId(c.id)}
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
                            <h4 className="font-bold text-xs text-[var(--text-main)] truncate">
                              {vendorName}
                            </h4>
                            <span className="text-[10px] text-[var(--text-muted)]">Recent</span>
                          </div>
                          <p className="text-[11px] text-[var(--text-muted)] truncate">
                            {c.lastMessage?.content || c.subject || 'Click to view conversation'}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* 2. Conversation Active Thread (Right Rail) */}
            <div
              className={`md:col-span-7 lg:col-span-8 flex flex-col h-full bg-[var(--bg-card)] ${
                !activeConversationId ? 'hidden md:flex' : 'flex'
              }`}
            >
              {activeConversation ? (
                <>
                  {/* Thread Header */}
                  <div className="p-3.5 sm:p-4 border-b border-[var(--border-line)] flex items-center justify-between bg-[var(--bg-card)]/90 backdrop-blur">
                    <div className="flex items-center gap-3">
                      {/* Mobile Back to List button */}
                      <button
                        onClick={() => setActiveConversationId(null)}
                        className="md:hidden p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                        aria-label="Back to conversations list"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>

                      <div className="w-9 h-9 rounded-2xl bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/20 flex items-center justify-center font-bold text-xs">
                        {activeConversation.vendor?.tradeName?.charAt(0) || 'V'}
                      </div>
                      <div>
                        <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)] leading-tight">
                          {activeConversation.vendor?.tradeName || 'Vendor Merchant'}
                        </h4>
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                          Verified Local Store
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Message Thread Scroll View */}
                  <div className="flex-1 p-4 overflow-y-auto space-y-3">
                    {isLoadingMessages ? (
                      <div className="py-12 text-center space-y-2">
                        <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)] mx-auto" />
                        <p className="text-xs text-[var(--text-muted)]">Loading messages...</p>
                      </div>
                    ) : messages.length === 0 ? (
                      <div className="text-center py-12 text-xs text-[var(--text-muted)] space-y-1">
                        <p className="font-semibold text-[var(--text-main)]">No messages in this chat yet</p>
                        <p>Ask questions about stock, delivery speed, or custom requirements.</p>
                      </div>
                    ) : (
                      messages.map((m) => {
                        const isMe = m.senderRole === 'CUSTOMER' || m.senderId === user?.id;
                        return (
                          <div
                            key={m.id || m.clientMessageId}
                            className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-[78%] sm:max-w-md p-3 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-2xs ${
                                isMe
                                  ? 'bg-[var(--brand-primary)] text-white rounded-br-none'
                                  : 'bg-[var(--bg-secondary)] text-[var(--text-main)] rounded-bl-none border border-[var(--border-line)]'
                              }`}
                            >
                              <p>{m.content}</p>
                              <div
                                className={`flex items-center justify-end gap-1 text-[9px] mt-1 opacity-75 ${
                                  isMe ? 'text-white/90' : 'text-[var(--text-muted)]'
                                }`}
                              >
                                <span>
                                  {new Date(m.createdAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                                {isMe && <CheckCheck className="w-3 h-3" />}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                    <div ref={messagesEndRef} />
                  </div>

                  {/* Message Composer Input */}
                  <div className="p-3 border-t border-[var(--border-line)] bg-[var(--bg-card)] space-y-2">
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
                <div className="m-auto text-center text-xs text-[var(--text-muted)] p-6 space-y-2">
                  <MessageSquare className="w-10 h-10 mx-auto text-[var(--text-muted)] opacity-40" />
                  <p className="font-semibold text-sm text-[var(--text-main)]">Your Messages</p>
                  <p>Select a merchant from the left to start chatting.</p>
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
