import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Bell,
  BellOff,
  Crown,
  Download,
  Headphones,
  Lock,
  MessageSquarePlus,
  Moon,
  MoreVertical,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  Pin,
  Search,
  Share2,
  Star,
  Sun,
  Trash2,
  UserPlus,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ConversationItem,
  ConversationKind,
  GlobalSearchResult,
  GroupInvitePreview,
  PlanId,
  PublicAppConfig,
  SupportMessage,
  UserProfile,
} from '../../shared/types';
import { AVATAR_COLORS, formatSafeNumber, normalizeSafeNumber } from '../../shared/types';
import { formatTime, getWsUrl } from '../lib/ws';
import { startIncomingRingtone, unlockCallAudio } from '../lib/callTone';
import {
  clearCallLogs,
  getDisplayContactName,
  loadChatPrefs,
  markRoomRead,
  setContactNickname,
  setSoundsMuted,
  subscribeChatPrefs,
  syncChatPrefsFromServer,
  toggleArchivedRoom,
  toggleMutedRoom,
  togglePinnedRoom,
  toggleStarredMessage,
  type ChatPrefsState,
} from '../lib/chatPrefs';
import {
  enableBackgroundCallAlerts,
  getNotificationPermission,
  isPageInBackground,
  registerCallServiceWorker,
  showBackgroundCallNotification,
  showNewMessageNotification,
  startCallTitleFlash,
  syncPushSubscription,
} from '../lib/pushAlerts';
import { Avatar } from './Avatar';
import { MessengerClient } from './MessengerClient';
import { StatusTab } from './StatusTab';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { getTierWallpaperStyle } from '../lib/wallpapers';

interface ActivePeerInfo {
  name: string;
  number: string;
  color: string;
  avatarUrl?: string;
  kind?: ConversationKind;
  memberCount?: number;
  inviteToken?: string;
  isGroupAdmin?: boolean;
}

interface WhatsAppShellProps {
  profile: UserProfile;
  sessionToken: string;
  conversations: ConversationItem[];
  activeRoomId: string;
  activePeer: ActivePeerInfo | null;
  initialTargetNumber?: string;
  pendingInviteToken?: string;
  onClearPendingInvite?: () => void;
  onRefreshConversations?: () => void;
  onConversationsSync?: (conversations: ConversationItem[]) => void;
  config: PublicAppConfig;
  dark: boolean;
  onToggleDark: () => void;
  onConfigUpdate: (config: PublicAppConfig) => void;
  onProfileUpdate?: (profile: UserProfile) => void;
  onOpenAccount: () => void;
  onOpenChat: (params: {
    roomId: string;
    peerName: string;
    peerNumber: string;
    peerColor: string;
    peerAvatarUrl?: string;
    kind?: ConversationKind;
    memberCount?: number;
    inviteToken?: string;
    isGroupAdmin?: boolean;
  }) => void;
  onCloseChat: () => void;
  onPlanChange: (planId: PlanId) => void;
  onRequestUpgrade: (suggestedPlan: PlanId, reason?: string) => void;
  onOpenPlanStatus?: (tab: 'plan' | 'status') => void;
  currentPlanId?: PlanId;
  hasUpgradeNotice?: boolean;
  unreadSupportCount?: number;
  onOpenSupport?: () => void;
  onOpenInvite?: () => void;
  onSupportMessage?: (message: SupportMessage, unreadForUser?: number) => void;
  onUpgradeUpdated?: (planId?: PlanId) => void;
  initialAutoAcceptRoomId?: string;
  onClearInitialAutoAccept?: () => void;
  onOpenSetup?: () => void;
}

