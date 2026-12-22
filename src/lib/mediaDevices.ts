import { loadUploadedVideo } from './videoSourceStore';

export type VideoSourceMode = 'camera' | 'file';
export type FileAudioMode = 'mic' | 'video' | 'both';
export type VideoOrientation = 'landscape' | 'portrait';

export interface MediaDevicePrefs {
  videoSourceMode: VideoSourceMode;
  preferredVideoDeviceId: string;
  preferredVideoLabel: string;
  preferredAudioDeviceId: string;
  preferredAudioLabel: string;
  mirrorLocalPreview: boolean;
  preferredResolution: 'auto' | '720p' | '1080p';
  preferredOrientation: VideoOrientation;
  preferredFps: 30 | 60;
  fileLoop: boolean;
  fileAudioMode: FileAudioMode;
  obsHost: string;
}

export interface UploadedVideoController {
  label: string;
  isPlaying: () => boolean;
  togglePlay: () => boolean;
  restart: () => void;
  setLoop: (loop: boolean) => void;
  cleanup: () => void;
}

export interface DetectedVirtualCamera {
  isVirtual: boolean;
  vendor: string | null;
}

export interface EnumeratedMediaDevices {
  cameras: MediaDeviceInfo[];
  mics: MediaDeviceInfo[];
  hasLabels: boolean;
  supported: boolean;
}

const PREFS_KEY = 'safechat_media_prefs';
const CAMERA_OBS_ACTIVATED_KEY = 'safechat_camera_obs_activated';

export const DEFAULT_MEDIA_PREFS: MediaDevicePrefs = {
  videoSourceMode: 'camera',
  preferredVideoDeviceId: '',
  preferredVideoLabel: '',
  preferredAudioDeviceId: '',
  preferredAudioLabel: '',
  mirrorLocalPreview: true,
  preferredResolution: 'auto',
  preferredOrientation: 'landscape',
  preferredFps: 30,
  fileLoop: true,
  fileAudioMode: 'mic',
  obsHost: 'ws://127.0.0.1:4455',
};

const VIRTUAL_CAMERA_PATTERNS: Array<{ pattern: RegExp; vendor: string }> = [
  { pattern: /\bobs\b|obs-camera|obs virtual/i, vendor: 'OBS Studio' },
  { pattern: /streamlabs/i, vendor: 'Streamlabs' },
  { pattern: /manycam/i, vendor: 'ManyCam' },
  { pattern: /snap\s*camera/i, vendor: 'Snap Camera' },
  { pattern: /\bcamo\b/i, vendor: 'Camo' },
  { pattern: /droidcam/i, vendor: 'DroidCam' },
  { pattern: /iriun/i, vendor: 'Iriun Webcam' },
  { pattern: /\bndi\b/i, vendor: 'NDI Virtual Input' },
  { pattern: /mmhmm/i, vendor: 'mmhmm' },
  { pattern: /ecamm/i, vendor: 'Ecamm Live' },
  { pattern: /xsplit/i, vendor: 'XSplit VCam' },
  { pattern: /nvidia\s*broadcast/i, vendor: 'NVIDIA Broadcast' },
  { pattern: /epoccam/i, vendor: 'EpocCam' },
  { pattern: /splitcam/i, vendor: 'SplitCam' },
  { pattern: /youcam/i, vendor: 'YouCam' },
  { pattern: /prism\s*live/i, vendor: 'PRISM Live' },
  { pattern: /chromacam/i, vendor: 'ChromaCam' },
  { pattern: /restream/i, vendor: 'Restream' },
  { pattern: /virtual\s*(cam|camera|webcam|video|device)/i, vendor: 'Virtual Camera' },
  { pattern: /vcam|loopback/i, vendor: 'Virtual Camera' },
];

export function detectVirtualCamera(label: string): DetectedVirtualCamera {
  if (!label) return { isVirtual: false, vendor: null };
  for (const entry of VIRTUAL_CAMERA_PATTERNS) {
    if (entry.pattern.test(label)) {
      return { isVirtual: true, vendor: entry.vendor };
    }
  }
  return { isVirtual: false, vendor: null };
}

