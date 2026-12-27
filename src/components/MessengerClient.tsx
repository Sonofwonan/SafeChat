import { useEffect, useMemo, useRef, useState } from 'react';
import {
  enqueueOfflineMessage,
  getOfflineQueue,
  removeOfflineMessage,
} from '../lib/offlineQueue';
import {
  ArrowLeft,
  BarChart3,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Forward,
  Image as ImageIcon,
  Lock,
  Megaphone,
  QrCode,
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
  Ban,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  FolderOpen,
  Paperclip,
  Pencil,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  Search,
  Star,
  MonitorUp,
} from 'lucide-react';
import type {
  BroadcastBanner,
  ChatMessage,
  ConversationItem,
  ConversationKind,
  DisappearingTimer,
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
  appendCallLog,
  getDisplayContactName,
  loadChatPrefs,
  markRoomRead,
  setContactNickname,
  setRoomClearedAt,
  setRoomDraft,
  subscribeChatPrefs,
  toggleStarredMessage,
  type ChatPrefsState,
} from '../lib/chatPrefs';
import {
  isPageInBackground,
  showBackgroundCallNotification,
  startCallTitleFlash,
} from '../lib/pushAlerts';
import { Avatar } from './Avatar';
import MediaGalleryModal from './MediaGalleryModal';
import { QrCodeModal } from './QrCodeModal';
import { VoiceNotePlayer } from './VoiceNotePlayer';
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
import { getTierWallpaperStyle } from '../lib/wallpapers';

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
  onDeleteConversation?: () => void;
  onGroupUpdated?: () => void;
  onRequestUpgrade: (suggestedPlan: PlanId, reason?: string) => void;
  onPlanChange?: (planId: PlanId) => void;
  autoAcceptCall?: boolean;
  onAutoAcceptHandled?: () => void;
  focusMessageId?: string | null;
  onFocusMessageHandled?: () => void;
  availableConversations?: ConversationItem[];
  autoStartCallKind?: 'voice' | 'video' | null;
  onAutoStartCallHandled?: () => void;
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
  onDeleteConversation,
  onGroupUpdated,
  onRequestUpgrade,
  onPlanChange,
  autoAcceptCall = false,
  onAutoAcceptHandled,
  focusMessageId,
  onFocusMessageHandled,
  availableConversations = [],
  autoStartCallKind = null,
  onAutoStartCallHandled,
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

  const [draft, setDraft] = useState(() => loadChatPrefs().draftsByRoom[roomId] || '');
  const [replyTo, setReplyTo] = useState<ReplyRef | null>(null);
  const [editingMessage, setEditingMessage] = useState<{ id: string; text: string } | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<{
    dataUrls: string[];
    caption: string;
    viewOnce: boolean;
  } | null>(null);
  const [viewOnceViewer, setViewOnceViewer] = useState<{
    images: string[];
    caption?: string;
    senderName: string;
  } | null>(null);
  const [readInfoMessage, setReadInfoMessage] = useState<ChatMessage | null>(null);
  const [groupQrOpen, setGroupQrOpen] = useState(false);
  const [dismissedUnknownBanner, setDismissedUnknownBanner] = useState(false);
  const [searchFilter, setSearchFilter] = useState<'all' | 'photos' | 'files' | 'links'>('all');
  const [unreadBelowCount, setUnreadBelowCount] = useState(0);
  const [forwardMessage, setForwardMessage] = useState<ChatMessage | null>(null);
  const [forwardTargets, setForwardTargets] = useState<string[]>([]);
  const [forwardBusy, setForwardBusy] = useState(false);
  const [pollModalOpen, setPollModalOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollMulti, setPollMulti] = useState(false);
  const [callReactions, setCallReactions] = useState<Array<{ id: string; emoji: string; senderName: string }>>([]);
  const [chatPrefs, setChatPrefs] = useState<ChatPrefsState>(() => loadChatPrefs());
  const [nicknameDraft, setNicknameDraft] = useState('');
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [timerBusy, setTimerBusy] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [editGroupTitle, setEditGroupTitle] = useState('');
  const [editGroupDesc, setEditGroupDesc] = useState('');
  const [groupBusy, setGroupBusy] = useState(false);
  const groupAvatarInputRef = useRef<HTMLInputElement | null>(null);

  const [notice, setNotice] = useState<{ text: string; tone: 'error' | 'warning' | 'info' | 'success' } | null>(null);
  const [cooldownEndAt, setCooldownEndAt] = useState<number | null>(null);
  const [cooldownSecs, setCooldownSecs] = useState(0);
  const [pendingTempIds, setPendingTempIds] = useState<Set<string>>(() => new Set());
  const [queuedTempIds, setQueuedTempIds] = useState<Set<string>>(() => new Set());
  const [failedTempIds, setFailedTempIds] = useState<Set<string>>(() => new Set());
  const [uploadingImage, setUploadingImage] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);

  useEffect(() => {
    return subscribeChatPrefs(() => setChatPrefs(loadChatPrefs()));
  }, []);

  // WebRTC voice and video call state
  const [callPhase, setCallPhase] = useState<'idle' | 'outgoing' | 'incoming' | 'active'>('idle');
  const [callKind, setCallKind] = useState<'voice' | 'video'>('voice');
  const [callPeer, setCallPeer] = useState<{ id: string; name: string; color: string } | null>(null);
  const [callSeconds, setCallSeconds] = useState(0);
  const [callReconnecting, setCallReconnecting] = useState(false);
  const [callSignal, setCallSignal] = useState<{ bars: 1 | 2 | 3 | 4; rttMs: number | null } | null>(null);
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

  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatchIdx, setSearchMatchIdx] = useState(0);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [blockBusy, setBlockBusy] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Spam or unwanted messages');
  const [reportNote, setReportNote] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportDone, setReportDone] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const intentionallyClosedRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingStartedRef = useRef(0);
  const recordingCanceledRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  const savedCameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const videoControllerRef = useRef<UploadedVideoController | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const incomingOfferRef = useRef<{ sdp: RTCSessionDescriptionInit; callKind: 'voice' | 'video'; fromUserId: string; fromName: string; fromColor: string; silenced?: boolean } | null>(null);
  const callPhaseRef = useRef<'idle' | 'outgoing' | 'incoming' | 'active'>('idle');
  const callDirectionRef = useRef<'incoming' | 'outgoing'>('outgoing');
  const callKindRef = useRef<'voice' | 'video'>('voice');
  const callSecondsRef = useRef(0);
  const callPeerRef = useRef<{ id: string; name: string; color: string } | null>(null);
  const callReconnectAttemptRef = useRef(0);
  const callDisconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callGiveUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callIceRestartingRef = useRef(false);
  const failedPayloadsRef = useRef<Map<string, Record<string, unknown>>>(new Map());
  const swipeTouchRef = useRef<{ id: string; x: number; y: number } | null>(null);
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
  callKindRef.current = callKind;
  callSecondsRef.current = callSeconds;
  callPeerRef.current = callPeer;

  function recordLocalCallLog(status: 'missed' | 'declined' | 'ended', durationSec = 0) {
    if (isGroup) return;
    appendCallLog({
      id: `${roomId}-${Date.now()}`,
      roomId,
      peerName: peerName || callPeerRef.current?.name || 'Contact',
      peerNumber: peerNumber || '',
      peerColor: peerColor || callPeerRef.current?.color || 'var(--sc-accent)',
      peerAvatarUrl,
      callKind: callKindRef.current,
      direction: callDirectionRef.current,
      status,
      durationSec: status === 'ended' ? Math.max(0, Math.round(durationSec)) : 0,
      createdAt: Date.now(),
    });
  }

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

  function clearCallReconnectTimers() {
    if (callDisconnectTimerRef.current) {
      clearTimeout(callDisconnectTimerRef.current);
      callDisconnectTimerRef.current = null;
    }
    if (callGiveUpTimerRef.current) {
      clearTimeout(callGiveUpTimerRef.current);
      callGiveUpTimerRef.current = null;
    }
  }

  function scheduleCallGiveUp(pc: RTCPeerConnection) {
    if (callGiveUpTimerRef.current) return;
    callGiveUpTimerRef.current = setTimeout(() => {
      callGiveUpTimerRef.current = null;
      if (pcRef.current !== pc || callPhaseRef.current === 'idle') return;
      cleanupCall();
      setNotice({ text: 'Call lost due to connection drop.', tone: 'warning' });
    }, 18_000);
  }

  async function attemptCallIceRestart(pc: RTCPeerConnection) {
    if (pcRef.current !== pc || callPhaseRef.current === 'idle') return;
    if (pc.connectionState === 'closed' || pc.signalingState === 'closed') return;
    if (callIceRestartingRef.current) return;
    if (callReconnectAttemptRef.current >= 3) {
      cleanupCall();
      setNotice({ text: 'Call lost due to connection drop.', tone: 'warning' });
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      scheduleCallGiveUp(pc);
      return;
    }
    callIceRestartingRef.current = true;
    callReconnectAttemptRef.current += 1;
    setCallReconnecting(true);
    scheduleCallGiveUp(pc);
    try {
      const offer = await pc.createOffer({ iceRestart: true });
      if (pcRef.current !== pc) return;
      await pc.setLocalDescription(offer);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'call:offer',
            callKind: callKindRef.current,
            sdp: offer,
            iceRestart: true,
          })
        );
      }
    } catch {
      // allow retry or give-up timer to end the call
    } finally {
      callIceRestartingRef.current = false;
    }
  }

  function cleanupCall() {
    clearCallReconnectTimers();
    callReconnectAttemptRef.current = 0;
    callIceRestartingRef.current = false;
    setCallReconnecting(false);
    setCallSignal(null);
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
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
    if (screenTrackRef.current) {
      try {
        screenTrackRef.current.stop();
      } catch {
        // ignore stop errors
      }
      screenTrackRef.current = null;
    }
    savedCameraTrackRef.current = null;
    setScreenSharing(false);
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

    const handleCallLinkState = (state: RTCPeerConnectionState | RTCIceConnectionState) => {
      if (pcRef.current !== pc) return;
      if (state === 'connected' || state === 'completed') {
        clearCallReconnectTimers();
        callReconnectAttemptRef.current = 0;
        callIceRestartingRef.current = false;
        setCallReconnecting(false);
        setCallPhase('active');
        attachStreamsToMedia();
      } else if (state === 'disconnected') {
        if (callPhaseRef.current === 'active') {
          setCallReconnecting(true);
          scheduleCallGiveUp(pc);
          if (!callDisconnectTimerRef.current) {
            const delayMs = callDirectionRef.current === 'outgoing' ? 2500 : 5000;
            callDisconnectTimerRef.current = setTimeout(() => {
              callDisconnectTimerRef.current = null;
              if (pcRef.current !== pc || callPhaseRef.current !== 'active') return;
              const connState = pc.connectionState;
              const iceState = pc.iceConnectionState;
              if (connState === 'connected' || iceState === 'connected' || iceState === 'completed') {
                return;
              }
              void attemptCallIceRestart(pc);
            }, delayMs);
          }
        }
      } else if (state === 'failed') {
        if (callPhaseRef.current === 'active' && callReconnectAttemptRef.current < 3) {
          setCallReconnecting(true);
          scheduleCallGiveUp(pc);
          void attemptCallIceRestart(pc);
        } else {
          cleanupCall();
          setNotice({ text: 'Call lost due to connection drop.', tone: 'warning' });
        }
      } else if (state === 'closed') {
        cleanupCall();
      }
    };

    pc.onconnectionstatechange = () => {
      handleCallLinkState(pc.connectionState);
    };

    pc.oniceconnectionstatechange = () => {
      handleCallLinkState(pc.iceConnectionState);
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
      setCallSignal(null);
      return;
    }
    const id = setInterval(() => setCallSeconds((s) => s + 1), 1000);
    const pollStats = async () => {
      const pc = pcRef.current;
      if (!pc || pc.connectionState === 'closed') return;
      try {
        const stats = await pc.getStats();
        let rttMs: number | null = null;
        let packetsLost = 0;
        let packetsReceived = 0;
        stats.forEach((report) => {
          if (
            report.type === 'candidate-pair' &&
            report.state === 'succeeded' &&
            typeof report.currentRoundTripTime === 'number'
          ) {
            const candidateRtt = Math.round(report.currentRoundTripTime * 1000);
            if (rttMs === null || candidateRtt < rttMs) rttMs = candidateRtt;
          } else if (report.type === 'inbound-rtp') {
            if (typeof report.packetsLost === 'number') packetsLost += Math.max(0, report.packetsLost);
            if (typeof report.packetsReceived === 'number') packetsReceived += Math.max(0, report.packetsReceived);
          }
        });
        const lossRatio = packetsReceived + packetsLost > 0 ? packetsLost / (packetsReceived + packetsLost) : 0;
        let bars: 1 | 2 | 3 | 4 = 4;
        if ((rttMs !== null && rttMs > 400) || lossRatio > 0.08) bars = 1;
        else if ((rttMs !== null && rttMs > 220) || lossRatio > 0.04) bars = 2;
        else if ((rttMs !== null && rttMs > 110) || lossRatio > 0.015) bars = 3;
        setCallSignal({ bars, rttMs });
      } catch {
        // ignore transient stats read error
      }
    };
    void pollStats();
    const statsTimer = setInterval(() => {
      void pollStats();
    }, 2500);
    return () => {
      clearInterval(id);
      clearInterval(statsTimer);
    };
  }, [callPhase]);

  // Play classic telephone ringback (caller) or incoming ringtone (receiver) until answered/ended
  useEffect(() => {
    if (callPhase === 'outgoing') {
      const stopTone = startRingbackTone();
      const timeoutId = setTimeout(() => {
        if (callPhaseRef.current === 'outgoing') {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'call:end', callKind: callKindRef.current, durationSec: 0 }));
          }
          recordLocalCallLog('missed', 0);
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
        // Flush any text/like messages queued while offline in strict send order
        const queued = getOfflineQueue(roomId);
        if (queued.length > 0) {
          for (const item of queued) {
            failedPayloadsRef.current.set(item.id, item.payload);
            setPendingTempIds((prev) => new Set(prev).add(item.id));
            try {
              ws.send(JSON.stringify(item.payload));
            } catch {
              // keep in queue for the next reconnect
            }
          }
          setNotice({
            text: `Sending ${queued.length} queued message${queued.length === 1 ? '' : 's'}...`,
            tone: 'info',
          });
        }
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
          const queued = getOfflineQueue(roomId);
          if (queued.length > 0) {
            const existingIds = new Set(nextRoom.messages.map((m) => m.id));
            const restored: ChatMessage[] = [];
            const nextQueuedIds = new Set<string>();
            for (const item of queued) {
              if (existingIds.has(item.id)) {
                removeOfflineMessage(roomId, item.id);
                continue;
              }
              failedPayloadsRef.current.set(item.id, item.payload);
              nextQueuedIds.add(item.id);
              restored.push({
                id: item.id,
                roomId,
                senderId: userId,
                senderName: userName,
                senderColor: avatarColor,
                senderPlan: effectivePlanId,
                kind: item.payload.kind === 'like' ? 'like' : 'text',
                text: String(item.payload.text ?? ''),
                reactions: {},
                createdAt: item.createdAt,
              });
            }
            if (restored.length > 0) {
              nextRoom.messages = [...nextRoom.messages, ...restored];
            }
            setQueuedTempIds(nextQueuedIds);
          } else {
            setQueuedTempIds(new Set());
          }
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
          failedPayloadsRef.current.delete(msg.id);
          removeOfflineMessage(roomId, msg.id);
          setQueuedTempIds((prev) => {
            if (!prev.has(msg.id)) return prev;
            const next = new Set(prev);
            next.delete(msg.id);
            return next;
          });
          setFailedTempIds((prev) => {
            if (!prev.has(msg.id)) return prev;
            const next = new Set(prev);
            next.delete(msg.id);
            return next;
          });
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
          if (msg.senderId !== userId && !shouldAutoScrollRef.current) {
            setUnreadBelowCount((c) => c + 1);
          }
          if (msg.senderId !== userId && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'message:read', messageId: msg.id }));
          }
          return;
        }

        if (type === 'message:poll-updated' && typeof data.messageId === 'string' && data.poll) {
          const targetId = data.messageId;
          const nextPoll = data.poll as ChatMessage['poll'];
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) => (m.id === targetId ? { ...m, poll: nextPoll } : m)),
                }
              : prev
          );
          return;
        }

        if (type === 'call:reaction' && typeof data.emoji === 'string') {
          const rid = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const emoji = data.emoji;
          const senderName = typeof data.senderName === 'string' ? data.senderName : '';
          setCallReactions((prev) => [...prev.slice(-6), { id: rid, emoji, senderName }]);
          window.setTimeout(() => {
            setCallReactions((prev) => prev.filter((item) => item.id !== rid));
          }, 2200);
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

        if (type === 'message:deleted_soft' && data.message) {
          const softDeleted = data.message as ChatMessage;
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) => (m.id === softDeleted.id ? softDeleted : m)),
                  pinnedMessageId: prev.pinnedMessageId === softDeleted.id ? undefined : prev.pinnedMessageId,
                }
              : prev
          );
          return;
        }

        if (type === 'message:view-once-opened' && typeof data.messageId === 'string') {
          const targetId = data.messageId;
          const viewedBy = Array.isArray(data.viewedBy)
            ? data.viewedBy.filter((x): x is string => typeof x === 'string')
            : [];
          const cleared = data.cleared === true;
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    m.id === targetId
                      ? {
                          ...m,
                          viewedBy,
                          imageData:
                            cleared || (m.senderId !== userId && viewedBy.includes(userId))
                              ? undefined
                              : m.imageData,
                          extraImages:
                            cleared || (m.senderId !== userId && viewedBy.includes(userId))
                              ? undefined
                              : m.extraImages,
                        }
                      : m
                  ),
                }
              : prev
          );
          return;
        }

        if (type === 'message:pinned') {
          const targetId = typeof data.messageId === 'string' ? data.messageId : '';
          const pinnedMessageId = typeof data.pinnedMessageId === 'string' ? data.pinnedMessageId : undefined;
          const pinnedBy = typeof data.pinnedBy === 'string' ? data.pinnedBy : undefined;
          setRoomState((prev) =>
            prev
              ? {
                  ...prev,
                  pinnedMessageId,
                  messages: prev.messages.map((m) => ({
                    ...m,
                    pinnedAt: m.id === pinnedMessageId ? Date.now() : undefined,
                    pinnedBy: m.id === pinnedMessageId ? pinnedBy : m.id === targetId ? undefined : m.pinnedBy,
                  })),
                }
              : prev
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
            if (failedPayloadsRef.current.has(failedTempId)) {
              setFailedTempIds((prev) => new Set(prev).add(failedTempId));
            } else {
              setRoomState((prev) =>
                prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== failedTempId) } : prev
              );
            }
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
          if (Boolean(data.iceRestart) && callPhaseRef.current === 'active' && pcRef.current) {
            const pc = pcRef.current;
            setCallReconnecting(true);
            pc.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit))
              .then(async () => {
                await flushPendingIce(pc);
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ type: 'call:answer', sdp: answer }));
                }
              })
              .catch(() => {
                // keep existing give-up timer in control if restart fails
              });
            return;
          }
          if (callPhaseRef.current !== 'idle') {
            ws.send(JSON.stringify({ type: 'call:reject', reason: 'Busy' }));
            return;
          }
          const incomingKind: 'voice' | 'video' = data.callKind === 'video' ? 'video' : 'voice';
          const caller = {
            id: String(data.fromUserId ?? ''),
            name: String(data.fromName ?? 'Partner'),
            color: String(data.fromColor ?? 'var(--sc-accent)'),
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
          callDirectionRef.current = 'incoming';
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
          recordLocalCallLog('declined', 0);
          cleanupCall();
          setNotice({ text: 'Call declined.', tone: 'info' });
          return;
        }

        if (type === 'call:end') {
          recordLocalCallLog(callPhaseRef.current === 'active' ? 'ended' : 'missed', callSecondsRef.current);
          cleanupCall();
          setNotice({ text: 'Call ended.', tone: 'info' });
          return;
        }

        if (type === 'call:unavailable') {
          recordLocalCallLog('missed', 0);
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

  const clearedAt = chatPrefs.clearedAtByRoom[roomId] ?? 0;
  const messages = useMemo(
    () => (roomState?.messages ?? []).filter((m) => m.createdAt > clearedAt),
    [roomState?.messages, clearedAt]
  );
  const typingPeers = useMemo(() => {
    if (!roomState) return [];
    return roomState.members.filter(
      (m) => m.id !== userId && roomState.typingUserIds.includes(m.id)
    );
  }, [roomState, userId]);

  useEffect(() => {
    if (messages.length > 0) {
      markRoomRead(roomId, messages[messages.length - 1].createdAt);
    } else {
      markRoomRead(roomId);
    }
  }, [roomId, messages]);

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
    if (nearBottom) setUnreadBelowCount(0);
  }

  function scrollToBottom() {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    shouldAutoScrollRef.current = true;
    setShowScrollBottom(false);
    setUnreadBelowCount(0);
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
    setConfirmClearHistory(false);
    const key = target.safeNumber || roomId;
    setNicknameDraft(chatPrefs.nicknames[key] || '');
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
  const tierWallpaperStyle = useMemo(
    () =>
      getTierWallpaperStyle(
        effectivePlanId,
        dark,
        config.settings.display?.tierWallpapersEnabled !== false
      ),
    [effectivePlanId, dark, config.settings.display?.tierWallpapersEnabled]
  );
  const activeDesignStyle = config.settings.display?.designStyle ?? 'classic';
  const useGlobalDesignAccent =
    activeDesignStyle !== 'classic' || activeTheme.id === 'messenger';
  const uiAccentColor = useGlobalDesignAccent
    ? 'var(--sc-accent)'
    : activeTheme.primary;
  const ownBubbleBg = useGlobalDesignAccent
    ? { backgroundColor: 'var(--sc-accent)' }
    : {
        backgroundImage: `linear-gradient(135deg, ${activeTheme.gradientFrom}, ${activeTheme.gradientTo})`,
      };
  const isMuted = Boolean(selfMember?.mutedUntil && selfMember.mutedUntil > Date.now());
  const isRestricted = Boolean(selfMember?.restrictedFromMessaging);
  const isSubscribed = selfMember ? selfMember.isSubscribed : effectivePlanId !== 'free';
  const shouldBlurContent = Boolean(
    config.settings.blurUnpaidContent && !isSubscribed && !roomState?.paidReplyUnlocked
  );
  const isAnnouncementBlocked = Boolean(
    (roomState?.kind ?? activeKind ?? 'direct') === 'group' &&
      roomState?.announcementOnly &&
      !(roomState?.creatorId === userId || roomState?.adminIds?.includes(userId))
  );
  const composerDisabled =
    connState === 'closed' || Boolean(roomState?.locked) || isRestricted || isAnnouncementBlocked;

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
    if (!editingMessage) {
      setRoomDraft(roomId, val);
    }
    if (val.trim().length > 0) {
      sendTyping(true);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => sendTyping(false), 1800);
    } else {
      sendTyping(false);
    }
  }

  function sendPayload(
    kind: 'text' | 'image' | 'audio' | 'video' | 'file' | 'like',
    text: string,
    imageData?: string,
    extra?: {
      extraImages?: string[];
      viewOnce?: boolean;
      audioData?: string;
      audioDuration?: number;
      videoData?: string;
      videoDuration?: number;
      fileData?: string;
      fileName?: string;
      fileSize?: number;
      fileMime?: string;
    }
  ) {
    const id = makeClientId('msg');
    const payload: Record<string, unknown> = {
      id,
      clientTempId: id,
      type: 'message:send',
      kind,
      text,
      imageData,
      ...extra,
      replyTo: replyTo ?? undefined,
    };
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
      ...extra,
      replyTo: replyTo ?? undefined,
      reactions: {},
      createdAt: Date.now(),
    };
    failedPayloadsRef.current.set(id, payload);
    setRoomState((prev) =>
      prev && !prev.messages.some((m) => m.id === id)
        ? { ...prev, messages: [...prev.messages, optimisticMsg] }
        : prev
    );
    shouldAutoScrollRef.current = true;
    setReplyTo(null);
    sendTyping(false);

    const ws = wsRef.current;
    const canQueueOffline = kind === 'text' || kind === 'like';
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      if (canQueueOffline) {
        enqueueOfflineMessage(roomId, id, payload, optimisticMsg.createdAt);
        setQueuedTempIds((prev) => new Set(prev).add(id));
        setPendingTempIds((prev) => new Set(prev).add(id));
        setNotice({ text: 'Offline — message queued and will send when back online.', tone: 'info' });
      } else {
        setFailedTempIds((prev) => new Set(prev).add(id));
        setNotice({ text: 'Message could not send. Tap Retry when connected.', tone: 'warning' });
      }
      return;
    }
    setPendingTempIds((prev) => new Set(prev).add(id));
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      if (canQueueOffline) {
        enqueueOfflineMessage(roomId, id, payload, optimisticMsg.createdAt);
        setQueuedTempIds((prev) => new Set(prev).add(id));
        setNotice({ text: 'Offline — message queued and will send when back online.', tone: 'info' });
      } else {
        setPendingTempIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setFailedTempIds((prev) => new Set(prev).add(id));
      }
    }
  }

  function handleCancelQueuedMessage(tempId: string) {
    removeOfflineMessage(roomId, tempId);
    failedPayloadsRef.current.delete(tempId);
    setQueuedTempIds((prev) => {
      const next = new Set(prev);
      next.delete(tempId);
      return next;
    });
    setPendingTempIds((prev) => {
      const next = new Set(prev);
      next.delete(tempId);
      return next;
    });
    setRoomState((prev) =>
      prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== tempId) } : prev
    );
  }

  function handleRetryMessage(messageId: string) {
    const payload = failedPayloadsRef.current.get(messageId);
    const ws = wsRef.current;
    if (!payload) return;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setNotice({ text: 'Still reconnecting. Please try again in a moment.', tone: 'warning' });
      return;
    }
    setFailedTempIds((prev) => {
      const next = new Set(prev);
      next.delete(messageId);
      return next;
    });
    setPendingTempIds((prev) => new Set(prev).add(messageId));
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      setPendingTempIds((prev) => {
        const next = new Set(prev);
        next.delete(messageId);
        return next;
      });
      setFailedTempIds((prev) => new Set(prev).add(messageId));
    }
  }

  function blurAfterSendOnMobile() {
    if (typeof window === 'undefined') return;
    const isTouchOrMobile =
      window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768;
    if (isTouchOrMobile) {
      inputRef.current?.blur();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      window.setTimeout(() => {
        if (window.scrollY !== 0) window.scrollTo(0, 0);
      }, 60);
    } else {
      inputRef.current?.focus();
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (composerDisabled) return;
    if (editingMessage) {
      const nextText = draft.trim();
      if (!nextText) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        setNotice({ text: 'Reconnecting, please wait a moment.', tone: 'warning' });
        return;
      }
      ws.send(
        JSON.stringify({
          type: 'message:edit',
          messageId: editingMessage.id,
          text: nextText,
        })
      );
      setEditingMessage(null);
      setDraft('');
      setShowEmojiPicker(false);
      sendTyping(false);
      blurAfterSendOnMobile();
      return;
    }
    if (!draft.trim()) {
      sendPayload('like', '👍');
      blurAfterSendOnMobile();
      return;
    }
    const text = draft.trim();
    setDraft('');
    setRoomDraft(roomId, '');
    setShowEmojiPicker(false);
    sendPayload('text', text);
    blurAfterSendOnMobile();
  }

  async function handleStartCall(kind: 'voice' | 'video') {
    if (composerDisabled || isGroup) return;
    if (callPhaseRef.current !== 'idle') return;
    callDirectionRef.current = 'outgoing';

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
          text: 'Saved camera or video wasn’t available, using your default camera instead.',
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
        color: primaryPeer?.avatarColor || peerColor || 'var(--sc-accent)',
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
          text: 'Saved camera or video wasn’t available, using your default camera instead.',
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
      wsRef.current.send(JSON.stringify({ type: 'call:reject', reason: 'Declined', callKind: callKindRef.current }));
    }
    recordLocalCallLog('declined', 0);
    cleanupCall();
  }

  function handleEndCall() {
    const duration = callPhaseRef.current === 'active' ? callSecondsRef.current : 0;
    const status = callPhaseRef.current === 'active' ? 'ended' : 'missed';
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:end',
          callKind: callKindRef.current,
          durationSec: duration,
        })
      );
    }
    recordLocalCallLog(status, duration);
    cleanupCall();
  }

  async function handleToggleScreenShare() {
    const pc = pcRef.current;
    const localStream = localStreamRef.current;
    if (!pc || !localStream) return;

    if (screenSharing && screenTrackRef.current) {
      const screenTrack = screenTrackRef.current;
      screenTrackRef.current = null;
      try {
        screenTrack.stop();
      } catch {
        // ignore stop errors
      }
      const restoreTrack = savedCameraTrackRef.current;
      savedCameraTrackRef.current = null;
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && restoreTrack) {
        await sender.replaceTrack(restoreTrack).catch(() => {});
        localStream.removeTrack(screenTrack);
        localStream.addTrack(restoreTrack);
        attachStreamsToMedia();
      }
      setScreenSharing(false);
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setNotice({ text: 'Screen sharing is not supported in this browser.', tone: 'warning' });
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      const currentCamTrack = localStream.getVideoTracks()[0] ?? null;
      savedCameraTrackRef.current = currentCamTrack;
      screenTrackRef.current = screenTrack;
      if (sender) {
        await sender.replaceTrack(screenTrack);
      }
      if (currentCamTrack) {
        localStream.removeTrack(currentCamTrack);
      }
      localStream.addTrack(screenTrack);
      attachStreamsToMedia();
      setScreenSharing(true);
      screenTrack.onended = () => {
        if (screenTrackRef.current === screenTrack) {
          void handleToggleScreenShare();
        }
      };
    } catch {
      // user canceled picker
    }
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
      setDeviceSwitchError('That camera wasn’t active, fell back to your default camera.');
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
    const files = Array.from(e.target.files ?? []).slice(0, 6);
    e.target.value = '';
    if (files.length === 0) return;

    if (!config.settings.imageUploadsEnabled) {
      setNotice({ text: 'Photo sharing is paused right now.', tone: 'warning' });
      return;
    }

    setUploadingImage(true);
    try {
      const compressedList: string[] = [];
      for (const file of files) {
        const compressed = await compressImageFile(file, config.rateLimits.maxImageKB);
        compressedList.push(compressed);
      }
      setPendingPhoto({ dataUrls: compressedList, caption: '', viewOnce: false });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : 'Could not prepare those photos.',
        tone: 'error',
      });
    } finally {
      setUploadingImage(false);
    }
  }

  function handleSendPendingPhoto(e?: React.FormEvent) {
    e?.preventDefault();
    if (!pendingPhoto || pendingPhoto.dataUrls.length === 0) return;
    const { dataUrls, caption, viewOnce } = pendingPhoto;
    setPendingPhoto(null);
    sendPayload('image', caption.trim().slice(0, 240), dataUrls[0], {
      extraImages: dataUrls.length > 1 ? dataUrls.slice(1, 6) : undefined,
      viewOnce: viewOnce || undefined,
    });
    if (shouldBlurContent && config.settings.showUpgradePrompts) {
      setTimeout(() => {
        onRequestUpgrade('pro', 'Upgrade to send and view clear photos.');
      }, 350);
    }
  }

  function handleOpenViewOnce(msg: ChatMessage) {
    if (shouldBlurContent) {
      onRequestUpgrade('pro', 'Upgrade to view photos clearly.');
      return;
    }
    const imgs = [msg.imageData, ...(msg.extraImages ?? [])].filter((u): u is string => Boolean(u));
    if (imgs.length === 0) return;
    setViewOnceViewer({ images: imgs, caption: msg.text || undefined, senderName: msg.senderName });
    if (msg.senderId !== userId) {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'message:view-once', messageId: msg.id }));
      }
      setRoomState((prev) =>
        prev
          ? {
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === msg.id
                  ? {
                      ...m,
                      viewedBy: Array.from(new Set([...(m.viewedBy ?? []), userId])),
                      imageData: undefined,
                      extraImages: undefined,
                    }
                  : m
              ),
            }
          : prev
      );
    }
  }

  useEffect(() => {
    if (!focusMessageId || messages.length === 0) return;
    const exists = messages.some((m) => m.id === focusMessageId);
    if (!exists) return;
    const t = window.setTimeout(() => {
      jumpToMessage(focusMessageId);
      onFocusMessageHandled?.();
    }, 150);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMessageId, messages.length]);

  useEffect(() => {
    if (!autoStartCallKind || connState !== 'connected') return;
    onAutoStartCallHandled?.();
    void handleStartCall(autoStartCallKind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartCallKind, connState]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (forwardMessage) {
          setForwardMessage(null);
          return;
        }
        if (pollModalOpen) {
          setPollModalOpen(false);
          return;
        }
        if (searchOpen) {
          setSearchOpen(false);
          setSearchQuery('');
          return;
        }
        if (activeReactionMsgId) {
          setActiveReactionMsgId(null);
          return;
        }
        if (replyTo) {
          setReplyTo(null);
          return;
        }
        if (editingMessage) {
          setEditingMessage(null);
          setDraft('');
          return;
        }
      }
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || (e.target as HTMLElement | null)?.isContentEditable;
      if (!isTyping && e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const lastIncoming = [...messages].reverse().find((m) => m.senderId !== userId && !m.deleted && m.kind !== 'system' && m.kind !== 'call');
        if (lastIncoming) {
          e.preventDefault();
          setReplyTo({
            id: lastIncoming.id,
            senderName: lastIncoming.senderName,
            preview: lastIncoming.text ? lastIncoming.text.slice(0, 60) : lastIncoming.kind,
          });
          inputRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [forwardMessage, pollModalOpen, searchOpen, activeReactionMsgId, replyTo, editingMessage, messages, userId]);

  async function handleConfirmForward() {
    if (!forwardMessage || forwardTargets.length === 0 || forwardBusy) return;
    setForwardBusy(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SafeChat',
      };
      if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/forward`, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ messageId: forwardMessage.id, targetRoomIds: forwardTargets }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ text: data.error || 'Could not forward message.', tone: 'error' });
        return;
      }
      setNotice({
        text: `Forwarded to ${forwardTargets.length} chat${forwardTargets.length === 1 ? '' : 's'}.`,
        tone: 'success',
      });
      setForwardMessage(null);
      setForwardTargets([]);
      onGroupUpdated?.();
    } finally {
      setForwardBusy(false);
    }
  }

  function handleSendPoll(e: React.FormEvent) {
    e.preventDefault();
    const q = pollQuestion.trim().slice(0, 160);
    const opts = pollOptions.map((o) => o.trim().slice(0, 80)).filter(Boolean);
    if (!q || opts.length < 2) {
      setNotice({ text: 'Add a question and at least 2 options.', tone: 'warning' });
      return;
    }
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setNotice({ text: 'Not connected right now.', tone: 'warning' });
      return;
    }
    const id = makeClientId('msg');
    ws.send(
      JSON.stringify({
        id,
        clientTempId: id,
        type: 'message:send',
        kind: 'poll',
        text: q,
        poll: {
          question: q,
          options: opts,
          multiSelect: pollMulti,
        },
      })
    );
    setPollModalOpen(false);
    setPollQuestion('');
    setPollOptions(['', '']);
    setPollMulti(false);
  }

  function handleVotePoll(messageId: string, optionId: string) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'message:vote', messageId, optionId }));
  }

  function handleSendCallReaction(emoji: string) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'call:reaction', emoji }));
  }

  function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.readAsDataURL(file);
    });
  }

  async function handleDocSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      setNotice({ text: 'Documents must be 1.5 MB or smaller.', tone: 'error' });
      return;
    }
    setUploadingImage(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      sendPayload('file', file.name, undefined, {
        fileData: dataUrl,
        fileName: file.name,
        fileSize: file.size,
        fileMime: file.type || 'application/octet-stream',
      });
    } catch {
      setNotice({ text: 'Could not read that document.', tone: 'error' });
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleVideoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setNotice({ text: 'Short chat videos must be 3 MB or smaller.', tone: 'error' });
      return;
    }
    setUploadingImage(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const duration = await new Promise<number>((resolve) => {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.onloadedmetadata = () => resolve(Number.isFinite(v.duration) ? Math.round(v.duration) : 0);
        v.onerror = () => resolve(0);
        v.src = URL.createObjectURL(file);
        setTimeout(() => resolve(0), 2500);
      });
      sendPayload('video', '', undefined, {
        videoData: dataUrl,
        videoDuration: duration,
      });
    } catch {
      setNotice({ text: 'Could not prepare that video.', tone: 'error' });
    } finally {
      setUploadingImage(false);
    }
  }

  async function startVoiceRecording() {
    if (composerDisabled || recordingAudio) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice({ text: 'Voice notes are not supported in this browser.', tone: 'warning' });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recordingCanceledRef.current = false;
      recordingStartedRef.current = Date.now();
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        const secs = Math.max(1, Math.round((Date.now() - recordingStartedRef.current) / 1000));
        setRecordingAudio(false);
        setRecordingSeconds(0);
        if (recordingCanceledRef.current) return;
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;
        if (blob.size > 1.5 * 1024 * 1024) {
          setNotice({ text: 'Voice note is too large. Keep it shorter.', tone: 'error' });
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          sendPayload('audio', '', undefined, {
            audioData: String(reader.result || ''),
            audioDuration: secs,
          });
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingAudio(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((s) => {
          if (s >= 119) {
            stopVoiceRecording(false);
            return s;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setNotice({ text: 'Allow microphone access to send voice notes.', tone: 'warning' });
    }
  }

  function stopVoiceRecording(cancel: boolean) {
    recordingCanceledRef.current = cancel;
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setRecordingAudio(false);
      setRecordingSeconds(0);
    }
  }

  function handlePinMessage(messageId: string) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'message:pin', messageId }));
    setActiveReactionMsgId(null);
  }

  function handleDeleteMessage(messageId: string) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'message:delete', messageId }));
    setActiveReactionMsgId(null);
  }

  function jumpToMessage(messageId: string) {
    const el = document.getElementById(`msg-${messageId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-[var(--sc-accent)]/60', 'rounded-2xl');
      setTimeout(() => {
        el.classList.remove('ring-2', 'ring-[var(--sc-accent)]/60', 'rounded-2xl');
      }, 1600);
    }
  }

  async function handleToggleBlock(targetNumber: string, isCurrentlyBlocked: boolean) {
    if (!targetNumber || blockBusy) return;
    setBlockBusy(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SafeChat',
        ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
      };
      let res: Response;
      if (isCurrentlyBlocked && primaryPeer?.id) {
        res = await fetch(`/api/account/block/${encodeURIComponent(primaryPeer.id)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers,
        });
      } else {
        res = await fetch('/api/account/block', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ target: targetNumber }),
        });
      }
      const data = await res.json();
      if (res.ok && data.profile && onProfileUpdate) {
        onProfileUpdate(data.profile as UserProfile);
        setNotice({
          text: isCurrentlyBlocked ? 'Contact unblocked.' : 'Contact blocked.',
          tone: 'info',
        });
      } else if (!res.ok) {
        setNotice({ text: data.error || 'Could not update block status.', tone: 'error' });
      }
    } catch {
      setNotice({ text: 'Could not reach server.', tone: 'error' });
    } finally {
      setBlockBusy(false);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!contactProfile || reportBusy) return;
    setReportBusy(true);
    setReportDone(null);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({
          reportedSafeNumber: contactProfile.safeNumber,
          roomId,
          reason: reportReason,
          note: reportNote.trim(),
        }),
      });
      if (res.ok) {
        setReportDone('Report sent to SafeChat team.');
        setReportNote('');
        setReportOpen(false);
      } else {
        const d = await res.json();
        setReportDone(d.error || 'Could not send report.');
      }
    } catch {
      setReportDone('Could not reach server.');
    } finally {
      setReportBusy(false);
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

  async function handleGroupAvatarSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isGroupAdmin) return;
    setGroupBusy(true);
    try {
      const compressed = await compressImageFile(file, 220);
      const res = await fetch(`/api/groups/${encodeURIComponent(roomId)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ avatarUrl: compressed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.error || 'Could not update group photo.', tone: 'error' });
        return;
      }
      if (data.group) setRoomState(data.group as RoomPublicState);
      onGroupUpdated?.();
      setNotice({ text: 'Group photo updated.', tone: 'success' });
    } catch {
      setNotice({ text: 'Could not prepare that photo.', tone: 'error' });
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleRemoveGroupAvatar() {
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
        body: JSON.stringify({ avatarUrl: '' }),
      });
      const data = await res.json();
      if (res.ok && data.group) {
        setRoomState(data.group as RoomPublicState);
        onGroupUpdated?.();
      }
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleToggleAnnouncementOnly() {
    if (!isGroupAdmin || !roomState) return;
    setGroupBusy(true);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(roomId)}/announcement`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ enabled: !roomState.announcementOnly }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.error || 'Could not update announcement mode.', tone: 'error' });
        return;
      }
      if (data.group) setRoomState(data.group as RoomPublicState);
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleSetMemberAdmin(targetUserId: string, makeAdmin: boolean) {
    if (!isGroupAdmin) return;
    setGroupBusy(true);
    try {
      const res = await fetch(`/api/groups/${encodeURIComponent(roomId)}/members/role`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ userId: targetUserId, isAdmin: makeAdmin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.error || 'Could not update member role.', tone: 'error' });
        return;
      }
      if (data.group) setRoomState(data.group as RoomPublicState);
      setNotice({ text: makeAdmin ? 'Member promoted to admin.' : 'Admin role removed.', tone: 'success' });
    } finally {
      setGroupBusy(false);
    }
  }

  async function handleSetRoomTimer(timer: DisappearingTimer) {
    setTimerBusy(true);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/timer`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SafeChat',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ timer }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.error || 'Could not update timer.', tone: 'error' });
        return;
      }
      if (data.room) setRoomState(data.room as RoomPublicState);
      setNotice({
        text: timer === 'off' ? 'Disappearing messages turned off.' : 'Disappearing messages updated.',
        tone: 'success',
      });
    } finally {
      setTimerBusy(false);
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

  const rawDisplayPeerName = isGroup
    ? roomState?.title || peerName || 'Group'
    : primaryPeer?.name || peerName || roomId;
  const displayPeerName = getDisplayContactName(chatPrefs, peerNumber, roomId, rawDisplayPeerName);
  const displayPeerColor = isGroup
    ? roomState?.avatarColor || peerColor || activeTheme.primary
    : primaryPeer?.avatarColor || peerColor || activeTheme.primary;
  const displayPeerAvatarUrl = isGroup
    ? roomState?.avatarUrl || peerAvatarUrl || ''
    : primaryPeer?.avatarUrl || peerAvatarUrl || '';
  const headerTitle = displayPeerName;

  function renderTextWithLinks(text: string, isOwn: boolean) {
    const tokenRegex = /(https?:\/\/[^\s<]+|@[A-Za-z0-9_]{2,30})/g;
    const parts = text.split(tokenRegex);
    if (parts.length === 1) return text;
    return parts.map((part, i) => {
      if (/^https?:\/\/[^\s<]+$/.test(part)) {
        return (
          <a
            key={i}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className={`break-all underline ${
              isOwn ? 'text-white decoration-white/75' : 'text-[var(--sc-accent)] dark:text-[#60A5FA]'
            }`}
          >
            {part}
          </a>
        );
      }
      if (/^@[A-Za-z0-9_]{2,30}$/.test(part)) {
        return (
          <span
            key={i}
            className={`rounded px-0.5 font-semibold ${
              isOwn ? 'bg-white/20 text-white' : 'bg-[var(--sc-accent)]/12 text-[var(--sc-accent)] dark:text-[#60A5FA]'
            }`}
          >
            {part}
          </span>
        );
      }
      return <span key={i}>{part}</span>;
    });
  }

  const mentionMatch = isGroup && !editingMessage ? draft.match(/(?:^|\s)@([A-Za-z0-9_]{0,20})$/) : null;
  const mentionSuggestions = mentionMatch
    ? members
        .filter((m) => m.id !== userId && m.name.toLowerCase().includes(mentionMatch[1].toLowerCase()))
        .slice(0, 5)
    : [];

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
    <div className="relative flex h-full min-h-0 w-full overflow-hidden bg-white dark:bg-[#0B0D10]">
      {/* Hidden audio element for voice calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Main Messenger Conversation Pane */}
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact Sticky Messenger Header */}
        <div className="sc-surface-header sc-border flex h-12 shrink-0 items-center justify-between gap-1 border-b px-1.5 backdrop-blur-sm sm:h-14 sm:gap-2 sm:px-3">
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2.5">
            <button
              type="button"
              onClick={onLeave}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#1C1E21] transition-colors hover:bg-[#F0F2F5] sm:h-10 sm:w-10 dark:text-[#F0F2F5] dark:hover:bg-[#23272F]"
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
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-xl px-1 py-0.5 text-left transition-colors hover:bg-[#F0F2F5] sm:flex-initial sm:gap-2.5 sm:px-1.5 sm:py-1 dark:hover:bg-[#1F232B]"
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
                      ? 'font-medium text-[var(--sc-accent)]'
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
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--sc-accent)]/10 px-3 text-xs font-semibold text-[var(--sc-accent)] transition-colors hover:bg-[var(--sc-accent)]/20"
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
                    className="mr-1 hidden items-center gap-1 rounded-lg bg-[var(--sc-accent)]/10 px-2 py-1 text-[11px] font-semibold text-[var(--sc-accent)] sm:inline-flex"
                    title={`Disappearing messages set to ${roomState.defaultMessageTimer}`}
                  >
                    <Clock className="h-3 w-3" />
                    <span>{roomState.defaultMessageTimer}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleStartCall('voice')}
                  className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] sm:h-10 sm:w-10 dark:hover:bg-[#23272F]"
                  style={{
                    color:
                      config.settings.voiceCallsEnabled && activePlan.allowVoiceCalls
                        ? uiAccentColor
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
                  className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] sm:h-10 sm:w-10 dark:hover:bg-[#23272F]"
                  style={{
                    color:
                      config.settings.videoCallsEnabled && activePlan.allowVideoCalls
                        ? uiAccentColor
                        : '#94A3B8',
                  }}
                  title={activePlan.allowVideoCalls ? 'Video call' : 'Video calls (Plus)'}
                  aria-label="Start video call"
                >
                  <Video className="h-5 w-5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => !v);
                setSearchQuery('');
                setSearchMatchIdx(0);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] sm:h-10 sm:w-10 dark:hover:bg-[#23272F] ${
                searchOpen ? 'text-[var(--sc-accent)]' : 'text-[#65676B] dark:text-[#A0A6AE]'
              }`}
              title="Search messages"
              aria-label="Search messages"
            >
              <Search className="h-4.5 w-4.5" />
            </button>
            <button
              type="button"
              onClick={() => setGalleryOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] sm:h-10 sm:w-10 dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
              title="Shared media and files"
              aria-label="Shared media and files"
            >
              <FolderOpen className="h-4.5 w-4.5" />
            </button>
            {onDeleteConversation && (
              <button
                type="button"
                onClick={onDeleteConversation}
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#FEE2E2] hover:text-[#DC2626] sm:h-10 sm:w-10 dark:text-[#A0A6AE] dark:hover:bg-[#2B171A] dark:hover:text-[#F87171]"
                title="Delete chat"
                aria-label="Delete chat"
              >
                <Trash2 className="h-4.5 w-4.5" />
              </button>
            )}
            {onToggleDark && (
              <button
                type="button"
                onClick={onToggleDark}
                className="hidden h-10 w-10 items-center justify-center rounded-full text-[#65676B] transition-colors hover:bg-[#F0F2F5] sm:flex dark:text-[#A0A6AE] dark:hover:bg-[#23272F]"
                aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                title={dark ? 'Light mode' : 'Dark mode'}
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>

        {/* In chat message search bar */}
        {searchOpen && (() => {
          const q = searchQuery.trim().toLowerCase();
          const urlRe = /https?:\/\/\S+/i;
          const matchIds =
            q || searchFilter !== 'all'
              ? messages
                  .filter((m) => {
                    if (m.deleted) return false;
                    if (searchFilter === 'photos' && m.kind !== 'image') return false;
                    if (searchFilter === 'files' && m.kind !== 'file' && m.kind !== 'video') return false;
                    if (searchFilter === 'links' && !urlRe.test(m.text || '')) return false;
                    if (!q) return true;
                    return (
                      m.text.toLowerCase().includes(q) ||
                      (m.fileName || '').toLowerCase().includes(q)
                    );
                  })
                  .map((m) => m.id)
              : [];
          const safeIdx = matchIds.length > 0 ? searchMatchIdx % matchIds.length : 0;
          return (
            <div className="shrink-0 border-b border-[#E4E6EB] bg-[#F8F9FB] px-2.5 py-1.5 dark:border-[#2A2E35] dark:bg-[#14171D]">
              <div className="flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 shrink-0 text-[#65676B]" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchMatchIdx(0);
                  }}
                  placeholder="Search in chat..."
                  className="min-h-[32px] w-0 min-w-0 flex-1 bg-transparent text-base sm:text-xs text-[#1C1E21] outline-none placeholder:text-[#65676B] dark:text-white"
                />
                {(q || searchFilter !== 'all') && (
                  <span className="shrink-0 text-[11px] tabular-nums text-[#65676B]">
                    {matchIds.length > 0 ? `${safeIdx + 1}/${matchIds.length}` : '0'}
                  </span>
                )}
                {matchIds.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const next = (safeIdx - 1 + matchIds.length) % matchIds.length;
                        setSearchMatchIdx(next);
                        jumpToMessage(matchIds[next]);
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#65676B] hover:bg-[#E4E6EB] dark:hover:bg-[#23272F]"
                      aria-label="Previous match"
                    >
                      <ChevronUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = (safeIdx + 1) % matchIds.length;
                        setSearchMatchIdx(next);
                        jumpToMessage(matchIds[next]);
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#65676B] hover:bg-[#E4E6EB] dark:hover:bg-[#23272F]"
                      aria-label="Next match"
                    >
                      <ChevronDown className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen(false);
                    setSearchQuery('');
                    setSearchFilter('all');
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#65676B] hover:bg-[#E4E6EB] dark:hover:bg-[#23272F]"
                  aria-label="Close search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-1 flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                {([
                  { id: 'all', label: 'All' },
                  { id: 'photos', label: 'Photos' },
                  { id: 'files', label: 'Files' },
                  { id: 'links', label: 'Links' },
                ] as const).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      setSearchFilter(chip.id);
                      setSearchMatchIdx(0);
                    }}
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                      searchFilter === chip.id
                        ? 'bg-[var(--sc-accent)] text-white'
                        : 'bg-white text-[#64748B] ring-1 ring-[#E2E6EC] hover:text-[#0F172A] dark:bg-[#191D26] dark:text-[#94A3B8] dark:ring-[#2A2E35]'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Pinned message banner */}
        {(() => {
          const pinnedMsg = messages.find((m) => (m.id === roomState?.pinnedMessageId || Boolean(m.pinnedAt)) && !m.deleted);
          if (!pinnedMsg) return null;
          const preview =
            pinnedMsg.kind === 'image'
              ? 'Photo'
              : pinnedMsg.kind === 'audio'
              ? 'Voice note'
              : pinnedMsg.kind === 'video'
              ? 'Video'
              : pinnedMsg.kind === 'file'
              ? pinnedMsg.fileName || 'Document'
              : pinnedMsg.text;
          return (
            <div className="flex shrink-0 items-center gap-2 border-b border-[var(--sc-accent)]/20 bg-[var(--sc-accent)]/5 px-3 py-1.5 text-xs">
              <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--sc-accent)]" />
              <button
                type="button"
                onClick={() => jumpToMessage(pinnedMsg.id)}
                className="min-w-0 flex-1 truncate text-left font-medium text-[#1C1E21] hover:underline dark:text-white"
              >
                {preview}
              </button>
              <button
                type="button"
                onClick={() => handlePinMessage(pinnedMsg.id)}
                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#65676B] hover:bg-black/5 dark:text-[#A0A6AE]"
                aria-label="Unpin message"
              >
                Unpin
              </button>
            </div>
          );
        })()}

        {/* Safety warning banner for new unknown direct senders */}
        {!isGroup &&
          !dismissedUnknownBanner &&
          peerNumber &&
          messages.length > 0 &&
          !messages.some((m) => m.senderId === userId && m.kind !== 'system' && m.kind !== 'call') &&
          !chatPrefs.nicknames[peerNumber] && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
              <div className="flex min-w-0 items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="truncate">
                  First time chatting with this number. Be careful with links or personal info.
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleToggleBlock(peerNumber, false)}
                  className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                >
                  Block
                </button>
                <button
                  type="button"
                  onClick={() => setDismissedUnknownBanner(true)}
                  className="rounded-lg px-1.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-200/50 dark:text-amber-200"
                >
                  OK
                </button>
              </div>
            </div>
          )}

        {/* Admin Broadcast Banner */}
        {activeBroadcast && (
          <div
            className={`flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2 text-xs font-medium ${
              activeBroadcast.tone === 'warning'
                ? 'border-[#D97706]/30 bg-[#D97706]/10 text-[#92400E] dark:text-[#FBBF24]'
                : activeBroadcast.tone === 'promo'
                ? 'border-[var(--sc-accent)]/30 bg-[var(--sc-accent)]/10 text-[#005CC5] dark:text-[#60A5FA]'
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
          style={tierWallpaperStyle}
          className="safechat-scroll sc-canvas relative min-h-0 flex-1 overflow-y-auto px-2 py-2.5 sm:px-4 sm:py-4"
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
                        <span className="sc-date-chip mb-2 rounded-full px-2.5 py-0.5 text-[11px] font-medium shadow-2xs">
                          {formatDateDivider(msg.createdAt)}
                        </span>
                      )}
                      <div className="sc-date-chip max-w-[85%] rounded-lg px-3 py-1 text-center text-xs shadow-2xs">
                        {msg.text}
                      </div>
                    </div>
                  );
                }

                if (msg.kind === 'call') {
                  const isMissed = msg.callStatus === 'missed' || msg.callStatus === 'declined';
                  const durText =
                    msg.callDuration && msg.callDuration > 0
                      ? ` · ${formatCallTimer(msg.callDuration)}`
                      : '';
                  const label =
                    msg.callStatus === 'missed'
                      ? `Missed ${msg.callKind || 'voice'} call`
                      : msg.callStatus === 'declined'
                      ? `Declined ${msg.callKind || 'voice'} call`
                      : `${msg.callKind === 'video' ? 'Video' : 'Voice'} call${durText}`;
                  return (
                    <div key={msg.id} id={`msg-${msg.id}`} className="my-2.5 flex flex-col items-center">
                      {showDateDivider && (
                        <span className="mb-2 text-[11px] font-medium text-[#65676B] dark:text-[#8E95A0]">
                          {formatDateDivider(msg.createdAt)}
                        </span>
                      )}
                      <div className="inline-flex items-center gap-2 rounded-xl border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-1.5 text-xs text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#E2E8F0]">
                        {isMissed ? (
                          <PhoneMissed className="h-3.5 w-3.5 text-[#DC2626]" />
                        ) : msg.callKind === 'video' ? (
                          <Video className="h-3.5 w-3.5 text-[var(--sc-accent)]" />
                        ) : msg.senderId === userId ? (
                          <PhoneOutgoing className="h-3.5 w-3.5 text-[var(--sc-accent)]" />
                        ) : (
                          <PhoneIncoming className="h-3.5 w-3.5 text-[#16A34A]" />
                        )}
                        <span className={`font-medium ${isMissed ? 'text-[#DC2626] dark:text-[#F87171]' : ''}`}>
                          {label}
                        </span>
                        <span className="sc-timestamp text-[10.5px] tabular-nums text-[#65676B] dark:text-[#8E95A0]">
                          {formatTime(msg.createdAt)}
                        </span>
                      </div>
                    </div>
                  );
                }

                const isOwn = msg.senderId === userId;
                const isFailed = isOwn && failedTempIds.has(msg.id);
                const isQueued = isOwn && queuedTempIds.has(msg.id);
                const isStarred = chatPrefs.starredMessages.some((s) => s.id === msg.id);
                const sameAsPrev =
                  prev &&
                  prev.kind !== 'system' &&
                  prev.kind !== 'call' &&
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
                      ? 'text-[var(--sc-accent)] dark:text-[#53BDEB]'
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
                  <div key={msg.id} id={`msg-${msg.id}`} className={`${sameAsPrev ? 'mt-0.5' : 'mt-2.5'} transition-all`}>
                    {showDateDivider && (
                      <div className="my-3 flex justify-center">
                        <span className="sc-date-chip rounded-full px-2.5 py-0.5 text-[11px] font-medium shadow-2xs">
                          {formatDateDivider(msg.createdAt)}
                        </span>
                      </div>
                    )}

                    <div
                      onTouchStart={(e) => {
                        if (msg.deleted) return;
                        const t = e.touches[0];
                        swipeTouchRef.current = { id: msg.id, x: t.clientX, y: t.clientY };
                      }}
                      onTouchEnd={(e) => {
                        const start = swipeTouchRef.current;
                        swipeTouchRef.current = null;
                        if (!start || start.id !== msg.id) return;
                        const t = e.changedTouches[0];
                        const dx = t.clientX - start.x;
                        const dy = Math.abs(t.clientY - start.y);
                        if (dx > 52 && dy < 36) {
                          setReplyTo({
                            id: msg.id,
                            senderName: msg.senderName,
                            preview:
                              msg.kind === 'image'
                                ? 'Photo'
                                : msg.kind === 'audio'
                                ? 'Voice note'
                                : msg.kind === 'video'
                                ? 'Video'
                                : msg.kind === 'file'
                                ? msg.fileName || 'Document'
                                : msg.text.slice(0, 60),
                          });
                          inputRef.current?.focus();
                        }
                      }}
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

                        {/* Reply quote preview (tap to jump) */}
                        {msg.replyTo && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (msg.replyTo?.id) jumpToMessage(msg.replyTo.id);
                            }}
                            className="mb-1 max-w-full rounded-xl bg-[#F0F2F5]/80 px-2.5 py-1 text-left text-[11px] text-[#65676B] transition-colors hover:bg-[#E4E6EB] dark:bg-[#1C1F26] dark:text-[#A0A6AE] dark:hover:bg-[#2A2E35]"
                          >
                            <span className="font-semibold">{msg.replyTo.senderName}: </span>
                            <span className="truncate">{msg.replyTo.preview}</span>
                          </button>
                        )}

                        {/* Bubble content */}
                        {msg.deleted ? (
                          <div
                            className={`flex items-center gap-1.5 rounded-2xl border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-1.5 text-xs italic text-[#65676B] dark:border-[#2A2E35] dark:bg-[#191C23] dark:text-[#8E95A0]`}
                          >
                            <Ban className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span>This message was deleted</span>
                            <span className="sc-timestamp ml-1 text-[10px] not-italic tabular-nums opacity-75">
                              {formattedMsgTime}
                            </span>
                          </div>
                        ) : msg.kind === 'audio' && msg.audioData ? (
                          <div
                            onClick={() => setActiveReactionMsgId((c) => (c === msg.id ? null : msg.id))}
                            className={`px-3 py-2 ${bubbleRadius} ${
                              isOwn ? 'text-white shadow-xs' : 'sc-bubble-in shadow-2xs'
                            }`}
                            style={isOwn ? ownBubbleBg : undefined}
                          >
                            <VoiceNotePlayer src={msg.audioData} durationSec={msg.audioDuration} isOwn={isOwn} />
                            <div className={`mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums ${isOwn ? 'text-white/80' : 'text-[#65676B] dark:text-[#8E95A0]'}`}>
                              <span className="sc-timestamp">{formattedMsgTime}</span>
                              {renderStatusIcon('onBlue')}
                            </div>
                          </div>
                        ) : msg.kind === 'video' && msg.videoData ? (
                          <div className={`overflow-hidden border border-[#E4E6EB] bg-black dark:border-[#2A2E35] ${bubbleRadius}`}>
                            <video
                              src={msg.videoData}
                              controls
                              playsInline
                              className="max-h-60 w-full max-w-[260px] bg-black object-contain"
                            />
                            <div className="flex items-center justify-end gap-1 bg-black/70 px-2 py-1 text-[10px] text-white/90 tabular-nums">
                              <span className="sc-timestamp">{formattedMsgTime}</span>
                              {renderStatusIcon('onMedia')}
                            </div>
                          </div>
                        ) : msg.kind === 'file' && msg.fileData ? (
                          <div
                            className={`flex max-w-[260px] items-center gap-2.5 px-3 py-2 ${bubbleRadius} ${
                              isOwn ? 'text-white shadow-xs' : 'sc-bubble-in shadow-2xs'
                            }`}
                            style={isOwn ? ownBubbleBg : undefined}
                          >
                            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${isOwn ? 'bg-white/20 text-white' : 'bg-[var(--sc-accent)]/15 text-[var(--sc-accent)]'}`}>
                              <FileText className="h-4.5 w-4.5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold">{msg.fileName || 'Document'}</p>
                              <p className={`text-[10px] tabular-nums ${isOwn ? 'text-white/80' : 'text-[#65676B] dark:text-[#A0A6AE]'}`}>
                                {msg.fileSize ? `${Math.max(1, Math.round(msg.fileSize / 1024))} KB` : 'File'}
                                <span className="sc-timestamp"> · {formattedMsgTime}</span>
                              </p>
                            </div>
                            <a
                              href={msg.fileData}
                              download={msg.fileName || 'document'}
                              onClick={(e) => e.stopPropagation()}
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${isOwn ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-white text-[#1C1E21] hover:bg-slate-200 dark:bg-[#2A2E35] dark:text-white'}`}
                              aria-label="Download file"
                            >
                              <Download className="h-4 w-4" />
                            </a>
                          </div>
                        ) : msg.kind === 'like' ? (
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
                              <span className="sc-timestamp">{formattedMsgTime}</span>
                              {renderStatusIcon('onLight')}
                            </span>
                          </div>
                        ) : msg.kind === 'image' && msg.viewOnce ? (
                          <div className="flex flex-col items-start gap-1">
                            {(() => {
                              const alreadyOpened =
                                (!isOwn && Boolean(msg.viewedBy?.includes(userId))) ||
                                !msg.imageData;
                              return (
                                <button
                                  type="button"
                                  disabled={!isOwn && alreadyOpened}
                                  onClick={() => {
                                    if (msg.imageData) handleOpenViewOnce(msg);
                                  }}
                                  className={`flex min-w-[180px] items-center justify-between gap-3 border px-3.5 py-2.5 text-left text-xs font-semibold transition ${bubbleRadius} ${
                                    isOwn
                                      ? 'border-[var(--sc-accent)]/30 bg-[var(--sc-accent)] text-white'
                                      : alreadyOpened
                                      ? 'border-[#E2E6EC] bg-[#F1F5F9] text-[#64748B] dark:border-[#242C3A] dark:bg-[#191D26] dark:text-[#94A3B8]'
                                      : 'border-[var(--sc-accent)]/35 bg-[#EFF6FF] text-[#005CC5] hover:bg-[#DBEAFE] dark:border-[var(--sc-accent)]/40 dark:bg-[#132238] dark:text-[#93C5FD]'
                                  }`}
                                >
                                  <span className="inline-flex items-center gap-2">
                                    {alreadyOpened && !isOwn ? (
                                      <EyeOff className="h-4 w-4 shrink-0" />
                                    ) : (
                                      <Eye className="h-4 w-4 shrink-0" />
                                    )}
                                    <span>
                                      {isOwn
                                        ? msg.viewedBy?.length
                                          ? 'View once · Opened'
                                          : 'View once photo'
                                        : alreadyOpened
                                        ? 'Opened'
                                        : 'View once photo'}
                                    </span>
                                  </span>
                                  <span className="sc-timestamp text-[10.5px] opacity-80 tabular-nums">
                                    {formattedMsgTime}
                                  </span>
                                </button>
                              );
                            })()}
                          </div>
                        ) : msg.kind === 'image' && msg.imageData ? (
                          <div className="flex flex-col items-start gap-1">
                            {msg.extraImages && msg.extraImages.length > 0 ? (
                              <div className={`grid max-w-[260px] grid-cols-2 gap-1 overflow-hidden border border-[#E4E6EB] bg-black/5 p-0.5 dark:border-[#2A2E35] ${bubbleRadius}`}>
                                {[msg.imageData, ...msg.extraImages].slice(0, 6).map((url, idx) => (
                                  <button
                                    key={idx}
                                    type="button"
                                    onClick={() =>
                                      shouldBlurContent
                                        ? onRequestUpgrade('pro', 'Upgrade to view photos clearly.')
                                        : setLightboxImage(url)
                                    }
                                    className="relative overflow-hidden rounded-lg"
                                  >
                                    <img
                                      src={url}
                                      alt={msg.text || `Photo ${idx + 1} from ${msg.senderName}`}
                                      referrerPolicy="no-referrer"
                                      className={`h-28 w-full object-cover ${
                                        shouldBlurContent ? 'scale-105 blur-[12px] opacity-90 select-none' : ''
                                      }`}
                                    />
                                  </button>
                                ))}
                              </div>
                            ) : (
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
                                      <Lock className="h-3 w-3 text-[var(--sc-accent)]" />
                                      <span>Upgrade to view</span>
                                    </span>
                                  </span>
                                )}
                                <span className="pointer-events-none absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10.5px] leading-none text-white tabular-nums backdrop-blur-[2px]">
                                  <span className="sc-timestamp">{formattedMsgTime}</span>
                                  {renderStatusIcon('onMedia')}
                                </span>
                              </button>
                            )}
                            {msg.text && !shouldBlurContent && (
                              <p
                                className={`max-w-[260px] whitespace-pre-wrap break-words px-2.5 py-1.5 text-xs ${
                                  isOwn
                                    ? 'rounded-xl bg-[var(--sc-accent)] text-white'
                                    : 'rounded-xl bg-[#F0F2F5] text-[#1C1E21] dark:bg-[#1F232B] dark:text-[#F0F2F5]'
                                }`}
                              >
                                {renderTextWithLinks(msg.text, isOwn)}
                              </p>
                            )}
                            {shouldBlurContent && (
                              <button
                                type="button"
                                onClick={() => onRequestUpgrade('pro', 'Upgrade to send and view clear photos.')}
                                className={`inline-flex items-center gap-1 px-1 text-[11px] font-semibold text-[var(--sc-accent)] hover:underline ${
                                  isOwn ? 'self-end' : 'self-start'
                                }`}
                              >
                                <Crown className="h-3 w-3" />
                                <span>Upgrade to view media</span>
                              </button>
                            )}
                          </div>
                        ) : msg.kind === 'poll' && msg.poll ? (
                          <div
                            className={`w-[248px] max-w-full border px-3.5 py-2.5 text-left ${bubbleRadius} ${
                              isOwn
                                ? 'border-[var(--sc-accent)]/30 bg-white text-[#0F172A] shadow-sm dark:bg-[#191D26] dark:text-white'
                                : 'border-[#E2E6EC] bg-white text-[#0F172A] shadow-sm dark:border-[#2A2E35] dark:bg-[#1F232B] dark:text-[#F0F2F5]'
                            }`}
                          >
                            {msg.forwarded && (
                              <p className="mb-1 inline-flex items-center gap-1 text-[10px] font-medium italic text-[#64748B]">
                                <Forward className="h-2.5 w-2.5" />
                                Forwarded
                              </p>
                            )}
                            <p className="flex items-start gap-1.5 text-xs font-bold leading-snug">
                              <BarChart3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--sc-accent)]" />
                              <span>{msg.poll.question}</span>
                            </p>
                            <div className="mt-2.5 space-y-1.5">
                              {(() => {
                                const totalVotes = msg.poll!.options.reduce((s, o) => s + o.votes.length, 0);
                                return msg.poll!.options.map((opt) => {
                                  const votedByMe = opt.votes.includes(userId);
                                  const pct = totalVotes > 0 ? Math.round((opt.votes.length / totalVotes) * 100) : 0;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => handleVotePoll(msg.id, opt.id)}
                                      className={`relative w-full overflow-hidden rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                                        votedByMe
                                          ? 'border-[var(--sc-accent)] bg-[var(--sc-accent)]/5 font-semibold'
                                          : 'border-[#E2E6EC] bg-[#F8FAFC] hover:border-[var(--sc-accent)]/50 dark:border-[#2A2E35] dark:bg-[#14171D]'
                                      }`}
                                    >
                                      <span
                                        className="pointer-events-none absolute inset-y-0 left-0 bg-[var(--sc-accent)]/15 transition-all"
                                        style={{ width: `${pct}%` }}
                                      />
                                      <span className="relative flex items-center justify-between gap-2">
                                        <span className="truncate">{opt.text}</span>
                                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                                          {opt.votes.length} ({pct}%)
                                        </span>
                                      </span>
                                    </button>
                                  );
                                });
                              })()}
                            </div>
                            <p className="mt-2 flex items-center justify-between text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                              <span>
                                {msg.poll.multiSelect ? 'Select multiple' : 'Single choice'} ·{' '}
                                {msg.poll.options.reduce((s, o) => s + o.votes.length, 0)} vote
                                {msg.poll.options.reduce((s, o) => s + o.votes.length, 0) === 1 ? '' : 's'}
                              </span>
                              <span className="sc-timestamp tabular-nums">{formattedMsgTime}</span>
                            </p>
                          </div>
                        ) : (
                          <div
                            onClick={() => setActiveReactionMsgId((c) => (c === msg.id ? null : msg.id))}
                            title={isOwn ? `${formattedMsgTime} · ${statusLabel}` : formattedMsgTime}
                            className={`flow-root cursor-pointer whitespace-pre-wrap break-words px-3.5 pb-1.5 pt-2 text-[14.5px] leading-[1.42] transition-all ${bubbleRadius} ${
                              isOwn ? 'text-white shadow-xs' : 'sc-bubble-in shadow-2xs'
                            }`}
                            style={isOwn ? ownBubbleBg : undefined}
                          >
                            <span>
                              {renderTextWithLinks(msg.text, isOwn)}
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
                              {isStarred && <Star className="h-2.5 w-2.5 fill-current text-[#FBBF24]" />}
                              <span className="sc-timestamp">{formattedMsgTime}</span>
                              {isFailed ? (
                                <span className="font-semibold text-[#FEE2E2]">Failed</span>
                              ) : (
                                renderStatusIcon('onBlue')
                              )}
                            </span>
                          </div>
                        )}

                        {isQueued && !isFailed && (
                          <div className="mt-1 flex flex-wrap items-center justify-end gap-1.5 text-[10.5px]">
                            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                              <Clock className="h-2.5 w-2.5" />
                              Queued offline
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRetryMessage(msg.id)}
                              className="rounded-lg bg-[var(--sc-accent)]/15 px-2 py-0.5 font-semibold text-[var(--sc-accent)] hover:bg-[var(--sc-accent)]/25"
                            >
                              Retry
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancelQueuedMessage(msg.id)}
                              className="rounded-lg bg-[#FEE2E2] px-2 py-0.5 font-semibold text-[#DC2626] hover:bg-[#FECACA] dark:bg-[#2B171A] dark:text-[#F87171]"
                            >
                              Cancel
                            </button>
                          </div>
                        )}

                        {isFailed && (
                          <button
                            type="button"
                            onClick={() => handleRetryMessage(msg.id)}
                            className="mt-1 inline-flex items-center gap-1 rounded-lg bg-[#FEE2E2] px-2 py-0.5 text-[11px] font-semibold text-[#DC2626] hover:bg-[#FECACA] dark:bg-[#2B171A] dark:text-[#F87171]"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Retry</span>
                          </button>
                        )}

                        {/* Quick reaction popover */}
                        {activeReactionMsgId === msg.id && !msg.deleted && (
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
                                  preview:
                                    msg.kind === 'image'
                                      ? 'Photo'
                                      : msg.kind === 'audio'
                                      ? 'Voice note'
                                      : msg.kind === 'video'
                                      ? 'Video'
                                      : msg.kind === 'file'
                                      ? msg.fileName || 'Document'
                                      : msg.text.slice(0, 60),
                                });
                                setEditingMessage(null);
                                setActiveReactionMsgId(null);
                              }}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#2A2E35]"
                              aria-label="Reply"
                            >
                              <Reply className="h-3.5 w-3.5" />
                            </button>
                            {!msg.viewOnce && (
                              <button
                                type="button"
                                onClick={() => {
                                  setForwardMessage(msg);
                                  setForwardTargets([]);
                                  setActiveReactionMsgId(null);
                                }}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#2A2E35]"
                                aria-label="Forward message"
                                title="Forward"
                              >
                                <Forward className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {msg.kind === 'text' && msg.text && (
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(msg.text).catch(() => {});
                                  setActiveReactionMsgId(null);
                                  setNotice({ text: 'Message copied.', tone: 'success' });
                                }}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#2A2E35]"
                                aria-label="Copy message"
                                title="Copy"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                toggleStarredMessage({
                                  id: msg.id,
                                  roomId,
                                  peerName: rawDisplayPeerName,
                                  peerNumber: peerNumber || '',
                                  senderName: msg.senderName,
                                  preview:
                                    msg.kind === 'image'
                                      ? 'Photo'
                                      : msg.kind === 'audio'
                                      ? 'Voice note'
                                      : msg.kind === 'video'
                                      ? 'Video'
                                      : msg.kind === 'file'
                                      ? msg.fileName || 'Document'
                                      : msg.text.slice(0, 120),
                                  createdAt: msg.createdAt,
                                });
                                setActiveReactionMsgId(null);
                              }}
                              className={`flex h-7 w-7 items-center justify-center rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#2A2E35] ${
                                isStarred ? 'text-[#F59E0B]' : 'text-[#65676B] dark:text-[#A0A6AE]'
                              }`}
                              aria-label={isStarred ? 'Unstar message' : 'Star message'}
                              title={isStarred ? 'Unstar' : 'Star'}
                            >
                              <Star className={`h-3.5 w-3.5 ${isStarred ? 'fill-current' : ''}`} />
                            </button>
                            {isOwn && msg.kind === 'text' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMessage({ id: msg.id, text: msg.text });
                                  setReplyTo(null);
                                  setDraft(msg.text);
                                  setActiveReactionMsgId(null);
                                  inputRef.current?.focus();
                                }}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#2A2E35]"
                                aria-label="Edit message"
                                title="Edit"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handlePinMessage(msg.id)}
                              className={`flex h-7 w-7 items-center justify-center rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#2A2E35] ${msg.pinnedAt ? 'text-[var(--sc-accent)]' : 'text-[#65676B] dark:text-[#A0A6AE]'}`}
                              aria-label={msg.pinnedAt ? 'Unpin message' : 'Pin message'}
                              title={msg.pinnedAt ? 'Unpin' : 'Pin'}
                            >
                              <Pin className="h-3.5 w-3.5" />
                            </button>
                            {isGroup && isOwn && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReadInfoMessage(msg);
                                  setActiveReactionMsgId(null);
                                }}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-[#65676B] hover:bg-[#F0F2F5] dark:text-[#A0A6AE] dark:hover:bg-[#2A2E35]"
                                aria-label="Seen by info"
                                title="Seen by"
                              >
                                <Info className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {isOwn && (
                              <button
                                type="button"
                                onClick={() => handleDeleteMessage(msg.id)}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-[#DC2626] hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                aria-label="Delete message"
                                title="Delete"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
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
                                      ? 'border-[var(--sc-accent)]/40 bg-[var(--sc-accent)]/10 text-[var(--sc-accent)]'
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
                    <span className="text-xs font-medium text-[var(--sc-accent)]">
                      {isGroup ? `${typingPeers[0].name} is typing` : 'typing'}
                    </span>
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="safechat-dot h-1.5 w-1.5 rounded-full bg-[var(--sc-accent)]" />
                      <span className="safechat-dot h-1.5 w-1.5 rounded-full bg-[var(--sc-accent)]" />
                      <span className="safechat-dot h-1.5 w-1.5 rounded-full bg-[var(--sc-accent)]" />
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
              {unreadBelowCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--sc-accent)] px-1 text-[10px] font-bold text-white shadow">
                  {unreadBelowCount > 99 ? '99+' : unreadBelowCount}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Transient status / rate-limit / moderation notice */}
        {(notice || cooldownSecs > 0 || roomState?.locked || isRestricted || isMuted || isAnnouncementBlocked) && (
          <div className="shrink-0 border-t border-[#E4E6EB] bg-[#F8F9FB] px-3.5 py-2 text-xs dark:border-[#2A2E35] dark:bg-[#14171D]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {roomState?.locked || isRestricted || isAnnouncementBlocked ? (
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
                    : isAnnouncementBlocked
                    ? 'Only group admins can send messages here.'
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

        {/* Group @mention autocomplete picker */}
        {mentionSuggestions.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center gap-1 border-t border-[#E4E6EB] bg-[#F8F9FB] px-2.5 py-1.5 dark:border-[#2A2E35] dark:bg-[#14171D]">
            {mentionSuggestions.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  const safeTag = m.name.replace(/\s+/g, '_');
                  const next = draft.replace(/@([A-Za-z0-9_]{0,20})$/, `@${safeTag} `);
                  handleDraftChange(next);
                  inputRef.current?.focus();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2 py-1 text-xs font-medium text-[#0F172A] ring-1 ring-[#E2E6EC] hover:bg-[#EFF6FF] hover:text-[var(--sc-accent)] dark:bg-[#1F232B] dark:text-white dark:ring-[#2A2E35]"
              >
                <Avatar name={m.name} color={m.avatarColor} imageUrl={m.avatarUrl} size="sm" />
                <span>@{m.name}</span>
              </button>
            ))}
          </div>
        )}

        {/* Edit message bar */}
        {editingMessage && (
          <div className="flex shrink-0 items-center justify-between border-t border-[#E4E6EB] bg-[#EFF6FF] px-2.5 py-1.5 text-xs sm:px-4 sm:py-2 dark:border-[#2A2E35] dark:bg-[#152033]">
            <div className="min-w-0">
              <p className="font-semibold text-[var(--sc-accent)]">Editing message</p>
              <p className="truncate text-[#475569] dark:text-[#CBD5E1]">{editingMessage.text}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingMessage(null);
                setDraft('');
              }}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#65676B] hover:bg-black/5 dark:hover:bg-white/10"
              aria-label="Cancel edit"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Reply preview bar */}
        {replyTo && !editingMessage && (
          <div className="flex shrink-0 items-center justify-between border-t border-[#E4E6EB] bg-[#F8F9FB] px-2.5 py-1.5 text-xs sm:px-4 sm:py-2 dark:border-[#2A2E35] dark:bg-[#14171D]">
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
          <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-t border-[#E4E6EB] bg-white px-2 py-1.5 sm:gap-1 sm:px-3 sm:py-2 dark:border-[#2A2E35] dark:bg-[#14171D]">
            {EMOJI_PICKER_LIST.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  handleDraftChange(draft + em);
                  inputRef.current?.focus();
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-base transition-colors hover:bg-[#F0F2F5] sm:h-9 sm:w-9 sm:text-lg dark:hover:bg-[#23272F]"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {/* Attachment popover */}
        {showAttachMenu && (
          <div className="flex shrink-0 items-center gap-2 border-t border-[#E4E6EB] bg-[#F8F9FB] px-2.5 py-2 dark:border-[#2A2E35] dark:bg-[#14171D]">
            <button
              type="button"
              onClick={() => {
                setShowAttachMenu(false);
                fileInputRef.current?.click();
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#1C1E21] ring-1 ring-[#E4E6EB] hover:bg-[#F0F2F5] dark:bg-[#1F232B] dark:text-white dark:ring-[#2A2E35]"
            >
              <ImageIcon className="h-3.5 w-3.5 text-[var(--sc-accent)]" />
              <span>Photo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAttachMenu(false);
                docInputRef.current?.click();
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#1C1E21] ring-1 ring-[#E4E6EB] hover:bg-[#F0F2F5] dark:bg-[#1F232B] dark:text-white dark:ring-[#2A2E35]"
            >
              <FileText className="h-3.5 w-3.5 text-emerald-600" />
              <span>Document</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAttachMenu(false);
                videoInputRef.current?.click();
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#1C1E21] ring-1 ring-[#E4E6EB] hover:bg-[#F0F2F5] dark:bg-[#1F232B] dark:text-white dark:ring-[#2A2E35]"
            >
              <Film className="h-3.5 w-3.5 text-amber-600" />
              <span>Video</span>
            </button>
            {isGroup && (
              <button
                type="button"
                onClick={() => {
                  setShowAttachMenu(false);
                  setPollModalOpen(true);
                }}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-white px-3 text-xs font-semibold text-[#1C1E21] ring-1 ring-[#E4E6EB] hover:bg-[#F0F2F5] dark:bg-[#1F232B] dark:text-white dark:ring-[#2A2E35]"
              >
                <BarChart3 className="h-3.5 w-3.5 text-purple-600" />
                <span>Poll</span>
              </button>
            )}
          </div>
        )}

        {/* Messenger Composer (compact on 320px to 375px phones; 16px input avoids iOS Safari zoom) */}
        <form
          onSubmit={handleSubmit}
          className="sc-surface sc-border flex w-full min-w-0 shrink-0 items-center gap-1 border-t px-1.5 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] sm:gap-1.5 sm:px-2.5 sm:py-2"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileSelect}
            className="hidden"
          />
          <input
            ref={docInputRef}
            type="file"
            accept=".pdf,.txt,.doc,.docx,application/pdf,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={handleDocSelect}
            className="hidden"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            onChange={handleVideoSelect}
            className="hidden"
          />

          {recordingAudio ? (
            <>
              <button
                type="button"
                onClick={() => stopVoiceRecording(true)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#DC2626] hover:bg-rose-50 dark:hover:bg-rose-950/40"
                aria-label="Cancel voice note"
              >
                <Trash2 className="h-5 w-5" />
              </button>
              <div className="flex min-h-[38px] w-0 min-w-0 flex-1 items-center gap-2 rounded-full bg-rose-50 px-3 text-xs font-semibold text-[#DC2626] dark:bg-rose-950/40">
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#DC2626]" />
                <span>Recording {Math.floor(recordingSeconds / 60)}:{String(recordingSeconds % 60).padStart(2, '0')}</span>
              </div>
              <button
                type="button"
                onClick={() => stopVoiceRecording(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--sc-accent)] text-white hover:bg-[var(--sc-accent-hover)]"
                aria-label="Send voice note"
              >
                <SendHorizontal className="h-4.5 w-4.5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={uploadingImage || composerDisabled}
                onClick={() => setShowAttachMenu((v) => !v)}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] disabled:opacity-40 sm:h-10 sm:w-10 dark:hover:bg-[#23272F] ${showAttachMenu ? 'bg-[var(--sc-accent)]/10' : ''}`}
                style={{ color: uiAccentColor }}
                title="Attach photo, document, or video"
                aria-label="Attach file"
              >
                <Paperclip className="h-5 w-5" />
              </button>

              <button
                type="button"
                disabled={composerDisabled}
                onClick={() => setShowEmojiPicker((s) => !s)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] disabled:opacity-40 sm:h-10 sm:w-10 dark:hover:bg-[#23272F]"
                style={{ color: uiAccentColor }}
                aria-label="Toggle emoji picker"
              >
                <Smile className="h-5 w-5" />
              </button>

              <input
                ref={inputRef}
                type="text"
                enterKeyHint="send"
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                onFocus={() => {
                  const isTouchOrMobile =
                    typeof window !== 'undefined' &&
                    (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 768);
                  if (isTouchOrMobile) {
                    window.setTimeout(() => {
                      if (window.scrollY !== 0) window.scrollTo(0, 0);
                      scrollToBottom();
                    }, 120);
                    window.setTimeout(() => {
                      if (window.scrollY !== 0) window.scrollTo(0, 0);
                      scrollToBottom();
                    }, 320);
                  }
                }}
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
                className="min-h-[38px] w-0 min-w-0 flex-1 rounded-full bg-[#F0F2F5] px-3 text-base text-[#1C1E21] outline-none transition-colors placeholder:text-sm placeholder:text-[#65676B] focus:ring-2 focus:ring-[var(--sc-accent)]/30 disabled:opacity-60 sm:min-h-[40px] sm:px-4 sm:text-sm dark:bg-[#1F232B] dark:text-white dark:placeholder:text-[#8E95A0]"
              />

              {!draft.trim() && (
                <button
                  type="button"
                  disabled={composerDisabled}
                  onClick={() => void startVoiceRecording()}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[#F0F2F5] disabled:opacity-40 sm:h-10 sm:w-10 dark:hover:bg-[#23272F]"
                  style={{ color: uiAccentColor }}
                  title="Record voice note"
                  aria-label="Record voice note"
                >
                  <Mic className="h-5 w-5" />
                </button>
              )}

              <button
                type="submit"
                disabled={composerDisabled || (cooldownSecs > 0 && draft.trim().length > 0)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform hover:bg-[#F0F2F5] active:scale-95 disabled:opacity-40 sm:h-10 sm:w-10 dark:hover:bg-[#23272F]"
                style={{ color: uiAccentColor }}
                aria-label={draft.trim() ? 'Send message' : 'Send thumbs up'}
              >
                {draft.trim() ? (
                  <SendHorizontal className="h-5 w-5" />
                ) : (
                  <ThumbsUp className="h-5 w-5" />
                )}
              </button>
            </>
          )}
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
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0B0E14]/95 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white backdrop-blur-md sm:p-6">
          <div className="shrink-0 text-center">
            <p className="text-[11px] font-medium uppercase tracking-wider text-white/65 sm:text-xs">
              {callKind === 'video' ? 'Video call' : 'Voice call'}
            </p>
            <h2 className="mt-0.5 font-display text-lg font-bold sm:mt-1 sm:text-xl">
              {callPeer?.name || primaryPeer?.name || 'Partner'}
            </h2>
            <div className="mt-0.5 flex items-center justify-center gap-2 font-mono text-xs tabular-nums text-white/75 sm:mt-1 sm:text-sm">
              <span>
                {callPhase === 'incoming'
                  ? 'Incoming call...'
                  : callPhase === 'outgoing'
                  ? 'Calling...'
                  : formatCallTimer(callSeconds)}
              </span>
              {callPhase === 'active' && callSignal && (
                <span
                  className="inline-flex items-end gap-[2px]"
                  title={`Signal ${callSignal.bars}/4${callSignal.rttMs !== null ? ` · ${callSignal.rttMs} ms` : ''}`}
                  aria-label={`Call signal ${callSignal.bars} of 4 bars`}
                >
                  {[1, 2, 3, 4].map((lvl) => {
                    const active = lvl <= callSignal.bars;
                    const barColor =
                      callSignal.bars <= 1
                        ? 'bg-rose-400'
                        : callSignal.bars === 2
                        ? 'bg-amber-400'
                        : 'bg-emerald-400';
                    const heights = ['h-1.5', 'h-2', 'h-2.5', 'h-3'];
                    return (
                      <span
                        key={lvl}
                        className={`w-[3px] rounded-xs transition-colors ${heights[lvl - 1]} ${active ? barColor : 'bg-white/25'}`}
                      />
                    );
                  })}
                </span>
              )}
            </div>
            {callPhase === 'active' && callReconnecting && (
              <span className="mt-1.5 mr-1.5 inline-flex items-center gap-1.5 rounded-full bg-amber-500/90 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                Reconnecting...
              </span>
            )}
            {micMuted && callPhase === 'active' && (
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-rose-500/90 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                <MicOff className="h-3 w-3" />
                Muted
              </span>
            )}
          </div>

          <div className="relative my-3 flex min-h-0 w-full max-w-2xl flex-1 items-center justify-center overflow-hidden rounded-2xl bg-[#141A24] sm:my-6">
            {callReactions.length > 0 && (
              <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex flex-col items-center gap-1">
                {callReactions.map((r) => (
                  <span
                    key={r.id}
                    className="animate-bounce rounded-full bg-black/55 px-3 py-1 text-base font-semibold text-white shadow backdrop-blur-sm"
                  >
                    {r.emoji} {r.senderName ? <span className="ml-1 text-xs font-normal opacity-85">{r.senderName}</span> : null}
                  </span>
                ))}
              </div>
            )}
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
                  className={`absolute bottom-2.5 right-2.5 rounded-xl border border-white/25 bg-black object-cover shadow-lg transition-all sm:bottom-4 sm:right-4 ${
                    effectiveOrientation === 'portrait'
                      ? 'h-28 w-16 sm:h-44 sm:w-28'
                      : 'h-20 w-32 sm:h-28 sm:w-48'
                  } ${camOff ? 'opacity-30' : ''} ${allowCameraEffects && mirrorLocalPreview ? '-scale-x-100' : ''}`}
                />
              </>
            ) : (
              <div className="flex flex-col items-center justify-center gap-4 p-8">
                <div className="relative">
                  {(callPhase === 'outgoing' || callPhase === 'incoming') && (
                    <span
                      className={`absolute -inset-3 animate-ping rounded-full ${
                        callPhase === 'incoming' ? 'bg-[#16A34A]/30' : 'bg-[var(--sc-accent)]/30'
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
                                      ? 'bg-[var(--sc-accent)] text-white'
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
                              mirrorLocalPreview ? 'bg-[var(--sc-accent)]/30 text-[#93C5FD]' : 'bg-white/10 text-white/70'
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
                                    ? 'border-[var(--sc-accent)] bg-[var(--sc-accent)]/20 text-white'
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
                                  <span className="shrink-0 rounded bg-[var(--sc-accent)]/25 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#93C5FD]">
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
                      className="min-h-[36px] w-full rounded-lg border border-white/15 bg-[#0B0E14] px-2.5 text-xs text-white outline-none focus:border-[var(--sc-accent)] disabled:opacity-50"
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

              {callPhase === 'active' && (
                <div className="mb-2.5 flex items-center justify-center gap-1.5">
                  {['👍', '❤️', '😂', '👏', '😮', '🎉'].map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleSendCallReaction(emoji)}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-base transition hover:scale-110 hover:bg-white/25"
                      aria-label={`Send ${emoji} reaction`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4">
                <button
                  type="button"
                  onClick={handleToggleMic}
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                    micMuted ? 'bg-white text-[#0B0E14]' : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                  aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                  title={micMuted ? 'Unmute' : 'Mute'}
                >
                  {micMuted ? <MicOff className="h-4.5 w-4.5 sm:h-5 sm:w-5" /> : <Mic className="h-4.5 w-4.5 sm:h-5 sm:w-5" />}
                </button>
                {callKind === 'video' && (
                  <button
                    type="button"
                    onClick={handleToggleCam}
                    className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                      camOff ? 'bg-white text-[#0B0E14]' : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                    aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
                    title={camOff ? 'Camera on' : 'Camera off'}
                  >
                    {camOff ? <VideoOff className="h-4.5 w-4.5 sm:h-5 sm:w-5" /> : <Video className="h-4.5 w-4.5 sm:h-5 sm:w-5" />}
                  </button>
                )}
                {callKind === 'video' && callPhase === 'active' && (
                  <button
                    type="button"
                    onClick={() => void handleToggleScreenShare()}
                    className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                      screenSharing ? 'bg-[var(--sc-accent)] text-white' : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                    aria-label={screenSharing ? 'Stop sharing screen' : 'Share screen'}
                    title={screenSharing ? 'Stop sharing' : 'Share screen'}
                  >
                    <MonitorUp className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                  </button>
                )}
                {hasLiveCallSettings && callKind === 'video' && usingUploadedVideo && mediaPerms.uploadedVideo && (
                  <button
                    type="button"
                    onClick={handleToggleUploadedVideoPlay}
                    className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                      !uploadedVideoPlaying
                        ? 'bg-[var(--sc-accent)] text-white'
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                    aria-label={uploadedVideoPlaying ? 'Pause video playback' : 'Play video playback'}
                    title={uploadedVideoPlaying ? 'Pause video' : 'Play video'}
                  >
                    {uploadedVideoPlaying ? <Pause className="h-4.5 w-4.5 sm:h-5 sm:w-5" /> : <Play className="h-4.5 w-4.5 sm:h-5 sm:w-5" />}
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
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 disabled:opacity-50 sm:h-12 sm:w-12"
                    aria-label={
                      videoOrientation === 'portrait'
                        ? 'Switch to landscape (16:9)'
                        : 'Switch to portrait (9:16)'
                    }
                    title={videoOrientation === 'portrait' ? 'Switch to landscape' : 'Switch to portrait'}
                  >
                    {videoOrientation === 'portrait' ? (
                      <RectangleHorizontal className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                    ) : (
                      <RectangleVertical className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                    )}
                  </button>
                )}
                {hasLiveCallSettings && (
                  <button
                    type="button"
                    onClick={handleToggleDeviceMenu}
                    className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-12 sm:w-12 ${
                      deviceMenuOpen ? 'bg-[var(--sc-accent)] text-white' : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                    aria-label="Live call settings"
                    title="Call settings & sources"
                  >
                    <SlidersHorizontal className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleEndCall}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[#DC2626] text-white transition-transform hover:scale-105 sm:h-14 sm:w-14"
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
                <Users className="h-4.5 w-4.5 text-[var(--sc-accent)]" />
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
                  <div className="flex items-center gap-3">
                    <Avatar
                      name={displayPeerName}
                      color={displayPeerColor}
                      imageUrl={roomState?.avatarUrl}
                      size="lg"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={groupAvatarInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleGroupAvatarSelect}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={groupBusy}
                        onClick={() => groupAvatarInputRef.current?.click()}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#D8DEE8] bg-white px-2.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                      >
                        <ImageIcon className="h-3.5 w-3.5 text-[var(--sc-accent)]" />
                        <span>Change photo</span>
                      </button>
                      {roomState?.avatarUrl && (
                        <button
                          type="button"
                          disabled={groupBusy}
                          onClick={handleRemoveGroupAvatar}
                          className="rounded-lg px-2 py-1 text-xs font-semibold text-[#DC2626] hover:bg-[#FEE2E2] dark:hover:bg-[#2B171A]"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-[#475569] dark:text-[#94A3B8]">
                      Group name
                    </span>
                    <input
                      type="text"
                      maxLength={60}
                      value={editGroupTitle}
                      onChange={(e) => setEditGroupTitle(e.target.value)}
                      className="min-h-[38px] w-full rounded-xl border border-[#D8DEE8] bg-white px-3 text-base text-[#0F172A] outline-none focus:border-[var(--sc-accent)] sm:text-sm dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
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
                      className="min-h-[38px] w-full rounded-xl border border-[#D8DEE8] bg-white px-3 text-base text-[#0F172A] outline-none focus:border-[var(--sc-accent)] sm:text-xs dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={groupBusy}
                    className="inline-flex min-h-[36px] items-center justify-center rounded-xl bg-[var(--sc-accent)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
                  >
                    Save details
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-3">
                  <Avatar name={displayPeerName} color={displayPeerColor} imageUrl={roomState?.avatarUrl} size="lg" />
                  <div className="min-w-0">
                    <p className="truncate font-display text-base font-bold text-[#0F172A] dark:text-white">
                      {displayPeerName}
                    </p>
                    {roomState?.description && (
                      <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                        {roomState.description}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Group Settings: Announcements & Disappearing Timer */}
              <div className="space-y-2.5 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#1E2430] dark:bg-[#0B0E14]">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                      Announcement mode
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      Only admins can send messages
                    </p>
                  </div>
                  {isGroupAdmin ? (
                    <button
                      type="button"
                      disabled={groupBusy}
                      onClick={handleToggleAnnouncementOnly}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        roomState?.announcementOnly
                          ? 'bg-[var(--sc-accent)] text-white'
                          : 'bg-[#E2E8F0] text-[#475569] dark:bg-[#1E2430] dark:text-[#CBD5E1]'
                      }`}
                    >
                      {roomState?.announcementOnly ? 'On' : 'Off'}
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-[#64748B]">
                      {roomState?.announcementOnly ? 'On' : 'Off'}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-[#E2E6EC] pt-2.5 dark:border-[#1E2430]">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-white">
                    Disappearing messages
                  </span>
                  {isGroupAdmin ? (
                    <select
                      aria-label="Disappearing messages timer"
                      disabled={timerBusy}
                      value={roomState?.defaultMessageTimer || 'off'}
                      onChange={(e) => void handleSetRoomTimer(e.target.value as DisappearingTimer)}
                      className="rounded-lg border border-[#D8DEE8] bg-white px-2 py-1 text-xs font-medium text-[#0F172A] outline-none focus:border-[var(--sc-accent)] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                    >
                      <option value="off">Off</option>
                      <option value="1h">1 hour</option>
                      <option value="24h">24 hours</option>
                      <option value="7d">7 days</option>
                      <option value="90d">90 days</option>
                    </select>
                  ) : (
                    <span className="text-[11px] font-semibold text-[#64748B]">
                      {roomState?.defaultMessageTimer && roomState.defaultMessageTimer !== 'off'
                        ? roomState.defaultMessageTimer
                        : 'Off'}
                    </span>
                  )}
                </div>
              </div>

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
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[var(--sc-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
                  >
                    {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
                  </button>
                  {groupInviteUrl && (
                    <button
                      type="button"
                      onClick={() => setGroupQrOpen(true)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#D8DEE8] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white dark:hover:bg-[#1E2430]"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span>QR</span>
                    </button>
                  )}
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
                            {m.id === roomState?.creatorId
                              ? ' · Creator'
                              : m.isGroupAdmin
                              ? ' · Admin'
                              : ''}
                          </p>
                        </div>
                      </button>
                      {isGroupAdmin && m.id !== userId && m.id !== roomState?.creatorId && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={groupBusy}
                            onClick={() => void handleSetMemberAdmin(m.id, !m.isGroupAdmin)}
                            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                              m.isGroupAdmin
                                ? 'bg-[var(--sc-accent)]/15 text-[var(--sc-accent)] hover:bg-[var(--sc-accent)]/25'
                                : 'text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E2430]'
                            }`}
                            title={m.isGroupAdmin ? `Remove admin from ${m.name}` : `Make ${m.name} admin`}
                            aria-label={m.isGroupAdmin ? `Remove admin from ${m.name}` : `Make ${m.name} admin`}
                          >
                            <Crown className="h-3.5 w-3.5" />
                          </button>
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
                        </div>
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
                className="group relative rounded-full focus:outline-none focus:ring-2 focus:ring-[var(--sc-accent)]/50"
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
                <ZoomIn className="h-3.5 w-3.5 text-[var(--sc-accent)]" />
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

              <div className="rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-3 dark:border-[#242C3A] dark:bg-[#111620]">
                <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Custom nickname (only you see this)
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const key = contactProfile.safeNumber || roomId;
                    setContactNickname(key, nicknameDraft);
                    setNotice({ text: nicknameDraft.trim() ? 'Nickname saved.' : 'Nickname cleared.', tone: 'success' });
                  }}
                  className="mt-2 flex items-center gap-2"
                >
                  <input
                    type="text"
                    maxLength={40}
                    value={nicknameDraft}
                    onChange={(e) => setNicknameDraft(e.target.value)}
                    placeholder={contactProfile.name}
                    className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-[#D8DEE8] bg-[#F8FAFC] px-2.5 text-base text-[#0F172A] outline-none focus:border-[var(--sc-accent)] sm:text-xs dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                  />
                  <button
                    type="submit"
                    className="min-h-[36px] shrink-0 rounded-lg bg-[var(--sc-accent)] px-3 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
                  >
                    Save
                  </button>
                </form>
              </div>

              {!isGroup && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-2.5 dark:border-[#242C3A] dark:bg-[#111620]">
                  <div>
                    <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                      Disappearing messages
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      Auto delete new messages after
                    </p>
                  </div>
                  <select
                    aria-label="Disappearing messages timer"
                    disabled={timerBusy}
                    value={roomState?.defaultMessageTimer || 'off'}
                    onChange={(e) => void handleSetRoomTimer(e.target.value as DisappearingTimer)}
                    className="rounded-lg border border-[#D8DEE8] bg-[#F8FAFC] px-2 py-1 text-xs font-medium text-[#0F172A] outline-none focus:border-[var(--sc-accent)] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                  >
                    <option value="off">Off</option>
                    <option value="1h">1 hour</option>
                    <option value="24h">24 hours</option>
                    <option value="7d">7 days</option>
                    <option value="90d">90 days</option>
                  </select>
                </div>
              )}

              <div className="rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-2.5 dark:border-[#242C3A] dark:bg-[#111620]">
                {confirmClearHistory ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#DC2626]">Clear all messages here?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmClearHistory(false)}
                        className="rounded-lg px-2 py-1 text-xs font-semibold text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2430]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRoomClearedAt(roomId, Date.now());
                          setConfirmClearHistory(false);
                          setContactProfile(null);
                          setNotice({ text: 'Chat history cleared on this device.', tone: 'info' });
                        }}
                        className="rounded-lg bg-[#DC2626] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#B91C1C]"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearHistory(true)}
                    className="flex w-full items-center justify-center gap-1.5 py-1 text-xs font-semibold text-[#DC2626] hover:opacity-80"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear chat history</span>
                  </button>
                )}
              </div>

              {onDeleteConversation && (
                <button
                  type="button"
                  onClick={() => {
                    setContactProfile(null);
                    onDeleteConversation();
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#FEE2E2] dark:border-[#7F1D1D] dark:bg-[#2B171A] dark:text-[#F87171] dark:hover:bg-[#3B1D22]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete chat</span>
                </button>
              )}

              {contactProfile.safeNumber && (() => {
                const blockedIds = profile?.blockedUserIds ?? [];
                const isBlocked = Boolean(primaryPeer?.id && blockedIds.includes(primaryPeer.id));
                return (
                  <div className="space-y-2 border-t border-[#E2E6EC] pt-3 dark:border-[#242C3A]">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={blockBusy}
                        onClick={() => void handleToggleBlock(contactProfile.safeNumber, isBlocked)}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#DC2626]/30 bg-white px-3 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-rose-50 disabled:opacity-50 dark:bg-[#111620] dark:hover:bg-rose-950/30"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>{isBlocked ? 'Unblock' : 'Block'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReportOpen((v) => !v);
                          setReportDone(null);
                        }}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#D8DEE8] bg-white px-3 text-xs font-semibold text-[#0F172A] transition-colors hover:bg-slate-50 dark:border-[#242C3A] dark:bg-[#111620] dark:text-white"
                      >
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                        <span>Report spam</span>
                      </button>
                    </div>
                    {reportDone && (
                      <p className="text-center text-[11px] font-medium text-[#16A34A]">{reportDone}</p>
                    )}
                    {reportOpen && (
                      <form onSubmit={handleSubmitReport} className="space-y-2 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3 dark:border-[#242C3A] dark:bg-[#0B0E14]">
                        <select
                          value={reportReason}
                          onChange={(e) => setReportReason(e.target.value)}
                          className="min-h-[36px] w-full rounded-lg border border-[#D8DEE8] bg-white px-2.5 text-base sm:text-xs text-[#0F172A] outline-none dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                        >
                          <option value="Spam or unwanted messages">Spam or unwanted messages</option>
                          <option value="Harassment or abuse">Harassment or abuse</option>
                          <option value="Scam or impersonation">Scam or impersonation</option>
                          <option value="Other safety concern">Other safety concern</option>
                        </select>
                        <input
                          type="text"
                          maxLength={240}
                          value={reportNote}
                          onChange={(e) => setReportNote(e.target.value)}
                          placeholder="Optional note..."
                          className="min-h-[36px] w-full rounded-lg border border-[#D8DEE8] bg-white px-2.5 text-base sm:text-xs text-[#0F172A] outline-none dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={reportBusy}
                          className="min-h-[36px] w-full rounded-lg bg-[#DC2626] px-3 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
                        >
                          {reportBusy ? 'Sending...' : 'Send report'}
                        </button>
                      </form>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {galleryOpen && (
        <MediaGalleryModal
          messages={messages}
          onClose={() => setGalleryOpen(false)}
          onJumpToMessage={jumpToMessage}
        />
      )}

      {pendingPhoto && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Send photo with caption"
          onClick={() => setPendingPhoto(null)}
        >
          <form
            onSubmit={handleSendPendingPhoto}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-[#E2E6EC] bg-white shadow-2xl dark:border-[#242C3A] dark:bg-[#111620]"
          >
            <div className="flex items-center justify-between border-b border-[#E2E6EC] px-4 py-3 dark:border-[#1E2430]">
              <h3 className="font-display text-sm font-bold text-[#0F172A] dark:text-white">
                {pendingPhoto.dataUrls.length > 1
                  ? `Send ${pendingPhoto.dataUrls.length} photos`
                  : 'Send photo'}
              </h3>
              <button
                type="button"
                onClick={() => setPendingPhoto(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:bg-[#1E2430]"
                aria-label="Cancel photo"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-col items-center justify-center gap-2 bg-black/95 p-3">
              {pendingPhoto.dataUrls.length === 1 ? (
                <img
                  src={pendingPhoto.dataUrls[0]}
                  alt="Preview"
                  className="max-h-60 w-auto max-w-full rounded-lg object-contain"
                />
              ) : (
                <div className="grid max-h-60 w-full grid-cols-3 gap-1.5 overflow-y-auto">
                  {pendingPhoto.dataUrls.map((url, idx) => (
                    <div key={idx} className="relative overflow-hidden rounded-lg">
                      <img src={url} alt={`Photo ${idx + 1}`} className="h-24 w-full object-cover" />
                      <button
                        type="button"
                        onClick={() =>
                          setPendingPhoto((prev) => {
                            if (!prev) return null;
                            const next = prev.dataUrls.filter((_, i) => i !== idx);
                            return next.length === 0 ? null : { ...prev, dataUrls: next };
                          })
                        }
                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"
                        aria-label="Remove photo"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between border-b border-[#E2E6EC] px-3 py-2 text-xs dark:border-[#1E2430]">
              <button
                type="button"
                onClick={() =>
                  setPendingPhoto((prev) => (prev ? { ...prev, viewOnce: !prev.viewOnce } : prev))
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold transition ${
                  pendingPhoto.viewOnce
                    ? 'bg-[var(--sc-accent)] text-white'
                    : 'bg-[#F1F5F9] text-[#475569] dark:bg-[#1E2430] dark:text-[#CBD5E1]'
                }`}
              >
                <EyeOff className="h-3.5 w-3.5" />
                <span>{pendingPhoto.viewOnce ? 'View once ON' : 'View once'}</span>
              </button>
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {pendingPhoto.viewOnce ? 'Disappears after opening' : 'Up to 6 photos'}
              </span>
            </div>
            <div className="flex items-center gap-2 p-3">
              <input
                type="text"
                maxLength={240}
                autoFocus
                value={pendingPhoto.caption}
                onChange={(e) =>
                  setPendingPhoto((prev) => (prev ? { ...prev, caption: e.target.value } : prev))
                }
                placeholder="Add a caption (optional)"
                className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 text-base text-[#0F172A] outline-none focus:border-[var(--sc-accent)] sm:text-sm dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
              />
              <button
                type="submit"
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--sc-accent)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
              >
                <SendHorizontal className="h-4 w-4" />
                <span>Send</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {viewOnceViewer && (
        <div
          className="fixed inset-0 z-[85] flex flex-col items-center justify-center bg-black/95 p-4 text-white"
          onClick={() => setViewOnceViewer(null)}
        >
          <div className="mb-3 flex w-full max-w-md items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/85">
              <EyeOff className="h-4 w-4" />
              View once from {viewOnceViewer.senderName}
            </span>
            <button
              type="button"
              onClick={() => setViewOnceViewer(null)}
              className="rounded-full bg-white/10 p-2 hover:bg-white/20"
              aria-label="Close view once photo"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div
            className="flex max-h-[75vh] w-full max-w-md flex-col gap-2 overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {viewOnceViewer.images.map((src, i) => (
              <img key={i} src={src} alt="View once" className="w-full rounded-xl object-contain" />
            ))}
            {viewOnceViewer.caption && (
              <p className="mt-1 text-center text-sm text-white/90">{viewOnceViewer.caption}</p>
            )}
          </div>
        </div>
      )}

      {readInfoMessage && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55 p-4"
          onClick={() => setReadInfoMessage(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-white p-4 shadow-2xl dark:bg-[#161C28]"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">Seen by</h3>
              <button
                type="button"
                onClick={() => setReadInfoMessage(null)}
                className="rounded-full p-1 text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {(() => {
              const targetIdx = messages.findIndex((m) => m.id === readInfoMessage.id);
              const others = members.filter((m) => m.id !== userId);
              const seen = others.filter((m) => {
                if (!m.lastSeenMsgId) return false;
                const seenIdx = messages.findIndex((x) => x.id === m.lastSeenMsgId);
                return seenIdx >= targetIdx && targetIdx !== -1;
              });
              const unseen = others.filter((m) => !seen.some((s) => s.id === m.id));
              return (
                <div className="space-y-3 text-xs">
                  <div>
                    <p className="mb-1 font-semibold text-[#16A34A]">Read ({seen.length})</p>
                    {seen.length === 0 ? (
                      <p className="text-[#64748B]">No one yet.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {seen.map((m) => (
                          <li key={m.id} className="flex items-center gap-2 text-[#0F172A] dark:text-white">
                            <Avatar name={m.name} color={m.avatarColor} imageUrl={m.avatarUrl} size="xs" />
                            <span className="truncate font-medium">{m.name}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {unseen.length > 0 && (
                    <div>
                      <p className="mb-1 font-semibold text-[#64748B]">Waiting ({unseen.length})</p>
                      <ul className="space-y-1.5">
                        {unseen.map((m) => (
                          <li key={m.id} className="flex items-center gap-2 text-[#475569] dark:text-[#94A3B8]">
                            <Avatar name={m.name} color={m.avatarColor} imageUrl={m.avatarUrl} size="xs" />
                            <span className="truncate">{m.name}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      <QrCodeModal
        open={groupQrOpen}
        title={rawDisplayPeerName || 'Group invite QR'}
        subtitle="Scan to join this group on SafeChat"
        value={groupInviteUrl}
        onClose={() => setGroupQrOpen(false)}
      />

      {/* Forward Message Modal */}
      {forwardMessage && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/55 p-4"
          onClick={() => setForwardMessage(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-2xl dark:bg-[#161C28]"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">Forward message</h3>
              <button
                type="button"
                onClick={() => setForwardMessage(null)}
                className="rounded-full p-1 text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-2.5 line-clamp-2 rounded-xl bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569] dark:bg-[#0B0E14] dark:text-[#CBD5E1]">
              {forwardMessage.text || forwardMessage.fileName || forwardMessage.kind}
            </p>
            <div className="safechat-scroll max-h-56 space-y-1 overflow-y-auto">
              {availableConversations.filter((c) => c.roomId !== roomId).length === 0 ? (
                <p className="py-4 text-center text-xs text-[#64748B]">No other chats available.</p>
              ) : (
                availableConversations
                  .filter((c) => c.roomId !== roomId)
                  .map((c) => {
                    const selected = forwardTargets.includes(c.roomId);
                    const display = c.kind === 'group' ? c.peerName : getDisplayContactName(chatPrefs, c.peerNumber, c.roomId, c.peerName);
                    return (
                      <button
                        key={c.roomId}
                        type="button"
                        onClick={() =>
                          setForwardTargets((prev) =>
                            prev.includes(c.roomId) ? prev.filter((id) => id !== c.roomId) : [...prev, c.roomId]
                          )
                        }
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                          selected ? 'bg-[var(--sc-accent)]/12 text-[var(--sc-accent)]' : 'hover:bg-[#F1F5F9] dark:hover:bg-[#1E2430]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Avatar name={display} color={c.peerColor} imageUrl={c.peerAvatarUrl} size="xs" />
                          <span className="truncate font-semibold text-[#0F172A] dark:text-white">{display}</span>
                        </span>
                        {selected && <Check className="h-4 w-4 shrink-0 text-[var(--sc-accent)]" />}
                      </button>
                    );
                  })
              )}
            </div>
            <button
              type="button"
              disabled={forwardTargets.length === 0 || forwardBusy}
              onClick={() => void handleConfirmForward()}
              className="mt-3 min-h-[38px] w-full rounded-xl bg-[var(--sc-accent)] text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)] disabled:opacity-50"
            >
              {forwardBusy
                ? 'Forwarding...'
                : forwardTargets.length > 0
                ? `Forward to ${forwardTargets.length}`
                : 'Select chat'}
            </button>
          </div>
        </div>
      )}

      {/* Create Group Poll Modal */}
      {pollModalOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/55 p-4"
          onClick={() => setPollModalOpen(false)}
        >
          <form
            onSubmit={handleSendPoll}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-2xl dark:bg-[#161C28]"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">Create poll</h3>
              <button
                type="button"
                onClick={() => setPollModalOpen(false)}
                className="rounded-full p-1 text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              maxLength={160}
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Ask a question..."
              autoFocus
              className="mb-2.5 min-h-[38px] w-full rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 text-base sm:text-sm text-[#0F172A] outline-none focus:border-[var(--sc-accent)] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
            />
            <div className="space-y-2">
              {pollOptions.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={80}
                    value={opt}
                    onChange={(e) =>
                      setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    placeholder={`Option ${idx + 1}`}
                    className="min-h-[36px] flex-1 rounded-xl border border-[#D8DEE8] bg-[#F8FAFC] px-3 text-base sm:text-xs text-[#0F172A] outline-none focus:border-[var(--sc-accent)] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9]"
                      aria-label="Remove option"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-2.5 flex items-center justify-between text-xs">
              {pollOptions.length < 6 ? (
                <button
                  type="button"
                  onClick={() => setPollOptions((prev) => [...prev, ''])}
                  className="font-semibold text-[var(--sc-accent)] hover:underline"
                >
                  + Add option
                </button>
              ) : (
                <span />
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[#475569] dark:text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={pollMulti}
                  onChange={(e) => setPollMulti(e.target.checked)}
                  className="accent-[var(--sc-accent)]"
                />
                <span>Allow multiple</span>
              </label>
            </div>
            <button
              type="submit"
              className="mt-3 min-h-[38px] w-full rounded-xl bg-[var(--sc-accent)] text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
            >
              Send poll
            </button>
          </form>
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
