import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Copy,
  Image as ImageIcon,
  Info,
  Lock,
  LogOut,
  Megaphone,
  Moon,
  Reply,
  SendHorizontal,
  Smile,
  Sun,
  ThumbsUp,
  X,
  ArrowDown,
  ShieldAlert,
  Crown,
} from 'lucide-react';
import type {
  BroadcastBanner,
  ChatMessage,
  PlanId,
  PublicAppConfig,
  ReplyRef,
  RoomMember,
  RoomPublicState,
  ThemeId,
} from '../../shared/types';
import { THEME_PRESETS } from '../../shared/types';
import { compressImageFile, formatDateDivider, formatTime, getWsUrl, makeClientId } from '../lib/ws';
import { Avatar } from './Avatar';

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '👍'];
const EMOJI_PICKER_LIST = ['😀', '😂', '😍', '🥳', '😎', '🤔', '😅', '😭', '🙏', '🔥', '🎉', '❤️', '👍', '👏', '✨', '🚀'];

interface MessengerClientProps {
  roomId: string;
  userId: string;
  userName: string;
  avatarColor: string;
  config: PublicAppConfig;
  dark?: boolean;
  onToggleDark?: () => void;
  onConfigUpdate?: (config: PublicAppConfig) => void;
  onLeave: () => void;
  onRequestUpgrade: (suggestedPlan: PlanId, reason?: string) => void;
  onPlanChange?: (planId: PlanId) => void;
}