export function loadMediaPrefs(): MediaDevicePrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_MEDIA_PREFS };
    const parsed = JSON.parse(raw) as Partial<MediaDevicePrefs>;
    const resolution =
      parsed.preferredResolution === '720p' || parsed.preferredResolution === '1080p'
        ? parsed.preferredResolution
        : 'auto';
    const fps = parsed.preferredFps === 60 ? 60 : 30;
    const videoSourceMode: VideoSourceMode = parsed.videoSourceMode === 'file' ? 'file' : 'camera';
    const fileAudioMode: FileAudioMode =
      parsed.fileAudioMode === 'video' || parsed.fileAudioMode === 'both' ? parsed.fileAudioMode : 'mic';
    const preferredOrientation: VideoOrientation = parsed.preferredOrientation === 'portrait' ? 'portrait' : 'landscape';
    return {
      videoSourceMode,
      preferredVideoDeviceId: typeof parsed.preferredVideoDeviceId === 'string' ? parsed.preferredVideoDeviceId : '',
      preferredVideoLabel: typeof parsed.preferredVideoLabel === 'string' ? parsed.preferredVideoLabel : '',
      preferredAudioDeviceId: typeof parsed.preferredAudioDeviceId === 'string' ? parsed.preferredAudioDeviceId : '',
      preferredAudioLabel: typeof parsed.preferredAudioLabel === 'string' ? parsed.preferredAudioLabel : '',
      mirrorLocalPreview: typeof parsed.mirrorLocalPreview === 'boolean' ? parsed.mirrorLocalPreview : true,
      preferredResolution: resolution,
      preferredOrientation,
      preferredFps: fps,
      fileLoop: typeof parsed.fileLoop === 'boolean' ? parsed.fileLoop : true,
      fileAudioMode,
      obsHost:
        typeof parsed.obsHost === 'string' && parsed.obsHost.trim()
          ? parsed.obsHost.trim()
          : DEFAULT_MEDIA_PREFS.obsHost,
    };
  } catch {
    return { ...DEFAULT_MEDIA_PREFS };
  }
}

export function saveMediaPrefs(prefs: MediaDevicePrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota / private browsing errors
  }
  try {
    window.dispatchEvent(new CustomEvent('safechat:media-prefs-changed', { detail: prefs }));
  } catch {
    // ignore non-DOM environments
  }
}

export function isCameraObsActivated(): boolean {
  try {
    return localStorage.getItem(CAMERA_OBS_ACTIVATED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setCameraObsActivated(activated: boolean): void {
  try {
    if (activated) {
      localStorage.setItem(CAMERA_OBS_ACTIVATED_KEY, '1');
    } else {
      localStorage.removeItem(CAMERA_OBS_ACTIVATED_KEY);
    }
  } catch {
    // ignore quota / private browsing errors
  }
  try {
    window.dispatchEvent(new CustomEvent('safechat:camera-obs-activated-changed', { detail: activated }));
  } catch {
    // ignore non-DOM environments
  }
}

export function hasCustomCameraOrVideoPrefs(prefs?: MediaDevicePrefs): boolean {
  const p = prefs ?? loadMediaPrefs();
  return p.videoSourceMode === 'file' || Boolean(p.preferredVideoDeviceId.trim());
}

export function formatDeviceLabel(device: MediaDeviceInfo, index: number, fallbackPrefix: string): string {
  const trimmed = device.label?.trim();
  if (trimmed) return trimmed;
  return `${fallbackPrefix} ${index + 1}`;
}

export async function listMediaDevices(): Promise<EnumeratedMediaDevices> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { cameras: [], mics: [], hasLabels: false, supported: false };
  }
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    const cameras = all.filter((d) => d.kind === 'videoinput');
    const mics = all.filter((d) => d.kind === 'audioinput');
    const hasLabels = [...cameras, ...mics].some((d) => Boolean(d.label && d.label.trim()));
    return { cameras, mics, hasLabels, supported: true };
  } catch {
    return { cameras: [], mics: [], hasLabels: false, supported: true };
  }
}

