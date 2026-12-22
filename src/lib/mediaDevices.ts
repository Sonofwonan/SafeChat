export interface MediaDevicePrefs {
  preferredVideoDeviceId: string;
  preferredVideoLabel: string;
  preferredAudioDeviceId: string;
  preferredAudioLabel: string;
  mirrorLocalPreview: boolean;
  preferredResolution: 'auto' | '720p' | '1080p';
  preferredFps: 30 | 60;
  obsHost: string;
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

export const DEFAULT_MEDIA_PREFS: MediaDevicePrefs = {
  preferredVideoDeviceId: '',
  preferredVideoLabel: '',
  preferredAudioDeviceId: '',
  preferredAudioLabel: '',
  mirrorLocalPreview: true,
  preferredResolution: 'auto',
  preferredFps: 30,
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
    return {
      preferredVideoDeviceId: typeof parsed.preferredVideoDeviceId === 'string' ? parsed.preferredVideoDeviceId : '',
      preferredVideoLabel: typeof parsed.preferredVideoLabel === 'string' ? parsed.preferredVideoLabel : '',
      preferredAudioDeviceId: typeof parsed.preferredAudioDeviceId === 'string' ? parsed.preferredAudioDeviceId : '',
      preferredAudioLabel: typeof parsed.preferredAudioLabel === 'string' ? parsed.preferredAudioLabel : '',
      mirrorLocalPreview: typeof parsed.mirrorLocalPreview === 'boolean' ? parsed.mirrorLocalPreview : true,
      preferredResolution: resolution,
      preferredFps: fps,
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
  if (prefs.preferredResolution === '720p') {
    constraints.width = { ideal: 1280 };
    constraints.height = { ideal: 720 };
  } else if (prefs.preferredResolution === '1080p') {
    constraints.width = { ideal: 1920 };
    constraints.height = { ideal: 1080 };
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
}

export async function acquireCallStream(
  kind: 'voice' | 'video',
  overrideVideoId?: string,
  overrideAudioId?: string
): Promise<AcquiredCallStreamResult> {
  const prefs = loadMediaPrefs();
  const wantVideo = kind === 'video';
  const targetVideoId = overrideVideoId !== undefined ? overrideVideoId : prefs.preferredVideoDeviceId;
  const targetAudioId = overrideAudioId !== undefined ? overrideAudioId : prefs.preferredAudioDeviceId;

  // Try preferred exact devices first
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: buildAudioConstraints(prefs, targetAudioId, true),
      video: wantVideo ? buildVideoConstraints(prefs, targetVideoId, true) : false,
    });
    return { stream, usedVideoFallback: false, usedAudioFallback: false };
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