export function WhatsAppShell({
  profile,
  sessionToken,
  conversations,
  activeRoomId,
  activePeer,
  initialTargetNumber = '',
  pendingInviteToken = '',
  onClearPendingInvite,
  onRefreshConversations,
  onConversationsSync,
  config,
  dark,
  onToggleDark,
  onConfigUpdate,
  onProfileUpdate,
  onOpenAccount,
  onOpenChat,
  onCloseChat,
  onPlanChange,
  onRequestUpgrade,
  onOpenPlanStatus,
  currentPlanId = 'free',
  hasUpgradeNotice = false,
  unreadSupportCount = 0,
  onOpenSupport,
  onOpenInvite,
  onSupportMessage,
  onUpgradeUpdated,
  initialAutoAcceptRoomId = '',
  onClearInitialAutoAccept,
  onOpenSetup,
}: WhatsAppShellProps) {
  const pwaInstall = usePWAInstall();
  const [searchQuery, setSearchQuery] = useState('');
  const [globalResults, setGlobalResults] = useState<GlobalSearchResult[]>([]);
  const [globalSearching, setGlobalSearching] = useState(false);
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);
  const [pendingStartCall, setPendingStartCall] = useState<{ roomId: string; kind: 'voice' | 'video' } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [listFilter, setListFilter] = useState<'all' | 'unread' | 'group' | 'contacts' | 'status' | 'archived' | 'calls' | 'starred'>('all');
  const [chatPrefs, setChatPrefs] = useState<ChatPrefsState>(() => loadChatPrefs());
  const [rowMenuRoomId, setRowMenuRoomId] = useState<string | null>(null);
  const [nicknameTarget, setNicknameTarget] = useState<{ key: string; fallback: string; value: string } | null>(null);
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    roomId: string;
    name: string;
    isGroup: boolean;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [viewportBox, setViewportBox] = useState<{ top: number; height: number } | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);
  const [drawerMode, setDrawerMode] = useState<'none' | 'direct' | 'group'>(
    initialTargetNumber ? 'direct' : 'none'
  );
  const [targetNumber, setTargetNumber] = useState(formatSafeNumber(initialTargetNumber));
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!headerMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setHeaderMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHeaderMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [headerMenuOpen]);

  // Pin shell to the active visual viewport so mobile keyboards never push the top header off screen
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let rafId = 0;

    const syncViewport = () => {
      cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        const isNarrowOrTouch =
          window.innerWidth < 768 || window.matchMedia?.('(pointer: coarse)').matches;
        if (!isNarrowOrTouch) {
          setViewportBox(null);
          return;
        }
        const fullHeight = window.innerHeight || vv.height;
        const keyboardOpen = fullHeight - vv.height > 80 || vv.offsetTop > 0;
        if (keyboardOpen) {
          setViewportBox({
            top: Math.max(0, Math.round(vv.offsetTop)),
            height: Math.max(240, Math.round(vv.height)),
          });
        } else {
          setViewportBox(null);
        }
      });
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    return () => {
      cancelAnimationFrame(rafId);
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
    };
  }, []);

  useEffect(() => {
    return subscribeChatPrefs(() => setChatPrefs(loadChatPrefs()));
  }, []);

  useEffect(() => {
    if (sessionToken) {
      void syncChatPrefsFromServer(sessionToken);
    }
  }, [sessionToken]);

  useEffect(() => {
    if (activeRoomId) {
      markRoomRead(activeRoomId);
    }
  }, [activeRoomId]);

  useEffect(() => {
    if (!rowMenuRoomId) return;
    const onDocClick = () => setRowMenuRoomId(null);
    const t = window.setTimeout(() => document.addEventListener('click', onDocClick), 0);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('click', onDocClick);
    };
  }, [rowMenuRoomId]);

  // Join-group invite modal state
  const [invitePreview, setInvitePreview] = useState<GroupInvitePreview | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [joiningInvite, setJoiningInvite] = useState(false);

  // Live typing status per conversation room (received via inbox WebSocket)
  const [typingByRoom, setTypingByRoom] = useState<Record<string, { userId: string; userName: string }>>({});
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Global incoming call alert when the recipient is viewing another chat or the list
  const [incomingCall, setIncomingCall] = useState<{
    roomId: string;
    callKind: 'voice' | 'video';
    fromUserId: string;
    fromName: string;
    fromColor: string;
    fromAvatarUrl?: string;
  } | null>(null);
  const [autoAcceptRoomId, setAutoAcceptRoomId] = useState<string>('');
  const [notifBannerDismissed, setNotifBannerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('safechat_call_alerts_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [enablingAlerts, setEnablingAlerts] = useState(false);
  const inboxWsRef = useRef<WebSocket | null>(null);
  const activeRoomIdRef = useRef(activeRoomId);
  activeRoomIdRef.current = activeRoomId;
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;
  const onOpenChatRef = useRef(onOpenChat);
  onOpenChatRef.current = onOpenChat;
  const chatPrefsRef = useRef(chatPrefs);
  chatPrefsRef.current = chatPrefs;

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setGlobalResults([]);
      setGlobalSearching(false);
      return;
    }
    let cancelled = false;
    setGlobalSearching(true);
    const timer = window.setTimeout(() => {
      const headers: Record<string, string> = { 'X-Requested-With': 'SafeChat' };
      if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
      fetch(`/api/messages/search?q=${encodeURIComponent(q)}`, {
        credentials: 'same-origin',
        headers,
      })
        .then((res) => (res.ok ? res.json() : { results: [] }))
        .then((data: { results?: GlobalSearchResult[] }) => {
          if (!cancelled) {
            setGlobalResults(Array.isArray(data.results) ? data.results : []);
          }
        })
        .catch(() => {
          if (!cancelled) setGlobalResults([]);
        })
        .finally(() => {
          if (!cancelled) setGlobalSearching(false);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, sessionToken]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const list = conversationsRef.current;
        if (list.length === 0) return;
        e.preventDefault();
        const currIdx = list.findIndex((c) => c.roomId === activeRoomIdRef.current);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = currIdx === -1 ? 0 : (currIdx + delta + list.length) % list.length;
        const target = list[nextIdx];
        onOpenChatRef.current({
          roomId: target.roomId,
          peerName: target.peerName,
          peerNumber: target.peerNumber,
          peerColor: target.peerColor,
          peerAvatarUrl: target.peerAvatarUrl,
          kind: target.kind,
          memberCount: target.memberCount,
          inviteToken: target.inviteToken,
          isGroupAdmin: target.isGroupAdmin,
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (initialAutoAcceptRoomId) {
      setAutoAcceptRoomId(initialAutoAcceptRoomId);
      onClearInitialAutoAccept?.();
    }
  }, [initialAutoAcceptRoomId, onClearInitialAutoAccept]);

  // Register Service Worker for background Web Push alerts and sync subscription if already granted
  useEffect(() => {
    void registerCallServiceWorker();
    if (getNotificationPermission() === 'granted') {
      void syncPushSubscription(sessionToken);
    }
    const onFocusCheck = () => setNotifPermission(getNotificationPermission());
    window.addEventListener('focus', onFocusCheck);
    return () => window.removeEventListener('focus', onFocusCheck);
  }, [sessionToken]);

  // Handle Answer clicks from Service Worker / OS notifications when user returns from another tab
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data as {
        type?: string;
        roomId?: string;
        callKind?: 'voice' | 'video';
        fromName?: string;
        fromColor?: string;
        fromAvatarUrl?: string;
        autoAccept?: boolean;
      };
      if (msg?.type === 'OPEN_CALL' && typeof msg.roomId === 'string' && msg.roomId) {
        const roomId = msg.roomId;
        const match = conversationsRef.current.find((c) => c.roomId === roomId);
        unlockCallAudio();
        if (msg.autoAccept !== false) {
          setAutoAcceptRoomId(roomId);
        }
        setIncomingCall(null);
        onOpenChatRef.current({
          roomId,
          peerName: match?.peerName || msg.fromName || 'Contact',
          peerNumber: match?.peerNumber || '',
          peerColor: match?.peerColor || msg.fromColor || 'var(--sc-accent)',
          peerAvatarUrl: match?.peerAvatarUrl || msg.fromAvatarUrl || '',
          kind: 'direct',
        });
      } else if (msg?.type === 'OPEN_CHAT' && typeof msg.roomId === 'string' && msg.roomId) {
        const roomId = msg.roomId;
        const match = conversationsRef.current.find((c) => c.roomId === roomId);
        if (match) {
          onOpenChatRef.current({
            roomId: match.roomId,
            peerName: match.peerName,
            peerNumber: match.peerNumber,
            peerColor: match.peerColor,
            peerAvatarUrl: match.peerAvatarUrl,
            kind: match.kind,
            memberCount: match.memberCount,
            inviteToken: match.inviteToken,
            isGroupAdmin: match.isGroupAdmin,
          });
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  useEffect(() => {
    if (incomingCall && activeRoomId === incomingCall.roomId) {
      setIncomingCall(null);
    }
  }, [activeRoomId, incomingCall]);

  // Play telephone ringtone, flash tab title, and show OS notification if user is on another website tab
  useEffect(() => {
    if (!incomingCall || incomingCall.roomId === activeRoomId) return;
    const stopRing = startIncomingRingtone();
    const stopFlash = startCallTitleFlash(incomingCall.fromName, incomingCall.callKind);
    let closeNotif = () => {};
    if (isPageInBackground()) {
      closeNotif = showBackgroundCallNotification({
        roomId: incomingCall.roomId,
        callKind: incomingCall.callKind,
        fromName: incomingCall.fromName,
        fromColor: incomingCall.fromColor,
        fromAvatarUrl: incomingCall.fromAvatarUrl,
        onAccept: () => {
          unlockCallAudio();
          const match = conversationsRef.current.find((c) => c.roomId === incomingCall.roomId);
          setAutoAcceptRoomId(incomingCall.roomId);
          setIncomingCall(null);
          onOpenChatRef.current({
            roomId: incomingCall.roomId,
            peerName: match?.peerName || incomingCall.fromName,
            peerNumber: match?.peerNumber || '',
            peerColor: match?.peerColor || incomingCall.fromColor,
            peerAvatarUrl: match?.peerAvatarUrl || incomingCall.fromAvatarUrl,
            kind: 'direct',
          });
        },
      });
    }
    return () => {
      stopRing();
      stopFlash();
      closeNotif();
    };
  }, [incomingCall, activeRoomId]);

  const hasActiveChat = Boolean(activeRoomId && activePeer);

  // Live inbox WebSocket so new conversations and incoming message previews appear instantly
  useEffect(() => {
    let closed = false;
    let attempt = 0;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    function connectInbox() {
      if (closed) return;
      ws = new WebSocket(getWsUrl('/ws'));
      inboxWsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        ws?.send(
          JSON.stringify({
            type: 'user:subscribe',
            ...(sessionToken ? { sessionToken } : {}),
          })
        );
        if (pingTimer) clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as {
            type?: string;
            conversations?: ConversationItem[];
            config?: PublicAppConfig;
            profile?: UserProfile;
            roomId?: string;
            userId?: string;
            userName?: string;
            isTyping?: boolean;
            callKind?: 'voice' | 'video';
            fromUserId?: string;
            fromName?: string;
            fromColor?: string;
            fromAvatarUrl?: string;
            senderId?: string;
            senderName?: string;
            roomTitle?: string;
            preview?: string;
          };
          if (data.type === 'config:updated' && data.config) {
            onConfigUpdate(data.config);
            return;
          }
          if (data.type === 'profile:updated' && data.profile) {
            onProfileUpdate?.(data.profile);
            return;
          }
          if (data.type === 'conversations:updated' && Array.isArray(data.conversations)) {
            onConversationsSync?.(data.conversations);
            return;
          }
          if (data.type === 'support:message' && (data as unknown as { message?: SupportMessage }).message) {
            const payload = data as unknown as { message: SupportMessage; unreadForUser?: number };
            onSupportMessage?.(payload.message, payload.unreadForUser);
            return;
          }
          if (data.type === 'upgrade:updated') {
            const payload = data as unknown as { planId?: PlanId };
            if (payload.planId) onPlanChange(payload.planId);
            onUpgradeUpdated?.(payload.planId);
            return;
          }
          if (
            data.type === 'call:incoming_inbox' &&
            typeof data.roomId === 'string' &&
            typeof data.fromUserId === 'string' &&
            data.fromUserId !== profile.userId
          ) {
            if (activeRoomIdRef.current !== data.roomId) {
              setIncomingCall({
                roomId: data.roomId,
                callKind: data.callKind === 'video' ? 'video' : 'voice',
                fromUserId: data.fromUserId,
                fromName: typeof data.fromName === 'string' ? data.fromName : 'Contact',
                fromColor: typeof data.fromColor === 'string' ? data.fromColor : 'var(--sc-accent)',
                fromAvatarUrl: typeof data.fromAvatarUrl === 'string' ? data.fromAvatarUrl : '',
              });
            }
            return;
          }
          if (data.type === 'call:incoming_clear' && typeof data.roomId === 'string') {
            setIncomingCall((prev) => (prev && prev.roomId === data.roomId ? null : prev));
            return;
          }
          if (
            data.type === 'inbox:message' &&
            typeof data.roomId === 'string' &&
            typeof data.senderId === 'string' &&
            data.senderId !== profile.userId
          ) {
            const msgRoomId = data.roomId;
            const muted = chatPrefsRef.current.mutedRooms.includes(msgRoomId);
            const isViewingRoom = activeRoomIdRef.current === msgRoomId && !isPageInBackground();
            if (!muted && !isViewingRoom) {
              const title =
                typeof data.roomTitle === 'string' && data.roomTitle
                  ? data.roomTitle
                  : typeof data.senderName === 'string'
                  ? data.senderName
                  : 'New message';
              const body =
                typeof data.preview === 'string' && data.preview ? data.preview : 'New message on SafeChat';
              showNewMessageNotification({
                roomId: msgRoomId,
                title,
                body,
                onOpen: () => {
                  const found = conversationsRef.current.find((c) => c.roomId === msgRoomId);
                  if (found) {
                    onOpenChatRef.current({
                      roomId: msgRoomId,
                      peerName: found.peerName,
                      peerNumber: found.peerNumber,
                      peerColor: found.peerColor,
                      peerAvatarUrl: found.peerAvatarUrl,
                      kind: found.kind,
                      memberCount: found.memberCount,
                      inviteToken: found.inviteToken,
                      isGroupAdmin: found.isGroupAdmin,
                    });
                  }
                },
              });
            }
            return;
          }
          if (
            data.type === 'typing:inbox' &&
            typeof data.roomId === 'string' &&
            typeof data.userId === 'string' &&
            data.userId !== profile.userId
          ) {
            const roomId = data.roomId;
            const prevTimer = typingTimersRef.current[roomId];
            if (prevTimer) {
              clearTimeout(prevTimer);
              delete typingTimersRef.current[roomId];
            }
            if (data.isTyping) {
              const userId = data.userId;
              const userName = typeof data.userName === 'string' ? data.userName : 'Someone';
              setTypingByRoom((prev) => ({ ...prev, [roomId]: { userId, userName } }));
              typingTimersRef.current[roomId] = setTimeout(() => {
                setTypingByRoom((prev) => {
                  if (!prev[roomId]) return prev;
                  const next = { ...prev };
                  delete next[roomId];
                  return next;
                });
                delete typingTimersRef.current[roomId];
              }, 6000);
            } else {
              setTypingByRoom((prev) => {
                if (!prev[roomId]) return prev;
                const next = { ...prev };
                delete next[roomId];
                return next;
              });
            }
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (closed) return;
        attempt += 1;
        const delay = Math.min(8000, 1000 * Math.pow(1.4, attempt));
        reconnectTimer = setTimeout(connectInbox, delay);
      };
    }

    connectInbox();

    return () => {
      closed = true;
      inboxWsRef.current = null;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingTimer) clearInterval(pingTimer);
      for (const timer of Object.values(typingTimersRef.current)) {
        clearTimeout(timer);
      }
      typingTimersRef.current = {};
      ws?.close();
    };
  }, [profile.userId, sessionToken, onConversationsSync]);

  useEffect(() => {
    if (!pendingInviteToken) {
      setInvitePreview(null);
      setInviteError(null);
      return;
    }
    let cancelled = false;
    setInviteLoading(true);
    setInviteError(null);
    fetch(`/api/groups/invite/${encodeURIComponent(pendingInviteToken)}`, {
      credentials: 'same-origin',
      headers: sessionToken ? { Authorization: `Bearer ${sessionToken}` } : undefined,
    })
      .then(async (res) => {
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data?.preview) {
          setInviteError(data?.error || 'This group invite link is invalid or has expired.');
          setInvitePreview(null);
          return;
        }
        setInvitePreview(data.preview as GroupInvitePreview);
      })
      .catch(() => {
        if (!cancelled) setInviteError('Could not load group invite details.');
      })
      .finally(() => {
        if (!cancelled) setInviteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pendingInviteToken, sessionToken]);

  const unreadCount = useMemo(() => {
    return conversations.filter((c) => {
      if (chatPrefs.archivedRooms.includes(c.roomId)) return false;
      if (c.roomId === activeRoomId) return false;
      const lastRead = chatPrefs.lastReadAtByRoom[c.roomId] ?? 0;
      return (c.lastMessageAt ?? 0) > lastRead && Boolean(c.lastMessageAt);
    }).length;
  }, [conversations, chatPrefs, activeRoomId]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const digits = normalizeSafeNumber(searchQuery);
    const pinnedSet = new Set(chatPrefs.pinnedRooms);
    const archivedSet = new Set(chatPrefs.archivedRooms);
    const list = conversations.filter((c) => {
      const kind: ConversationKind = c.kind === 'group' ? 'group' : 'direct';
      const isArchived = archivedSet.has(c.roomId);
      if (listFilter === 'archived') {
        if (!isArchived) return false;
      } else {
        if (isArchived) return false;
        if (listFilter === 'group' && kind !== 'group') return false;
        if (listFilter === 'unread') {
          const lastRead = chatPrefs.lastReadAtByRoom[c.roomId] ?? 0;
          const isUnread = c.roomId !== activeRoomId && Boolean(c.lastMessageAt) && (c.lastMessageAt ?? 0) > lastRead;
          if (!isUnread) return false;
        }
      }
      if (!q && !digits) return true;
      const displayName = getDisplayContactName(chatPrefs, c.peerNumber, c.roomId, c.peerName);
      if (displayName.toLowerCase().includes(q)) return true;
      if (c.peerName.toLowerCase().includes(q)) return true;
      if ((c.lastMessagePreview ?? '').toLowerCase().includes(q)) return true;
      if (kind === 'direct' && digits && normalizeSafeNumber(c.peerNumber).includes(digits)) return true;
      return false;
    });
    return [...list].sort((a, b) => {
      const ap = pinnedSet.has(a.roomId) ? 1 : 0;
      const bp = pinnedSet.has(b.roomId) ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0);
    });
  }, [conversations, searchQuery, listFilter, chatPrefs, activeRoomId]);

  const formatDurationShort = (secs: number) => {
    if (!secs || secs < 1) return '';
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  async function handleStartChat(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (config.settings.maintenanceMode) {
      setError('SafeChat is paused for a short while.');
      return;
    }
    const clean = normalizeSafeNumber(targetNumber);
    if (clean.length !== 9) {
      setError('Enter a 9 digit SafeChat number.');
      return;
    }
    if (clean === profile.safeNumber) {
      setError('Enter another person’s SafeChat number.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/direct/start', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ targetNumber: clean }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not start that chat.');
        return;
      }
      setTargetNumber('');
      setDrawerMode('none');
      onOpenChat({
        roomId: data.roomId,
        peerName: data.peer.username,
        peerNumber: data.peer.safeNumber,
        peerColor: data.peer.avatarColor,
        peerAvatarUrl: data.peer.avatarUrl || '',
        kind: 'direct',
      });
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDeleteConversation() {
    if (!deleteConfirmTarget || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(null);
    const targetRoomId = deleteConfirmTarget.roomId;
    try {
      const res = await fetch(`/api/conversations/${encodeURIComponent(targetRoomId)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteError(data.error || 'Could not delete this chat.');
        return;
      }
      if (Array.isArray(data.conversations) && onConversationsSync) {
        onConversationsSync(data.conversations);
      } else {
        onRefreshConversations?.();
      }
      if (activeRoomId === targetRoomId) {
        onCloseChat();
      }
      setDeleteConfirmTarget(null);
    } catch {
      setDeleteError('Could not connect right now. Please try again.');
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (config.settings.maintenanceMode) {
      setError('SafeChat is paused for a short while.');
      return;
    }
    if (config.settings.pauseNewGroups) {
      setError('Creating new groups is temporarily paused by the administrator.');
      return;
    }
    const trimmed = groupName.trim();
    if (trimmed.length < 2) {
      setError('Enter a group name (at least 2 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/groups/create', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({
          name: trimmed,
          description: groupDescription.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not create that group.');
        return;
      }
      const grp = data.group;
      setGroupName('');
      setGroupDescription('');
      setDrawerMode('none');
      onOpenChat({
        roomId: data.conversationId,
        peerName: grp?.title || trimmed,
        peerNumber: '',
        peerColor: grp?.avatarColor || AVATAR_COLORS[0],
        peerAvatarUrl: grp?.avatarUrl || '',
        kind: 'group',
        memberCount: grp?.memberIds?.length ?? 1,
        inviteToken: data.inviteToken || grp?.inviteToken,
        isGroupAdmin: true,
      });
      onRefreshConversations?.();
    } catch {
      setError('Could not connect right now. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAcceptInvite() {
    if (!pendingInviteToken) return;
    setJoiningInvite(true);
    setInviteError(null);
    try {
      const res = await fetch('/api/groups/join', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ token: pendingInviteToken }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInviteError(data.error || 'Could not join this group.');
        return;
      }
      const grp = data.group;
      onClearPendingInvite?.();
      onOpenChat({
        roomId: data.conversationId,
        peerName: grp?.title || invitePreview?.name || 'Group',
        peerNumber: '',
        peerColor: grp?.avatarColor || invitePreview?.avatarColor || AVATAR_COLORS[0],
        peerAvatarUrl: grp?.avatarUrl || invitePreview?.avatarUrl || '',
        kind: 'group',
        memberCount: grp?.memberIds?.length ?? (invitePreview?.memberCount ?? 1) + 1,
        inviteToken: grp?.inviteToken,
        isGroupAdmin: Boolean(
          grp?.creatorId === profile.userId || grp?.adminIds?.includes(profile.userId)
        ),
      });
      onRefreshConversations?.();
    } catch {
      setInviteError('Could not connect right now. Please try again.');
    } finally {
      setJoiningInvite(false);
    }
  }

  return (
    <div
      style={
        viewportBox
          ? { top: `${viewportBox.top}px`, height: `${viewportBox.height}px`, bottom: 'auto' }
          : undefined
      }
      className={`${
        viewportBox ? '' : 'safechat-shell'
      } sc-canvas fixed inset-x-0 top-0 bottom-0 flex w-full overflow-hidden`}
    >
      {/* Left Sidebar: Chat list */}
      <aside
        className={`sc-surface sc-border flex h-full min-h-0 w-full shrink-0 flex-col overflow-hidden border-r md:w-[360px] lg:w-[400px] ${
          hasActiveChat ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Compact sidebar header */}
        <header className="sc-surface-header sc-border flex h-13 shrink-0 items-center justify-between gap-2 border-b px-2.5 sm:h-16 sm:px-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={onOpenAccount}
              aria-label="Open account settings"
              title={`${profile.username} · Account settings`}
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full transition-colors hover:bg-[#E2E8F0]/70 focus:outline-none focus:ring-2 focus:ring-[var(--sc-accent)] sm:min-h-[44px] sm:min-w-[44px] dark:hover:bg-[#1E2430]"
            >
              <Avatar
                name={profile.username}
                color={profile.avatarColor || AVATAR_COLORS[0]}
                imageUrl={profile.avatarUrl}
                size="md"
              />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="truncate font-display text-base font-bold tracking-tight text-[#0F172A] sm:text-lg dark:text-white">
                  Chats
                </h1>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenPlanStatus) {
                      onOpenPlanStatus('plan');
                    } else {
                      onRequestUpgrade(currentPlanId === 'pro' ? 'business' : 'pro');
                    }
                  }}
                  title={
                    currentPlanId === 'free'
                      ? 'Your plan is Free. Tap to view plans and upgrade.'
                      : `Your plan is ${currentPlanId === 'business' ? 'Plus' : 'Standard'}. Tap to view plans and upgrade.`
                  }
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold leading-none transition-colors ${
                    currentPlanId === 'free'
                      ? 'bg-[#E2E8F0] text-[#475569] hover:bg-[var(--sc-accent)] hover:text-white dark:bg-[#1E2430] dark:text-[#CBD5E1]'
                      : currentPlanId === 'business'
                      ? 'bg-[#16A34A]/15 text-[#15803D] hover:bg-[#16A34A]/25 dark:text-[#4ADE80]'
                      : 'bg-[var(--sc-accent)]/15 text-[var(--sc-accent)] hover:bg-[var(--sc-accent)]/25'
                  }`}
                >
                  {currentPlanId === 'free'
                    ? 'Free'
                    : currentPlanId === 'business'
                    ? 'Plus'
                    : 'Standard'}
                </button>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                setHeaderMenuOpen(false);
                setDrawerMode((m) => (m === 'direct' ? 'none' : 'direct'));
                setError(null);
              }}
              aria-label="New chat"
              title="New chat"
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors sm:h-10 sm:w-10 ${
                drawerMode === 'direct'
                  ? 'bg-[var(--sc-accent)]/15 text-[var(--sc-accent)]'
                  : 'text-[#475569] hover:bg-[#E2E8F0]/70 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white'
              }`}
            >
              <MessageSquarePlus className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
            </button>

            <div ref={headerMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setHeaderMenuOpen((open) => !open)}
                aria-label="More options"
                aria-haspopup="menu"
                aria-expanded={headerMenuOpen}
                title="More options"
                className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors sm:h-10 sm:w-10 ${
                  headerMenuOpen
                    ? 'bg-[var(--sc-accent)]/15 text-[var(--sc-accent)]'
                    : 'text-[#475569] hover:bg-[#E2E8F0]/70 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white'
                }`}
              >
                <MoreVertical className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
              </button>

              {headerMenuOpen && (
                <div
                  role="menu"
                  aria-label="Chat actions"
                  className="absolute right-0 top-11 z-50 w-52 rounded-xl border border-[#E2E6EC] bg-white p-1.5 shadow-xl dark:border-[#242C3A] dark:bg-[#141A24]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      setError(null);
                      setDrawerMode('group');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#1E2430]"
                  >
                    <Users className="h-4 w-4 text-[var(--sc-accent)]" />
                    <span>Create group</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      setError(null);
                      setDrawerMode('direct');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#1E2430]"
                  >
                    <MessageSquarePlus className="h-4 w-4 text-[#64748B] dark:text-[#94A3B8]" />
                    <span>New chat</span>
                  </button>
                  <div className="my-1 border-t border-[#F1F5F9] dark:border-[#1E2430]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSoundsMuted(!chatPrefs.muteSounds);
                      setHeaderMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#1E2430]"
                  >
                    {chatPrefs.muteSounds ? (
                      <VolumeX className="h-4 w-4 text-[#DC2626]" />
                    ) : (
                      <Volume2 className="h-4 w-4 text-[#64748B] dark:text-[#94A3B8]" />
                    )}
                    <span>{chatPrefs.muteSounds ? 'Unmute sounds' : 'Mute sounds'}</span>
                  </button>
                  {!pwaInstall.isInstalled && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        setHeaderMenuOpen(false);
                        if (pwaInstall.isInstallable) {
                          const outcome = await pwaInstall.install();
                          if (outcome === 'unavailable') onOpenSetup?.();
                        } else {
                          onOpenSetup?.();
                        }
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#1E2430]"
                    >
                      <Download className="h-4 w-4 text-[var(--sc-accent)]" />
                      <span>Add to Home Screen</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleDark();
                      setHeaderMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#1E2430]"
                  >
                    {dark ? (
                      <Sun className="h-4 w-4 text-[#F59E0B]" />
                    ) : (
                      <Moon className="h-4 w-4 text-[#64748B] dark:text-[#94A3B8]" />
                    )}
                    <span>{dark ? 'Light mode' : 'Dark mode'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Quick touch screen bar for Upgrade and live Support */}
        <div className="sc-surface sc-border flex shrink-0 items-center gap-1.5 border-b px-3 py-1.5">
          <button
            type="button"
            onClick={() => {
              if (onOpenPlanStatus) {
                onOpenPlanStatus('plan');
              } else {
                onRequestUpgrade(currentPlanId === 'pro' ? 'business' : 'pro');
              }
            }}
            className={`relative inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              currentPlanId === 'free'
                ? 'bg-[var(--sc-accent)] text-white hover:bg-[var(--sc-accent-hover)]'
                : 'border border-[var(--sc-accent)]/30 bg-[var(--sc-accent)]/10 text-[var(--sc-accent)] hover:bg-[var(--sc-accent)]/15'
            }`}
          >
            <Crown className="h-3 w-3 shrink-0" />
            <span>
              {currentPlanId === 'free'
                ? 'Upgrade plan'
                : currentPlanId === 'business'
                ? 'Plus plan'
                : 'Standard plan'}
            </span>
            {hasUpgradeNotice && (
              <span
                aria-label="Payment status update"
                className="ml-0.5 h-1.5 w-1.5 rounded-full bg-[#F59E0B]"
              />
            )}
          </button>
          {onOpenSupport && (
            <button
              type="button"
              onClick={onOpenSupport}
              className="relative inline-flex items-center justify-center gap-1 rounded-lg border border-[#D8DEE8] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] transition-colors hover:bg-[#EEF2F7] dark:border-[#242C3A] dark:bg-[#161C27] dark:text-[#E2E8F0] dark:hover:bg-[#1E2634]"
            >
              <Headphones className="h-3 w-3 shrink-0 text-[var(--sc-accent)]" />
              <span>Support</span>
              {unreadSupportCount > 0 && (
                <span className="ml-0.5 inline-flex min-w-[14px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[9px] font-bold leading-tight text-white">
                  {unreadSupportCount > 9 ? '9+' : unreadSupportCount}
                </span>
              )}
            </button>
          )}
          {onOpenInvite && (
            <button
              type="button"
              onClick={onOpenInvite}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#D8DEE8] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] transition-colors hover:bg-[#EEF2F7] dark:border-[#242C3A] dark:bg-[#161C27] dark:text-[#E2E8F0] dark:hover:bg-[#1E2634]"
            >
              <Share2 className="h-3 w-3 shrink-0 text-[var(--sc-accent)]" />
              <span>Invite</span>
            </button>
          )}
        </div>

        {/* Maintenance notice */}
        {config.settings.maintenanceMode && (
          <div className="flex items-center gap-2 border-b border-[#D97706]/30 bg-[#D97706]/10 px-4 py-2 text-xs font-medium text-[#92400E] dark:text-[#FBBF24]">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>SafeChat is paused for a short while.</span>
          </div>
        )}

        {/* Opt-in banner for call alerts across other website tabs and when closed */}
        {notifPermission === 'default' && !notifBannerDismissed && (
          <div className="flex items-center justify-between gap-2 border-b border-[var(--sc-accent)]/20 bg-[#EFF6FF] px-3 py-2 text-xs text-[#0F172A] dark:border-[var(--sc-accent)]/30 dark:bg-[#132033] dark:text-[#E2E8F0]">
            <div className="flex min-w-0 items-center gap-2">
              <Bell className="h-3.5 w-3.5 shrink-0 text-[var(--sc-accent)]" />
              <span className="truncate font-medium">Get calls & messages even when closed</span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={enablingAlerts}
                onClick={async () => {
                  setEnablingAlerts(true);
                  unlockCallAudio();
                  const result = await enableBackgroundCallAlerts(sessionToken);
                  setEnablingAlerts(false);
                  if (result === 'granted' || result === 'denied') {
                    setNotifPermission(result);
                  }
                }}
                className="rounded-lg bg-[var(--sc-accent)] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)] disabled:opacity-60"
              >
                {enablingAlerts ? '...' : 'Turn on'}
              </button>
              <button
                type="button"
                aria-label="Dismiss call alerts prompt"
                onClick={() => {
                  setNotifBannerDismissed(true);
                  try {
                    localStorage.setItem('safechat_call_alerts_dismissed', '1');
                  } catch {
                    // ignore storage errors
                  }
                }}
                className="flex h-6 w-6 items-center justify-center rounded-full text-[#64748B] hover:bg-black/5 dark:text-[#94A3B8] dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Search bar & filter tabs */}
        <div className="shrink-0 space-y-1.5 border-b border-[#F1F5F9] px-2.5 py-2 sm:space-y-2 sm:px-3 sm:py-2.5 dark:border-[#1A202C]">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#64748B] dark:text-[#94A3B8]" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats, groups, or number (Ctrl+K)"
              aria-label="Search chats, groups, or number"
              className="min-h-[36px] w-full rounded-xl bg-[#F1F5F9] pl-9 pr-9 text-base text-[#0F172A] outline-none transition-colors placeholder:text-sm placeholder:text-[#64748B] focus:bg-[#E8EEF5] sm:min-h-[40px] sm:text-sm dark:bg-[#141A24] dark:text-white dark:placeholder:text-[#64748B] dark:focus:bg-[#1A2230]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 flex h-7 w-7 items-center justify-center rounded-full text-[#64748B] hover:bg-black/5 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]">
            {([
              { id: 'all', label: 'All' },
              { id: 'unread', label: unreadCount > 0 ? `Unread (${unreadCount})` : 'Unread' },
              { id: 'contacts', label: 'Contacts' },
              { id: 'group', label: 'Groups' },
              { id: 'status', label: 'Status' },
              { id: 'archived', label: chatPrefs.archivedRooms.length > 0 ? `Archived (${chatPrefs.archivedRooms.length})` : 'Archived' },
              { id: 'calls', label: 'Calls' },
              { id: 'starred', label: 'Starred' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setListFilter(tab.id)}
                className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  listFilter === tab.id
                    ? 'bg-[var(--sc-accent)]/12 text-[var(--sc-accent)]'
                    : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1A2230] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Toggleable New 1-on-1 Chat drawer */}
        {drawerMode === 'direct' && (
          <div className="shrink-0 border-b border-[#E2E6EC] bg-[#F8FAFC] px-3.5 py-3 dark:border-[#1E2430] dark:bg-[#111620]">
            <form onSubmit={handleStartChat} className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={12}
                  value={targetNumber}
                  onChange={(e) => setTargetNumber(formatSafeNumber(e.target.value))}
                  placeholder="Enter 9 digit SafeChat number"
                  autoFocus
                  autoComplete="off"
                  className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-[#D8DEE8] bg-white px-3 py-2 font-mono text-base tracking-wider text-[#0F172A] outline-none transition-colors placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-[#94A3B8] focus:border-[var(--sc-accent)] sm:text-sm dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={busy || config.settings.maintenanceMode}
                  className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--sc-accent)] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>{busy ? '...' : 'Chat'}</span>
                </button>
              </div>
              {error && (
                <p className="text-xs font-medium text-[#DC2626]" role="alert">
                  {error}
                </p>
              )}
            </form>
          </div>
        )}

        {/* Full-height scrollable conversation / calls / starred list */}
        <div className="safechat-scroll flex-1 overflow-y-auto">
          {listFilter === 'status' ? (
            <StatusTab profile={profile} sessionToken={sessionToken} />
          ) : listFilter === 'contacts' ? (
            (() => {
              const q = searchQuery.trim().toLowerCase();
              const contacts = conversations
                .filter((c) => c.kind !== 'group')
                .filter((c) => {
                  if (!q) return true;
                  const nick = getDisplayContactName(chatPrefs, c.peerNumber, c.roomId, c.peerName).toLowerCase();
                  return (
                    nick.includes(q) ||
                    c.peerName.toLowerCase().includes(q) ||
                    c.peerNumber.toLowerCase().includes(q)
                  );
                })
                .sort((a, b) =>
                  getDisplayContactName(chatPrefs, a.peerNumber, a.roomId, a.peerName).localeCompare(
                    getDisplayContactName(chatPrefs, b.peerNumber, b.roomId, b.peerName)
                  )
                );
              return contacts.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-8 py-12 text-center">
                  <Users className="mb-2 h-6 w-6 text-[#94A3B8]" />
                  <p className="text-sm font-medium text-[#64748B] dark:text-[#94A3B8]">
                    No saved contacts yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setDrawerMode('direct')}
                    className="mt-3 rounded-xl bg-[var(--sc-accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
                  >
                    Add contact
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-[#F1F5F9] dark:divide-[#1A202C]">
                  {contacts.map((c) => {
                    const display = getDisplayContactName(chatPrefs, c.peerNumber, c.roomId, c.peerName);
                    return (
                      <li key={c.roomId} className="flex items-center gap-2.5 px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenChat({
                              roomId: c.roomId,
                              peerName: c.peerName,
                              peerNumber: c.peerNumber,
                              peerColor: c.peerColor,
                              peerAvatarUrl: c.peerAvatarUrl,
                              kind: 'direct',
                            })
                          }
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <Avatar name={display} color={c.peerColor} imageUrl={c.peerAvatarUrl} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#0F172A] dark:text-white">
                              {display}
                            </p>
                            <p className="truncate font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                              {formatSafeNumber(c.peerNumber)}
                            </p>
                          </div>
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            aria-label={`Voice call ${display}`}
                            title="Voice call"
                            onClick={() => {
                              setPendingStartCall({ roomId: c.roomId, kind: 'voice' });
                              onOpenChat({
                                roomId: c.roomId,
                                peerName: c.peerName,
                                peerNumber: c.peerNumber,
                                peerColor: c.peerColor,
                                peerAvatarUrl: c.peerAvatarUrl,
                                kind: 'direct',
                              });
                            }}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-[#475569] hover:bg-[#F1F5F9] hover:text-[var(--sc-accent)] dark:text-[#94A3B8] dark:hover:bg-[#1E2636]"
                          >
                            <Phone className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Video call ${display}`}
                            title="Video call"
                            onClick={() => {
                              setPendingStartCall({ roomId: c.roomId, kind: 'video' });
                              onOpenChat({
                                roomId: c.roomId,
                                peerName: c.peerName,
                                peerNumber: c.peerNumber,
                                peerColor: c.peerColor,
                                peerAvatarUrl: c.peerAvatarUrl,
                                kind: 'direct',
                              });
                            }}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-[#475569] hover:bg-[#F1F5F9] hover:text-[var(--sc-accent)] dark:text-[#94A3B8] dark:hover:bg-[#1E2636]"
                          >
                            <Video className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              );
            })()
          ) : listFilter === 'calls' ? (
            chatPrefs.callLogs.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-8 py-12 text-center">
                <Phone className="mb-2 h-6 w-6 text-[#94A3B8]" />
                <p className="text-sm font-medium text-[#64748B] dark:text-[#94A3B8]">
                  No recent calls yet.
                </p>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between border-b border-[#F1F5F9] px-3.5 py-2 dark:border-[#1A202C]">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                    Recent calls
                  </span>
                  <button
                    type="button"
                    onClick={() => clearCallLogs()}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2] dark:text-[#F87171] dark:hover:bg-[#2B171A]"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                </div>
                <ul>
                  {chatPrefs.callLogs.map((log) => {
                    const displayName = getDisplayContactName(chatPrefs, log.peerNumber, log.roomId, log.peerName);
                    const isMissed = log.status === 'missed' || log.status === 'declined';
                    const dur = formatDurationShort(log.durationSec);
                    return (
                      <li key={log.id}>
                        <button
                          type="button"
                          onClick={() => {
                            markRoomRead(log.roomId);
                            onOpenChat({
                              roomId: log.roomId,
                              peerName: log.peerName,
                              peerNumber: log.peerNumber,
                              peerColor: log.peerColor,
                              peerAvatarUrl: log.peerAvatarUrl,
                              kind: 'direct',
                            });
                          }}
                          className="flex h-[62px] w-full items-center gap-2.5 border-b border-[#F1F5F9] px-3 text-left transition-colors hover:bg-[#F8FAFC] dark:border-[#1A202C] dark:hover:bg-[#141A24]"
                        >
                          <Avatar name={displayName} color={log.peerColor} imageUrl={log.peerAvatarUrl} size="md" />
                          <div className="min-w-0 flex-1">
                            <p className={`truncate font-display text-[14px] font-semibold ${isMissed ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0F172A] dark:text-white'}`}>
                              {displayName}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                              {log.status === 'missed' ? (
                                <PhoneMissed className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
                              ) : log.direction === 'incoming' ? (
                                <PhoneIncoming className="h-3.5 w-3.5 shrink-0 text-[#16A34A]" />
                              ) : (
                                <PhoneOutgoing className="h-3.5 w-3.5 shrink-0 text-[var(--sc-accent)]" />
                              )}
                              <span>
                                {log.status === 'missed'
                                  ? 'Missed'
                                  : log.status === 'declined'
                                  ? 'Declined'
                                  : log.direction === 'incoming'
                                  ? 'Incoming'
                                  : 'Outgoing'}{' '}
                                {log.callKind}
                                {dur ? ` · ${dur}` : ''}
                              </span>
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-[11px] tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                              {formatTime(log.createdAt)}
                            </span>
                            {log.callKind === 'video' ? (
                              <Video className="h-4 w-4 text-[var(--sc-accent)]" />
                            ) : (
                              <Phone className="h-4 w-4 text-[var(--sc-accent)]" />
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )
          ) : listFilter === 'starred' ? (
            chatPrefs.starredMessages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-8 py-12 text-center">
                <Star className="mb-2 h-6 w-6 text-[#94A3B8]" />
                <p className="text-sm font-medium text-[#64748B] dark:text-[#94A3B8]">
                  No starred messages yet.
                </p>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Tap a message inside any chat to save it here.
                </p>
              </div>
            ) : (
              <ul>
                {chatPrefs.starredMessages.map((entry) => {
                  const displayName = getDisplayContactName(chatPrefs, entry.peerNumber, entry.roomId, entry.peerName);
                  return (
                    <li
                      key={entry.id}
                      className="flex items-start gap-2.5 border-b border-[#F1F5F9] px-3 py-2.5 transition-colors hover:bg-[#F8FAFC] dark:border-[#1A202C] dark:hover:bg-[#141A24]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const match = conversations.find((c) => c.roomId === entry.roomId);
                          markRoomRead(entry.roomId);
                          onOpenChat({
                            roomId: entry.roomId,
                            peerName: match?.peerName || entry.peerName,
                            peerNumber: match?.peerNumber || entry.peerNumber,
                            peerColor: match?.peerColor || AVATAR_COLORS[0],
                            peerAvatarUrl: match?.peerAvatarUrl,
                            kind: match?.kind === 'group' ? 'group' : 'direct',
                            memberCount: match?.memberCount,
                            inviteToken: match?.inviteToken,
                            isGroupAdmin: match?.isGroupAdmin,
                          });
                        }}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-display text-[13px] font-semibold text-[#0F172A] dark:text-white">
                            {displayName}
                          </span>
                          <span className="shrink-0 text-[11px] tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                            {formatTime(entry.createdAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[13px] text-[#475569] dark:text-[#CBD5E1]">
                          <span className="font-medium">{entry.senderName}: </span>
                          {entry.preview}
                        </p>
                      </button>
                      <button
                        type="button"
                        aria-label="Remove star"
                        title="Remove star"
                        onClick={() => toggleStarredMessage(entry)}
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#F59E0B] hover:bg-[#FEF3C7] dark:hover:bg-[#2E2412]"
                      >
                        <Star className="h-3.5 w-3.5 fill-current" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : filteredConversations.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-8 py-12 text-center">
              {conversations.length === 0 ? (
                <>
                  <p className="font-display text-sm font-semibold text-[#0F172A] dark:text-white">
                    No conversations yet
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerMode('direct');
                        setError(null);
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[var(--sc-accent)] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)]"
                    >
                      <MessageSquarePlus className="h-4 w-4" />
                      <span>New chat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerMode('group');
                        setError(null);
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#D8DEE8] bg-white px-3.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:hover:bg-[#1E2430]"
                    >
                      <Users className="h-4 w-4" />
                      <span>New group</span>
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
                  {listFilter === 'archived'
                    ? 'No archived chats.'
                    : listFilter === 'unread'
                    ? 'All caught up. No unread chats.'
                    : 'No conversations match this filter.'}
                </p>
              )}
            </div>
          ) : (
            <ul>
              {filteredConversations.map((item) => {
                const isSelected = item.roomId === activeRoomId && hasActiveChat;
                const isGroup = item.kind === 'group';
                const isPinned = chatPrefs.pinnedRooms.includes(item.roomId);
                const isMuted = chatPrefs.mutedRooms.includes(item.roomId);
                const isArchived = chatPrefs.archivedRooms.includes(item.roomId);
                const lastRead = chatPrefs.lastReadAtByRoom[item.roomId] ?? 0;
                const isUnread =
                  !isSelected &&
                  Boolean(item.lastMessageAt) &&
                  (item.lastMessageAt ?? 0) > lastRead;
                const displayName = getDisplayContactName(
                  chatPrefs,
                  item.peerNumber,
                  item.roomId,
                  item.peerName
                );
                const menuOpen = rowMenuRoomId === item.roomId;

                return (
                  <li key={item.roomId} className="relative">
                    <div
                      className={`flex h-[62px] w-full items-center gap-1.5 pl-2.5 pr-1 transition-colors sm:h-[72px] sm:pl-3.5 sm:pr-1.5 ${
                        isSelected
                          ? 'bg-[#EFF6FF] dark:bg-[#172133]'
                          : 'hover:bg-[#F8FAFC] dark:hover:bg-[#141A24]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          markRoomRead(item.roomId);
                          onOpenChat({
                            roomId: item.roomId,
                            peerName: item.peerName,
                            peerNumber: item.peerNumber,
                            peerColor: item.peerColor,
                            peerAvatarUrl: item.peerAvatarUrl,
                            kind: isGroup ? 'group' : 'direct',
                            memberCount: item.memberCount,
                            inviteToken: item.inviteToken,
                            isGroupAdmin: item.isGroupAdmin,
                          });
                        }}
                        className="flex h-full min-w-0 flex-1 items-center gap-2.5 text-left sm:gap-3"
                      >
                        <div className="relative shrink-0">
                          <Avatar
                            name={displayName}
                            color={item.peerColor}
                            imageUrl={item.peerAvatarUrl}
                            size="lg"
                          />
                          {isGroup && (
                            <span
                              className="absolute -bottom-0.5 -right-0.5 flex h-4.5 w-4.5 items-center justify-center rounded-full border-2 border-white bg-[var(--sc-accent)] text-white dark:border-[#0E131B]"
                              title="Group conversation"
                            >
                              <Users className="h-2.5 w-2.5" />
                            </span>
                          )}
                        </div>
                        <div className="flex h-full min-w-0 flex-1 flex-col justify-center border-b border-[#F1F5F9] dark:border-[#1A202C]">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="flex min-w-0 items-center gap-1 truncate font-display text-[15px] font-semibold text-[#0F172A] dark:text-white">
                              <span className="truncate">{displayName}</span>
                              {isPinned && (
                                <Pin className="h-3 w-3 shrink-0 text-[var(--sc-accent)]" aria-label="Pinned" />
                              )}
                              {isMuted && (
                                <BellOff className="h-3 w-3 shrink-0 text-[#94A3B8]" aria-label="Muted" />
                              )}
                            </p>
                            {item.lastMessageAt ? (
                              <span
                                className={`shrink-0 text-[11px] tabular-nums ${
                                  isUnread || isSelected
                                    ? 'font-semibold text-[var(--sc-accent)]'
                                    : 'text-[#64748B] dark:text-[#94A3B8]'
                                }`}
                              >
                                {formatTime(item.lastMessageAt)}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            {typingByRoom[item.roomId] ? (
                              <p className="flex min-w-0 items-center gap-1.5 truncate text-[13px] font-medium text-[var(--sc-accent)]">
                                <span className="truncate">
                                  {isGroup ? `${typingByRoom[item.roomId].userName} is typing` : 'typing'}
                                </span>
                                <span className="inline-flex shrink-0 items-center gap-0.5" aria-hidden="true">
                                  <span className="safechat-dot h-1 w-1 rounded-full bg-[var(--sc-accent)]" />
                                  <span className="safechat-dot h-1 w-1 rounded-full bg-[var(--sc-accent)]" />
                                  <span className="safechat-dot h-1 w-1 rounded-full bg-[var(--sc-accent)]" />
                                </span>
                              </p>
                            ) : chatPrefs.draftsByRoom[item.roomId] && !isSelected ? (
                              <p className="truncate text-[13px] text-[#64748B] dark:text-[#94A3B8]">
                                <span className="font-semibold text-[#DC2626] dark:text-[#F87171]">Draft: </span>
                                {chatPrefs.draftsByRoom[item.roomId]}
                              </p>
                            ) : (
                              <p
                                className={`truncate text-[13px] ${
                                  isUnread
                                    ? 'font-medium text-[#0F172A] dark:text-white'
                                    : 'text-[#64748B] dark:text-[#94A3B8]'
                                }`}
                              >
                                {item.lastMessagePreview ||
                                  (isGroup
                                    ? `${item.memberCount ?? 1} member${(item.memberCount ?? 1) === 1 ? '' : 's'}`
                                    : 'Tap to chat')}
                              </p>
                            )}
                            {isUnread && (
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--sc-accent)]"
                                aria-label="Unread message"
                              />
                            )}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Chat options for ${displayName}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRowMenuRoomId((curr) => (curr === item.roomId ? null : item.roomId));
                        }}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#64748B] transition-colors hover:bg-[#E2E8F0]/70 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E2430] dark:hover:text-white"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </div>
                    {menuOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-2 top-11 z-40 w-44 rounded-xl border border-[#E2E6EC] bg-white p-1 shadow-xl dark:border-[#242C3A] dark:bg-[#141A24]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            togglePinnedRoom(item.roomId);
                            setRowMenuRoomId(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#1E2430]"
                        >
                          <Pin className="h-3.5 w-3.5 text-[var(--sc-accent)]" />
                          <span>{isPinned ? 'Unpin chat' : 'Pin chat'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            toggleMutedRoom(item.roomId);
                            setRowMenuRoomId(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#1E2430]"
                        >
                          {isMuted ? (
                            <Bell className="h-3.5 w-3.5 text-[#16A34A]" />
                          ) : (
                            <BellOff className="h-3.5 w-3.5 text-[#64748B]" />
                          )}
                          <span>{isMuted ? 'Unmute chat' : 'Mute chat'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const key = item.peerNumber || item.roomId;
                            setNicknameTarget({
                              key,
                              fallback: item.peerName,
                              value: chatPrefs.nicknames[key] || '',
                            });
                            setRowMenuRoomId(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#1E2430]"
                        >
                          <Pencil className="h-3.5 w-3.5 text-[#64748B]" />
                          <span>Set nickname</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            toggleArchivedRoom(item.roomId);
                            setRowMenuRoomId(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#1E2430]"
                        >
                          <Archive className="h-3.5 w-3.5 text-[#64748B]" />
                          <span>{isArchived ? 'Unarchive chat' : 'Archive chat'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteConfirmTarget({
                              roomId: item.roomId,
                              name: displayName,
                              isGroup: item.kind === 'group',
                            });
                            setRowMenuRoomId(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#DC2626] hover:bg-[#FEE2E2] dark:text-[#F87171] dark:hover:bg-[#2B171A]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete chat</span>
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {listFilter !== 'status' &&
            listFilter !== 'calls' &&
            listFilter !== 'starred' &&
            searchQuery.trim().length >= 2 && (
              <div className="border-t border-[#E2E6EC] px-2 py-2 dark:border-[#1E2430]">
                <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                  {globalSearching ? 'Searching messages...' : `Messages (${globalResults.length})`}
                </p>
                {globalResults.length === 0 && !globalSearching ? (
                  <p className="px-2 py-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                    No matching messages found.
                  </p>
                ) : (
                  <ul className="space-y-0.5">
                    {globalResults.map((hit) => (
                      <li key={`${hit.roomId}:${hit.messageId}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusMessageId(hit.messageId);
                            onOpenChat({
                              roomId: hit.roomId,
                              peerName: hit.roomTitle,
                              peerNumber: hit.peerNumber || '',
                              peerColor: hit.peerAvatarColor || AVATAR_COLORS[0],
                              peerAvatarUrl: hit.peerAvatarUrl,
                              kind: hit.roomKind,
                            });
                          }}
                          className="flex w-full flex-col rounded-xl px-2.5 py-2 text-left transition hover:bg-[#F2F4F7] dark:hover:bg-[#1E2636]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-[#0F172A] dark:text-white">
                              {hit.roomTitle}
                            </span>
                            <span className="shrink-0 text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                              {formatTime(hit.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-1 text-xs text-[#475569] dark:text-[#CBD5E1]">
                            <span className="font-medium">{hit.senderName}: </span>
                            {hit.text}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
        </div>
      </aside>

      {/* Right Pane: Active chat */}
      <section
        className={`sc-canvas flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${
          hasActiveChat ? 'flex' : 'hidden md:flex'
        }`}
        style={
          !hasActiveChat
            ? getTierWallpaperStyle(
                currentPlanId ?? 'free',
                dark,
                config.settings.display?.tierWallpapersEnabled !== false
              )
            : undefined
        }
      >
        {hasActiveChat && activePeer ? (
          <MessengerClient
            key={activeRoomId}
            roomId={activeRoomId}
            activeKind={activePeer.kind}
            userId={profile.userId}
            userName={profile.username}
            avatarColor={profile.avatarColor || AVATAR_COLORS[0]}
            sessionToken={sessionToken}
            peerName={activePeer.name}
            peerNumber={activePeer.number}
            peerColor={activePeer.color}
            peerAvatarUrl={activePeer.avatarUrl}
            config={config}
            profile={profile}
            dark={dark}
            onToggleDark={onToggleDark}
            onConfigUpdate={onConfigUpdate}
            onProfileUpdate={onProfileUpdate}
            onLeave={onCloseChat}
            onDeleteConversation={() => {
              setDeleteError(null);
              setDeleteConfirmTarget({
                roomId: activeRoomId,
                name: activePeer.name,
                isGroup: activePeer.kind === 'group',
              });
            }}
            onGroupUpdated={onRefreshConversations}
            onPlanChange={onPlanChange}
            onRequestUpgrade={onRequestUpgrade}
            autoAcceptCall={autoAcceptRoomId === activeRoomId}
            onAutoAcceptHandled={() => setAutoAcceptRoomId('')}
            focusMessageId={focusMessageId}
            onFocusMessageHandled={() => setFocusMessageId(null)}
            availableConversations={conversations}
            autoStartCallKind={pendingStartCall?.roomId === activeRoomId ? pendingStartCall.kind : null}
            onAutoStartCallHandled={() => setPendingStartCall(null)}
          />
        ) : null}
      </section>

      {/* Global Incoming Call Popup (visible from any chat or list) */}
      {incomingCall && incomingCall.roomId !== activeRoomId && (
        <div
          className="fixed inset-x-2 top-2 z-[75] overflow-hidden rounded-2xl border border-[#16A34A]/35 bg-white p-3 shadow-2xl sm:inset-x-auto sm:right-4 sm:top-4 sm:w-full sm:max-w-xs sm:p-4 dark:border-[#22C55E]/35 dark:bg-[#111620]"
          role="alertdialog"
          aria-live="assertive"
          aria-label={`Incoming ${incomingCall.callKind} call from ${incomingCall.fromName}`}
        >
          <div className="flex items-center gap-3">
            <div className="relative shrink-0">
              <span className="absolute -inset-1 animate-ping rounded-full bg-[#16A34A]/25" aria-hidden="true" />
              <div className="relative">
                <Avatar
                  name={incomingCall.fromName}
                  color={incomingCall.fromColor}
                  imageUrl={incomingCall.fromAvatarUrl}
                  size="md"
                  online
                  showPresence
                />
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-sm font-bold text-[#0F172A] dark:text-white">
                {incomingCall.fromName}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-[#16A34A]">
                {incomingCall.callKind === 'video' ? (
                  <Video className="h-3.5 w-3.5 animate-pulse" />
                ) : (
                  <Phone className="h-3.5 w-3.5 animate-pulse" />
                )}
                <span>Incoming {incomingCall.callKind} call...</span>
              </p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                unlockCallAudio();
                if (inboxWsRef.current?.readyState === WebSocket.OPEN) {
                  inboxWsRef.current.send(
                    JSON.stringify({
                      type: 'call:decline_inbox',
                      roomId: incomingCall.roomId,
                    })
                  );
                }
                setIncomingCall(null);
              }}
              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#FEE2E2] px-3 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#FECACA] dark:bg-[#2B171A] dark:text-[#F87171]"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              <span>Decline</span>
            </button>
            <button
              type="button"
              onClick={() => {
                unlockCallAudio();
                const match = conversations.find((c) => c.roomId === incomingCall.roomId);
                setAutoAcceptRoomId(incomingCall.roomId);
                setIncomingCall(null);
                onOpenChat({
                  roomId: incomingCall.roomId,
                  peerName: match?.peerName || incomingCall.fromName,
                  peerNumber: match?.peerNumber || '',
                  peerColor: match?.peerColor || incomingCall.fromColor,
                  peerAvatarUrl: match?.peerAvatarUrl || incomingCall.fromAvatarUrl,
                  kind: 'direct',
                });
              }}
              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#15803D]"
            >
              {incomingCall.callKind === 'video' ? (
                <Video className="h-3.5 w-3.5" />
              ) : (
                <Phone className="h-3.5 w-3.5" />
              )}
              <span>Accept</span>
            </button>
          </div>
        </div>
      )}

      {/* Join Group via Invite Link Modal */}
      {pendingInviteToken && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl border border-[#E2E6EC] bg-white p-6 shadow-xl dark:border-[#242C3A] dark:bg-[#111620]">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#0F172A] dark:text-white">
                Group invite
              </h2>
              <button
                type="button"
                onClick={() => onClearPendingInvite?.()}
                aria-label="Close invite"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {inviteLoading ? (
              <p className="py-8 text-center text-sm text-[#64748B] dark:text-[#94A3B8]">
                Loading group details...
              </p>
            ) : invitePreview ? (
              <div className="mt-4 flex flex-col items-center text-center">
                <Avatar
                  name={invitePreview.name}
                  color={invitePreview.avatarColor}
                  imageUrl={invitePreview.avatarUrl}
                  size="lg"
                />
                <h3 className="mt-3 font-display text-base font-bold text-[#0F172A] dark:text-white">
                  {invitePreview.name}
                </h3>
                {invitePreview.description && (
                  <p className="mt-1 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
                    {invitePreview.description}
                  </p>
                )}
                <p className="mt-2 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  {invitePreview.memberCount} / {invitePreview.maxMembers} members
                </p>

                {inviteError && (
                  <p className="mt-3 text-xs font-medium text-[#DC2626]" role="alert">
                    {inviteError}
                  </p>
                )}

                {!invitePreview.inviteEnabled && !invitePreview.alreadyMember ? (
                  <p className="mt-3 text-xs font-medium text-[#D97706]">
                    Invites are currently turned off for this group.
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={joiningInvite}
                    onClick={handleAcceptInvite}
                    className="mt-5 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--sc-accent)] px-4 text-sm font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
                  >
                    <Users className="h-4 w-4" />
                    <span>
                      {joiningInvite
                        ? 'Joining...'
                        : invitePreview.alreadyMember
                        ? 'Open group'
                        : 'Join group'}
                    </span>
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-4 text-center">
                <p className="text-sm text-[#DC2626]">
                  {inviteError || 'Invite link not found.'}
                </p>
                <button
                  type="button"
                  onClick={() => onClearPendingInvite?.()}
                  className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-[#D8DEE8] px-4 text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] dark:border-[#242C3A] dark:text-white dark:hover:bg-[#1E2430]"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Custom Nickname Modal */}
      {nicknameTarget && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setNicknameTarget(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              setContactNickname(nicknameTarget.key, nicknameTarget.value);
              setNicknameTarget(null);
            }}
            className="w-full max-w-xs rounded-2xl border border-[#E2E6EC] bg-white p-4 shadow-2xl dark:border-[#242C3A] dark:bg-[#111620]"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                Set nickname
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setNicknameTarget(null)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Only you will see this name for {nicknameTarget.fallback}.
            </p>
            <input
              type="text"
              maxLength={40}
              autoFocus
              value={nicknameTarget.value}
              onChange={(e) =>
                setNicknameTarget((prev) => (prev ? { ...prev, value: e.target.value } : prev))
              }
              placeholder={nicknameTarget.fallback}
              className="mt-3 min-h-[40px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 text-base text-[#0F172A] outline-none focus:border-[var(--sc-accent)] sm:text-sm dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
            />
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setContactNickname(nicknameTarget.key, '');
                  setNicknameTarget(null);
                }}
                className="rounded-xl px-3 py-2 text-xs font-semibold text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
              >
                Reset
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[var(--sc-accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Chat Confirmation Modal */}
      {deleteConfirmTarget && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            if (!deleteBusy) setDeleteConfirmTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Delete chat confirmation"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl border border-[#E2E6EC] bg-white p-4 shadow-2xl dark:border-[#242C3A] dark:bg-[#111620]"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                {deleteConfirmTarget.isGroup ? 'Delete group chat?' : 'Delete chat?'}
              </h3>
              <button
                type="button"
                aria-label="Close"
                disabled={deleteBusy}
                onClick={() => setDeleteConfirmTarget(null)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-50 dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
              {deleteConfirmTarget.isGroup
                ? `Remove ${deleteConfirmTarget.name} from your chats and leave this group?`
                : `Remove your conversation with ${deleteConfirmTarget.name} from your chat list?`}
            </p>
            {deleteError && (
              <p className="mt-2 text-xs font-medium text-[#DC2626]" role="alert">
                {deleteError}
              </p>
            )}
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteConfirmTarget(null)}
                className="rounded-xl px-3 py-2 text-xs font-semibold text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-50 dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDeleteConversation()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#DC2626] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{deleteBusy ? 'Deleting...' : 'Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Group Modal (opened from the 3 dot menu) */}
      {drawerMode === 'group' && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => {
            if (!busy) {
              setDrawerMode('none');
              setError(null);
            }
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Create group"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateGroup}
            className="w-full max-w-sm rounded-2xl border border-[#E2E6EC] bg-white p-4 shadow-2xl dark:border-[#242C3A] dark:bg-[#111620]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--sc-accent)]/12 text-[var(--sc-accent)]">
                  <Users className="h-4 w-4" />
                </div>
                <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                  Create group
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close create group"
                disabled={busy}
                onClick={() => {
                  setDrawerMode('none');
                  setError(null);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-50 dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              People join only with your invite link.
            </p>
            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                maxLength={60}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Group name"
                autoFocus
                className="min-h-[40px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-base text-[#0F172A] outline-none transition-colors placeholder:text-sm placeholder:text-[#94A3B8] focus:border-[var(--sc-accent)] sm:text-sm dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
              />
              <input
                type="text"
                maxLength={200}
                value={groupDescription}
                onChange={(e) => setGroupDescription(e.target.value)}
                placeholder="Short description (optional)"
                className="min-h-[40px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 py-2 text-base text-[#0F172A] outline-none transition-colors placeholder:text-sm placeholder:text-[#94A3B8] focus:border-[var(--sc-accent)] sm:text-sm dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
              />
            </div>
            {error && (
              <p className="mt-2.5 text-xs font-medium text-[#DC2626]" role="alert">
                {error}
              </p>
            )}
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setDrawerMode('none');
                  setError(null);
                }}
                className="rounded-xl px-3 py-2 text-xs font-semibold text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-50 dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || config.settings.maintenanceMode || config.settings.pauseNewGroups}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-[var(--sc-accent)] px-4 text-xs font-semibold text-white transition-colors hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
              >
                <Users className="h-3.5 w-3.5" />
                <span>{busy ? 'Creating...' : 'Create group'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