export function MessengerClient({
  roomId,
  userId,
  userName,
  avatarColor,
  config,
  dark = false,
  onToggleDark,
  onConfigUpdate,
  onLeave,
  onRequestUpgrade,
  onPlanChange,
}: MessengerClientProps) {
  const [connState, setConnState] = useState<'connecting' | 'connected' | 'reconnecting' | 'closed'>('connecting');
  const [roomState, setRoomState] = useState<RoomPublicState | null>(null);
  const [localBroadcast, setLocalBroadcast] = useState<BroadcastBanner | null>(config.broadcast);
  const [dismissedBroadcastId, setDismissedBroadcastId] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ReplyRef | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showInfo, setShowInfo] = useState(true);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'warning' | 'info' | 'success' } | null>(null);
  const [cooldownEndAt, setCooldownEndAt] = useState<number | null>(null);
  const [cooldownSecs, setCooldownSecs] = useState(0);
  const [pendingTempIds, setPendingTempIds] = useState<Set<string>>(() => new Set());
  const [uploadingImage, setUploadingImage] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const intentionallyClosedRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  // Sync cooldown countdown ticker
  useEffect(() => {
    if (!cooldownEndAt) {
      setCooldownSecs(0);
      return;
    }
    const tick = () => {
      const left = Math.ceil((cooldownEndAt - Date.now()) / 1000);
      if (left <= 0) {
        setCooldownEndAt(null);
        setCooldownSecs(0);
      } else {
        setCooldownSecs(left);
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [cooldownEndAt]);

  // Keep global broadcast synced when config changes
  useEffect(() => {
    if (config.broadcast && !roomState?.broadcast) {
      setLocalBroadcast(config.broadcast);
    } else if (!config.broadcast && (!roomState?.broadcast || roomState.broadcast.targetRoomId === null)) {
      setLocalBroadcast(null);
    }
  }, [config.broadcast, roomState?.broadcast]);

  // Connect WebSocket with automatic reconnect & state sync
  useEffect(() => {
    intentionallyClosedRef.current = false;
    let attempt = 0;

    function connect() {
      if (intentionallyClosedRef.current) return;
      setConnState(attempt === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(getWsUrl('/ws'));
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setConnState('connected');
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomId,
            userId,
            userName,
            avatarColor,
          })
        );
      };

      ws.onmessage = (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(event.data) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = data.type;
        if (type === 'config:updated' && data.config) {
          onConfigUpdate?.(data.config as PublicAppConfig);
          return;
        }

        if ((type === 'room:joined' || type === 'room:state') && data.room) {
          const nextRoom = data.room as RoomPublicState;
          setRoomState(nextRoom);
          setLocalBroadcast(nextRoom.broadcast);
          return;
        }

        if (type === 'message:new' && data.message) {
          const msg = data.message as ChatMessage;
          setPendingTempIds((prev) => {
            if (!prev.has(msg.id)) return prev;
            const next = new Set(prev);
            next.delete(msg.id);
            return next;
          });
          setRoomState((prev) => {
            if (!prev) return prev;
            // Idempotent create guard
            if (prev.messages.some((m) => m.id === msg.id)) return prev;
            return {
              ...prev,
              messages: [...prev.messages, msg],
            };
          });
          if (msg.senderId !== userId && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'message:read', messageId: msg.id }));
          }
          return;
        }

        if (type === 'message:deleted' && typeof data.messageId === 'string') {
          const targetId = data.messageId;
          setRoomState((prev) =>
            prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== targetId) } : prev
          );
          return;
        }

        if (type === 'message:reactions' && typeof data.messageId === 'string' && data.reactions) {
          const targetId = data.messageId;
          const nextReactions = data.reactions as Record<string, string[]>;
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.id === targetId ? { ...m, reactions: nextReactions } : m
                  ),
                }
              : prev
          );
          return;
        }

        if (type === 'typing:updated' && Array.isArray(data.typingUserIds)) {
          setRoomState((prev) =>
            prev ? { ...prev, typingUserIds: data.typingUserIds as string[] } : prev
          );
          return;
        }

        if (type === 'read:updated' && typeof data.userId === 'string' && typeof data.lastSeenMsgId === 'string') {
          const readerId = data.userId;
          const seenId = data.lastSeenMsgId;
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  members: prev.members.map((m) =>
                    m.id === readerId ? { ...m, lastSeenMsgId: seenId } : m
                  ),
                }
              : prev
          );
          return;
        }

        if (type === 'broadcast:updated') {
          setLocalBroadcast((data.broadcast as BroadcastBanner | null) ?? null);
          setDismissedBroadcastId(null);
          return;
        }

        if (type === 'plan:updated') {
          setNotice({
            text: String(data.message ?? 'Your plan was updated.'),
            tone: 'success',
          });
          return;
        }

        if (type === 'user:notice') {
          setNotice({
            text: String(data.message ?? ''),
            tone: data.tone === 'success' ? 'success' : 'warning',
          });
          return;
        }

        if (type === 'user:error') {
          const errMsg = String(data.message ?? 'Action not allowed.');
          const code = String(data.code ?? '');
          const retryAfterMs = typeof data.retryAfterMs === 'number' ? data.retryAfterMs : 0;
          if (retryAfterMs > 0) {
            setCooldownEndAt(Date.now() + retryAfterMs);
          }
          if (code === 'QUOTA' || code === 'PLAN_FEATURE' || code === 'ROOM_FULL') {
            setNotice({ text: errMsg, tone: 'warning' });
            if (config.settings.showUpgradePrompts) {
              const reqPlan = data.requiredPlan === 'business' ? 'business' : 'pro';
              onRequestUpgrade(reqPlan, errMsg);
            }
          } else {
            setNotice({ text: errMsg, tone: 'error' });
          }
          return;
        }

        if (type === 'user:kicked' || type === 'user:banned' || type === 'room:closed') {
          intentionallyClosedRef.current = true;
          setConnState('closed');
          setNotice({
            text: String(data.message ?? 'Disconnected from room.'),
            tone: 'error',
          });
        }
      };

      ws.onclose = () => {
        if (intentionallyClosedRef.current) {
          setConnState('closed');
          return;
        }
        attempt += 1;
        const delay = Math.min(8000, 1000 * Math.pow(1.4, attempt));
        setConnState('reconnecting');
        reconnectTimerRef.current = setTimeout(connect, delay);
      };
    }

    connect();

    return () => {
      intentionallyClosedRef.current = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      wsRef.current?.close();
    };
  }, [roomId, userId, userName, avatarColor]);

  // Auto-dismiss transient notices after 6s
  useEffect(() => {
    if (!notice || connState === 'closed') return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice, connState]);

  // Scroll to bottom when new messages arrive if user is near bottom
  const messages = roomState?.messages ?? [];
  const typingPeers = useMemo(() => {
    if (!roomState) return [];
    return roomState.members.filter(
      (m) => m.id !== userId && roomState.typingUserIds.includes(m.id)
    );
  }, [roomState, userId]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (shouldAutoScrollRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, typingPeers.length]);

  function handleScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distFromBottom < 90;
    shouldAutoScrollRef.current = nearBottom;
    setShowScrollBottom(!nearBottom);
  }

  function scrollToBottom() {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    shouldAutoScrollRef.current = true;
    setShowScrollBottom(false);
  }

  // Derived info
  const activeTheme = useMemo(() => {
    const id = roomState?.theme ?? config.settings.defaultTheme;
    return THEME_PRESETS.find((t) => t.id === id) ?? THEME_PRESETS[0];
  }, [roomState?.theme, config.settings.defaultTheme]);

  const members = roomState?.members ?? [];
  const selfMember = members.find((m) => m.id === userId);
  const peers = members.filter((m) => m.id !== userId);
  const primaryPeer = peers[0];
  const anyPeerOnline = peers.some((p) => p.online);

  const effectivePlanId: PlanId = useMemo(() => {
    const rank: Record<PlanId, number> = { free: 0, pro: 1, business: 2 };
    const uPlan = selfMember?.planId ?? 'free';
    const rPlan = roomState?.planId ?? 'free';
    return rank[rPlan] > rank[uPlan] ? rPlan : uPlan;
  }, [selfMember?.planId, roomState?.planId]);

  useEffect(() => {
    onPlanChange?.(effectivePlanId);
  }, [effectivePlanId, onPlanChange]);

  const activePlan = config.plans.find((p) => p.id === effectivePlanId) ?? config.plans[0];
  const isMuted = Boolean(selfMember?.mutedUntil && selfMember.mutedUntil > Date.now());
  const isRestricted = Boolean(selfMember?.restrictedFromMessaging);
  const isSubscribed = selfMember ? selfMember.isSubscribed : effectivePlanId !== 'free';
  const shouldBlurContent = Boolean(
    config.settings.blurUnpaidContent && !isSubscribed && !roomState?.paidReplyUnlocked
  );
  const composerDisabled = connState === 'closed' || Boolean(roomState?.locked) || isRestricted;
  const sharedPhotos = useMemo(
    () => messages.filter((m) => m.kind === 'image' && Boolean(m.imageData)),
    [messages]
  );

  // Latest message ID read by each peer (for mini avatar receipts)
  const seenByMsgId = useMemo(() => {
    const map = new Map<string, RoomMember[]>();
    for (const peer of peers) {
      if (!peer.lastSeenMsgId) continue;
      const list = map.get(peer.lastSeenMsgId) ?? [];
      list.push(peer);
      map.set(peer.lastSeenMsgId, list);
    }
    return map;
  }, [peers]);

  const lastOwnMsgId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].senderId === userId && messages[i].kind !== 'system') {
        return messages[i].id;
      }
    }
    return null;
  }, [messages, userId]);

  function sendTyping(isTyping: boolean) {
    if (isTypingRef.current === isTyping) return;
    isTypingRef.current = isTyping;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'typing:set', isTyping }));
    }
  }

  function handleDraftChange(val: string) {
    setDraft(val);
    if (val.trim().length > 0) {
      sendTyping(true);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => sendTyping(false), 1800);
    } else {
      sendTyping(false);
    }
  }

  function sendPayload(kind: 'text' | 'image' | 'like', text: string, imageData?: string) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setNotice({ text: 'Reconnecting to server — please wait a moment.', tone: 'warning' });
      return;
    }
    const id = makeClientId('msg');
    setPendingTempIds((prev) => new Set(prev).add(id));
    shouldAutoScrollRef.current = true;

    ws.send(
      JSON.stringify({
        id,
        type: 'message:send',
        kind,
        text,
        imageData,
        replyTo: replyTo ?? undefined,
      })
    );
    setReplyTo(null);
    sendTyping(false);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (composerDisabled) return;
    if (!draft.trim()) {
      sendPayload('like', '👍');
      return;
    }
    const text = draft.trim();
    setDraft('');
    setShowEmojiPicker(false);
    sendPayload('text', text);
    inputRef.current?.focus();
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!config.settings.imageUploadsEnabled) {
      setNotice({ text: 'Image uploads are currently disabled by the admin.', tone: 'warning' });
      return;
    }
    if (!activePlan.allowImages) {
      if (config.settings.showUpgradePrompts) {
        onRequestUpgrade('pro', `Photo sharing requires Pro or Business (current plan: ${activePlan.name}).`);
      } else {
        setNotice({ text: 'Photo sharing is not included in your current plan.', tone: 'warning' });
      }
      return;
    }

    setUploadingImage(true);
    try {
      const compressed = await compressImageFile(file, config.rateLimits.maxImageKB);
      sendPayload('image', '', compressed);
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'Could not prepare that image.',
        tone: 'error',
      });
    } finally {
      setUploadingImage(false);
    }
  }

  function handleReact(messageId: string, emoji: string) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'message:react', messageId, emoji }));
    setActiveReactionMsgId(null);
  }

  function handleThemeSelect(themeId: ThemeId) {
    if (themeId !== 'messenger' && !activePlan.allowCustomThemes) {
      if (config.settings.showUpgradePrompts) {
        onRequestUpgrade('pro', 'Custom Messenger themes are unlocked on Pro and Business.');
      } else {
        setNotice({ text: 'Custom themes require Pro or Business.', tone: 'warning' });
      }
      return;
    }
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'theme:update', theme: themeId }));
    }
  }

  function handleCopyInvite() {
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomId)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  const activeBroadcast =
    localBroadcast && localBroadcast.id !== dismissedBroadcastId ? localBroadcast : null;

  const headerTitle =
    peers.length === 1
      ? primaryPeer.name
      : peers.length > 1
      ? `${primaryPeer.name} + ${peers.length - 1}`
      : `Room ${roomId}`;

  const headerSubtitle =
    connState === 'reconnecting'
      ? 'Reconnecting...'
      : connState === 'connecting'
      ? 'Connecting...'
      : connState === 'closed'
      ? 'Disconnected'
      : roomState?.locked
      ? 'Room locked (read-only)'
      : typingPeers.length > 0
      ? 'Typing...'
      : peers.length === 0
      ? 'Waiting for someone to join'
      : anyPeerOnline
      ? 'Active now'
      : 'Offline';

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-white dark:bg-[#0B0D10]">
      {/* Main Messenger Conversation Pane */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Sticky Messenger Header (56px) */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#E4E6EB] bg-white/95 px-3 backdrop-blur-sm dark:border-[#2A2E35] dark:bg-[#111318]/95">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onLeave}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] dark:text-[#F0F2F5] dark:hover:bg-[#23272F]"
              aria-label="Back to room entry"
              title="Leave room"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <Avatar
              name={primaryPeer ? primaryPeer.name : roomId}
              color={primaryPeer ? primaryPeer.avatarColor : activeTheme.primary}
              size="md"
              online={anyPeerOnline}
              showPresence={peers.length > 0}
            />
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold leading-tight text-[#1C1E21] dark:text-white">
                {headerTitle}
              </p>
              <p
                className={`truncate text-[11px] leading-tight ${
                  roomState?.locked
                    ? 'text-[#DC2626]'
                    : typingPeers.length > 0
                    ? 'font-medium text-[#0084FF]'
                    : anyPeerOnline
                    ? 'text-[#16A34A]'
                    : 'text-[#65676B] dark:text-[#A0A6AE]'
                }`}
              >
                {headerSubtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onToggleDark && (
              <button
                type="button"
                onClick={onToggleDark}
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
                aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                title={dark ? 'Light mode' : 'Dark mode'}
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyInvite}
              className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
              style={{ color: copiedLink ? '#16A34A' : activeTheme.primary }}
              title="Copy invite link"
              aria-label="Copy invite link"
            >
              {copiedLink ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowInfo((s) => !s)}
              className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
              style={{ color: showInfo ? activeTheme.primary : undefined }}
              title="Room info"
              aria-label="Toggle room info"
            >
              <Info className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Admin Broadcast Banner */}
        {activeBroadcast && (
          <div
            className={`flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2 text-xs font-medium ${
              activeBroadcast.tone === 'warning'
                ? 'border-[#D97706]/30 bg-[#D97706]/10 text-[#92400E] dark:text-[#FBBF24]'
                : activeBroadcast.tone === 'promo'
                ? 'border-[#0084FF]/30 bg-[#0084FF]/10 text-[#005CC5] dark:text-[#60A5FA]'
                : 'border-[#E4E6EB] bg-[#F0F2F5] text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#E5E7EB]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Megaphone className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{activeBroadcast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setDismissedBroadcastId(activeBroadcast.id)}
              className="shrink-0 rounded p-1 opacity-75 hover:opacity-100"
              aria-label="Dismiss announcement"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Partial Blur Unlock Notice Bar for Unsubscribed Users */}
        {shouldBlurContent && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#0084FF]/25 bg-[#0084FF]/8 px-3.5 py-2 text-xs dark:border-[#0084FF]/30 dark:bg-[#0084FF]/15">
            <div className="flex min-w-0 items-center gap-2 text-[#1C1E21] dark:text-[#F0F2F5]">
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#0084FF]" />
              <span className="truncate font-medium">
                Room messages are partially blurred until you subscribe.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onRequestUpgrade('pro', 'Subscribe to view room messages clearly and unlock all features.')}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0084FF] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#0073E0]"
            >
              <Crown className="h-3 w-3" />
              <span>Subscribe to unlock</span>
            </button>
          </div>
        )}

        {/* Messages Stream */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="safechat-scroll relative flex-1 overflow-y-auto px-3 py-4 sm:px-4"
        >
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <Avatar
                name={primaryPeer ? primaryPeer.name : roomId}
                color={primaryPeer ? primaryPeer.avatarColor : activeTheme.primary}
                size="lg"
              />
              <h3 className="mt-3 font-display text-base font-bold text-[#1C1E21] dark:text-white">
                {primaryPeer ? primaryPeer.name : `Room ${roomId}`}
              </h3>
              <p className="mt-1 max-w-xs text-xs text-[#65676B] dark:text-[#A0A6AE]">
                {peers.length === 0
                  ? 'Share the invite link to start texting in real time.'
                  : 'Say hi or tap the thumbs-up button below to start the conversation.'}
              </p>
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E4E6EB] bg-white px-3.5 text-xs font-semibold text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-white dark:hover:bg-[#23272F]"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span className="font-mono">{roomId}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              {messages.map((msg, idx) => {
                const prev = idx > 0 ? messages[idx - 1] : null;
                const next = idx < messages.length - 1 ? messages[idx + 1] : null;

                const showDateDivider = !prev || msg.createdAt - prev.createdAt > 10 * 60_000;

                if (msg.kind === 'system') {
                  return (
                    <div key={msg.id} className="my-3 flex flex-col items-center">
                      {showDateDivider && (
                        <span className="mb-2 text-[11px] font-medium text-[#65676B] dark:text-[#8E95A0]">
                          {formatDateDivider(msg.createdAt)}
                        </span>
                      )}
                      <div className="max-w-[85%] text-center text-xs text-[#65676B] dark:text-[#9CA3AF]">
                        {msg.text}
                      </div>
                    </div>
                  );
                }

                const isOwn = msg.senderId === userId;
                const sameAsPrev =
                  prev &&
                  prev.kind !== 'system' &&
                  prev.senderId === msg.senderId &&
                  msg.createdAt - prev.createdAt <= 3 * 60_000;
                const sameAsNext =
                  next &&
                  next.kind !== 'system' &&
                  next.senderId === msg.senderId &&
                  next.createdAt - msg.createdAt <= 3 * 60_000;

                const bubbleRadius = isOwn
                  ? `${sameAsPrev ? 'rounded-tr-md' : 'rounded-tr-[20px]'} ${sameAsNext ? 'rounded-br-md' : 'rounded-br-[20px]'} rounded-l-[20px]`
                  : `${sameAsPrev ? 'rounded-tl-md' : 'rounded-tl-[20px]'} ${sameAsNext ? 'rounded-bl-md' : 'rounded-bl-[20px]'} rounded-r-[20px]`;

                const reactionEntries = Object.entries(msg.reactions ?? {}).filter(([, list]) => list.length > 0);
                const seenPeers = seenByMsgId.get(msg.id) ?? [];
                const isPending = pendingTempIds.has(msg.id);

                return (
                  <div key={msg.id} className={sameAsPrev ? 'mt-0.5' : 'mt-2.5'}>
                    {showDateDivider && (
                      <div className="my-3 text-center text-[11px] font-medium text-[#65676B] dark:text-[#8E95A0]">
                        {formatDateDivider(msg.createdAt)}
                      </div>
                    )}

                    {/* Sender name for group incoming chats */}
                    {!isOwn && !sameAsPrev && peers.length > 1 && (
                      <p className="mb-0.5 ml-10 text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">
                        {msg.senderName}
                      </p>
                    )}

                    <div
                      className={`group safechat-msg-enter flex items-end gap-2 ${
                        isOwn ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {/* Incoming peer avatar aligned to last message in group */}
                      {!isOwn && (
                        <div className="w-7 shrink-0">
                          {!sameAsNext && (
                            <Avatar name={msg.senderName} color={msg.senderColor} size="sm" />
                          )}
                        </div>
                      )}

                      {/* Hover action buttons (Left of own bubbles) */}
                      {isOwn && (
                        <div className="hidden items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 sm:flex">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveReactionMsgId((curr) => (curr === msg.id ? null : msg.id))
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
                            aria-label="React to message"
                          >
                            <Smile className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReplyTo({
                                id: msg.id,
                                senderName: msg.senderName,
                                preview: msg.kind === 'image' ? 'Photo' : msg.text.slice(0, 60),
                              })
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
                            aria-label="Reply to message"
                          >
                            <Reply className="h-4 w-4" />
                          </button>
                        </div>
                      )}

                      <div className={`relative flex max-w-[76%] flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                        {/* Reply quote preview */}
                        {msg.replyTo && (
                          <div className="mb-1 max-w-full rounded-xl bg-[#F0F2F5]/80 px-2.5 py-1 text-[11px] text-[#65676B] dark:bg-[#1C1F26] dark:text-[#A0A6AE]">
                            <span className="font-semibold">{msg.replyTo.senderName}: </span>
                            <span className="truncate">{msg.replyTo.preview}</span>
                          </div>
                        )}

                        {/* Bubble content */}
                        {msg.kind === 'like' ? (
                          <button
                            type="button"
                            disabled={shouldBlurContent}
                            onClick={() =>
                              !shouldBlurContent && setActiveReactionMsgId((c) => (c === msg.id ? null : msg.id))
                            }
                            className={`select-none px-1 py-0.5 text-4xl leading-none transition-transform ${
                              shouldBlurContent ? 'blur-[6px] opacity-80' : 'hover:scale-110'
                            }`}
                            title={shouldBlurContent ? 'Subscribe to view clearly' : formatTime(msg.createdAt)}
                          >
                            👍
                          </button>
                        ) : msg.kind === 'image' && msg.imageData ? (
                          <button
                            type="button"
                            disabled={shouldBlurContent}
                            onClick={() => !shouldBlurContent && setLightboxImage(msg.imageData ?? null)}
                            className={`overflow-hidden border border-[#E4E6EB] dark:border-[#2A2E35] ${bubbleRadius}`}
                            title={shouldBlurContent ? 'Subscribe to view clearly' : formatTime(msg.createdAt)}
                          >
                            <img
                              src={msg.imageData}
                              alt={msg.text || `Photo from ${msg.senderName}`}
                              referrerPolicy="no-referrer"
                              className={`max-h-64 w-auto max-w-[260px] object-cover transition-all ${
                                shouldBlurContent ? 'scale-105 blur-[10px] opacity-85 select-none' : ''
                              }`}
                            />
                          </button>
                        ) : (
                          <div
                            onClick={() =>
                              !shouldBlurContent && setActiveReactionMsgId((c) => (c === msg.id ? null : msg.id))
                            }
                            title={shouldBlurContent ? 'Subscribe to view clearly' : formatTime(msg.createdAt)}
                            className={`whitespace-pre-wrap break-words px-3.5 py-2 text-[14.5px] leading-[1.42] transition-all ${bubbleRadius} ${
                              shouldBlurContent ? 'cursor-default select-none' : 'cursor-pointer'
                            } ${
                              isOwn
                                ? 'text-white'
                                : 'bg-[#F0F2F5] text-[#1C1E21] dark:bg-[#1F232B] dark:text-[#F0F2F5]'
                            }`}
                            style={
                              isOwn
                                ? {
                                    backgroundImage: `linear-gradient(135deg, ${activeTheme.gradientFrom}, ${activeTheme.gradientTo})`,
                                  }
                                : undefined
                            }
                          >
                            <span className={shouldBlurContent ? 'blur-[5px] opacity-85' : ''}>
                              {msg.text}
                              {msg.moderated && (
                                <span className="ml-1.5 text-[10px] opacity-75">(filtered)</span>
                              )}
                            </span>
                          </div>
                        )}

                        {/* Quick reaction popover */}
                        {activeReactionMsgId === msg.id && (
                          <div
                            className={`absolute -top-10 z-20 flex items-center gap-0.5 rounded-full border border-[#E4E6EB] bg-white px-1.5 py-1 shadow-lg dark:border-[#2A2E35] dark:bg-[#1B1F27] ${
                              isOwn ? 'right-0' : 'left-0'
                            }`}
                          >
                            {QUICK_REACTIONS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleReact(msg.id, emoji)}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-base transition-transform hover:scale-125"
                                aria-label={`React with ${emoji}`}
                              >
                                {emoji}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                setReplyTo({
                                  id: msg.id,
                                  senderName: msg.senderName,
                                  preview: msg.kind === 'image' ? 'Photo' : msg.text.slice(0, 60),
                                });
                                setActiveReactionMsgId(null);
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#2A2E35]"
                              aria-label="Reply"
                            >
                              <Reply className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}

                        {/* Applied reactions */}
                        {reactionEntries.length > 0 && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            {reactionEntries.map(([emoji, users]) => {
                              const reacted = users.includes(userId);
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => handleReact(msg.id, emoji)}
                                  className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[11px] shadow-xs transition-colors ${
                                    reacted
                                      ? 'border-[#0084FF]/40 bg-[#0084FF]/10 text-[#0084FF]'
                                      : 'border-[#E4E6EB] bg-white text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-[#F0F2F5]'
                                  }`}
                                >
                                  <span>{emoji}</span>
                                  {users.length > 1 && <span className="tabular-nums">{users.length}</span>}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Hover action buttons (Right of incoming bubbles) */}
                      {!isOwn && (
                        <div className="hidden items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 sm:flex">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveReactionMsgId((curr) => (curr === msg.id ? null : msg.id))
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
                            aria-label="React to message"
                          >
                            <Smile className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReplyTo({
                                id: msg.id,
                                senderName: msg.senderName,
                                preview: msg.kind === 'image' ? 'Photo' : msg.text.slice(0, 60),
                              })
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
                            aria-label="Reply to message"
                          >
                            <Reply className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Delivery / Seen receipts */}
                    {(seenPeers.length > 0 || (isOwn && msg.id === lastOwnMsgId)) && (
                      <div className={`mt-0.5 flex items-center gap-1 pr-1 ${isOwn ? 'justify-end' : 'justify-start pl-9'}`}>
                        {seenPeers.length > 0 ? (
                          <div className="flex items-center gap-0.5" title={`Seen by ${seenPeers.map((p) => p.name).join(', ')}`}>
                            {seenPeers.slice(0, 3).map((peer) => (
                              <Avatar key={peer.id} name={peer.name} color={peer.avatarColor} size="xs" />
                            ))}
                          </div>
                        ) : isOwn && msg.id === lastOwnMsgId ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-[#65676B] dark:text-[#8E95A0]">
                            {isPending ? (
                              <>
                                <Check className="h-3 w-3" /> Sending
                              </>
                            ) : (
                              <>
                                <CheckCheck className="h-3 w-3 text-[#0084FF]" /> Delivered
                              </>
                            )}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Typing indicator bubble */}
              {typingPeers.length > 0 && (
                <div className="mt-2.5 flex items-end gap-2">
                  <Avatar name={typingPeers[0].name} color={typingPeers[0].avatarColor} size="sm" />
                  <div className="flex items-center gap-1 rounded-2xl rounded-bl-sm bg-[#F0F2F5] px-4 py-3 dark:bg-[#1F232B]">
                    <span className="safechat-dot h-2 w-2 rounded-full bg-[#65676B] dark:bg-[#A0A6AE]" />
                    <span className="safechat-dot h-2 w-2 rounded-full bg-[#65676B] dark:bg-[#A0A6AE]" />
                    <span className="safechat-dot h-2 w-2 rounded-full bg-[#65676B] dark:bg-[#A0A6AE]" />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Jump to newest button */}
          {showScrollBottom && (
            <button
              type="button"
              onClick={scrollToBottom}
              className="sticky bottom-2 left-1/2 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-[#E4E6EB] bg-white text-[#1C1E21] shadow-md transition-transform hover:scale-105 dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white"
              aria-label="Scroll to latest message"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Transient status / rate-limit / moderation notice */}
        {(notice || cooldownSecs > 0 || roomState?.locked || isRestricted || isMuted) && (
          <div className="shrink-0 border-t border-[#E4E6EB] bg-[#F8F9FB] px-3.5 py-2 text-xs dark:border-[#2A2E35] dark:bg-[#14171D]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {roomState?.locked || isRestricted ? (
                  <Lock className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" />
                ) : (
                  <ShieldAlert
                    className={`h-3.5 w-3.5 shrink-0 ${
                      notice?.tone === 'success'
                        ? 'text-[#16A34A]'
                        : notice?.tone === 'warning' || cooldownSecs > 0
                        ? 'text-[#D97706]'
                        : 'text-[#DC2626]'
                    }`}
                  />
                )}
                <span className="truncate font-medium text-[#1C1E21] dark:text-[#E5E7EB]">
                  {notice?.text
                    ? notice.text
                    : roomState?.locked
                    ? 'This room is locked (read-only) by the administrator.'
                    : isRestricted
                    ? 'You are restricted from sending messages by the administrator.'
                    : isMuted
                    ? 'You are temporarily muted by moderation.'
                    : `Rate limit cooldown: wait ${cooldownSecs}s before sending.`}
                </span>
              </div>
              {notice && connState !== 'closed' && (
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="shrink-0 text-[#65676B] hover:text-[#1C1E21] dark:hover:text-white"
                  aria-label="Close notice"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Reply preview bar */}
        {replyTo && (
          <div className="flex shrink-0 items-center justify-between border-t border-[#E4E6EB] bg-[#F8F9FB] px-4 py-2 text-xs dark:border-[#2A2E35] dark:bg-[#14171D]">
            <div className="min-w-0">
              <p className="font-semibold text-[#1C1E21] dark:text-white">Replying to {replyTo.senderName}</p>
              <p className="truncate text-[#65676B] dark:text-[#A0A6AE]">{replyTo.preview}</p>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#65676B] hover:bg-[#E4E6EB] dark:hover:bg-[#23272F]"
              aria-label="Cancel reply"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Emoji Picker Popover */}
        {showEmojiPicker && (
          <div className="flex shrink-0 flex-wrap items-center gap-1 border-t border-[#E4E6EB] bg-white px-3 py-2 dark:border-[#2A2E35] dark:bg-[#14171D]">
            {EMOJI_PICKER_LIST.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  handleDraftChange(draft + em);
                  inputRef.current?.focus();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-lg transition-colors hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {/* Messenger Composer */}
        <form
          onSubmit={handleSubmit}
          className="flex shrink-0 items-center gap-1.5 border-t border-[#E4E6EB] bg-white px-2.5 py-2 dark:border-[#2A2E35] dark:bg-[#111318]"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileSelect}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploadingImage || composerDisabled}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] disabled:opacity-40 dark:hover:bg-[#23272F]"
            style={{ color: activeTheme.primary }}
            title={activePlan.allowImages ? 'Send photo' : 'Photo sharing (Pro)'}
            aria-label="Attach photo"
          >
            <ImageIcon className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={composerDisabled}
            onClick={() => setShowEmojiPicker((s) => !s)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] disabled:opacity-40 dark:hover:bg-[#23272F]"
            style={{ color: activeTheme.primary }}
            aria-label="Toggle emoji picker"
          >
            <Smile className="h-5 w-5" />
          </button>

          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            maxLength={config.rateLimits.maxMessageLength}
            disabled={composerDisabled}
            placeholder={
              connState === 'closed'
                ? 'Disconnected'
                : roomState?.locked
                ? 'Room locked'
                : isRestricted
                ? 'Messaging restricted by admin'
                : cooldownSecs > 0
                ? `Wait ${cooldownSecs}s...`
                : 'Aa'
            }
            className="min-h-[40px] min-w-0 flex-1 rounded-full bg-[#F0F2F5] px-4 text-sm text-[#1C1E21] outline-none transition-colors placeholder:text-[#65676B] focus:ring-2 focus:ring-[#0084FF]/30 disabled:opacity-60 dark:bg-[#1F232B] dark:text-white dark:placeholder:text-[#8E95A0]"
          />

          <button
            type="submit"
            disabled={composerDisabled || (cooldownSecs > 0 && draft.trim().length > 0)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-transform hover:bg-[#F0F2F5] active:scale-95 disabled:opacity-40 dark:hover:bg-[#23272F]"
            style={{ color: activeTheme.primary }}
            aria-label={draft.trim() ? 'Send message' : 'Send thumbs up'}
          >
            {draft.trim() ? (
              <SendHorizontal className="h-5 w-5" />
            ) : (
              <ThumbsUp className="h-5 w-5" />
            )}
          </button>
        </form>
      </div>

      {/* Desktop Right Info Panel / Mobile Slide-Over */}
      {showInfo && (
        <aside className="safechat-scroll absolute inset-y-0 right-0 z-30 flex w-72 shrink-0 flex-col border-l border-[#E4E6EB] bg-white p-5 shadow-lg lg:static lg:shadow-none dark:border-[#2A2E35] dark:bg-[#111318]">
          <div className="flex items-center justify-between lg:justify-center">
            <span className="font-display text-xs font-semibold text-[#65676B] lg:hidden dark:text-[#A0A6AE]">
              Room Info
            </span>
            <button
              type="button"
              onClick={() => setShowInfo(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] lg:hidden dark:hover:bg-[#23272F]"
              aria-label="Close room info"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-col items-center text-center">
            <Avatar
              name={primaryPeer ? primaryPeer.name : roomId}
              color={primaryPeer ? primaryPeer.avatarColor : activeTheme.primary}
              size="lg"
              online={anyPeerOnline}
              showPresence={peers.length > 0}
            />
            <h3 className="mt-3 font-display text-base font-bold text-[#1C1E21] dark:text-white">
              {headerTitle}
            </h3>
            <p className="mt-0.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">
              Code <span className="font-mono font-semibold text-[#1C1E21] dark:text-white">{roomId}</span>
            </p>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#F0F2F5] px-3.5 text-xs font-semibold text-[#1C1E21] transition-colors hover:bg-[#E4E6EB] dark:bg-[#1F232B] dark:text-white dark:hover:bg-[#2A2F3A]"
            >
              {copiedLink ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedLink ? 'Invite copied' : 'Copy invite link'}</span>
            </button>
          </div>

          {/* Plan & Quota section */}
          <div className="mt-6 border-t border-[#E4E6EB] pt-4 dark:border-[#2A2E35]">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#1C1E21] dark:text-white">Plan</span>
              <span className="font-medium text-[#0084FF]">{activePlan.name}</span>
            </div>
            {roomState?.paidReplyUnlocked && (
              <p className="mt-1.5 text-[11px] leading-snug text-[#16A34A]">
                {roomState.sponsorUserId === userId
                  ? 'Your paid plan unlocks free replies for the other person in this room.'
                  : `Replies unlocked by ${roomState.sponsorUserName ?? 'paid member'}'s plan.`}
              </p>
            )}
            <div className="mt-2">
              <div className="flex items-center justify-between text-[11px] text-[#65676B] tabular-nums dark:text-[#A0A6AE]">
                <span>Daily messages</span>
                <span>
                  {selfMember?.messagesSentToday ?? 0} /{' '}
                  {activePlan.dailyMessageLimit === 0 ? '∞' : activePlan.dailyMessageLimit}
                </span>
              </div>
              {activePlan.dailyMessageLimit > 0 && (
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F0F2F5] dark:bg-[#23272F]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(((selfMember?.messagesSentToday ?? 0) / activePlan.dailyMessageLimit) * 100)
                      )}%`,
                      backgroundColor: activeTheme.primary,
                    }}
                  />
                </div>
              )}
            </div>
            {effectivePlanId !== 'business' && (
              <button
                type="button"
                onClick={() => onRequestUpgrade(effectivePlanId === 'free' ? 'pro' : 'business')}
                className="mt-3 flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#0084FF]/30 bg-[#0084FF]/10 px-3 text-xs font-semibold text-[#0084FF] transition-colors hover:bg-[#0084FF]/15"
              >
                <Crown className="h-3.5 w-3.5" />
                <span>Upgrade Plan</span>
              </button>
            )}
          </div>

          {/* Chat Theme Swatches */}
          <div className="mt-5 border-t border-[#E4E6EB] pt-4 dark:border-[#2A2E35]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#1C1E21] dark:text-white">Chat Theme</span>
              {!activePlan.allowCustomThemes && (
                <span className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">Pro</span>
              )}
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              {THEME_PRESETS.map((preset) => {
                const selected = preset.id === activeTheme.id;
                const locked = preset.id !== 'messenger' && !activePlan.allowCustomThemes;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleThemeSelect(preset.id)}
                    title={locked ? `${preset.name} (Upgrade to unlock)` : preset.name}
                    className={`relative h-8 w-8 rounded-full transition-transform ${
                      selected ? 'scale-110 ring-2 ring-[#1C1E21] ring-offset-2 dark:ring-white dark:ring-offset-[#111318]' : 'hover:scale-105'
                    } ${locked ? 'opacity-55' : ''}`}
                    style={{ backgroundImage: `linear-gradient(135deg, ${preset.gradientFrom}, ${preset.gradientTo})` }}
                    aria-label={`Select theme ${preset.name}`}
                  >
                    {locked && (
                      <Lock className="absolute inset-0 m-auto h-3 w-3 text-white drop-shadow-xs" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Participants */}
          <div className="mt-5 border-t border-[#E4E6EB] pt-4 dark:border-[#2A2E35]">
            <span className="text-xs font-semibold text-[#1C1E21] dark:text-white">
              People ({members.length})
            </span>
            <ul className="mt-2.5 space-y-2">
              {members.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar name={m.name} color={m.avatarColor} size="sm" online={m.online} showPresence />
                    <span className="truncate font-medium text-[#1C1E21] dark:text-white">
                      {m.name} {m.id === userId ? '(You)' : ''}
                    </span>
                  </div>
                  <span className="shrink-0 text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                    {m.online ? 'Active' : 'Offline'}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Shared Photos */}
          <div className="mt-5 border-t border-[#E4E6EB] pt-4 dark:border-[#2A2E35]">
            <span className="text-xs font-semibold text-[#1C1E21] dark:text-white">
              Shared Photos ({sharedPhotos.length})
            </span>
            {sharedPhotos.length === 0 ? (
              <p className="mt-1.5 text-xs text-[#65676B] dark:text-[#A0A6AE]">No photos shared yet.</p>
            ) : (
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {sharedPhotos.slice(-6).map((photo) => (
                  <button
                    key={photo.id}
                    type="button"
                    disabled={shouldBlurContent}
                    onClick={() => !shouldBlurContent && setLightboxImage(photo.imageData ?? null)}
                    className="aspect-square overflow-hidden rounded-lg border border-[#E4E6EB] dark:border-[#2A2E35]"
                  >
                    <img
                      src={photo.imageData}
                      alt="Shared photo"
                      referrerPolicy="no-referrer"
                      className={`h-full w-full object-cover ${
                        shouldBlurContent ? 'scale-105 blur-[8px] opacity-85 select-none' : ''
                      }`}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-auto pt-6">
            <button
              type="button"
              onClick={onLeave}
              className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-[#E4E6EB] px-3 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#DC2626]/10 dark:border-[#2A2E35]"
            >
              <LogOut className="h-4 w-4" />
              <span>Leave Room</span>
            </button>
          </div>
        </aside>
      )}

      {/* Photo Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="Close photo preview"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Full size chat attachment"
            referrerPolicy="no-referrer"
            className="max-h-[88vh] max-w-[92vw] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