export async function requestDeviceLabelsPermission(): Promise<{ ok: boolean; error?: string }> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { ok: false, error: 'Camera and microphone access is not supported in this browser.' };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return { ok: true };
  } catch {
    // Fall back to video-only if mic isn't present or was declined
    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      videoStream.getTracks().forEach((t) => t.stop());
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Camera permission was blocked. Allow camera access in your browser bar to detect OBS and other cameras.',
      };
    }
  }
}

export function getTargetDimensions(
  resolution: MediaDevicePrefs['preferredResolution'],
  orientation: VideoOrientation
): { width: number; height: number } {
  const longSide = resolution === '1080p' ? 1920 : 1280;
  const shortSide = resolution === '1080p' ? 1080 : 720;
  return orientation === 'portrait'
    ? { width: shortSide, height: longSide }
    : { width: longSide, height: shortSide };
}

export function buildVideoConstraints(
  prefs: MediaDevicePrefs,
  overrideDeviceId?: string,
  useExact = true
): MediaTrackConstraints | boolean {
  const targetId = overrideDeviceId !== undefined ? overrideDeviceId : prefs.preferredVideoDeviceId;
  const constraints: MediaTrackConstraints = {};

  if (targetId) {
    constraints.deviceId = useExact ? { exact: targetId } : { ideal: targetId };
  }
  if (prefs.preferredResolution !== 'auto' || prefs.preferredOrientation === 'portrait') {
    const dims = getTargetDimensions(prefs.preferredResolution, prefs.preferredOrientation);
    constraints.width = { ideal: dims.width };
    constraints.height = { ideal: dims.height };
    constraints.aspectRatio = { ideal: dims.width / dims.height };
  }
  if (prefs.preferredFps === 60) {
    constraints.frameRate = { ideal: 60 };
  } else if (prefs.preferredResolution !== 'auto') {
    constraints.frameRate = { ideal: 30 };
  }

  return Object.keys(constraints).length > 0 ? constraints : true;
}

export function buildAudioConstraints(
  prefs: MediaDevicePrefs,
  overrideDeviceId?: string,
  useExact = true
): MediaTrackConstraints | boolean {
  const targetId = overrideDeviceId !== undefined ? overrideDeviceId : prefs.preferredAudioDeviceId;
  if (!targetId) return true;
  return {
    deviceId: useExact ? { exact: targetId } : { ideal: targetId },
  };
}

export interface AcquiredCallStreamResult {
  stream: MediaStream;
  usedVideoFallback: boolean;
  usedAudioFallback: boolean;
  videoController?: UploadedVideoController;
  sourceMode: VideoSourceMode;
}

type CapturableVideoElement = HTMLVideoElement & {
  captureStream?: (frameRate?: number) => MediaStream;
  mozCaptureStream?: (frameRate?: number) => MediaStream;
};

async function createHiddenVideoElement(blob: Blob, loop: boolean): Promise<{
  video: CapturableVideoElement;
  objectUrl: string;
}> {
  const objectUrl = URL.createObjectURL(blob);
  const video = document.createElement('video') as CapturableVideoElement;
  video.src = objectUrl;
  video.loop = loop;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';
  // Keep video muted directly so user hears zero local echo; audio is routed via AudioContext when needed.
  video.muted = true;
  video.volume = 1;
  // Attach invisibly to DOM so mobile browsers and Safari keep decoding frames smoothly.
  video.style.position = 'fixed';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  video.style.pointerEvents = 'none';
  video.style.left = '-9999px';
  video.style.top = '-9999px';
  document.body.appendChild(video);

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      video.onloadeddata = null;
      video.onerror = null;
      resolve();
    }, 6000);
    video.onloadeddata = () => {
      window.clearTimeout(timer);
      video.onloadeddata = null;
      video.onerror = null;
      resolve();
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      video.onloadeddata = null;
      video.onerror = null;
      reject(new Error('Could not decode the pre-uploaded video file.'));
    };
    video.load();
  });

  try {
    await video.play();
  } catch {
    // Wait briefly and retry muted playback (autoplay safe)
    video.muted = true;
    await video.play().catch(() => {});
  }

  return { video, objectUrl };
}

