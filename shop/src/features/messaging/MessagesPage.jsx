import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquare,
  Send,
  Store,
  Clock,
  Loader2,
  ChevronLeft,
  CheckCheck,
  Radio,
} from 'lucide-react';
import { messagingService } from '../../services/api/messagingService';
import { useAuth } from '../../context/AuthContext';

export const MessagesPage = () => {
  const { isAuthenticated, user, openAuthModal } = useAuth();

  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessageText, setNewMessageText] = useState('');
  const [isLoadingConversations, setIsLoadingConversations] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState(null);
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
        setConversations(data);
        if (data.length > 0 && !activeConversationId) {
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
        setMessages(res.messages);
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

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!newMessageText.trim() || !activeConversationId || isSending) return;

    const content = newMessageText.trim();
    setNewMessageText('');
    setIsSending(true);

    const clientMessageId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    // Optimistic message
    const optimisticMessage = {
      id: clientMessageId,
      conversationId: activeConversationId,
      senderId: user?.id || 'me',
      senderRole: 'CUSTOMER',
      content,
      clientMessageId,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticMessage]);

    try {
      const delivered = await messagingService.sendMessage(activeConversationId, content, clientMessageId);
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

  const activeConversation = conversations.find((c) => c.id === activeConversationId);

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] transition-colors py-6 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto h-[calc(100vh-140px)] min-h-[500px] flex flex-col bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-xl">
        {!isAuthenticated ? (
          <div className="m-auto p-8 text-center space-y-4 max-w-sm">
            <MessageSquare className="w-12 h-12 text-[var(--brand-primary)] mx-auto opacity-80" />
            <h3 className="font-display font-bold text-xl text-[var(--text-main)]">
              Sign in to chat with merchants
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Directly coordinate customized orders, item substitutions, and delivery notes with local shops.
            </p>
            <button
              onClick={openAuthModal}
              className="px-6 py-2.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-semibold hover:opacity-95 shadow-sm"
            >
              Sign In Now
            </button>
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 md:grid-cols-12 h-full overflow-hidden">
            {/* Conversations List (Left Rail) */}
            <div
              className={`md:col-span-4 border-r border-[var(--border-line)] flex flex-col h-full bg-[var(--bg-secondary)]/30 ${
                activeConversationId ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="p-4 border-b border-[var(--border-line)] flex items-center justify-between">
                <h3 className="font-display font-bold text-base text-[var(--text-main)] flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Conversations</span>
                </h3>
                <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                  <Radio className="w-2.5 h-2.5 animate-pulse" />
                  <span>SSE Live</span>
                </span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-line)]/50">
                {isLoadingConversations ? (
                  <div className="py-12 text-center space-y-2">
                    <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)] mx-auto" />
                    <p className="text-xs text-[var(--text-muted)]">Loading conversations...</p>
                  </div>
                ) : conversations.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--text-muted)] space-y-2">
                    <Store className="w-8 h-8 mx-auto opacity-40" />
                    <p>No active conversations yet.</p>
                    <p className="text-[11px]">Chat with any vendor from their listing page!</p>
                  </div>
                ) : (
                  conversations.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setActiveConversationId(c.id)}
                      className={`w-full p-4 flex items-start gap-3 text-left transition-colors ${
                        activeConversationId === c.id
                          ? 'bg-[var(--bg-card)] border-l-4 border-l-[var(--brand-primary)]'
                          : 'hover:bg-[var(--bg-secondary)]'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center font-bold text-sm shrink-0">
                        {c.vendor?.tradeName?.charAt(0) || 'V'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-0.5">
                          <h4 className="font-semibold text-xs text-[var(--text-main)] truncate">
                            {c.vendor?.tradeName || 'Vendor Merchant'}
                          </h4>
                          <span className="text-[10px] text-[var(--text-muted)]">Recent</span>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {c.lastMessage?.content || c.subject || 'Click to view messages'}
                        </p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Conversation Active Window (Right Rail) */}
            <div
              className={`md:col-span-8 flex flex-col h-full bg-[var(--bg-card)] ${
                !activeConversationId ? 'hidden md:flex' : 'flex'
              }`}
            >
              {activeConversation ? (
                <>
                  {/* Active Chat Header */}
                  <div className="p-3.5 border-b border-[var(--border-line)] flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setActiveConversationId(null)}
                        className="md:hidden p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <div className="w-9 h-9 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center font-bold text-sm">
                        {activeConversation.vendor?.tradeName?.charAt(0) || 'V'}
                      </div>
                      <div>
                        <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] leading-tight">
                          {activeConversation.vendor?.tradeName || 'Vendor Merchant'}
                        </h4>
                        <span className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" />
                          Direct Verified Channel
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
                      <div className="text-center py-12 text-xs text-[var(--text-muted)]">
                        No messages yet. Send a greeting to begin!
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
                              className={`max-w-[78%] sm:max-w-md p-3 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-sm ${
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
                  <form
                    onSubmit={handleSendMessage}
                    className="p-3 border-t border-[var(--border-line)] bg-[var(--bg-card)] flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={newMessageText}
                      onChange={(e) => setNewMessageText(e.target.value)}
                      placeholder="Type a message to the store..."
                      className="flex-1 bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs sm:text-sm text-[var(--text-main)] rounded-full px-4 py-2.5 focus:outline-none focus:border-[var(--brand-primary)]"
                    />
                    <button
                      type="submit"
                      disabled={isSending || !newMessageText.trim()}
                      className="p-2.5 rounded-full bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-sm disabled:opacity-40"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </>
              ) : (
                <div className="m-auto text-center text-xs text-[var(--text-muted)] p-6">
                  Select a conversation from the left to start chatting.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

