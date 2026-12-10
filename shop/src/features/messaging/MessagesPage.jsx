// =========================================================================
// WYNKIE — Direct Messages (DMs) Page
// Instagram Direct-inspired customer-vendor messaging with Store-to-DM
// deep linking (?vendorId=...), real image uploads, SSE + polling fallback.
// =========================================================================

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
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
  AlertCircle,
  RotateCcw,
  Maximize2,
} from 'lucide-react';
import { messagingService } from '../../services/api/messagingService';
import { userService } from '../../services/api/userService';
import { mediaService } from '../../services/api/mediaService';
import { useAuth } from '../../context/AuthContext';
import { useProfileModal } from '../../context/ProfileModalContext';
import { SafeImage, OverlayPortal } from '../../components/ui';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

function formatInboxTime(dateInput) {
  if (!dateInput) return '';
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 60 * 1000) return 'Now';
  if (diffMs < 24 * 60 * 60 * 1000 && date.getDate() === now.getDate()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function resolveCounterparty(conv) {
  if (!conv) {
    return {
      name: 'Local Store',
      subtitle: 'Neighborhood Store',
      avatarUrl: null,
      placeholderType: 'store',
      isVerified: false,
      profileId: null,
      profileType: 'VENDOR',
    };
  }
  if (conv.viewerRole === 'VENDOR_STAFF') {
    const customerName =
      conv.customer?.displayName ||
      conv.customer?.fullName ||
      'Customer';
    return {
      name: customerName,
      subtitle: 'Customer Inquiry',
      avatarUrl: conv.customer?.avatarUrl || null,
      placeholderType: 'avatar',
      isVerified: false,
      profileId: conv.customerUserId || conv.customer?.id || null,
      profileType: 'USER',
    };
  }
  const vendorName =
    conv.vendor?.tradeName ||
    conv.vendor?.name ||
    'Neighborhood Store';
  return {
    name: vendorName,
    subtitle: conv.vendor?.isVerified ? 'Verified Local Store' : 'Local Store',
    avatarUrl: conv.vendor?.logoUrl || conv.vendor?.avatarUrl || null,
    placeholderType: 'store',
    isVerified: Boolean(conv.vendor?.isVerified),
    profileId: conv.vendorId || conv.vendor?.id || conv.vendor?.slug || null,
    profileType: 'VENDOR',
  };
}

export const MessagesPage = () => {
  const { conversationId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isAuthenticated, user, openAuthModal, isLoading } = useAuth();
  const { openProfile } = useProfileModal();
  const userId = user?.id || null;

  const targetVendorId = searchParams.get('vendorId');
  const targetBranchId = searchParams.get('branchId');
  const targetSubject = searchParams.get('subject');
  const targetListingId = searchParams.get('listingId');
  const targetOrderId = searchParams.get('orderId');
  const targetUserId = searchParams.get('userId');

  const [conversations, setConversations] = useState([]);
  const [activeConversationDetail, setActiveConversationDetail] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessageText, setNewMessageText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingConversations, setIsLoadingConversations] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isResolvingTarget, setIsResolvingTarget] = useState(false);
  const [resolutionError, setResolutionError] = useState(null);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState(null);
  const [threadError, setThreadError] = useState(null);
  const [streamMode, setStreamMode] = useState('LIVE');
  const [toastMessage, setToastMessage] = useState('');

  const [replyingTo, setReplyingTo] = useState(null);
  const [activeMenuMessageId, setActiveMenuMessageId] = useState(null);
  const [infoModalMessage, setInfoModalMessage] = useState(null);
  const [previewLightboxUrl, setPreviewLightboxUrl] = useState(null);

  const { zIndex: lightboxZIndex } = useBodyScrollLock(
    Boolean(previewLightboxUrl),
    () => setPreviewLightboxUrl(null)
  );
  const { zIndex: infoModalZIndex } = useBodyScrollLock(
    Boolean(infoModalMessage),
    () => setInfoModalMessage(null)
  );

  const [deletedMessageIds, setDeletedMessageIds] = useState([]);
  const [attachedImage, setAttachedImage] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);

  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const resolvingKeyRef = useRef(null);
  const objectUrlsRef = useRef(new Set());

  // Prompt unauthenticated users to log in if navigating directly to a store chat deep-link
  useEffect(() => {
    if (!isLoading && !isAuthenticated && (targetVendorId || targetUserId)) {
      openAuthModal();
    }
  }, [isLoading, isAuthenticated, targetVendorId, targetUserId, openAuthModal]);

  // Sync user-scoped locally hidden messages ("Delete for me")
  useEffect(() => {
    try {
      const key = `wynkie_deleted_msgs_${userId || 'anon'}`;
      const stored = localStorage.getItem(key);
      setDeletedMessageIds(stored ? JSON.parse(stored) : []);
    } catch {
      setDeletedMessageIds([]);
    }
  }, [userId]);

  // Revoke any created object URLs on unmount
  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      urls.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {}
      });
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const timer = setTimeout(() => setToastMessage(''), 2800);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const upsertConversation = useCallback((conv) => {
    if (!conv?.id) return;
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === conv.id);
      if (exists) {
        return prev.map((c) => (c.id === conv.id ? { ...c, ...conv } : c));
      }
      return [conv, ...prev];
    });
  }, []);

  // Load conversations list
  const fetchConversations = useCallback(
    async (signal) => {
      if (!isAuthenticated) return;
      try {
        const data = await messagingService.listConversations(signal);
        setConversations(data || []);
        setError(null);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError(err.message || 'Failed to load conversations');
        }
      } finally {
        setIsLoadingConversations(false);
      }
    },
    [isAuthenticated]
  );

  useEffect(() => {
    if (!isAuthenticated) {
      setIsLoadingConversations(false);
      return undefined;
    }

    const abortController = new AbortController();
    setIsLoadingConversations(true);
    fetchConversations(abortController.signal);
    return () => abortController.abort();
  }, [isAuthenticated, fetchConversations]);

  // Subscribe to user-level SSE inbox updates
  useEffect(() => {
    if (!isAuthenticated || typeof messagingService.subscribeToUserStream !== 'function') {
      return undefined;
    }
    return messagingService.subscribeToUserStream({
      onInboxUpdated: (evt) => {
        if (evt?.conversationId && evt?.lastMessage) {
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== evt.conversationId) return c;
              const isOpen = conversationId === evt.conversationId;
              return {
                ...c,
                lastMessage: evt.lastMessage,
                lastMessageAt: evt.lastMessage.createdAt || new Date().toISOString(),
                unreadCount: isOpen ? 0 : (Number(c.unreadCount || 0) + 1),
              };
            })
          );
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('wynkie:messages-updated'));
          }
        } else {
          fetchConversations();
        }
      },
    });
  }, [isAuthenticated, conversationId, fetchConversations]);

  // Handle Store-to-DM / Deep Link Query Parameters (?vendorId=... or ?userId=...)
  useEffect(() => {
    if (!isAuthenticated || conversationId) return;
    if (!targetVendorId && !targetUserId) {
      resolvingKeyRef.current = null;
      setResolutionError(null);
      return;
    }

    const requestKey = `${targetVendorId || ''}|${targetBranchId || ''}|${targetOrderId || ''}|${targetListingId || ''}|${targetUserId || ''}`;
    if (resolvingKeyRef.current === requestKey) return;
    resolvingKeyRef.current = requestKey;

    let cancelled = false;
    setIsResolvingTarget(true);
    setResolutionError(null);

    const resolveTarget = async () => {
      try {
        let vendorIdToOpen = targetVendorId;

        if (!vendorIdToOpen && targetUserId) {
          const publicUser = await userService.getUserPublicProfile(targetUserId);
          if (publicUser?.managedVendorId) {
            vendorIdToOpen = publicUser.managedVendorId;
          } else {
            throw new Error(
              'Direct messaging connects you with verified WYNKIE merchant stores. This user profile does not currently manage a storefront.'
            );
          }
        } else if (
          vendorIdToOpen &&
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(vendorIdToOpen)
        ) {
          try {
            const publicVendor = await userService.getPublicVendor(vendorIdToOpen);
            if (publicVendor?.id) {
              vendorIdToOpen = publicVendor.id;
            }
          } catch {
            // Backend MessagingService also authoritatively resolves slug if client lookup misses
          }
        }

        const conv = await messagingService.createConversation(
          vendorIdToOpen,
          targetBranchId || undefined,
          {
            subject: targetSubject || undefined,
            contextOrderId: targetOrderId || undefined,
            contextListingId: targetListingId || undefined,
          }
        );

        if (cancelled) return;
        if (!conv?.id) {
          throw new Error('Could not initialize store conversation.');
        }

        upsertConversation(conv);
        setActiveConversationDetail(conv);
        navigate(`/messages/${conv.id}`, { replace: true });
      } catch (err) {
        if (!cancelled) {
          setResolutionError(err?.message || 'Unable to start conversation with this store.');
        }
      } finally {
        if (!cancelled) {
          setIsResolvingTarget(false);
        }
      }
    };

    resolveTarget();

    return () => {
      cancelled = true;
      if (resolvingKeyRef.current === requestKey) {
        resolvingKeyRef.current = null;
      }
    };
  }, [
    isAuthenticated,
    conversationId,
    targetVendorId,
    targetBranchId,
    targetSubject,
    targetListingId,
    targetOrderId,
    targetUserId,
    navigate,
    upsertConversation,
  ]);

  const activeConversation = useMemo(() => {
    const fromList = conversations.find((c) => c.id === conversationId);
    if (fromList) return fromList;
    if (activeConversationDetail?.id === conversationId) return activeConversationDetail;
    return null;
  }, [conversations, conversationId, activeConversationDetail]);

  const activeViewerRoleRef = useRef('CUSTOMER');
  activeViewerRoleRef.current = activeConversation?.viewerRole || 'CUSTOMER';

  const isMessageFromMe = useCallback(
    (msg, convOverride = null) => {
      if (!msg) return false;
      if (msg.senderUserId && userId) {
        return msg.senderUserId === userId;
      }
      const viewerRole = convOverride?.viewerRole || activeViewerRoleRef.current || 'CUSTOMER';
      const sender = msg.senderType || msg.senderRole;
      if (!sender) return false;
      if (viewerRole === 'VENDOR_STAFF') {
        return sender === 'VENDOR_STAFF' || sender === 'VENDOR';
      }
      return sender === 'CUSTOMER';
    },
    [userId]
  );

  // Load messages & subscribe to SSE stream when active conversationId changes
  useEffect(() => {
    if (!conversationId || !isAuthenticated) {
      setMessages([]);
      setThreadError(null);
      return undefined;
    }

    const abortController = new AbortController();
    setIsLoadingMessages(true);
    setThreadError(null);

    messagingService
      .getMessages(conversationId, undefined, 50, abortController.signal)
      .then((res) => {
        const loadedMessages = res?.messages || [];
        const convMeta = res?.conversation || null;
        if (convMeta) {
          setActiveConversationDetail(convMeta);
          upsertConversation({ ...convMeta, unreadCount: 0 });
        } else {
          setConversations((prev) =>
            prev.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c))
          );
        }

        setMessages(loadedMessages);
        setIsLoadingMessages(false);

        const unreadIncoming = loadedMessages.filter(
          (m) => !isMessageFromMe(m, convMeta) && (!m.isRead || !m.deliveredAt)
        );
        if (unreadIncoming.length > 0) {
          const ids = unreadIncoming.map((m) => m.id).filter(Boolean);
          if (ids.length > 0) {
            messagingService.markDelivered(conversationId, ids);
            messagingService.markRead(conversationId, ids);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('wynkie:messages-updated'));
            }
          }
        }
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setThreadError(err.message || 'Unable to load conversation messages.');
          setIsLoadingMessages(false);
        }
      });

    const unsubscribe = messagingService.subscribeToStream(
      conversationId,
      {
        onConnectionChange: (mode) => setStreamMode(mode),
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
                  ? { ...m, ...incomingMsg, isSending: false, sendFailed: false, sendError: null }
                  : m
              );
            }
            return [...prev, incomingMsg];
          });

          setConversations((prev) =>
            prev.map((c) =>
              c.id === conversationId
                ? {
                    ...c,
                    lastMessage: incomingMsg,
                    lastMessageAt: incomingMsg.createdAt || c.lastMessageAt,
                    unreadCount: 0,
                  }
                : c
            )
          );

          if (!isMessageFromMe(incomingMsg) && incomingMsg.id) {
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
      () => {}
    );

    return () => {
      abortController.abort();
      unsubscribe();
    };
  }, [conversationId, isAuthenticated, userId, upsertConversation, isMessageFromMe]);

  useEffect(() => {
    if (typeof messagesEndRef.current?.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (!e.target.closest('.message-action-menu-container')) {
        setActiveMenuMessageId(null);
      }
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (imagePreviewUrl && !messages.some((m) => m.localPreviewUrl === imagePreviewUrl)) {
      URL.revokeObjectURL(imagePreviewUrl);
      objectUrlsRef.current.delete(imagePreviewUrl);
    }
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.add(url);
    setAttachedImage(file);
    setImagePreviewUrl(url);
  };

  const handleRemoveAttachedImage = ({ revoke = true } = {}) => {
    if (revoke && imagePreviewUrl) {
      try {
        URL.revokeObjectURL(imagePreviewUrl);
      } catch {}
      objectUrlsRef.current.delete(imagePreviewUrl);
    }
    setAttachedImage(null);
    setImagePreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const transmitMessage = async ({ content, file, existingClientId, existingMediaAssetId, previewUrl }) => {
    const clientMessageId =
      existingClientId || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    let mediaAssetId = existingMediaAssetId || null;
    try {
      if (file && !mediaAssetId) {
        const uploaded = await mediaService.uploadFile(file);
        mediaAssetId = uploaded?.id || null;
      }

      const isVideo = file?.type?.startsWith('video/');
      const defaultMediaPlaceholder = isVideo ? 'Video message' : 'Photo message';
      const textToSend = content || (mediaAssetId ? defaultMediaPlaceholder : '');
      const delivered = await messagingService.sendMessage(
        conversationId,
        textToSend,
        clientMessageId,
        { mediaAssetId }
      );

      if (delivered) {
        setMessages((prev) =>
          prev.map((m) =>
            m.clientMessageId === clientMessageId
              ? {
                  ...m,
                  ...delivered,
                  isSending: false,
                  sendFailed: false,
                  sendError: null,
                  retryPayload: null,
                }
              : m
          )
        );
        setConversations((prev) => {
          const updated = prev.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  lastMessage: delivered,
                  lastMessageAt: delivered.createdAt || new Date().toISOString(),
                }
              : c
          );
          return updated.sort(
            (a, b) =>
              new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime()
          );
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('wynkie:messages-updated'));
        }
      }
      if (previewUrl) {
        try {
          URL.revokeObjectURL(previewUrl);
        } catch {}
        objectUrlsRef.current.delete(previewUrl);
      }
    } catch (err) {
      const errorMsg = err?.message || 'Message failed to send. Tap retry.';
      setToastMessage(errorMsg);
      setMessages((prev) =>
        prev.map((m) =>
          m.clientMessageId === clientMessageId
            ? {
                ...m,
                isSending: false,
                sendFailed: true,
                sendError: errorMsg,
                retryPayload: {
                  content,
                  file,
                  existingMediaAssetId: mediaAssetId,
                  previewUrl,
                },
              }
            : m
        )
      );
    }
  };

  const handleSendMessage = async (e) => {
    e?.preventDefault();
    if ((!newMessageText.trim() && !attachedImage) || !conversationId || isSending || isLoadingMessages) return;

    const content = newMessageText.trim();
    const fileToSend = attachedImage;
    const previewToKeep = imagePreviewUrl;
    const replyMeta = replyingTo ? { replyToMessageId: replyingTo.id } : {};

    setNewMessageText('');
    setReplyingTo(null);
    // Do not revoke preview URL while optimistic bubble may show it
    handleRemoveAttachedImage({ revoke: false });
    setIsSending(true);

    const clientMessageId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const myRole = activeConversation?.viewerRole || 'CUSTOMER';
    const isVideo = fileToSend?.type?.startsWith('video/');
    const defaultPlaceholder = isVideo ? 'Video message' : 'Photo message';
    const optimisticMessage = {
      id: clientMessageId,
      conversationId,
      senderUserId: userId,
      senderRole: myRole,
      senderType: myRole,
      content: content || defaultPlaceholder,
      messageText: content || defaultPlaceholder,
      localPreviewUrl: previewToKeep || null,
      clientMessageId,
      createdAt: null,
      deliveredAt: null,
      readAt: null,
      isRead: false,
      isSending: true,
      sendFailed: false,
      replyToMessageId: replyMeta.replyToMessageId || null,
    };

    setMessages((prev) => [...prev, optimisticMessage]);

    try {
      await transmitMessage({
        content,
        file: fileToSend,
        existingClientId: clientMessageId,
        previewUrl: previewToKeep,
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleRetryMessage = async (failedMessage) => {
    if (!failedMessage?.retryPayload || isSending) return;
    const { clientMessageId, retryPayload } = failedMessage;
    setMessages((prev) =>
      prev.map((m) =>
        m.clientMessageId === clientMessageId
          ? { ...m, isSending: true, sendFailed: false, sendError: null }
          : m
      )
    );
    setIsSending(true);
    try {
      await transmitMessage({
        ...retryPayload,
        existingClientId: clientMessageId,
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleDiscardFailedMessage = (clientMessageId) => {
    setMessages((prev) => prev.filter((m) => m.clientMessageId !== clientMessageId));
  };

  const handleCopyText = (text) => {
    if (navigator?.clipboard?.writeText && text) {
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
    if (!message.id || message.sendFailed || message.isSending) return;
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

  const filteredConversations = useMemo(() => {
    if (!searchQuery.trim()) return conversations;
    const q = searchQuery.toLowerCase();
    return conversations.filter((c) => {
      const party = resolveCounterparty(c);
      const last = c.lastMessage?.content || c.lastMessage?.messageText || c.subject || '';
      return party.name.toLowerCase().includes(q) || last.toLowerCase().includes(q);
    });
  }, [conversations, searchQuery]);

  const activeCounterparty = useMemo(
    () => resolveCounterparty(activeConversation),
    [activeConversation]
  );

  const visibleMessages = useMemo(() => {
    return messages.filter((m) => !deletedMessageIds.includes(m.id));
  }, [messages, deletedMessageIds]);

  const isLightboxVideo = useMemo(() => {
    if (!previewLightboxUrl || typeof previewLightboxUrl !== 'string') return false;
    return (
      /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(previewLightboxUrl) ||
      previewLightboxUrl.includes('/video/upload/') ||
      previewLightboxUrl.startsWith('data:video/')
    );
  }, [previewLightboxUrl]);

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] transition-colors py-3 sm:py-6 px-2 sm:px-6 lg:px-8">
      {/* Toast Notice */}
      {toastMessage && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-full bg-neutral-900/95 text-white text-xs font-semibold backdrop-blur shadow-2xl animate-in fade-in slide-in-from-top-2 border border-white/10">
          {toastMessage}
        </div>
      )}

      {/* Attachment Lightbox */}
      {previewLightboxUrl && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-center justify-center p-4 bg-black/85 backdrop-blur-xs overflow-hidden"
            style={{ zIndex: lightboxZIndex }}
            onClick={() => setPreviewLightboxUrl(null)}
            role="dialog"
            aria-modal="true"
            aria-label={isLightboxVideo ? 'Video attachment preview' : 'Image attachment preview'}
            data-lenis-prevent
          >
            <button
              type="button"
              onClick={() => setPreviewLightboxUrl(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
              aria-label="Close media preview"
            >
              <X className="w-5 h-5" />
            </button>
            {isLightboxVideo ? (
              <video
                src={previewLightboxUrl}
                controls
                autoPlay
                playsInline
                className="max-w-full max-h-[85dvh] rounded-2xl object-contain shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <img
                src={previewLightboxUrl}
                alt="Shared attachment"
                className="max-w-full max-h-[85dvh] rounded-2xl object-contain shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              />
            )}
          </div>
        </OverlayPortal>
      )}

      {/* Message Info Modal */}
      {infoModalMessage && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in overflow-hidden"
            style={{ zIndex: infoModalZIndex }}
            onClick={() => setInfoModalMessage(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Message details"
            data-lenis-prevent
          >
            <div
              className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-2xl space-y-4 max-h-[85dvh] overflow-y-auto overscroll-contain"
              onClick={(e) => e.stopPropagation()}
            >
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
                aria-label="Close details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-main)] italic">
              "{infoModalMessage.content || infoModalMessage.messageText}"
            </div>

            <div className="space-y-3 pt-1">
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
                      ? new Date(infoModalMessage.deliveredAt || infoModalMessage.readAt).toLocaleString(
                          'en-IN',
                          {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          }
                        )
                      : 'Waiting for recipient'}
                  </div>
                </div>
              </div>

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
                      : 'Pending'}
                  </div>
                </div>
              </div>
            </div>

            {activeConversation && (
              <div className="pt-2 border-t border-[var(--border-line)] flex items-center gap-2.5 text-xs">
                <div className="w-7 h-7 rounded-xl overflow-hidden bg-[var(--brand-glow)] border border-[var(--brand-primary)]/20 shrink-0">
                  <SafeImage
                    src={activeCounterparty.avatarUrl}
                    alt={activeCounterparty.name}
                    placeholderType={activeCounterparty.placeholderType}
                    className="w-full h-full object-cover"
                    iconClassName="w-3.5 h-3.5 text-[var(--brand-primary)]"
                  />
                </div>
                <div className="truncate">
                  <span className="text-[var(--text-muted)]">Recipient: </span>
                  <span className="font-semibold text-[var(--text-main)]">
                    {activeCounterparty.name}
                  </span>
                </div>
              </div>
            )}
          </div>
          </div>
        </OverlayPortal>
      )}

      {/* Main Card Container */}
      <div className="w-full max-w-5xl mx-auto px-2 sm:px-4 pt-2 sm:pt-4">
      <div className="w-full h-[calc(100dvh-168px)] md:h-[calc(100dvh-120px)] min-h-[400px] flex flex-col bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-sm">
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
              <div className="p-3.5 sm:p-4 border-b border-[var(--border-line)] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-bold text-base text-[var(--text-main)] flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[var(--brand-primary)]" />
                    <span>Direct Messages</span>
                  </h3>
                  <span
                    className={`flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      streamMode === 'LIVE'
                        ? 'text-emerald-600 bg-emerald-500/10 border-emerald-500/20'
                        : 'text-amber-600 bg-amber-500/10 border-amber-500/20'
                    }`}
                  >
                    <Radio className="w-2.5 h-2.5 animate-pulse" />
                    <span>{streamMode === 'LIVE' ? 'Live' : 'Sync'}</span>
                  </span>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search chats or merchants..."
                    className="w-full bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl pl-9 pr-8 py-1.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                      aria-label="Clear search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-[var(--border-line)]/50" data-lenis-prevent>
                {error && !isLoadingConversations ? (
                  <div className="p-6 text-center space-y-3">
                    <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
                    <p className="text-xs text-[var(--text-muted)]">{error}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setIsLoadingConversations(true);
                        fetchConversations();
                      }}
                      className="px-4 py-1.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-semibold hover:border-[var(--brand-primary)]"
                    >
                      Retry
                    </button>
                  </div>
                ) : isLoadingConversations ? (
                  <div className="py-12 text-center space-y-2">
                    <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)] mx-auto" />
                    <p className="text-xs text-[var(--text-muted)]">Loading conversations...</p>
                  </div>
                ) : filteredConversations.length === 0 ? (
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
                    const party = resolveCounterparty(c);
                    const hasUnread = Boolean(c.unreadCount && Number(c.unreadCount) > 0);
                    const lastPreview = c.lastMessage?.isUnsent
                      ? 'Message unsent'
                      : c.lastMessage?.content ||
                        c.lastMessage?.messageText ||
                        (c.lastMessage?.mediaAssetId ? 'Photo attachment' : null) ||
                        c.subject ||
                        'Open conversation';
                    const timeStr = formatInboxTime(c.lastMessage?.createdAt || c.lastMessageAt);

                    return (
                      <button
                        key={c.id}
                        onClick={() => {
                          setActiveConversationDetail(c);
                          navigate(`/messages/${c.id}`);
                        }}
                        className={`w-full p-3.5 sm:p-4 flex items-start gap-3 text-left transition-colors ${
                          isSelected
                            ? 'bg-[var(--bg-card)] border-l-4 border-l-[var(--brand-primary)]'
                            : 'hover:bg-[var(--bg-secondary)]'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-2xl overflow-hidden bg-[var(--brand-glow)] border border-[var(--brand-primary)]/20 shrink-0">
                          <SafeImage
                            src={party.avatarUrl}
                            alt={party.name}
                            placeholderType={party.placeholderType}
                            className="w-full h-full object-cover"
                            iconClassName="w-5 h-5 text-[var(--brand-primary)]"
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2 mb-0.5">
                            <h4
                              className={`text-xs truncate ${
                                hasUnread
                                  ? 'font-extrabold text-[var(--text-main)]'
                                  : 'font-bold text-[var(--text-main)]'
                              }`}
                            >
                              {party.name}
                            </h4>
                            <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                              {timeStr}
                            </span>
                          </div>
                          <p
                            className={`text-[11px] truncate ${
                              hasUnread
                                ? 'font-semibold text-[var(--text-main)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {lastPreview}
                          </p>
                        </div>
                        {hasUnread && (
                          <div className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-primary)] text-white text-[10px] font-bold flex items-center justify-center shrink-0 self-center">
                            {c.unreadCount}
                          </div>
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
                !conversationId && !isResolvingTarget && !resolutionError ? 'hidden md:flex' : 'flex'
              }`}
            >
              {isResolvingTarget ? (
                <div className="m-auto text-center p-8 space-y-3">
                  <Loader2 className="w-8 h-8 animate-spin text-[var(--brand-primary)] mx-auto" />
                  <p className="text-xs font-semibold text-[var(--text-main)]">
                    Opening store conversation...
                  </p>
                </div>
              ) : resolutionError ? (
                <div className="m-auto text-center max-w-sm p-8 space-y-4">
                  <div className="w-14 h-14 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
                    <AlertCircle className="w-7 h-7" />
                  </div>
                  <h3 className="font-display font-bold text-base text-[var(--text-main)]">
                    Unable to Open Chat
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    {resolutionError}
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigate('/messages', { replace: true })}
                      className="px-4 py-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold text-[var(--text-main)]"
                    >
                      Inbox
                    </button>
                    <Link
                      to="/discover"
                      className="px-4 py-2 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold"
                    >
                      Discover Stores
                    </Link>
                  </div>
                </div>
              ) : conversationId && threadError && !activeConversation ? (
                <div className="m-auto text-center max-w-sm p-8 space-y-4">
                  <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
                  <h3 className="font-bold text-base text-[var(--text-main)]">Conversation Unavailable</h3>
                  <p className="text-xs text-[var(--text-muted)]">{threadError}</p>
                  <button
                    type="button"
                    onClick={() => navigate('/messages')}
                    className="px-4 py-2 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold"
                  >
                    Back to Messages
                  </button>
                </div>
              ) : conversationId && (activeConversation || isLoadingMessages) ? (
                <>
                  {/* Thread Header */}
                  <div className="p-3.5 sm:p-4 border-b border-[var(--border-line)] flex items-center justify-between bg-[var(--bg-card)]/90 backdrop-blur">
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        onClick={() => navigate('/messages')}
                        className="md:hidden p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] shrink-0"
                        aria-label="Back to conversations list"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>

                      <div
                        className={`flex items-center gap-3 min-w-0 ${
                          activeCounterparty.profileId ? 'cursor-pointer' : ''
                        }`}
                        onClick={() => {
                          if (activeCounterparty.profileId) {
                            openProfile(activeCounterparty.profileId, activeCounterparty.profileType);
                          }
                        }}
                      >
                        <div className="w-9 h-9 rounded-2xl overflow-hidden bg-[var(--brand-glow)] border border-[var(--brand-primary)]/20 shrink-0">
                          <SafeImage
                            src={activeCounterparty.avatarUrl}
                            alt={activeCounterparty.name}
                            placeholderType={activeCounterparty.placeholderType}
                            className="w-full h-full object-cover"
                            iconClassName="w-4 h-4 text-[var(--brand-primary)]"
                          />
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)] leading-tight flex items-center gap-1.5 hover:text-[var(--brand-primary)] transition-colors truncate">
                            <span>{activeCounterparty.name}</span>
                            {activeCounterparty.isVerified && (
                              <ShieldCheck className="w-3.5 h-3.5 text-[var(--brand-primary)] inline shrink-0" />
                            )}
                          </h4>
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                            {activeCounterparty.subtitle}
                          </span>
                        </div>
                      </div>
                    </div>

                    {activeCounterparty.profileId && (
                      <button
                        type="button"
                        onClick={() =>
                          openProfile(activeCounterparty.profileId, activeCounterparty.profileType)
                        }
                        className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline hidden sm:block shrink-0"
                      >
                        {activeCounterparty.profileType === 'VENDOR' ? 'View Shop' : 'View Profile'}
                      </button>
                    )}
                  </div>

                  {/* Message Thread Scroll View */}
                  <div className="flex-1 p-3 sm:p-4 overflow-y-auto overscroll-contain space-y-3" data-lenis-prevent>
                    {isLoadingMessages ? (
                      <div className="py-12 text-center space-y-2">
                        <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)] mx-auto" />
                        <p className="text-xs text-[var(--text-muted)]">Loading messages...</p>
                      </div>
                    ) : threadError ? (
                      <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500 text-center">
                        {threadError}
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
                        const isMe = isMessageFromMe(m);
                        const isFailed = Boolean(m.sendFailed);
                        const isPending = !isFailed && (!m.createdAt || Boolean(m.isSending));
                        const isDelivered = Boolean(m.deliveredAt) && !m.isRead;
                        const isRead = Boolean(m.isRead || m.readAt);
                        const isUnsent = Boolean(m.isUnsent || m.deletedAt);
                        const rawMediaSrc = !isUnsent
                          ? m.mediaUrl || m.mediaAsset?.secureUrl || m.mediaAsset?.url || m.localPreviewUrl || null
                          : null;
                        const isVideoMedia = Boolean(
                          !isUnsent && (
                            m.mediaAsset?.mimeType?.startsWith('video/') ||
                            m.mediaType === 'VIDEO' ||
                            (typeof rawMediaSrc === 'string' && (
                              /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(rawMediaSrc) ||
                              rawMediaSrc.includes('/video/upload/') ||
                              rawMediaSrc.startsWith('data:video/')
                            ))
                          )
                        );
                        const mediaSrc = isVideoMedia && typeof rawMediaSrc === 'string' && rawMediaSrc.includes('res.cloudinary.com') && rawMediaSrc.includes('/image/upload/')
                          ? rawMediaSrc.replace('/image/upload/', '/video/upload/')
                          : rawMediaSrc;
                        const quotedMsg = m.replyToMessageId
                          ? messages.find((x) => x.id === m.replyToMessageId)
                          : null;

                        const isMenuOpen = activeMenuMessageId === m.id;

                        return (
                          <div
                            key={m.id || m.clientMessageId}
                            className={`group relative flex items-end gap-1.5 ${
                              isMe ? 'justify-end' : 'justify-start'
                            }`}
                          >
                            {isMe && !isUnsent && !isFailed && !isPending && (
                              <div className="relative message-action-menu-container opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveMenuMessageId(isMenuOpen ? null : m.id);
                                  }}
                                  className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                                  title="Message actions"
                                  aria-label="Message actions"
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
                            <div className="max-w-[80%] sm:max-w-md space-y-1">
                              <div
                                className={`p-3 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-2xs ${
                                  isUnsent
                                    ? 'bg-[var(--bg-secondary)]/60 text-[var(--text-muted)] italic border border-[var(--border-line)]'
                                    : isFailed
                                    ? 'bg-rose-500/15 text-[var(--text-main)] border border-rose-500/40 rounded-br-none'
                                    : isMe
                                    ? 'bg-[var(--brand-primary)] text-white rounded-br-none'
                                    : 'bg-[var(--bg-secondary)] text-[var(--text-main)] rounded-bl-none border border-[var(--border-line)]'
                                }`}
                              >
                                {quotedMsg && (
                                  <div
                                    className={`mb-2 px-2.5 py-1.5 rounded-xl text-[11px] border-l-2 truncate ${
                                      isMe
                                        ? 'bg-black/15 border-white/60 text-white/90'
                                        : 'bg-[var(--bg-card)] border-[var(--brand-primary)] text-[var(--text-muted)]'
                                    }`}
                                  >
                                    {quotedMsg.content || quotedMsg.messageText}
                                  </div>
                                )}

                                {mediaSrc && (
                                  <div className="mb-2 max-w-[280px]">
                                    {isVideoMedia ? (
                                      <div className="rounded-xl overflow-hidden border border-black/10 bg-black/40 relative group/video">
                                        <video
                                          src={mediaSrc}
                                          controls
                                          preload="metadata"
                                          playsInline
                                          className="w-full max-h-56 rounded-xl object-contain"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => setPreviewLightboxUrl(mediaSrc)}
                                          className="absolute top-2 right-2 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors opacity-0 group-hover/video:opacity-100"
                                          title="Full-screen video preview"
                                          aria-label="Full-screen video preview"
                                        >
                                          <Maximize2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setPreviewLightboxUrl(mediaSrc)}
                                        className="block rounded-xl overflow-hidden border border-black/10 max-w-[240px] focus:outline-none"
                                      >
                                        <SafeImage
                                          src={mediaSrc}
                                          alt="Shared image attachment"
                                          className="w-full max-h-56 object-cover hover:opacity-95 transition-opacity"
                                        />
                                      </button>
                                    )}
                                  </div>
                                )}

                                <p className={isUnsent ? 'italic' : ''}>
                                  {m.content || m.messageText}
                                </p>

                                <div
                                  className={`flex items-center justify-end gap-1 text-[9px] mt-1 ${
                                    isFailed
                                      ? 'text-rose-500'
                                      : isMe && !isUnsent
                                      ? 'text-white/85'
                                      : 'text-[var(--text-muted)]'
                                  }`}
                                >
                                  <span>
                                    {isFailed
                                      ? 'Not sent'
                                      : m.createdAt
                                      ? new Date(m.createdAt).toLocaleTimeString([], {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })
                                      : 'Sending...'}
                                  </span>

                                  {isMe && !isUnsent && !isFailed && (
                                    <span className="inline-flex items-center ml-0.5">
                                      {isPending ? (
                                        <Clock className="w-3 h-3 text-white/70 animate-pulse" />
                                      ) : isRead ? (
                                        <CheckCheck className="w-3.5 h-3.5 text-[#FFC83D] drop-shadow-xs font-bold" />
                                      ) : isDelivered ? (
                                        <CheckCheck className="w-3.5 h-3.5 text-white/90" />
                                      ) : (
                                        <Check className="w-3 h-3 text-white/80" />
                                      )}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {isFailed && (
                                <div className="flex items-center justify-end gap-2 text-[11px] px-1">
                                  <span className="text-rose-500 truncate max-w-[220px]">
                                    {m.sendError || 'Delivery failed'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleRetryMessage(m)}
                                    className="font-bold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Retry
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDiscardFailedMessage(m.clientMessageId)}
                                    className="text-[var(--text-muted)] hover:text-rose-500"
                                  >
                                    Discard
                                  </button>
                                </div>
                              )}
                            </div>

                            {!isMe && !isUnsent && (
                              <div className="relative message-action-menu-container opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveMenuMessageId(isMenuOpen ? null : m.id);
                                  }}
                                  className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                                  title="Message actions"
                                  aria-label="Message actions"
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

                    {imagePreviewUrl && (
                      <div className="relative inline-block">
                        {attachedImage?.type?.startsWith('video/') ? (
                          <video
                            src={imagePreviewUrl}
                            className="w-16 h-16 rounded-xl object-cover border border-[var(--border-line)]"
                            muted
                            playsInline
                          />
                        ) : (
                          <img
                            src={imagePreviewUrl}
                            alt="Attachment preview"
                            className="w-16 h-16 rounded-xl object-cover border border-[var(--border-line)]"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveAttachedImage({ revoke: true })}
                          className="absolute -top-1.5 -right-1.5 p-1 rounded-full bg-black/75 text-white"
                          aria-label="Remove attachment"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,video/*"
                        onChange={handleImageChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                        title="Attach Photo or Video"
                        aria-label="Attach Photo or Video"
                      >
                        <ImageIcon className="w-5 h-5" />
                      </button>

                      <input
                        type="text"
                        value={newMessageText}
                        onChange={(e) => setNewMessageText(e.target.value)}
                        placeholder={
                          activeConversation?.viewerRole === 'VENDOR_STAFF'
                            ? 'Reply to customer...'
                            : 'Message store...'
                        }
                        className="flex-1 bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs sm:text-sm text-[var(--text-main)] rounded-full px-4 py-2.5 focus:outline-none focus:border-[var(--brand-primary)]"
                      />
                      <button
                        type="submit"
                        disabled={isSending || (!newMessageText.trim() && !attachedImage)}
                        className="p-2.5 rounded-full bg-[var(--brand-primary)] text-white hover:opacity-90 shadow-sm disabled:opacity-40 transition-opacity"
                        aria-label="Send message"
                      >
                        {isSending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                      </button>
                    </form>
                  </div>
                </>
              ) : (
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
    </div>
  );
};

export default MessagesPage;