function captureVideoTrackWithFallback(
  video: CapturableVideoElement,
  targetFps: number,
  prefs?: MediaDevicePrefs
): { track: MediaStreamTrack | null; stopCanvas?: () => void } {
  const srcW = video.videoWidth || 1280;
  const srcH = video.videoHeight || 720;
  const isSrcPortrait = srcH > srcW;
  const wantPortrait = prefs?.preferredOrientation === 'portrait';
  const needCropOrResize =
    Boolean(prefs) &&
    (isSrcPortrait !== wantPortrait || prefs?.preferredResolution !== 'auto');

  // Prefer native captureStream / mozCaptureStream when orientation & resolution match source.
  if (!needCropOrResize) {
    const captureFn = video.captureStream?.bind(video) ?? video.mozCaptureStream?.bind(video);
    if (captureFn) {
      try {
        const captured = captureFn(targetFps);
        const track = captured.getVideoTracks()[0] ?? null;
        if (track) {
          return { track };
        }
      } catch {
        // fall through to canvas capture
      }
    }
  }

  // Center-crop ("object-cover") canvas capture so landscape/portrait & 720p/1080p toggles always apply cleanly.
  const targetDims = prefs
    ? getTargetDimensions(prefs.preferredResolution, prefs.preferredOrientation)
    : { width: srcW, height: srcH };
  const canvas = document.createElement('canvas');
  canvas.width = targetDims.width;
  canvas.height = targetDims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.captureStream !== 'function') {
    return { track: null };
  }

  let rafId = 0;
  let stopped = false;
  const render = () => {
    if (stopped) return;
    if (video.readyState >= 2) {
      try {
        const vw = video.videoWidth || canvas.width;
        const vh = video.videoHeight || canvas.height;
        const targetRatio = canvas.width / canvas.height;
        const srcRatio = vw / vh;
        let sx = 0;
        let sy = 0;
        let sw = vw;
        let sh = vh;
        if (srcRatio > targetRatio) {
          sw = vh * targetRatio;
          sx = (vw - sw) / 2;
        } else if (srcRatio < targetRatio) {
          sh = vw / targetRatio;
          sy = (vh - sh) / 2;
        }
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      } catch {
        // ignore transient frame error
      }
    }
    rafId = window.requestAnimationFrame(render);
  };
  render();

  const canvasStream = canvas.captureStream(targetFps);
  const track = canvasStream.getVideoTracks()[0] ?? null;
  return {
    track,
    stopCanvas: () => {
      stopped = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      canvasStream.getTracks().forEach((t) => t.stop());
    },
  };
}

