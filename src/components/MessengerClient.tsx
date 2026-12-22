import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Image as ImageIcon,
  Lock,
  Megaphone,
  Mic,
  MicOff,
  Moon,
  Phone,
  PhoneOff,
  Reply,
  SendHorizontal,
  Smile,
  Sun,
  ThumbsUp,
  Video,
  VideoOff,
  X,
  ArrowDown,
  ShieldAlert,
  Crown,
  Info,
  Link2,
  RefreshCw,
  Trash2,
  Users,
  ZoomIn,
  MonitorPlay,
  SlidersHorizontal,
  FlipHorizontal2,
  Film,
  Play,
  Pause,
  RectangleHorizontal,
  RectangleVertical,
  RotateCcw,
} from 'lucide-react';
import type {
  BroadcastBanner,
  ChatMessage,
  ConversationKind,
  PlanId,
  PublicAppConfig,
  ReplyRef,
  RoomMember,
  RoomPublicState,
  UserProfile,
} from '../../shared/types';
import { THEME_PRESETS, formatSafeNumber, getEffectiveMediaPermissions } from '../../shared/types';
import { compressImageFile, formatDateDivider, formatTime, getWsUrl, makeClientId } from '../lib/ws';
import { startIncomingRingtone, startRingbackTone, unlockCallAudio } from '../lib/callTone';
import {
  isPageInBackground,
  showBackgroundCallNotification,
  startCallTitleFlash,
} from '../lib/pushAlerts';
import { Avatar } from './Avatar';
import {
  acquireCallStream,
  detectVirtualCamera,
  formatDeviceLabel,
  hasCustomCameraOrVideoPrefs,
  isCameraObsActivated,
  listMediaDevices,
  loadMediaPrefs,
  requestDeviceLabelsPermission,
  saveMediaPrefs,
  swapStreamAudioTrack,
  swapStreamToUploadedVideo,
  swapStreamVideoTrack,
  type UploadedVideoController,
  type VideoOrientation,
} from '../lib/mediaDevices';
import { loadUploadedVideoMeta, type SavedVideoMeta } from '../lib/videoSourceStore';

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '👍'];
const EMOJI_PICKER_LIST = ['😀', '😂', '😍', '🥳', '😎', '🤔', '😅', '😭', '🙏', '🔥', '🎉', '❤️', '👍', '👏', '✨', '🚀'];

interface MessengerClientProps {
  roomId: string;
  activeKind?: ConversationKind;
  userId: string;
  userName: string;
  avatarColor: string;
  sessionToken: string;
  peerName?: string;
  peerNumber?: string;
  peerColor?: string;
  peerAvatarUrl?: string;
  config: PublicAppConfig;
  profile?: UserProfile;
  dark?: boolean;
  onToggleDark?: () => void;
  onConfigUpdate?: (config: PublicAppConfig) => void;
  onProfileUpdate?: (profile: UserProfile) => void;
  onLeave: () => void;
  onGroupUpdated?: () => void;
  onRequestUpgrade: (suggestedPlan: PlanId, reason?: string) => void;
  onPlanChange?: (planId: PlanId) => void;
  autoAcceptCall?: boolean;
  onAutoAcceptHandled?: () => void;
}