export async function createUploadedVideoCallStream(
  prefs: MediaDevicePrefs,
  includeAudio: boolean,
  existingMicStream?: MediaStream | null
): Promise<{
  stream: MediaStream;
  videoTrack: MediaStreamTrack;
  audioTrack: MediaStreamTrack | null;
  controller: UploadedVideoController;
}> {
  const saved = await loadUploadedVideo();
  if (!saved) {
    throw new Error('No pre-uploaded video saved yet.');
  }

  const { video, objectUrl } = await createHiddenVideoElement(saved.blob, prefs.fileLoop);
  const targetFps = prefs.preferredFps === 60 ? 60 : 30;
  const { track: videoTrack, stopCanvas } = captureVideoTrackWithFallback(video, targetFps, prefs);

  if (!videoTrack) {
    video.pause();
    video.src = '';
    video.remove();
    URL.revokeObjectURL(objectUrl);
    throw new Error('This browser cannot stream video files into calls.');
  }

  let audioCtx: AudioContext | null = null;
  let ownMicStream: MediaStream | null = null;
  let audioTrack: MediaStreamTrack | null = null;
  const cleanupCallbacks: Array<() => void> = [];

  if (includeAudio) {
    const mode = prefs.fileAudioMode;
    if (mode === 'mic') {
      if (existingMicStream?.getAudioTracks()[0]) {
        audioTrack = existingMicStream.getAudioTracks()[0];
      } else {
        try {
          ownMicStream = await navigator.mediaDevices.getUserMedia({
            audio: buildAudioConstraints(prefs, prefs.preferredAudioDeviceId, false),
            video: false,
          });
          audioTrack = ownMicStream.getAudioTracks()[0] ?? null;
        } catch {
          audioTrack = null;
        }
      }
    } else {
      // 'video' or 'both': route video audio via AudioContext destination (zero local echo)
      try {
        // Temporarily unmute element so MediaElementAudioSourceNode outputs audio solely into AudioContext (not speakers).
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          audioCtx = new AudioCtx();
          if (audioCtx.state === 'suspended') {
            await audioCtx.resume().catch(() => {});
          }
          const dest = audioCtx.createMediaStreamDestination();
          video.muted = false;
          const fileSource = audioCtx.createMediaElementSource(video);
          fileSource.connect(dest);
          cleanupCallbacks.push(() => {
            try {
              fileSource.disconnect();
            } catch {
              // ignore
            }
          });

          if (mode === 'both') {
            let micSourceStream = existingMicStream ?? null;
            if (!micSourceStream?.getAudioTracks()[0]) {
              try {
                ownMicStream = await navigator.mediaDevices.getUserMedia({
                  audio: buildAudioConstraints(prefs, prefs.preferredAudioDeviceId, false),
                  video: false,
                });
                micSourceStream = ownMicStream;
              } catch {
                micSourceStream = null;
              }
            }
            if (micSourceStream?.getAudioTracks()[0]) {
              const micSource = audioCtx.createMediaStreamSource(micSourceStream);
              micSource.connect(dest);
              cleanupCallbacks.push(() => {
                try {
                  micSource.disconnect();
                } catch {
                  // ignore
                }
              });
            }
          }

          audioTrack = dest.stream.getAudioTracks()[0] ?? null;
        }
      } catch {
        video.muted = true;
        // Fallback to mic track if Web Audio routing fails
        if (!existingMicStream?.getAudioTracks()[0]) {
          try {
            ownMicStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            audioTrack = ownMicStream.getAudioTracks()[0] ?? null;
          } catch {
            audioTrack = null;
          }
        } else {
          audioTrack = existingMicStream.getAudioTracks()[0];
        }
      }
    }
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const fn of cleanupCallbacks) fn();
    if (stopCanvas) stopCanvas();
    if (ownMicStream) {
      ownMicStream.getTracks().forEach((t) => t.stop());
      ownMicStream = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    try {
      video.pause();
      video.src = '';
      video.load();
      video.remove();
    } catch {
      // ignore
    }
    URL.revokeObjectURL(objectUrl);
  };

  const controller: UploadedVideoController = {
    label: saved.name || 'Pre-uploaded video',
    isPlaying: () => !video.paused && !video.ended,
    togglePlay: () => {
      if (video.paused) {
        video.play().catch(() => {});
        return true;
      }
      video.pause();
      return false;
    },
    restart: () => {
      try {
        video.currentTime = 0;
        video.play().catch(() => {});
      } catch {
        // ignore
      }
    },
    setLoop: (loop: boolean) => {
      video.loop = loop;
    },
    cleanup,
  };

  const tracks = [audioTrack, videoTrack].filter((t): t is MediaStreamTrack => Boolean(t));
  return {
    stream: new MediaStream(tracks),
    videoTrack,
    audioTrack,
    controller,
  };
}

export interface CallStreamPermissions {
  allowUploadedVideo?: boolean;
  allowResolutionToggle?: boolean;
}

export async function acquireCallStream(
  kind: 'voice' | 'video',
  overrideVideoId?: string,
  overrideAudioId?: string,
  permissions?: CallStreamPermissions
): Promise<AcquiredCallStreamResult> {
  const allowUploadedVideo = permissions?.allowUploadedVideo !== false;
  const allowResolutionToggle = permissions?.allowResolutionToggle !== false;
  const rawPrefs = loadMediaPrefs();
  const prefs: MediaDevicePrefs = {
    ...rawPrefs,
    videoSourceMode: allowUploadedVideo ? rawPrefs.videoSourceMode : 'camera',
    preferredOrientation: allowResolutionToggle ? rawPrefs.preferredOrientation : 'landscape',
  };
  const wantVideo = kind === 'video';
  const targetVideoId = overrideVideoId !== undefined ? overrideVideoId : prefs.preferredVideoDeviceId;
  const targetAudioId = overrideAudioId !== undefined ? overrideAudioId : prefs.preferredAudioDeviceId;

  // If user selected pre-uploaded video mode and didn't explicitly pick a camera ID override
  if (wantVideo && overrideVideoId === undefined && allowUploadedVideo && prefs.videoSourceMode === 'file') {
    try {
      const uploaded = await createUploadedVideoCallStream(prefs, true);
      return {
        stream: uploaded.stream,
        usedVideoFallback: false,
        usedAudioFallback: false,
        videoController: uploaded.controller,
        sourceMode: 'file',
      };
    } catch {
      // Graceful fallback to camera if no saved file or decoding failed
      const fallbackStream = await navigator.mediaDevices.getUserMedia({
        audio: buildAudioConstraints(prefs, targetAudioId, false),
        video: buildVideoConstraints({ ...prefs, preferredVideoDeviceId: '' }, '', false),
      });
      return {
        stream: fallbackStream,
        usedVideoFallback: true,
        usedAudioFallback: false,
        sourceMode: 'camera',
      };
    }
  }

  // Try preferred exact devices first
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: buildAudioConstraints(prefs, targetAudioId, true),
      video: wantVideo ? buildVideoConstraints(prefs, targetVideoId, true) : false,
    });
    return { stream, usedVideoFallback: false, usedAudioFallback: false, sourceMode: 'camera' };
  } catch (firstErr) {
    // If no custom device was chosen, bubble the error up cleanly
    if (!targetVideoId && !targetAudioId) {
      throw firstErr;
    }
  }

  // Fallback: try relaxed constraints (in case saved virtual camera or mic was unplugged/inactive)
  let usedVideoFallback = false;
  let usedAudioFallback = false;

  let videoTrack: MediaStreamTrack | null = null;
  if (wantVideo) {
    try {
      const vs = await navigator.mediaDevices.getUserMedia({
        video: buildVideoConstraints(prefs, targetVideoId, true),
        audio: false,
      });
      videoTrack = vs.getVideoTracks()[0] ?? null;
    } catch {
      usedVideoFallback = Boolean(targetVideoId);
      const vs = await navigator.mediaDevices.getUserMedia({
        video: buildVideoConstraints({ ...prefs, preferredVideoDeviceId: '' }, '', false),
        audio: false,
      });
      videoTrack = vs.getVideoTracks()[0] ?? null;
    }
  }

  let audioTrack: MediaStreamTrack | null = null;
  try {
    const as = await navigator.mediaDevices.getUserMedia({
      audio: buildAudioConstraints(prefs, targetAudioId, true),
      video: false,
    });
    audioTrack = as.getAudioTracks()[0] ?? null;
  } catch {
    usedAudioFallback = Boolean(targetAudioId);
    const as = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: false,
    });
    audioTrack = as.getAudioTracks()[0] ?? null;
  }

  const tracks = [audioTrack, videoTrack].filter((t): t is MediaStreamTrack => Boolean(t));
  if (tracks.length === 0) {
    throw new Error('No camera or microphone available.');
  }
  return {
    stream: new MediaStream(tracks),
    usedVideoFallback,
    usedAudioFallback,
    sourceMode: 'camera',
  };
}

export async function swapStreamToUploadedVideo(
  stream: MediaStream,
  pc: RTCPeerConnection | null,
  prefsOverride?: MediaDevicePrefs
): Promise<
  | { ok: true; track: MediaStreamTrack; label: string; controller: UploadedVideoController }
  | { ok: false; error: string }
> {
  const prefs = prefsOverride ?? loadMediaPrefs();
  let created: Awaited<ReturnType<typeof createUploadedVideoCallStream>>;
  try {
    // Keep existing call audio track cleanly when switching video mid-call unless user asked for video audio
    const includeAudio = prefs.fileAudioMode === 'video' || prefs.fileAudioMode === 'both';
    created = await createUploadedVideoCallStream(prefs, includeAudio, includeAudio ? stream : null);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not load pre-uploaded video.',
    };
  }

  const newVideoTrack = created.videoTrack;
  const oldVideoTracks = stream.getVideoTracks();
  const prevEnabled = oldVideoTracks.length > 0 ? oldVideoTracks[0].enabled : true;
  newVideoTrack.enabled = prevEnabled;

  if (pc) {
    const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (videoSender) {
      try {
        await videoSender.replaceTrack(newVideoTrack);
      } catch {
        created.controller.cleanup();
        return { ok: false, error: 'Could not switch the active call to the uploaded video.' };
      }
    }
    if (created.audioTrack && (prefs.fileAudioMode === 'video' || prefs.fileAudioMode === 'both')) {
      const audioSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
      if (audioSender) {
        await audioSender.replaceTrack(created.audioTrack).catch(() => {});
      }
    }
  }

  for (const old of oldVideoTracks) {
    stream.removeTrack(old);
    old.stop();
  }
  stream.addTrack(newVideoTrack);

  return {
    ok: true,
    track: newVideoTrack,
    label: created.controller.label,
    controller: created.controller,
  };
}