export function MessengerClient({
  roomId,
  activeKind,
  userId,
  userName,
  avatarColor,
  sessionToken,
  peerName,
  peerNumber,
  peerColor,
  peerAvatarUrl,
  config,
  profile,
  dark = false,
  onToggleDark,
  onConfigUpdate,
  onProfileUpdate,
  onLeave,
  onGroupUpdated,
  onRequestUpgrade,
  onPlanChange,
  autoAcceptCall = false,
  onAutoAcceptHandled,
}: MessengerClientProps) {
  const mediaPerms = useMemo(
    () => getEffectiveMediaPermissions(profile, config.settings),
    [profile, config.settings]
  );
  const mediaPermsRef = useRef(mediaPerms);
  mediaPermsRef.current = mediaPerms;
  const allowCameraEffects = profile?.privacy?.allowCameraEffects !== false;
  const typingEnabled = profile?.privacy?.typingIndicators !== false;
  const protectCallIp = profile?.privacy?.protectCallIp === true;
  const [connState, setConnState] = useState<'connecting' | 'connected' | 'reconnecting' | 'closed'>('connecting');
  const [roomState, setRoomState] = useState<RoomPublicState | null>(null);
  const [localBroadcast, setLocalBroadcast] = useState<BroadcastBanner | null>(config.broadcast);
  const [dismissedBroadcastId, setDismissedBroadcastId] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ReplyRef | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [editGroupTitle, setEditGroupTitle] = useState('');
  const [editGroupDesc, setEditGroupDesc] = useState('');
  const [groupBusy, setGroupBusy] = useState(false);

  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'warning' | 'info' | 'success' } | null>(null);
  const [cooldownEndAt, setCooldownEndAt] = useState<number | null>(null);
  const [cooldownSecs, setCooldownSecs] = useState(0);
  const [pendingTempIds, setPendingTempIds] = useState<Set<string>>(() => new Set());
  const [uploadingImage, setUploadingImage] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // WebRTC voice and video call state
  const [callPhase, setCallPhase] = useState<'idle' | 'outgoing' | 'incoming' | 'active'>('idle');
  const [callKind, setCallKind] = useState<'voice' | 'video'>('voice');
  const [callPeer, setCallPeer] = useState<{ id: string; name: string; color: string } | null>(null);
  const [callSeconds, setCallSeconds] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [mirrorLocalPreview, setMirrorLocalPreview] = useState<boolean>(() => loadMediaPrefs().mirrorLocalPreview);
  const [videoOrientation, setVideoOrientation] = useState<VideoOrientation>(
    () => loadMediaPrefs().preferredOrientation
  );
  const effectiveOrientation: VideoOrientation = mediaPerms.resolutionToggle ? videoOrientation : 'landscape';
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false);
  const [callCameras, setCallCameras] = useState<MediaDeviceInfo[]>([]);
  const [callMics, setCallMics] = useState<MediaDeviceInfo[]>([]);
  const [activeVideoDeviceId, setActiveVideoDeviceId] = useState('');
  const [activeAudioDeviceId, setActiveAudioDeviceId] = useState('');
  const [deviceSwitchBusy, setDeviceSwitchBusy] = useState(false);
  const [deviceSwitchError, setDeviceSwitchError] = useState<string | null>(null);
  const [savedVideoMeta, setSavedVideoMeta] = useState<SavedVideoMeta | null>(null);
  const [cameraObsActivated, setCameraObsActivated] = useState<boolean>(
    () => isCameraObsActivated() || hasCustomCameraOrVideoPrefs(loadMediaPrefs())
  );
  const [usingUploadedVideo, setUsingUploadedVideo] = useState(false);
  const [uploadedVideoPlaying, setUploadedVideoPlaying] = useState(true);

  // WhatsApp-style Contact Info drawer & full-size profile photo viewer
  const [contactProfile, setContactProfile] = useState<{
    name: string;
    safeNumber: string;
    color: string;
    avatarUrl?: string;
    about?: string;
    online?: boolean;
  } | null>(null);
  const [contactLoading, setContactLoading] = useState(false);
  const [copiedContactNumber, setCopiedContactNumber] = useState(false);
  const [photoViewer, setPhotoViewer] = useState<{
    name: string;
    color: string;
    imageUrl?: string;
  } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const intentionallyClosedRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const videoControllerRef = useRef<UploadedVideoController | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const incomingOfferRef = useRef<{ sdp: RTCSessionDescriptionInit; callKind: 'voice' | 'video'; fromUserId: string; fromName: string; fromColor: string; silenced?: boolean } | null>(null);
  const callPhaseRef = useRef<'idle' | 'outgoing' | 'incoming' | 'active'>('idle');
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);
  const iceTransportPolicyRef = useRef<RTCIceTransportPolicy>('all');
  const iceFetchedRef = useRef(false);
  const autoAcceptRef = useRef(false);
  const onAutoAcceptHandledRef = useRef(onAutoAcceptHandled);
  const handleAcceptCallRef = useRef<() => Promise<void>>(async () => {});
  autoAcceptRef.current = autoAcceptCall;
  onAutoAcceptHandledRef.current = onAutoAcceptHandled;
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  callPhaseRef.current = callPhase;

  async function ensureIceServers(): Promise<RTCIceServer[]> {
    if (iceFetchedRef.current) return iceServersRef.current;
    try {
      const headers: Record<string, string> = {};
      if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
      const res = await fetch('/api/calls/ice-servers', {
        credentials: 'same-origin',
        headers,
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          iceServersRef.current = data.iceServers as RTCIceServer[];
          iceTransportPolicyRef.current = data.iceTransportPolicy === 'relay' ? 'relay' : 'all';
          iceFetchedRef.current = true;
        }
      }
    } catch {
      // fall back to default STUN server
    }
    return iceServersRef.current;
  }

  useEffect(() => {
    iceFetchedRef.current = false;
    void ensureIceServers();
  }, [sessionToken, protectCallIp]);

  useEffect(() => {
    const syncPrefs = () => {
      const latest = loadMediaPrefs();
      setMirrorLocalPreview(latest.mirrorLocalPreview);
      setVideoOrientation(latest.preferredOrientation);
      setCameraObsActivated(isCameraObsActivated() || hasCustomCameraOrVideoPrefs(latest));
    };
    const syncActivated = () => {
      setCameraObsActivated(isCameraObsActivated() || hasCustomCameraOrVideoPrefs(loadMediaPrefs()));
    };
    const syncUploadedVideo = () => {
      void loadUploadedVideoMeta().then(setSavedVideoMeta);
    };
    syncUploadedVideo();
    window.addEventListener('safechat:media-prefs-changed', syncPrefs);
    window.addEventListener('safechat:camera-obs-activated-changed', syncActivated);
    window.addEventListener('safechat:uploaded-video-changed', syncUploadedVideo);
    return () => {
      window.removeEventListener('safechat:media-prefs-changed', syncPrefs);
      window.removeEventListener('safechat:camera-obs-activated-changed', syncActivated);
      window.removeEventListener('safechat:uploaded-video-changed', syncUploadedVideo);
    };
  }, []);

  const hasLiveCallSettings =
    mediaPerms.cameraObs &&
    (cameraObsActivated || Boolean(savedVideoMeta) || usingUploadedVideo);

  useEffect(() => {
    if (!hasLiveCallSettings && deviceMenuOpen) {
      setDeviceMenuOpen(false);
    }
  }, [hasLiveCallSettings, deviceMenuOpen]);

  // Live enforcement: if admin turns off uploaded video mid-call, fall back to the default camera
  useEffect(() => {
    if (mediaPerms.uploadedVideo || !usingUploadedVideo) return;
    const stream = localStreamRef.current;
    if (!stream || callKind !== 'video') {
      if (videoControllerRef.current) {
        videoControllerRef.current.cleanup();
        videoControllerRef.current = null;
      }
      setUsingUploadedVideo(false);
      return;
    }
    const rawPrefs = loadMediaPrefs();
    const fallbackPrefs = { ...rawPrefs, preferredOrientation: 'landscape' as const, videoSourceMode: 'camera' as const };
    void swapStreamVideoTrack(stream, pcRef.current, '', fallbackPrefs).then((res) => {
      if (videoControllerRef.current) {
        videoControllerRef.current.cleanup();
        videoControllerRef.current = null;
      }
      setUsingUploadedVideo(false);
      if (res.ok) {
        setActiveVideoDeviceId(res.track.getSettings().deviceId || '');
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }
      }
    });
  }, [mediaPerms.uploadedVideo, usingUploadedVideo, callKind]);

  function formatCallTimer(secs: number): string {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function cleanupCall() {
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      try {
        pcRef.current.close();
      } catch {
        // ignore close errors
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    pendingIceRef.current = [];
    incomingOfferRef.current = null;
    setCallPhase('idle');
    setCallPeer(null);
    setCallSeconds(0);
    setMicMuted(false);
    setCamOff(false);
    if (videoControllerRef.current) {
      videoControllerRef.current.cleanup();
      videoControllerRef.current = null;
    }
    setDeviceMenuOpen(false);
    setDeviceSwitchError(null);
    setActiveVideoDeviceId('');
    setActiveAudioDeviceId('');
    setUsingUploadedVideo(false);
    setUploadedVideoPlaying(true);
  }

  function attachStreamsToMedia() {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
      remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
      remoteAudioRef.current.play().catch(() => {});
    }
  }

  function createPeerConnection(kind: 'voice' | 'video', iceServers?: RTCIceServer[]): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceServers: iceServers && iceServers.length > 0 ? iceServers : iceServersRef.current,
      iceTransportPolicy: iceTransportPolicyRef.current,
    });
    pcRef.current = pc;
    remoteStreamRef.current = new MediaStream();

    pc.onicecandidate = (ev) => {
      if (ev.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'call:ice',
            candidate: ev.candidate.toJSON(),
          })
        );
      }
    };

    pc.ontrack = (ev) => {
      if (ev.streams && ev.streams[0]) {
        remoteStreamRef.current = ev.streams[0];
      } else if (ev.track) {
        remoteStreamRef.current?.addTrack(ev.track);
      }
      attachStreamsToMedia();
      if (callPhaseRef.current !== 'idle') {
        setCallPhase('active');
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setCallPhase('active');
        attachStreamsToMedia();
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        cleanupCall();
      }
    };

    setCallKind(kind);
    return pc;
  }

  async function flushPendingIce(pc: RTCPeerConnection) {
    while (pendingIceRef.current.length > 0) {
      const candidate = pendingIceRef.current.shift();
      if (!candidate) continue;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale candidate
      }
    }
  }

  useEffect(() => {
    if (callPhase === 'active' || callPhase === 'outgoing') {
      attachStreamsToMedia();
    }
  }, [callPhase, callKind]);

  useEffect(() => {
    if (callPhase !== 'active') {
      setCallSeconds(0);
      return;
    }
    const id = setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [callPhase]);

  // Play classic telephone ringback (caller) or incoming ringtone (receiver) until answered/ended
  useEffect(() => {
    if (callPhase === 'outgoing') {
      const stopTone = startRingbackTone();
      const timeoutId = setTimeout(() => {
        if (callPhaseRef.current === 'outgoing') {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'call:end' }));
          }
          cleanupCall();
          setNotice({ text: 'No answer.', tone: 'warning' });
        }
      }, 60_000);
      return () => {
        stopTone();
        clearTimeout(timeoutId);
      };
    }
    if (callPhase === 'incoming') {
      const isSilenced = Boolean(incomingOfferRef.current?.silenced);
      const stopTone = isSilenced ? () => {} : startIncomingRingtone();
      const callerLabel = callPeer?.name || peerName || 'Contact';
      const stopFlash = isSilenced ? () => {} : startCallTitleFlash(callerLabel, callKind);
      let closeNotif = () => {};
      if (!isSilenced && isPageInBackground()) {
        closeNotif = showBackgroundCallNotification({
          roomId,
          callKind,
          fromName: callerLabel,
          fromColor: callPeer?.color || peerColor,
          fromAvatarUrl: peerAvatarUrl,
          onAccept: () => {
            unlockCallAudio();
            void handleAcceptCallRef.current();
          },
        });
      }
      return () => {
        stopTone();
        stopFlash();
        closeNotif();
      };
    }
    return undefined;
  }, [callPhase, callKind, callPeer?.name, callPeer?.color, peerName, peerColor, peerAvatarUrl, roomId]);

  // Fallback: if autoAcceptCall flips true right after call:offer landed, accept immediately
  useEffect(() => {
    if (autoAcceptCall && callPhase === 'incoming' && incomingOfferRef.current) {
      autoAcceptRef.current = false;
      onAutoAcceptHandledRef.current?.();
      void handleAcceptCallRef.current();
    }
  }, [autoAcceptCall, callPhase]);

  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, []);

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

      let pingTimer: ReturnType<typeof setInterval> | null = null;
      ws.onopen = () => {
        attempt = 0;
        setConnState('connected');
        ws.send(
          JSON.stringify({
            type: 'conversation:join',
            conversationId: roomId,
            ...(sessionToken ? { sessionToken } : {}),
          })
        );
        isTypingRef.current = false;
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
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
        if (type === 'profile:updated' && data.profile) {
          onProfileUpdate?.(data.profile as UserProfile);
          return;
        }

        if ((type === 'room:joined' || type === 'room:state') && data.room) {
          const nextRoom = data.room as RoomPublicState;
          setRoomState(nextRoom);
          setLocalBroadcast(nextRoom.broadcast);
          if (type === 'room:joined' && autoAcceptRef.current) {
            setTimeout(() => {
              if (autoAcceptRef.current && callPhaseRef.current === 'idle') {
                autoAcceptRef.current = false;
                onAutoAcceptHandledRef.current?.();
              }
            }, 3000);
          }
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
            const existingIdx = prev.messages.findIndex((m) => m.id === msg.id);
            if (existingIdx >= 0) {
              const nextMessages = [...prev.messages];
              nextMessages[existingIdx] = msg;
              return { ...prev, messages: nextMessages };
            }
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

        if (type === 'message:edited' && data.message) {
          const edited = data.message as ChatMessage;
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) => (m.id === edited.id ? edited : m)),
                }
              : prev
          );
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
          const failedTempId = typeof data.clientTempId === 'string' ? data.clientTempId : '';
          if (failedTempId) {
            setPendingTempIds((prev) => {
              if (!prev.has(failedTempId)) return prev;
              const next = new Set(prev);
              next.delete(failedTempId);
              return next;
            });
            setRoomState((prev) =>
              prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== failedTempId) } : prev
            );
          }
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

        if (type === 'call:offer' && data.sdp) {
          if (callPhaseRef.current !== 'idle') {
            ws.send(JSON.stringify({ type: 'call:reject', reason: 'Busy' }));
            return;
          }
          const incomingKind: 'voice' | 'video' = data.callKind === 'video' ? 'video' : 'voice';
          const caller = {
            id: String(data.fromUserId ?? ''),
            name: String(data.fromName ?? 'Partner'),
            color: String(data.fromColor ?? '#0084FF'),
          };
          incomingOfferRef.current = {
            sdp: data.sdp as RTCSessionDescriptionInit,
            callKind: incomingKind,
            fromUserId: caller.id,
            fromName: caller.name,
            fromColor: caller.color,
            silenced: Boolean(data.silenced),
          };
          pendingIceRef.current = [];
          setCallKind(incomingKind);
          setCallPeer(caller);
          setCallPhase('incoming');
          if (autoAcceptRef.current) {
            autoAcceptRef.current = false;
            onAutoAcceptHandledRef.current?.();
            setTimeout(() => {
              void handleAcceptCallRef.current();
            }, 0);
          }
          return;
        }

        if (type === 'call:answer' && data.sdp) {
          const pc = pcRef.current;
          if (!pc) return;
          pc.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit))
            .then(() => {
              flushPendingIce(pc);
              setCallPhase('active');
            })
            .catch(() => {
              cleanupCall();
              setNotice({ text: 'Could not connect the call.', tone: 'error' });
            });
          return;
        }

        if (type === 'call:ice' && data.candidate) {
          const cand = data.candidate as RTCIceCandidateInit;
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            pendingIceRef.current.push(cand);
          }
          return;
        }

        if (type === 'call:reject') {
          cleanupCall();
          setNotice({ text: 'Call declined.', tone: 'info' });
          return;
        }

        if (type === 'call:end') {
          cleanupCall();
          setNotice({ text: 'Call ended.', tone: 'info' });
          return;
        }

        if (type === 'call:unavailable') {
          cleanupCall();
          setNotice({
            text: String(data.message ?? 'The other person is not online right now.'),
            tone: 'warning',
          });
          return;
        }

        if (type === 'user:kicked' || type === 'user:banned' || type === 'room:closed') {
          cleanupCall();
          intentionallyClosedRef.current = true;
          setConnState('closed');
          setNotice({
            text: String(data.message ?? 'Disconnected from chat.'),
            tone: 'error',
          });
        }
      };

      ws.onclose = () => {
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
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
      if (isTypingRef.current && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'typing:set', isTyping: false }));
        } catch {
          // ignore close race
        }
      }
      isTypingRef.current = false;
      wsRef.current?.close();
    };
  }, [roomId, userId, userName, avatarColor, sessionToken]);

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

  async function openContactProfile(target: {
    name: string;
    safeNumber: string;
    color: string;
    avatarUrl?: string;
    about?: string;
    online?: boolean;
  }) {
    setCopiedContactNumber(false);
    setContactProfile(target);
    if (!target.safeNumber) return;
    setContactLoading(true);
    try {
      const res = await fetch(`/api/profile/${encodeURIComponent(target.safeNumber)}`, {
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.profile) {
        setContactProfile((prev) => {
          if (!prev || prev.safeNumber !== target.safeNumber) return prev;
          return {
            ...prev,
            name: typeof data.profile.username === 'string' && data.profile.username ? data.profile.username : prev.name,
            color: typeof data.profile.avatarColor === 'string' && data.profile.avatarColor ? data.profile.avatarColor : prev.color,
            avatarUrl: typeof data.profile.avatarUrl === 'string' ? data.profile.avatarUrl : prev.avatarUrl,
            about: typeof data.profile.about === 'string' ? data.profile.about : prev.about,
          };
        });
      }
    } catch {
      // keep existing profile fields
    } finally {
      setContactLoading(false);
    }
  }

  function handleCopyContactNumber(num: string) {
    if (!num) return;
    navigator.clipboard?.writeText(formatSafeNumber(num)).catch(() => {});
    setCopiedContactNumber(true);
    setTimeout(() => setCopiedContactNumber(false), 1800);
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

  // Highest message index read by any peer so every earlier outgoing bubble shows Read ticks
  const maxSeenIndex = useMemo(() => {
    let highest = -1;
    for (const peer of peers) {
      if (!peer.lastSeenMsgId) continue;
      const idx = messages.findIndex((m) => m.id === peer.lastSeenMsgId);
      if (idx > highest) highest = idx;
    }
    return highest;
  }, [messages, peers]);

  const seenPeerNames = useMemo(
    () =>
      peers
        .filter((p) => Boolean(p.lastSeenMsgId))
        .map((p) => p.name)
        .join(', '),
    [peers]
  );

  function sendTyping(isTyping: boolean) {
    if (isTyping && !typingEnabled) return;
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
      setNotice({ text: 'Reconnecting, please wait a moment.', tone: 'warning' });
      return;
    }
    const id = makeClientId('msg');
    const optimisticMsg: ChatMessage = {
      id,
      roomId,
      senderId: userId,
      senderName: userName,
      senderColor: avatarColor,
      senderPlan: effectivePlanId,
      kind,
      text,
      imageData,
      replyTo: replyTo ?? undefined,
      reactions: {},
      createdAt: Date.now(),
    };
    setPendingTempIds((prev) => new Set(prev).add(id));
    setRoomState((prev) =>
      prev && !prev.messages.some((m) => m.id === id)
        ? { ...prev, messages: [...prev.messages, optimisticMsg] }
        : prev
    );
    shouldAutoScrollRef.current = true;

    ws.send(
      JSON.stringify({
        id,
        clientTempId: id,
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

  async function handleStartCall(kind: 'voice' | 'video') {
    if (composerDisabled || isGroup) return;
    if (callPhaseRef.current !== 'idle') return;

    if (kind === 'voice' && !config.settings.voiceCallsEnabled) {
      setNotice({ text: 'Voice calls are currently turned off.', tone: 'warning' });
      return;
    }
    if (kind === 'video' && !config.settings.videoCallsEnabled) {
      setNotice({ text: 'Video calls are currently turned off.', tone: 'warning' });
      return;
    }
    if (kind === 'voice' && !activePlan.allowVoiceCalls) {
      if (config.settings.showUpgradePrompts) {
        onRequestUpgrade('pro', 'Voice calls are included on Standard and Plus.');
      } else {
        setNotice({ text: 'Voice calls are included on Standard and Plus.', tone: 'warning' });
      }
      return;
    }
    if (kind === 'video' && !activePlan.allowVideoCalls) {
      if (config.settings.showUpgradePrompts) {
        onRequestUpgrade('business', 'Video calls are included on Plus.');
      } else {
        setNotice({ text: 'Video calls are included on Plus.', tone: 'warning' });
      }
      return;
    }

    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setNotice({ text: 'Reconnecting, please wait a moment.', tone: 'warning' });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setNotice({ text: 'Calling is not supported in this browser.', tone: 'error' });
      return;
    }

    // Unlock Web Audio synchronously during the click so outgoing ringback tone plays immediately
    unlockCallAudio();

    try {
      const perms = mediaPermsRef.current;
      const [iceServers, acquired] = await Promise.all([
        ensureIceServers(),
        acquireCallStream(kind, undefined, undefined, {
          allowUploadedVideo: perms.uploadedVideo,
          allowResolutionToggle: perms.resolutionToggle,
        }),
      ]);
      const stream = acquired.stream;
      localStreamRef.current = stream;
      if (acquired.videoController) {
        videoControllerRef.current = acquired.videoController;
        setUsingUploadedVideo(true);
        setUploadedVideoPlaying(true);
        setActiveVideoDeviceId('');
        setMirrorLocalPreview(false);
      } else {
        setUsingUploadedVideo(false);
        const vTrack = stream.getVideoTracks()[0];
        if (vTrack) {
          setActiveVideoDeviceId(vTrack.getSettings().deviceId || '');
        }
      }
      const aTrack = stream.getAudioTracks()[0];
      if (aTrack) {
        setActiveAudioDeviceId(aTrack.getSettings().deviceId || '');
      }
      if (acquired.usedVideoFallback) {
        setNotice({
          text: 'Saved camera or video wasn’t available — using your default camera instead.',
          tone: 'warning',
        });
      }
      const pc = createPeerConnection(kind, iceServers);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      setCallPeer({
        id: primaryPeer?.id || peerNumber || roomId,
        name: primaryPeer?.name || peerName || 'Partner',
        color: primaryPeer?.avatarColor || peerColor || '#0084FF',
      });
      setCallKind(kind);
      setCallPhase('outgoing');
      ws.send(
        JSON.stringify({
          type: 'call:offer',
          callKind: kind,
          sdp: offer,
        })
      );
    } catch {
      cleanupCall();
      setNotice({
        text: kind === 'video' ? 'Could not open camera or mic.' : 'Could not open microphone.',
        tone: 'error',
      });
    }
  }

  async function handleAcceptCall() {
    unlockCallAudio();
    const incoming = incomingOfferRef.current;
    const ws = wsRef.current;
    if (!incoming || !ws || ws.readyState !== WebSocket.OPEN) {
      cleanupCall();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      ws.send(JSON.stringify({ type: 'call:reject', reason: 'Unsupported' }));
      cleanupCall();
      setNotice({ text: 'Calling is not supported in this browser.', tone: 'error' });
      return;
    }

    try {
      const perms = mediaPermsRef.current;
      const [iceServers, acquired] = await Promise.all([
        ensureIceServers(),
        acquireCallStream(incoming.callKind, undefined, undefined, {
          allowUploadedVideo: perms.uploadedVideo,
          allowResolutionToggle: perms.resolutionToggle,
        }),
      ]);
      const stream = acquired.stream;
      localStreamRef.current = stream;
      if (acquired.videoController) {
        videoControllerRef.current = acquired.videoController;
        setUsingUploadedVideo(true);
        setUploadedVideoPlaying(true);
        setActiveVideoDeviceId('');
        setMirrorLocalPreview(false);
      } else {
        setUsingUploadedVideo(false);
        const vTrack = stream.getVideoTracks()[0];
        if (vTrack) {
          setActiveVideoDeviceId(vTrack.getSettings().deviceId || '');
        }
      }
      const aTrack = stream.getAudioTracks()[0];
      if (aTrack) {
        setActiveAudioDeviceId(aTrack.getSettings().deviceId || '');
      }
      if (acquired.usedVideoFallback) {
        setNotice({
          text: 'Saved camera or video wasn’t available — using your default camera instead.',
          tone: 'warning',
        });
      }
      const pc = createPeerConnection(incoming.callKind, iceServers);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(incoming.sdp));
      await flushPendingIce(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      ws.send(
        JSON.stringify({
          type: 'call:answer',
          sdp: answer,
        })
      );
      incomingOfferRef.current = null;
      setCallPhase('active');
    } catch {
      ws.send(JSON.stringify({ type: 'call:reject', reason: 'Mic unavailable' }));
      cleanupCall();
      setNotice({
        text: incoming.callKind === 'video' ? 'Could not open camera or mic.' : 'Could not open microphone.',
        tone: 'error',
      });
    }
  }
  handleAcceptCallRef.current = handleAcceptCall;

  function handleDeclineCall() {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'call:reject', reason: 'Declined' }));
    }
    cleanupCall();
  }

  function handleEndCall() {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'call:end' }));
    }
    cleanupCall();
  }

  function handleToggleMic() {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
  }

  function handleToggleCam() {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !camOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCamOff(next);
  }

  async function refreshCallDevices(requestPermission = false) {
    if (requestPermission) {
      await requestDeviceLabelsPermission();
    }
    const [list, meta] = await Promise.all([listMediaDevices(), loadUploadedVideoMeta()]);
    setCallCameras(list.cameras);
    setCallMics(list.mics);
    setSavedVideoMeta(meta);
  }

  function handleToggleDeviceMenu() {
    if (!hasLiveCallSettings) {
      setDeviceMenuOpen(false);
      return;
    }
    const next = !deviceMenuOpen;
    setDeviceMenuOpen(next);
    setDeviceSwitchError(null);
    if (next) {
      void refreshCallDevices(false);
    }
  }

  async function handleSwitchCallToUploadedVideo() {
    if (!mediaPerms.uploadedVideo) return;
    const stream = localStreamRef.current;
    if (!stream || callKind !== 'video') return;
    setDeviceSwitchBusy(true);
    setDeviceSwitchError(null);
    const rawPrefs = loadMediaPrefs();
    const prefs = mediaPerms.resolutionToggle ? rawPrefs : { ...rawPrefs, preferredOrientation: 'landscape' as const };
    const res = await swapStreamToUploadedVideo(stream, pcRef.current, prefs);
    setDeviceSwitchBusy(false);
    if (!res.ok) {
      setDeviceSwitchError(res.error);
      return;
    }
    if (videoControllerRef.current) {
      videoControllerRef.current.cleanup();
    }
    videoControllerRef.current = res.controller;
    setUsingUploadedVideo(true);
    setUploadedVideoPlaying(true);
    setActiveVideoDeviceId('');
    setMirrorLocalPreview(false);
    saveMediaPrefs({ ...prefs, videoSourceMode: 'file', mirrorLocalPreview: false });
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.play().catch(() => {});
    }
  }

  function handleToggleUploadedVideoPlay() {
    const ctrl = videoControllerRef.current;
    if (!ctrl) return;
    const playing = ctrl.togglePlay();
    setUploadedVideoPlaying(playing);
  }

  function handleRestartUploadedVideo() {
    const ctrl = videoControllerRef.current;
    if (!ctrl) return;
    ctrl.restart();
    setUploadedVideoPlaying(true);
  }

  async function handleSwitchCallOrientation(nextOrientation: VideoOrientation) {
    if (!mediaPerms.resolutionToggle) return;
    if (nextOrientation === videoOrientation) return;
    const prefs = loadMediaPrefs();
    const nextPrefs = { ...prefs, preferredOrientation: nextOrientation };
    setVideoOrientation(nextOrientation);
    saveMediaPrefs(nextPrefs);

    const stream = localStreamRef.current;
    if (!stream || callKind !== 'video') return;
    setDeviceSwitchBusy(true);
    setDeviceSwitchError(null);
    if (usingUploadedVideo && mediaPerms.uploadedVideo) {
      const res = await swapStreamToUploadedVideo(stream, pcRef.current, nextPrefs);
      setDeviceSwitchBusy(false);
      if (!res.ok) {
        setDeviceSwitchError(res.error);
        return;
      }
      if (videoControllerRef.current) {
        videoControllerRef.current.cleanup();
      }
      videoControllerRef.current = res.controller;
      setUploadedVideoPlaying(true);
    } else {
      const res = await swapStreamVideoTrack(stream, pcRef.current, activeVideoDeviceId, nextPrefs);
      setDeviceSwitchBusy(false);
      if (!res.ok) {
        setDeviceSwitchError(res.error);
        return;
      }
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.play().catch(() => {});
    }
  }

  async function handleSwitchCallCamera(deviceId: string) {
    if (!mediaPerms.cameraObs) return;
    const stream = localStreamRef.current;
    if (!stream || callKind !== 'video') return;
    setDeviceSwitchBusy(true);
    setDeviceSwitchError(null);
    const rawPrefs = loadMediaPrefs();
    const prefs = mediaPerms.resolutionToggle ? rawPrefs : { ...rawPrefs, preferredOrientation: 'landscape' as const };
    const res = await swapStreamVideoTrack(stream, pcRef.current, deviceId, prefs);
    setDeviceSwitchBusy(false);
    if (!res.ok) {
      setDeviceSwitchError(res.error);
      return;
    }
    if (videoControllerRef.current) {
      videoControllerRef.current.cleanup();
      videoControllerRef.current = null;
    }
    setUsingUploadedVideo(false);
    const actualId = res.track.getSettings().deviceId || deviceId;
    const isVirtual = detectVirtualCamera(res.label).isVirtual;
    setActiveVideoDeviceId(actualId);
    const nextMirror = isVirtual ? false : prefs.mirrorLocalPreview;
    setMirrorLocalPreview(nextMirror);
    saveMediaPrefs({
      ...prefs,
      videoSourceMode: 'camera',
      preferredVideoDeviceId: actualId,
      preferredVideoLabel: res.label,
      mirrorLocalPreview: nextMirror,
    });
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.play().catch(() => {});
    }
    if (res.usedFallback) {
      setDeviceSwitchError('That camera wasn’t active — fell back to your default camera.');
    }
  }

  async function handleSwitchCallMic(deviceId: string) {
    const stream = localStreamRef.current;
    if (!stream) return;
    setDeviceSwitchBusy(true);
    setDeviceSwitchError(null);
    const res = await swapStreamAudioTrack(stream, pcRef.current, deviceId);
    setDeviceSwitchBusy(false);
    if (!res.ok) {
      setDeviceSwitchError(res.error);
      return;
    }
    const actualId = res.track.getSettings().deviceId || deviceId;
    const prefs = loadMediaPrefs();
    setActiveAudioDeviceId(actualId);
    saveMediaPrefs({
      ...prefs,
      preferredAudioDeviceId: actualId,
      preferredAudioLabel: res.label,
    });
  }

  function handleToggleCallMirror() {
    if (!allowCameraEffects) return;
    const prefs = loadMediaPrefs();
    const next = !mirrorLocalPreview;
    setMirrorLocalPreview(next);
    saveMediaPrefs({ ...prefs, mirrorLocalPreview: next });
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!config.settings.imageUploadsEnabled) {
      setNotice({ text: 'Photo sharing is paused right now.', tone: 'warning' });
      return;
    }

    setUploadingImage(true);
    try {
      const compressed = await compressImageFile(file, config.rateLimits.maxImageKB);
      sendPayload('image', '', compressed);
      // Unsubscribed users can send photos, which appear blurred, and get prompted to upgrade
      if (shouldBlurContent && config.settings.showUpgradePrompts) {
        setTimeout(() => {
          onRequestUpgrade('pro', 'Upgrade to send and view clear photos.');
        }, 350);
      }
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'Could not prepare that photo.',
        tone: 'error',
      });
    } finally {
      setUploadingImage(false);
    }
  }

  function handleReact(messageId: string, emoji: string) {
    if (!config.settings.reactionsEnabled) {
      setNotice({ text: 'Emoji reactions are currently turned off.', tone: 'warning' });
      setActiveReactionMsgId(null);
      return;
    }
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'message:react', messageId, emoji }));
    setActiveReactionMsgId(null);
  }

  const conversationKind: ConversationKind = roomState?.kind ?? activeKind ?? 'direct';
  const isGroup = conversationKind === 'group';
  const isGroupAdmin =
    isGroup &&
    Boolean(roomState?.creatorId === userId || roomState?.adminIds?.includes(userId));
  const groupInviteUrl =
    isGroup && roomState?.inviteToken
      ? `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(roomState.inviteToken)}`
      : '';

  function handleCopyInvite() {
    const url = isGroup
      ? groupInviteUrl
      : peerNumber
      ? `${window.location.origin}${window.location.pathname}?number=${encodeURIComponent(peerNumber)}`
      : `${window.location.origin}${window.location.pathname}`;
    if (!url) return;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  function openGroupInfo() {
    setEditGroupTitle(roomState?.title || peerName || '');
    setEditGroupDesc(roomState?.description || '');
    setGroupInfoOpen(true);
  }

  async function handleSaveGroupDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!isGroupAdmin) return;
    setGroupBusy(true);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(roomId)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ title: editGroupTitle.trim(), description: editGroupDesc.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.error || 'Could not update group.', tone: 'error' });
        return;
      }
      if (data.group) setRoomState(data.group as RoomPublicState);
      onGroupUpdated?.();
      setNotice({ text: 'Group updated.', tone: 'success' });
    } catch {
      setNotice({ text: 'Could not reach server.', tone: 'error' });
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleToggleGroupInvite() {
    if (!isGroupAdmin || !roomState) return;
    setGroupBusy(true);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(roomId)}/invite/toggle`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ enabled: !roomState.inviteEnabled }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.error || 'Could not update invite setting.', tone: 'error' });
        return;
      }
      if (data.group) setRoomState(data.group as RoomPublicState);
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleRotateGroupInvite() {
    if (!isGroupAdmin) return;
    setGroupBusy(true);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(roomId)}/invite/rotate`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.error || 'Could not regenerate link.', tone: 'error' });
        return;
      }
      if (data.group) setRoomState(data.group as RoomPublicState);
      setNotice({ text: 'New invite link generated. Old link disabled.', tone: 'success' });
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleRemoveGroupMember(targetUserId: string) {
    if (!isGroupAdmin) return;
    setGroupBusy(true);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(roomId)}/members/remove`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ userId: targetUserId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.error || 'Could not remove member.', tone: 'error' });
        return;
      }
      if (data.group) setRoomState(data.group as RoomPublicState);
      onGroupUpdated?.();
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleLeaveGroup() {
    setGroupBusy(true);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(roomId)}/leave`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setNotice({ text: data.error || 'Could not leave group.', tone: 'error' });
        return;
      }
      setGroupInfoOpen(false);
      onLeave();
    } finally {
      setGroupBusy(false);
    }
  }

  const activeBroadcast =
    localBroadcast && localBroadcast.id !== dismissedBroadcastId ? localBroadcast : null;

  const displayPeerName = isGroup
    ? roomState?.title || peerName || 'Group'
    : primaryPeer?.name || peerName || roomId;
  const displayPeerColor = isGroup
    ? roomState?.avatarColor || peerColor || activeTheme.primary
    : primaryPeer?.avatarColor || peerColor || activeTheme.primary;
  const displayPeerAvatarUrl = isGroup
    ? roomState?.avatarUrl || peerAvatarUrl || ''
    : primaryPeer?.avatarUrl || peerAvatarUrl || '';
  const headerTitle = displayPeerName;

  const headerSubtitle =
    connState === 'reconnecting'
      ? 'Reconnecting...'
      : connState === 'connecting'
      ? 'Connecting...'
      : connState === 'closed'
      ? 'Disconnected'
      : roomState?.locked
      ? 'Paused'
      : typingPeers.length > 0
      ? isGroup
        ? `${typingPeers[0].name} is typing...`
        : 'Typing...'
      : isGroup
      ? `${members.length} member${members.length === 1 ? '' : 's'}${
          roomState?.members.filter((m) => m.online).length
            ? ` · ${roomState.members.filter((m) => m.online).length} online`
            : ''
        }`
      : anyPeerOnline
      ? 'Online'
      : 'Offline';

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-white dark:bg-[#0B0D10]">
      {/* Hidden audio element for voice calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Main Messenger Conversation Pane */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Sticky Messenger Header (56px) */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#E4E6EB] bg-white/95 px-3 backdrop-blur-sm dark:border-[#2A2E35] dark:bg-[#111318]/95">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onLeave}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] dark:text-[#F0F2F5] dark:hover:bg-[#23272F]"
              aria-label="Leave chat"
              title="Back to chats"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (isGroup) {
                  openGroupInfo();
                } else {
                  openContactProfile({
                    name: displayPeerName,
                    safeNumber: primaryPeer?.safeNumber || peerNumber || '',
                    color: displayPeerColor,
                    avatarUrl: displayPeerAvatarUrl,
                    online: anyPeerOnline,
                  });
                }
              }}
              className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition-colors hover:bg-[#F0F2F5] dark:hover:bg-[#1F232B]"
              aria-label={isGroup ? 'View group info' : `View ${headerTitle} profile`}
            >
              <Avatar
                name={displayPeerName}
                color={displayPeerColor}
                imageUrl={displayPeerAvatarUrl}
                size="md"
                online={anyPeerOnline}
                showPresence={!isGroup && peers.length > 0}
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
                      : !isGroup && anyPeerOnline
                      ? 'text-[#16A34A]'
                      : 'text-[#65676B] dark:text-[#A0A6AE]'
                  }`}
                >
                  {headerSubtitle}
                </p>
              </div>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {isGroup ? (
              <>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0084FF]/10 px-3 text-xs font-semibold text-[#0084FF] transition-colors hover:bg-[#0084FF]/20"
                  title="Copy group invite link"
                  aria-label="Copy group invite link"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">{copiedLink ? 'Copied' : 'Invite'}</span>
                </button>
                <button
                  type="button"
                  onClick={openGroupInfo}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
                  title="Group info & members"
                  aria-label="Group info and members"
                >
                  <Info className="h-4.5 w-4.5" />
                </button>
              </>
            ) : (
              <>
                {roomState?.defaultMessageTimer && roomState.defaultMessageTimer !== 'off' && (
                  <span
                    className="mr-1 hidden items-center gap-1 rounded-lg bg-[#0084FF]/10 px-2 py-1 text-[11px] font-semibold text-[#0084FF] sm:inline-flex"
                    title={`Disappearing messages set to ${roomState.defaultMessageTimer}`}
                  >
                    <Clock className="h-3 w-3" />
                    <span>{roomState.defaultMessageTimer}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleStartCall('voice')}
                  className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
                  style={{
                    color:
                      config.settings.voiceCallsEnabled && activePlan.allowVoiceCalls
                        ? activeTheme.primary
                        : '#94A3B8',
                  }}
                  title={activePlan.allowVoiceCalls ? 'Voice call' : 'Voice calls (Standard or Plus)'}
                  aria-label="Start voice call"
                >
                  <Phone className="h-4.5 w-4.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleStartCall('video')}
                  className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] dark:hover:bg-[#23272F]"
                  style={{
                    color:
                      config.settings.videoCallsEnabled && activePlan.allowVideoCalls
                        ? activeTheme.primary
                        : '#94A3B8',
                  }}
                  title={activePlan.allowVideoCalls ? 'Video call' : 'Video calls (Plus)'}
                  aria-label="Start video call"
                >
                  <Video className="h-5 w-5" />
                </button>
              </>
            )}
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

        {/* Messages Stream (free text is always clear and unblurred) */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="safechat-scroll relative flex-1 overflow-y-auto px-3 py-4 sm:px-4"
        >
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <button
                type="button"
                onClick={() => {
                  if (isGroup) {
                    openGroupInfo();
                  } else {
                    openContactProfile({
                      name: displayPeerName,
                      safeNumber: primaryPeer?.safeNumber || peerNumber || '',
                      color: displayPeerColor,
                      avatarUrl: displayPeerAvatarUrl,
                      online: anyPeerOnline,
                    });
                  }
                }}
                className="flex flex-col items-center rounded-2xl p-2 transition-opacity hover:opacity-90"
                aria-label={isGroup ? 'View group info' : `View ${displayPeerName} profile`}
              >
                <Avatar
                  name={displayPeerName}
                  color={displayPeerColor}
                  imageUrl={displayPeerAvatarUrl}
                  size="lg"
                />
                <h3 className="mt-3 font-display text-base font-bold text-[#1C1E21] dark:text-white">
                  {displayPeerName}
                </h3>
              </button>
              {!primaryPeer && (
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F0F2F5] px-4 text-xs font-semibold text-[#1C1E21] transition-colors hover:bg-[#E4E6EB] dark:bg-[#1F232B] dark:text-white dark:hover:bg-[#2A2F3A]"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
                </button>
              )}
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
                const isPending = pendingTempIds.has(msg.id);
                const ownStatus: 'sending' | 'read' | 'delivered' | 'sent' = !isOwn
                  ? 'sent'
                  : isPending
                  ? 'sending'
                  : idx <= maxSeenIndex
                  ? 'read'
                  : anyPeerOnline || peers.length > 0
                  ? 'delivered'
                  : 'sent';
                const statusLabel =
                  ownStatus === 'sending'
                    ? 'Sending'
                    : ownStatus === 'read'
                    ? seenPeerNames
                      ? `Read by ${seenPeerNames}`
                      : 'Read'
                    : ownStatus === 'delivered'
                    ? 'Delivered'
                    : 'Sent';
                const formattedMsgTime = formatTime(msg.createdAt);

                const renderStatusIcon = (tone: 'onBlue' | 'onMedia' | 'onLight') => {
                  if (!isOwn) return null;
                  const mutedClass =
                    tone === 'onLight'
                      ? 'text-[#65676B] dark:text-[#8E95A0]'
                      : tone === 'onMedia'
                      ? 'text-white/90'
                      : 'text-white/80';
                  const readClass =
                    tone === 'onLight'
                      ? 'text-[#0084FF] dark:text-[#53BDEB]'
                      : 'text-[#BAE6FD] drop-shadow-[0_0_1px_rgba(0,0,0,0.28)]';
                  return (
                    <span
                      className="inline-flex shrink-0 items-center"
                      title={statusLabel}
                      aria-label={statusLabel}
                    >
                      {ownStatus === 'sending' ? (
                        <Clock className={`h-3 w-3 ${mutedClass}`} strokeWidth={2.2} />
                      ) : ownStatus === 'sent' ? (
                        <Check className={`h-3.5 w-3.5 ${mutedClass}`} strokeWidth={2.3} />
                      ) : ownStatus === 'delivered' ? (
                        <CheckCheck className={`h-3.5 w-3.5 ${mutedClass}`} strokeWidth={2.3} />
                      ) : (
                        <CheckCheck className={`h-3.5 w-3.5 ${readClass}`} strokeWidth={2.5} />
                      )}
                      <span className="sr-only">{statusLabel}</span>
                    </span>
                  );
                };

                return (
                  <div key={msg.id} className={sameAsPrev ? 'mt-0.5' : 'mt-2.5'}>
                    {showDateDivider && (
                      <div className="my-3 text-center text-[11px] font-medium text-[#65676B] dark:text-[#8E95A0]">
                        {formatDateDivider(msg.createdAt)}
                      </div>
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
                            <Avatar
                              name={msg.senderName}
                              color={msg.senderColor}
                              imageUrl={members.find((m) => m.id === msg.senderId)?.avatarUrl || displayPeerAvatarUrl}
                              size="sm"
                            />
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
                        {/* Sender name in group conversations */}
                        {isGroup && !isOwn && !sameAsPrev && (
                          <span
                            className="mb-0.5 px-1 text-[11px] font-semibold"
                            style={{ color: msg.senderColor || activeTheme.primary }}
                          >
                            {msg.senderName}
                          </span>
                        )}

                        {/* Reply quote preview */}
                        {msg.replyTo && (
                          <div className="mb-1 max-w-full rounded-xl bg-[#F0F2F5]/80 px-2.5 py-1 text-[11px] text-[#65676B] dark:bg-[#1C1F26] dark:text-[#A0A6AE]">
                            <span className="font-semibold">{msg.replyTo.senderName}: </span>
                            <span className="truncate">{msg.replyTo.preview}</span>
                          </div>
                        )}

                        {/* Bubble content: text and likes are always clear; photos blur for unsubscribed users */}
                        {msg.kind === 'like' ? (
                          <div className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                            <button
                              type="button"
                              onClick={() => setActiveReactionMsgId((c) => (c === msg.id ? null : msg.id))}
                              className="select-none px-1 py-0.5 text-4xl leading-none transition-transform hover:scale-110"
                              title={isOwn ? `${formattedMsgTime} · ${statusLabel}` : formattedMsgTime}
                            >
                              👍
                            </button>
                            <span className="mt-0.5 inline-flex items-center gap-1 px-1 text-[10.5px] leading-none tabular-nums text-[#65676B] dark:text-[#8E95A0]">
                              <span>{formattedMsgTime}</span>
                              {renderStatusIcon('onLight')}
                            </span>
                          </div>
                        ) : msg.kind === 'image' && msg.imageData ? (
                          <div className="flex flex-col items-start gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                shouldBlurContent
                                  ? onRequestUpgrade('pro', 'Upgrade to view photos clearly.')
                                  : setLightboxImage(msg.imageData ?? null)
                              }
                              className={`relative overflow-hidden border border-[#E4E6EB] dark:border-[#2A2E35] ${bubbleRadius}`}
                              title={
                                shouldBlurContent
                                  ? 'Upgrade to view media'
                                  : isOwn
                                  ? `${formattedMsgTime} · ${statusLabel}`
                                  : formattedMsgTime
                              }
                            >
                              <img
                                src={msg.imageData}
                                alt={msg.text || `Photo from ${msg.senderName}`}
                                referrerPolicy="no-referrer"
                                className={`max-h-64 w-auto max-w-[260px] object-cover transition-all ${
                                  shouldBlurContent ? 'scale-105 blur-[14px] opacity-90 select-none' : ''
                                }`}
                              />
                              {shouldBlurContent && (
                                <span className="absolute inset-0 flex items-center justify-center bg-black/25 p-3">
                                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-[11px] font-semibold text-[#0F172A] shadow-sm">
                                    <Lock className="h-3 w-3 text-[#0084FF]" />
                                    <span>Upgrade to view</span>
                                  </span>
                                </span>
                              )}
                              <span className="pointer-events-none absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10.5px] leading-none text-white tabular-nums backdrop-blur-[2px]">
                                <span>{formattedMsgTime}</span>
                                {renderStatusIcon('onMedia')}
                              </span>
                            </button>
                            {shouldBlurContent && (
                              <button
                                type="button"
                                onClick={() => onRequestUpgrade('pro', 'Upgrade to send and view clear photos.')}
                                className={`inline-flex items-center gap-1 px-1 text-[11px] font-semibold text-[#0084FF] hover:underline ${
                                  isOwn ? 'self-end' : 'self-start'
                                }`}
                              >
                                <Crown className="h-3 w-3" />
                                <span>Upgrade to view media</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <div
                            onClick={() => setActiveReactionMsgId((c) => (c === msg.id ? null : msg.id))}
                            title={isOwn ? `${formattedMsgTime} · ${statusLabel}` : formattedMsgTime}
                            className={`flow-root cursor-pointer whitespace-pre-wrap break-words px-3.5 pb-1.5 pt-2 text-[14.5px] leading-[1.42] transition-all ${bubbleRadius} ${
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
                            <span>
                              {msg.text}
                              {msg.editedAt ? (
                                <span className="ml-1.5 text-[10px] opacity-70">(edited)</span>
                              ) : msg.moderated ? (
                                <span className="ml-1.5 text-[10px] opacity-75">(filtered)</span>
                              ) : null}
                            </span>
                            <span
                              className={`float-right ml-2.5 mt-1.5 inline-flex translate-y-[1px] select-none items-center gap-1 text-[10.5px] leading-none tabular-nums ${
                                isOwn ? 'text-white/80' : 'text-[#65676B] dark:text-[#8E95A0]'
                              }`}
                            >
                              <span>{formattedMsgTime}</span>
                              {renderStatusIcon('onBlue')}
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
                  </div>
                );
              })}

              {/* Typing indicator bubble */}
              {typingPeers.length > 0 && (
                <div className="mt-2.5 flex items-end gap-2" role="status" aria-live="polite">
                  <Avatar
                    name={typingPeers[0].name}
                    color={typingPeers[0].avatarColor}
                    imageUrl={typingPeers[0].avatarUrl}
                    size="sm"
                  />
                  <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-sm bg-[#F0F2F5] px-3.5 py-2.5 dark:bg-[#1F232B]">
                    <span className="text-xs font-medium text-[#0084FF]">
                      {isGroup ? `${typingPeers[0].name} is typing` : 'typing'}
                    </span>
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="safechat-dot h-1.5 w-1.5 rounded-full bg-[#0084FF]" />
                      <span className="safechat-dot h-1.5 w-1.5 rounded-full bg-[#0084FF]" />
                      <span className="safechat-dot h-1.5 w-1.5 rounded-full bg-[#0084FF]" />
                    </span>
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
                    ? 'Messaging is paused for this chat.'
                    : isRestricted
                    ? 'You cannot send messages right now.'
                    : isMuted
                    ? 'Please wait a moment before sending again.'
                    : `Please wait ${cooldownSecs}s before sending.`}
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
            title="Send photo"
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
            onBlur={() => sendTyping(false)}
            maxLength={config.rateLimits.maxMessageLength}
            disabled={composerDisabled}
            placeholder={
              connState === 'closed'
                ? 'Disconnected'
                : roomState?.locked
                ? 'Chat paused'
                : isRestricted
                ? 'Messaging paused'
                : cooldownSecs > 0
                ? `Wait ${cooldownSecs}s...`
                : 'Message'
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

      {/* Live Voice and Video Call Overlay */}
      {callPhase !== 'idle' && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0B0E14]/95 p-6 text-white backdrop-blur-md">
          <div className="text-center">
            <p className="text-xs font-medium uppercase tracking-wider text-white/65">
              {callKind === 'video' ? 'Video call' : 'Voice call'}
            </p>
            <h2 className="mt-1 font-display text-xl font-bold">
              {callPeer?.name || primaryPeer?.name || 'Partner'}
            </h2>
            <p className="mt-1 font-mono text-sm tabular-nums text-white/75">
              {callPhase === 'incoming'
                ? 'Incoming call...'
                : callPhase === 'outgoing'
                ? 'Calling...'
                : formatCallTimer(callSeconds)}
            </p>
          </div>

          <div className="relative my-6 flex w-full max-w-2xl flex-1 items-center justify-center overflow-hidden rounded-2xl bg-[#141A24]">
            {callKind === 'video' && callPhase === 'active' ? (
              <>
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className="h-full w-full object-cover"
                />
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`absolute bottom-4 right-4 rounded-xl border border-white/25 bg-black object-cover shadow-lg transition-all ${
                    effectiveOrientation === 'portrait'
                      ? 'h-40 w-24 sm:h-44 sm:w-28'
                      : 'h-24 w-40 sm:h-28 sm:w-48'
                  } ${camOff ? 'opacity-30' : ''} ${allowCameraEffects && mirrorLocalPreview ? '-scale-x-100' : ''}`}
                />
              </>
            ) : (
              <div className="flex flex-col items-center justify-center gap-4 p-8">
                <div className="relative">
                  {(callPhase === 'outgoing' || callPhase === 'incoming') && (
                    <span
                      className={`absolute -inset-3 animate-ping rounded-full ${
                        callPhase === 'incoming' ? 'bg-[#16A34A]/30' : 'bg-[#0084FF]/30'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <div className="relative">
                    <Avatar
                      name={callPeer?.name || primaryPeer?.name || 'Partner'}
                      color={callPeer?.color || primaryPeer?.avatarColor || activeTheme.primary}
                      imageUrl={primaryPeer?.avatarUrl || displayPeerAvatarUrl}
                      size="lg"
                    />
                  </div>
                </div>
                {callKind === 'video' && callPhase === 'outgoing' && (
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`rounded-xl border border-white/20 object-cover opacity-80 transition-all ${
                      effectiveOrientation === 'portrait' ? 'h-36 w-24' : 'h-24 w-40'
                    } ${allowCameraEffects && mirrorLocalPreview ? '-scale-x-100' : ''}`}
                  />
                )}
              </div>
            )}
          </div>

          {callPhase === 'incoming' ? (
            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={handleDeclineCall}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DC2626] text-white transition-transform hover:scale-105"
                aria-label="Decline call"
                title="Decline"
              >
                <PhoneOff className="h-6 w-6" />
              </button>
              <button
                type="button"
                onClick={handleAcceptCall}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-[#16A34A] text-white transition-transform hover:scale-105"
                aria-label="Accept call"
                title="Accept"
              >
                {callKind === 'video' ? <Video className="h-6 w-6" /> : <Phone className="h-6 w-6" />}
              </button>
            </div>
          ) : (
            <div className="relative flex flex-col items-center gap-3">
              {hasLiveCallSettings && deviceMenuOpen && (
                <div className="safechat-scroll mb-1 max-h-[55vh] w-[min(92vw,340px)] overflow-y-auto rounded-2xl border border-white/15 bg-[#111620]/95 p-4 text-left shadow-2xl backdrop-blur-md">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <p className="font-display text-xs font-bold uppercase tracking-wider text-white/85">
                      {mediaPerms.cameraObs ? 'Camera & audio devices' : 'Audio devices'}
                    </p>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void refreshCallDevices(true)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/10 px-2 text-[10.5px] font-semibold text-white/90 hover:bg-white/20"
                        title={mediaPerms.cameraObs ? 'Refresh and detect OBS or virtual cameras' : 'Refresh microphones'}
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Refresh</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeviceMenuOpen(false)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-white/65 hover:bg-white/10 hover:text-white"
                        aria-label="Close device picker"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {callKind === 'video' && mediaPerms.cameraObs && (
                    <div className="mb-3 space-y-1.5">
                      {mediaPerms.uploadedVideo && savedVideoMeta && (
                        <div className="mb-2 space-y-1.5 rounded-xl border border-white/10 bg-white/5 p-2">
                          <button
                            type="button"
                            disabled={deviceSwitchBusy}
                            onClick={() => void handleSwitchCallToUploadedVideo()}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors disabled:opacity-50 ${
                              usingUploadedVideo
                                ? 'border-[#16A34A] bg-[#16A34A]/20 text-white'
                                : 'border-white/10 bg-white/5 text-white/85 hover:bg-white/10'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Film className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" />
                              <span className="truncate font-medium">{savedVideoMeta.name}</span>
                            </span>
                            {usingUploadedVideo ? (
                              <Check className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" />
                            ) : (
                              <span className="shrink-0 rounded bg-[#16A34A]/25 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#86EFAC]">
                                Video
                              </span>
                            )}
                          </button>
                          {usingUploadedVideo && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={handleToggleUploadedVideoPlay}
                                className="inline-flex min-h-[28px] flex-1 items-center justify-center gap-1 rounded-lg bg-white/10 px-2 text-[11px] font-semibold text-white hover:bg-white/20"
                              >
                                {uploadedVideoPlaying ? (
                                  <>
                                    <Pause className="h-3 w-3" />
                                    <span>Pause</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="h-3 w-3" />
                                    <span>Play</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={handleRestartUploadedVideo}
                                className="inline-flex min-h-[28px] items-center justify-center gap-1 rounded-lg bg-white/10 px-2.5 text-[11px] font-semibold text-white hover:bg-white/20"
                                title="Restart video from beginning"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Restart</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                      {mediaPerms.resolutionToggle && (
                        <div className="space-y-1 pb-1">
                          <p className="text-[11px] font-semibold text-white/65">Display orientation</p>
                          <div className="grid grid-cols-2 gap-1 rounded-lg bg-white/10 p-0.5">
                            {(
                              [
                                { id: 'landscape', label: 'Landscape', Icon: RectangleHorizontal },
                                { id: 'portrait', label: 'Portrait', Icon: RectangleVertical },
                              ] as Array<{ id: VideoOrientation; label: string; Icon: typeof RectangleHorizontal }>
                            ).map(({ id, label, Icon }) => {
                              const selected = videoOrientation === id;
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  disabled={deviceSwitchBusy}
                                  onClick={() => void handleSwitchCallOrientation(id)}
                                  className={`flex min-h-[30px] items-center justify-center gap-1.5 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                    selected
                                      ? 'bg-[#0084FF] text-white'
                                      : 'text-white/75 hover:bg-white/10 hover:text-white'
                                  }`}
                                >
                                  <Icon className="h-3.5 w-3.5" />
                                  <span>{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-semibold text-white/65">Camera / Virtual camera</p>
                        {allowCameraEffects && (
                          <button
                            type="button"
                            onClick={handleToggleCallMirror}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                              mirrorLocalPreview ? 'bg-[#0084FF]/30 text-[#93C5FD]' : 'bg-white/10 text-white/70'
                            }`}
                          >
                            <FlipHorizontal2 className="h-3 w-3" />
                            <span>{mirrorLocalPreview ? 'Mirrored' : 'Normal'}</span>
                          </button>
                        )}
                      </div>
                      {callCameras.length === 0 ? (
                        <p className="rounded-lg bg-white/5 px-2.5 py-2 text-[11px] text-white/60">
                          No cameras listed yet. Click Refresh to detect OBS or other virtual cameras.
                        </p>
                      ) : (
                        <div className="space-y-1">
                          {callCameras.map((cam, idx) => {
                            const label = formatDeviceLabel(cam, idx, 'Camera');
                            const det = detectVirtualCamera(cam.label);
                            const active = !usingUploadedVideo && activeVideoDeviceId === cam.deviceId;
                            return (
                              <button
                                key={cam.deviceId}
                                type="button"
                                disabled={deviceSwitchBusy}
                                onClick={() => void handleSwitchCallCamera(cam.deviceId)}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition-colors disabled:opacity-50 ${
                                  active
                                    ? 'border-[#0084FF] bg-[#0084FF]/20 text-white'
                                    : 'border-white/10 bg-white/5 text-white/85 hover:bg-white/10'
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  {det.isVirtual ? (
                                    <MonitorPlay className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
                                  ) : (
                                    <Video className="h-3.5 w-3.5 shrink-0 text-white/60" />
                                  )}
                                  <span className="truncate font-medium">{label}</span>
                                </span>
                                {active ? (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
                                ) : det.isVirtual ? (
                                  <span className="shrink-0 rounded bg-[#0084FF]/25 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#93C5FD]">
                                    Virtual
                                  </span>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-white/65">Microphone</p>
                    <select
                      aria-label="Switch microphone during call"
                      disabled={deviceSwitchBusy}
                      value={activeAudioDeviceId}
                      onChange={(e) => void handleSwitchCallMic(e.target.value)}
                      className="min-h-[36px] w-full rounded-lg border border-white/15 bg-[#0B0E14] px-2.5 text-xs text-white outline-none focus:border-[#0084FF] disabled:opacity-50"
                    >
                      {callMics.map((mic, idx) => (
                        <option key={mic.deviceId} value={mic.deviceId}>
                          {formatDeviceLabel(mic, idx, 'Microphone')}
                        </option>
                      ))}
                    </select>
                  </div>

                  {deviceSwitchError && (
                    <p className="mt-2.5 text-[11px] font-medium text-[#FCA5A5]" role="alert">
                      {deviceSwitchError}
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
                <button
                  type="button"
                  onClick={handleToggleMic}
                  className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                    micMuted ? 'bg-white text-[#0B0E14]' : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                  aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                  title={micMuted ? 'Unmute' : 'Mute'}
                >
                  {micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>
                {callKind === 'video' && (
                  <button
                    type="button"
                    onClick={handleToggleCam}
                    className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                      camOff ? 'bg-white text-[#0B0E14]' : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                    aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
                    title={camOff ? 'Camera on' : 'Camera off'}
                  >
                    {camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                  </button>
                )}
                {hasLiveCallSettings && callKind === 'video' && usingUploadedVideo && mediaPerms.uploadedVideo && (
                  <button
                    type="button"
                    onClick={handleToggleUploadedVideoPlay}
                    className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                      !uploadedVideoPlaying
                        ? 'bg-[#0084FF] text-white'
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                    aria-label={uploadedVideoPlaying ? 'Pause video playback' : 'Play video playback'}
                    title={uploadedVideoPlaying ? 'Pause video' : 'Play video'}
                  >
                    {uploadedVideoPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                  </button>
                )}
                {hasLiveCallSettings && callKind === 'video' && mediaPerms.resolutionToggle && (
                  <button
                    type="button"
                    disabled={deviceSwitchBusy}
                    onClick={() =>
                      void handleSwitchCallOrientation(
                        videoOrientation === 'portrait' ? 'landscape' : 'portrait'
                      )
                    }
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 disabled:opacity-50"
                    aria-label={
                      videoOrientation === 'portrait'
                        ? 'Switch to landscape (16:9)'
                        : 'Switch to portrait (9:16)'
                    }
                    title={videoOrientation === 'portrait' ? 'Switch to landscape' : 'Switch to portrait'}
                  >
                    {videoOrientation === 'portrait' ? (
                      <RectangleHorizontal className="h-5 w-5" />
                    ) : (
                      <RectangleVertical className="h-5 w-5" />
                    )}
                  </button>
                )}
                {hasLiveCallSettings && (
                  <button
                    type="button"
                    onClick={handleToggleDeviceMenu}
                    className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                      deviceMenuOpen ? 'bg-[#0084FF] text-white' : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                    aria-label="Live call settings"
                    title="Call settings & sources"
                  >
                    <SlidersHorizontal className="h-5 w-5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleEndCall}
                  className="flex h-14 w-14 items-center justify-center rounded-full bg-[#DC2626] text-white transition-transform hover:scale-105"
                  aria-label="End call"
                  title="End call"
                >
                  <PhoneOff className="h-6 w-6" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {/* Group Info & Invite Management Modal */}
      {isGroup && groupInfoOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setGroupInfoOpen(false)}
        >
          <div
            className="safechat-scroll max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E2E6EC] bg-white p-5 shadow-xl dark:border-[#242C3A] dark:bg-[#111620]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E2E6EC] pb-3 dark:border-[#1E2430]">
              <div className="flex items-center gap-2">
                <Users className="h-4.5 w-4.5 text-[#0084FF]" />
                <h2 className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                  Group info
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGroupInfoOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
                aria-label="Close group info"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {isGroupAdmin ? (
                <form onSubmit={handleSaveGroupDetails} className="space-y-2.5">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#94A3B8]">
                      Group name
                    </span>
                    <input
                      type="text"
                      maxLength={60}
                      value={editGroupTitle}
                      onChange={(e) => setEditGroupTitle(e.target.value)}
                      className="min-h-[38px] w-full rounded-xl border border-[#D8DEE8] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#94A3B8]">
                      Description
                    </span>
                    <input
                      type="text"
                      maxLength={200}
                      value={editGroupDesc}
                      onChange={(e) => setEditGroupDesc(e.target.value)}
                      placeholder="Optional group description"
                      className="min-h-[38px] w-full rounded-xl border border-[#D8DEE8] bg-white px-3 text-xs text-[#0F172A] outline-none focus:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={groupBusy}
                    className="inline-flex min-h-[36px] items-center justify-center rounded-xl bg-[#0084FF] px-3.5 text-xs font-semibold text-white hover:bg-[#0073E0] disabled:opacity-50"
                  >
                    Save details
                  </button>
                </form>
              ) : (
                <div>
                  <p className="font-display text-base font-bold text-[#0F172A] dark:text-white">
                    {displayPeerName}
                  </p>
                  {roomState?.description && (
                    <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                      {roomState.description}
                    </p>
                  )}
                </div>
              )}

              {/* Invite Link Section */}
              <div className="rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#1E2430] dark:bg-[#0B0E14]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
                    Invite link
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      roomState?.inviteEnabled ? 'text-[#16A34A]' : 'text-[#DC2626]'
                    }`}
                  >
                    {roomState?.inviteEnabled ? 'Active' : 'Paused'}
                  </span>
                </div>
                {groupInviteUrl && (
                  <p className="mt-1.5 truncate rounded-lg bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#475569] dark:bg-[#141A24] dark:text-[#CBD5E1]">
                    {groupInviteUrl}
                  </p>
                )}
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-3 text-xs font-semibold text-white hover:bg-[#0073E0]"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
                  </button>
                  {isGroupAdmin && (
                    <>
                      <button
                        type="button"
                        disabled={groupBusy}
                        onClick={handleToggleGroupInvite}
                        className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D8DEE8] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:hover:bg-[#1E2430]"
                      >
                        {roomState?.inviteEnabled ? 'Turn off' : 'Turn on'}
                      </button>
                      <button
                        type="button"
                        disabled={groupBusy}
                        onClick={handleRotateGroupInvite}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#D8DEE8] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:hover:bg-[#1E2430]"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Reset link</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Member Roster */}
              <div>
                <p className="mb-2 text-xs font-semibold text-[#475569] dark:text-[#94A3B8]">
                  Members ({members.length})
                </p>
                <ul className="space-y-1.5">
                  {members.map((m) => (
                    <li
                      key={m.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#F1F5F9] px-2.5 py-2 dark:border-[#1A202C]"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          openContactProfile({
                            name: m.name,
                            safeNumber: m.safeNumber || '',
                            color: m.avatarColor,
                            avatarUrl: m.avatarUrl,
                            online: m.online,
                          })
                        }
                        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#19202C]"
                        aria-label={`View ${m.name} profile`}
                      >
                        <Avatar
                          name={m.name}
                          color={m.avatarColor}
                          imageUrl={m.avatarUrl}
                          size="sm"
                          online={m.online}
                          showPresence
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#0F172A] dark:text-white">
                            {m.name} {m.id === userId ? '(You)' : ''}
                          </p>
                          <p className="truncate text-[10.5px] text-[#64748B] dark:text-[#94A3B8]">
                            {m.online ? 'Online' : 'Offline'}
                            {m.isGroupAdmin ? ' · Admin' : ''}
                          </p>
                        </div>
                      </button>
                      {isGroupAdmin && m.id !== userId && m.id !== roomState?.creatorId && (
                        <button
                          type="button"
                          disabled={groupBusy}
                          onClick={() => handleRemoveGroupMember(m.id)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#DC2626] hover:bg-[#FEE2E2] dark:hover:bg-[#2B171A]"
                          title={`Remove ${m.name}`}
                          aria-label={`Remove ${m.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={groupBusy}
                onClick={handleLeaveGroup}
                className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] text-xs font-semibold text-[#DC2626] hover:bg-[#FEE2E2] dark:border-[#7F1D1D] dark:bg-[#2B171A] dark:text-[#F87171]"
              >
                Leave group
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp-style Contact Info Modal */}
      {contactProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`${contactProfile.name} contact info`}
          onClick={() => setContactProfile(null)}
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-[#E2E6EC] bg-white shadow-2xl dark:border-[#242C3A] dark:bg-[#111620]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E2E6EC] px-4 py-3 dark:border-[#1E2430]">
              <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                Contact info
              </h3>
              <button
                type="button"
                onClick={() => setContactProfile(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1A2230]"
                aria-label="Close contact info"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col items-center px-6 py-6 text-center">
              <button
                type="button"
                onClick={() =>
                  setPhotoViewer({
                    name: contactProfile.name,
                    color: contactProfile.color,
                    imageUrl: contactProfile.avatarUrl,
                  })
                }
                className="group relative rounded-full focus:outline-none focus:ring-2 focus:ring-[#0084FF]/50"
                aria-label={`View ${contactProfile.name} profile photo full size`}
              >
                <Avatar
                  name={contactProfile.name}
                  color={contactProfile.color}
                  imageUrl={contactProfile.avatarUrl}
                  size="xl"
                  online={contactProfile.online}
                  showPresence={typeof contactProfile.online === 'boolean'}
                />
                <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/0 text-white opacity-0 transition-all group-hover:bg-black/35 group-hover:opacity-100">
                  <ZoomIn className="h-6 w-6" />
                </span>
              </button>

              <h4 className="mt-4 font-display text-xl font-bold text-[#0F172A] dark:text-white">
                {contactProfile.name}
              </h4>
              {typeof contactProfile.online === 'boolean' && (
                <p
                  className={`mt-0.5 text-xs font-medium ${
                    contactProfile.online ? 'text-[#16A34A]' : 'text-[#64748B] dark:text-[#94A3B8]'
                  }`}
                >
                  {contactProfile.online ? 'Online' : 'Offline'}
                </p>
              )}

              <button
                type="button"
                onClick={() =>
                  setPhotoViewer({
                    name: contactProfile.name,
                    color: contactProfile.color,
                    imageUrl: contactProfile.avatarUrl,
                  })
                }
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#F1F5F9] px-3.5 py-1.5 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:bg-[#1A2230] dark:text-slate-100 dark:hover:bg-[#242C3A]"
              >
                <ZoomIn className="h-3.5 w-3.5 text-[#0084FF]" />
                <span>View photo</span>
              </button>
            </div>

            <div className="space-y-3 border-t border-[#E2E6EC] bg-[#F8FAFC] px-5 py-4 dark:border-[#1E2430] dark:bg-[#0B0E14]">
              {contactProfile.safeNumber ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-3 dark:border-[#242C3A] dark:bg-[#111620]">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                      SafeChat number
                    </p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[#0F172A] dark:text-white">
                      {formatSafeNumber(contactProfile.safeNumber)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyContactNumber(contactProfile.safeNumber)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] px-3 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#E2E8F0] dark:border-[#242C3A] dark:bg-[#19202C] dark:text-white dark:hover:bg-[#242C3A]"
                  >
                    {copiedContactNumber ? (
                      <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedContactNumber ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              ) : null}

              {(contactProfile.about || contactLoading) && (
                <div className="rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-3 dark:border-[#242C3A] dark:bg-[#111620]">
                  <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">About</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-[#0F172A] dark:text-slate-200">
                    {contactProfile.about || 'Loading...'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full-size Profile Photo Viewer */}
      {photoViewer && (
        <div
          className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/92 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`${photoViewer.name} profile photo`}
          onClick={() => setPhotoViewer(null)}
        >
          <div
            className="absolute inset-x-0 top-0 flex items-center justify-between px-4 py-3"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="truncate font-display text-base font-semibold text-white">
              {photoViewer.name}
            </p>
            <button
              type="button"
              onClick={() => setPhotoViewer(null)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              aria-label="Close profile photo"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {photoViewer.imageUrl ? (
            <img
              src={photoViewer.imageUrl}
              alt={`${photoViewer.name} full size profile photo`}
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()}
              className="max-h-[82vh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
            />
          ) : (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex h-72 w-72 sm:h-96 sm:w-96 items-center justify-center rounded-3xl font-display text-7xl sm:text-8xl font-bold text-white shadow-2xl"
              style={{ backgroundColor: photoViewer.color }}
            >
              {photoViewer.name
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((p) => p[0])
                .join('')
                .toUpperCase() || '?'}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