export async function swapStreamVideoTrack(
  stream: MediaStream,
  pc: RTCPeerConnection | null,
  deviceId: string,
  prefsOverride?: MediaDevicePrefs
): Promise<{ ok: true; track: MediaStreamTrack; label: string; usedFallback: boolean } | { ok: false; error: string }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, error: 'Camera switching is not supported in this browser.' };
  }
  const prefs = prefsOverride ?? loadMediaPrefs();
  let newStream: MediaStream | null = null;
  let usedFallback = false;

  try {
    newStream = await navigator.mediaDevices.getUserMedia({
      video: buildVideoConstraints(prefs, deviceId, true),
      audio: false,
    });
  } catch {
    if (!deviceId) {
      return { ok: false, error: 'Could not open that camera device.' };
    }
    try {
      usedFallback = true;
      newStream = await navigator.mediaDevices.getUserMedia({
        video: buildVideoConstraints({ ...prefs, preferredVideoDeviceId: '' }, '', false),
        audio: false,
      });
    } catch {
      return { ok: false, error: 'Selected camera is busy or unavailable.' };
    }
  }

  const newTrack = newStream.getVideoTracks()[0];
  if (!newTrack) {
    return { ok: false, error: 'Selected device did not return a video feed.' };
  }

  const oldTracks = stream.getVideoTracks();
  const prevEnabled = oldTracks.length > 0 ? oldTracks[0].enabled : true;
  newTrack.enabled = prevEnabled;

  if (pc) {
    const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (videoSender) {
      try {
        await videoSender.replaceTrack(newTrack);
      } catch {
        newTrack.stop();
        return { ok: false, error: 'Could not switch the active call camera.' };
      }
    }
  }

  for (const old of oldTracks) {
    stream.removeTrack(old);
    old.stop();
  }
  stream.addTrack(newTrack);

  return {
    ok: true,
    track: newTrack,
    label: newTrack.label || 'Camera',
    usedFallback,
  };
}

export async function swapStreamAudioTrack(
  stream: MediaStream,
  pc: RTCPeerConnection | null,
  deviceId: string
): Promise<{ ok: true; track: MediaStreamTrack; label: string } | { ok: false; error: string }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, error: 'Microphone switching is not supported in this browser.' };
  }
  const prefs = loadMediaPrefs();
  let newStream: MediaStream;
  try {
    newStream = await navigator.mediaDevices.getUserMedia({
      audio: buildAudioConstraints(prefs, deviceId, true),
      video: false,
    });
  } catch {
    return { ok: false, error: 'Selected microphone is busy or unavailable.' };
  }

  const newTrack = newStream.getAudioTracks()[0];
  if (!newTrack) {
    return { ok: false, error: 'Selected device did not return audio.' };
  }

  const oldTracks = stream.getAudioTracks();
  const prevEnabled = oldTracks.length > 0 ? oldTracks[0].enabled : true;
  newTrack.enabled = prevEnabled;

  if (pc) {
    const audioSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
    if (audioSender) {
      try {
        await audioSender.replaceTrack(newTrack);
      } catch {
        newTrack.stop();
        return { ok: false, error: 'Could not switch the active call microphone.' };
      }
    }
  }

  for (const old of oldTracks) {
    stream.removeTrack(old);
    old.stop();
  }
  stream.addTrack(newTrack);

  return {
    ok: true,
    track: newTrack,
    label: newTrack.label || 'Microphone',
  };
}
