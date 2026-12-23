import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Film,
  FlipHorizontal2,
  Layers,
  Mic,
  MonitorPlay,
  Play,
  Plug,
  Radio,
  RectangleHorizontal,
  RectangleVertical,
  RefreshCw,
  Square,
  Video,
  VideoOff,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  buildVideoConstraints,
  detectVirtualCamera,
  formatDeviceLabel,
  getTargetDimensions,
  listMediaDevices,
  loadMediaPrefs,
  requestDeviceLabelsPermission,
  saveMediaPrefs,
  type MediaDevicePrefs,
  type VideoOrientation,
} from '../lib/mediaDevices';
import {
  ObsWebSocketClient,
  isMixedContentObsUrl,
  type ObsStatusSnapshot,
} from '../lib/obsWebSocket';
import { UploadedVideoSection } from './UploadedVideoSection';

const SUPPORTED_VIRTUAL_CAMS = [
  'OBS Virtual Camera',
  'ManyCam',
  'Camo',
  'DroidCam',
  'Iriun Webcam',
  'NDI Virtual Input',
  'NVIDIA Broadcast',
  'XSplit VCam',
  'Streamlabs',
  'Ecamm Live',
  'mmhmm',
  'EpocCam',
];

const INITIAL_OBS_STATUS: ObsStatusSnapshot = {
  state: 'disconnected',
  error: null,
  obsVersion: null,
  virtualCamActive: false,
  currentScene: '',
  scenes: [],
};

interface CameraConnectorPanelProps {
  /** Whether the surrounding modal/view is currently visible. Stops preview when closed. */
  active?: boolean;
  /** Admin permission: allow pre-uploaded video playback in calls. */
  allowUploadedVideo?: boolean;
  /** Admin permission: allow switching between landscape and portrait framing. */
  allowResolutionToggle?: boolean;
  /** User privacy setting: allow camera mirror / visual effects. */
  allowCameraEffects?: boolean;
}

export function CameraConnectorPanel({
  active = true,
  allowUploadedVideo = true,
  allowResolutionToggle = true,
  allowCameraEffects = true,
}: CameraConnectorPanelProps) {
  const [prefs, setPrefs] = useState<MediaDevicePrefs>(() => loadMediaPrefs());
  const [panelTab, setPanelTab] = useState<'camera' | 'file'>(() =>
    allowUploadedVideo ? loadMediaPrefs().videoSourceMode : 'camera'
  );
  const effectiveOrientation: VideoOrientation = allowResolutionToggle ? prefs.preferredOrientation : 'landscape';
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [hasLabels, setHasLabels] = useState(false);
  const [supported, setSupported] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  // Live preview state
  const [previewActive, setPreviewActive] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewMeta, setPreviewMeta] = useState<{ width: number; height: number; fps: number; label: string } | null>(
    null
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Optional OBS Studio WebSocket v5 connector state
  const [obsOpen, setObsOpen] = useState(false);
  const [obsUrl, setObsUrl] = useState(() => loadMediaPrefs().obsHost);
  const [obsPassword, setObsPassword] = useState('');
  const [showObsPassword, setShowObsPassword] = useState(false);
  const [obsStatus, setObsStatus] = useState<ObsStatusSnapshot>(INITIAL_OBS_STATUS);
  const [obsBusy, setObsBusy] = useState(false);
  const obsClientRef = useRef<ObsWebSocketClient | null>(null);

  const [guideOpen, setGuideOpen] = useState(false);

  const showToast = useCallback((msg: string) => {
    setSavedToast(msg);
    window.setTimeout(() => {
      setSavedToast((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const refreshDevices = useCallback(async () => {
    const result = await listMediaDevices();
    setCameras(result.cameras);
    setMics(result.mics);
    setHasLabels(result.hasLabels);
    setSupported(result.supported);
    return result;
  }, []);

  const stopPreview = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setPreviewActive(false);
    setPreviewMeta(null);
  }, []);

  const startPreview = useCallback(
    async (targetPrefs: MediaDevicePrefs) => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setDeviceError('Camera preview is not supported in this browser.');
        return;
      }
      stopPreview();
      setPreviewBusy(true);
      setDeviceError(null);
      try {
        let stream: MediaStream;
        const previewPrefs: MediaDevicePrefs = allowResolutionToggle
          ? targetPrefs
          : { ...targetPrefs, preferredOrientation: 'landscape' };
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: buildVideoConstraints(previewPrefs, previewPrefs.preferredVideoDeviceId, true),
            audio: false,
          });
        } catch {
          // If saved device is unplugged or busy, try relaxed default so user can pick a working one
          if (targetPrefs.preferredVideoDeviceId) {
            setDeviceError(
              `Saved camera "${targetPrefs.preferredVideoLabel || 'selected device'}" isn't active right now. Showing default camera instead.`
            );
          }
          stream = await navigator.mediaDevices.getUserMedia({
            video: buildVideoConstraints({ ...previewPrefs, preferredVideoDeviceId: '' }, '', false),
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        const track = stream.getVideoTracks()[0];
        if (track) {
          const s = track.getSettings();
          setPreviewMeta({
            width: s.width ?? 0,
            height: s.height ?? 0,
            fps: Math.round(s.frameRate ?? 0),
            label: track.label || 'Camera',
          });
        }
        setPreviewActive(true);
        // Refresh device list now that browser permission is granted so OBS / virtual cam labels appear
        void refreshDevices();
      } catch {
        setDeviceError(
          'Could not open camera preview. Make sure camera permission is allowed and your virtual camera is started.'
        );
        setPreviewActive(false);
      } finally {
        setPreviewBusy(false);
      }
    },
    [allowResolutionToggle, refreshDevices, stopPreview]
  );

  // Immediately exit the Uploaded video tab if an admin turns it off while open
  useEffect(() => {
    if (!allowUploadedVideo && panelTab === 'file') {
      setPanelTab('camera');
    }
  }, [allowUploadedVideo, panelTab]);

  // Sync device list when panel becomes active + listen for hot-plugged / newly launched virtual cameras
  useEffect(() => {
    if (!active) {
      stopPreview();
      obsClientRef.current?.disconnect();
      return;
    }
    const latest = loadMediaPrefs();
    setPrefs(latest);
    setObsUrl(latest.obsHost);
    void refreshDevices();

    const onDeviceChange = () => {
      void refreshDevices();
    };
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
    }
    return () => {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
        navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange);
      }
    };
  }, [active, refreshDevices, stopPreview]);

  // Attach stream if <video> mounted after previewActive toggled
  useEffect(() => {
    if (previewActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [previewActive]);

  // Cleanup preview and OBS WebSocket on unmount
  useEffect(() => {
    obsClientRef.current = new ObsWebSocketClient((snap) => setObsStatus(snap));
    return () => {
      stopPreview();
      obsClientRef.current?.disconnect();
    };
  }, [stopPreview]);

  const { virtualCameras, physicalCameras } = useMemo(() => {
    const virtual: Array<{ device: MediaDeviceInfo; label: string; vendor: string | null }> = [];
    const physical: Array<{ device: MediaDeviceInfo; label: string }> = [];
    cameras.forEach((device, idx) => {
      const label = formatDeviceLabel(device, idx, 'Camera');
      const det = detectVirtualCamera(device.label);
      if (det.isVirtual) {
        virtual.push({ device, label, vendor: det.vendor });
      } else {
        physical.push({ device, label });
      }
    });
    return { virtualCameras: virtual, physicalCameras: physical };
  }, [cameras]);

  const selectedCameraMissing = useMemo(() => {
    if (!prefs.preferredVideoDeviceId) return false;
    if (cameras.length === 0) return false;
    return !cameras.some((c) => c.deviceId === prefs.preferredVideoDeviceId);
  }, [cameras, prefs.preferredVideoDeviceId]);

  const activeCameraMeta = useMemo(() => {
    if (!prefs.preferredVideoDeviceId) return { label: 'System default camera', isVirtual: false, vendor: null };
    const foundIdx = cameras.findIndex((c) => c.deviceId === prefs.preferredVideoDeviceId);
    const label =
      foundIdx >= 0
        ? formatDeviceLabel(cameras[foundIdx], foundIdx, 'Camera')
        : prefs.preferredVideoLabel || 'Selected camera';
    const det = detectVirtualCamera(label);
    return { label, isVirtual: det.isVirtual, vendor: det.vendor };
  }, [cameras, prefs.preferredVideoDeviceId, prefs.preferredVideoLabel]);

  function updatePrefs(next: MediaDevicePrefs, toastMsg?: string) {
    setPrefs(next);
    saveMediaPrefs(next);
    if (toastMsg) showToast(toastMsg);
  }

  function handleSelectCamera(deviceId: string) {
    setDeviceError(null);
    const idx = cameras.findIndex((c) => c.deviceId === deviceId);
    const label = idx >= 0 ? formatDeviceLabel(cameras[idx], idx, 'Camera') : '';
    const isVirtual = detectVirtualCamera(label).isVirtual;

    // Auto-disable mirror when choosing OBS or another virtual camera so text/overlays aren't flipped
    const nextPrefs: MediaDevicePrefs = {
      ...prefs,
      videoSourceMode: 'camera',
      preferredVideoDeviceId: deviceId,
      preferredVideoLabel: label,
      mirrorLocalPreview: isVirtual ? false : prefs.preferredVideoDeviceId === deviceId ? prefs.mirrorLocalPreview : !isVirtual,
    };
    updatePrefs(nextPrefs, deviceId ? `Using ${label}` : 'Using default camera');

    if (previewActive) {
      void startPreview(nextPrefs);
    }
  }

  function handleSelectMic(deviceId: string) {
    const idx = mics.findIndex((m) => m.deviceId === deviceId);
    const label = idx >= 0 ? formatDeviceLabel(mics[idx], idx, 'Microphone') : '';
    updatePrefs(
      {
        ...prefs,
        preferredAudioDeviceId: deviceId,
        preferredAudioLabel: label,
      },
      deviceId ? 'Microphone saved' : 'Using default microphone'
    );
  }

  async function handleDetectDevices() {
    setScanning(true);
    setDeviceError(null);
    const perm = await requestDeviceLabelsPermission();
    const list = await refreshDevices();
    setScanning(false);
    if (!perm.ok && !list.hasLabels) {
      setDeviceError(perm.error || 'Allow camera access to reveal device names.');
    } else if (list.cameras.length === 0) {
      setDeviceError('No cameras detected. Start OBS Virtual Camera or connect a webcam, then scan again.');
    } else {
      const virtCount = list.cameras.filter((c) => detectVirtualCamera(c.label).isVirtual).length;
      showToast(
        virtCount > 0
          ? `Found ${list.cameras.length} camera${list.cameras.length === 1 ? '' : 's'} (${virtCount} virtual)`
          : `Found ${list.cameras.length} camera${list.cameras.length === 1 ? '' : 's'}`
      );
    }
  }

  function handleObsConnectToggle() {
    const client = obsClientRef.current;
    if (!client) return;
    if (obsStatus.state === 'connected' || obsStatus.state === 'connecting') {
      client.disconnect();
      return;
    }
    const cleanUrl = obsUrl.trim() || 'ws://127.0.0.1:4455';
    updatePrefs({ ...prefs, obsHost: cleanUrl });
    client.connect(cleanUrl, obsPassword);
  }

  async function handleToggleObsVirtualCam() {
    const client = obsClientRef.current;
    if (!client || obsStatus.state !== 'connected') return;
    setObsBusy(true);
    try {
      const nowActive = await client.toggleVirtualCam();
      showToast(nowActive ? 'OBS Virtual Camera started' : 'OBS Virtual Camera stopped');
      // Give OS driver a moment to register/update the virtual camera device
      if (nowActive) {
        window.setTimeout(() => {
          void refreshDevices();
        }, 700);
      }
    } catch (err) {
      setObsStatus((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Could not toggle OBS Virtual Camera.',
      }));
    } finally {
      setObsBusy(false);
    }
  }

  async function handleSwitchObsScene(sceneName: string) {
    const client = obsClientRef.current;
    if (!client || obsStatus.state !== 'connected' || !sceneName) return;
    setObsBusy(true);
    try {
      await client.setScene(sceneName);
      showToast(`Scene: ${sceneName}`);
    } catch (err) {
      setObsStatus((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Could not switch OBS scene.',
      }));
    } finally {
      setObsBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Call Video Source Mode Switcher */}
      {allowUploadedVideo && (
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#F1F5F9] p-1 dark:bg-[#0B0E14]">
          <button
            type="button"
            onClick={() => setPanelTab('camera')}
            className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              panelTab === 'camera'
                ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1B2230] dark:text-white'
                : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
            }`}
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Camera / OBS</span>
            {prefs.videoSourceMode === 'camera' && (
              <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" aria-label="Active source" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              setPanelTab('file');
            }}
            className={`flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              panelTab === 'file'
                ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#1B2230] dark:text-white'
                : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            <span>Uploaded video</span>
            {prefs.videoSourceMode === 'file' && (
              <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" aria-label="Active source" />
            )}
          </button>
        </div>
      )}

      {allowUploadedVideo && panelTab === 'file' ? (
        <UploadedVideoSection
          active={active && panelTab === 'file'}
          prefs={prefs}
          onUpdatePrefs={updatePrefs}
          allowResolutionToggle={allowResolutionToggle}
        />
      ) : (
        <>
          {/* Live Camera Preview */}
          <div className="overflow-hidden rounded-xl border border-[#E2E6EC] bg-[#0B0E14] dark:border-[#242C3A]">
        <div
          className={`relative overflow-hidden bg-[#0B0E14] transition-all ${
            effectiveOrientation === 'portrait' ? 'mx-auto aspect-[9/16] max-h-[340px]' : 'aspect-video w-full'
          }`}
        >
          {previewActive ? (
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className={`h-full w-full object-cover ${allowCameraEffects && prefs.mirrorLocalPreview ? '-scale-x-100' : ''}`}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white/75">
                <VideoOff className="h-5 w-5" />
              </div>
              <p className="text-xs font-semibold text-white">Preview is off</p>
              <p className="max-w-[260px] text-[11px] text-white/60">
                Start preview to verify your webcam, OBS Virtual Camera, or other virtual input before calling.
              </p>
            </div>
          )}

          {/* Top status overlay */}
          {previewActive && (
            <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 rounded-lg bg-black/65 px-2 py-1 text-[10.5px] font-semibold text-white backdrop-blur-xs">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#22C55E]" />
                <span className="truncate">{previewMeta?.label || activeCameraMeta.label}</span>
              </span>
              {previewMeta && previewMeta.width > 0 && (
                <span className="shrink-0 rounded-lg bg-black/65 px-2 py-1 font-mono text-[10px] font-medium tabular-nums text-white/85 backdrop-blur-xs">
                  {previewMeta.width}×{previewMeta.height}
                  {previewMeta.fps > 0 ? ` · ${previewMeta.fps}fps` : ''}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Preview toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#111620] px-3 py-2">
          <button
            type="button"
            disabled={!supported || previewBusy}
            onClick={() => (previewActive ? stopPreview() : void startPreview(prefs))}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
              previewActive
                ? 'bg-white/15 text-white hover:bg-white/25'
                : 'bg-[#0084FF] text-white hover:bg-[#0073E0]'
            }`}
          >
            {previewActive ? <Square className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current" />}
            <span>{previewBusy ? 'Opening...' : previewActive ? 'Stop preview' : 'Preview camera'}</span>
          </button>

          <div className="flex items-center gap-1.5">
            {allowCameraEffects && (
              <button
                type="button"
                onClick={() =>
                  updatePrefs(
                    { ...prefs, mirrorLocalPreview: !prefs.mirrorLocalPreview },
                    !prefs.mirrorLocalPreview ? 'Mirror preview on' : 'Mirror preview off'
                  )
                }
                title="Mirror local preview (keep off for OBS overlays & text)"
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                  prefs.mirrorLocalPreview
                    ? 'bg-[#0084FF]/25 text-[#60A5FA]'
                    : 'bg-white/10 text-white/75 hover:bg-white/15 hover:text-white'
                }`}
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                <span>Mirror</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Camera Device Selector */}
      <div className="space-y-3 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3.5 dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Camera className="h-4 w-4 shrink-0 text-[#0084FF]" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#0F172A] dark:text-white">Camera device</p>
              <p className="truncate text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {virtualCameras.length > 0
                  ? `${virtualCameras.length} virtual & ${physicalCameras.length} physical detected`
                  : 'Pick your webcam, OBS Virtual Camera, or other input'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!supported || scanning}
            onClick={() => void handleDetectDevices()}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-[#D8DEE8] bg-white px-2.5 text-[11px] font-semibold text-[#0F172A] transition-colors hover:bg-[#F1F5F9] disabled:opacity-50 dark:border-[#242C3A] dark:bg-[#161C28] dark:text-white dark:hover:bg-[#1E2636]"
          >
            <RefreshCw className={`h-3 w-3 ${scanning ? 'animate-spin' : ''}`} />
            <span>{scanning ? 'Scanning' : hasLabels ? 'Refresh' : 'Detect'}</span>
          </button>
        </div>

        <select
          aria-label="Select camera device"
          value={prefs.preferredVideoDeviceId}
          onChange={(e) => handleSelectCamera(e.target.value)}
          disabled={!supported}
          className="min-h-[42px] w-full rounded-xl border border-[#D8DEE8] bg-white px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] disabled:opacity-50 dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
        >
          <option value="">Default system camera</option>
          {virtualCameras.length > 0 && (
            <optgroup label="Virtual Cameras & OBS">
              {virtualCameras.map(({ device, label }) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {label}
                </option>
              ))}
            </optgroup>
          )}
          {physicalCameras.length > 0 && (
            <optgroup label={virtualCameras.length > 0 ? 'Physical Cameras' : 'Detected Cameras'}>
              {physicalCameras.map(({ device, label }) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {label}
                </option>
              ))}
            </optgroup>
          )}
          {selectedCameraMissing && prefs.preferredVideoDeviceId && (
            <option value={prefs.preferredVideoDeviceId}>
              {prefs.preferredVideoLabel || 'Saved camera'} (unavailable)
            </option>
          )}
        </select>

        {/* Quick selectable device list for faster virtual camera picking */}
        {virtualCameras.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
              Detected virtual cameras
            </p>
            <div className="flex flex-col gap-1.5">
              {virtualCameras.map(({ device, label, vendor }) => {
                const selected = prefs.preferredVideoDeviceId === device.deviceId;
                return (
                  <button
                    key={device.deviceId}
                    type="button"
                    onClick={() => handleSelectCamera(device.deviceId)}
                    className={`flex min-h-[40px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                      selected
                        ? 'border-[#0084FF] bg-[#0084FF]/10 text-[#0F172A] dark:bg-[#0084FF]/20 dark:text-white'
                        : 'border-[#E2E6EC] bg-white text-[#0F172A] hover:border-[#0084FF]/50 dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <MonitorPlay
                        className={`h-4 w-4 shrink-0 ${selected ? 'text-[#0084FF]' : 'text-[#64748B] dark:text-[#94A3B8]'}`}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold">{label}</p>
                        {vendor && (
                          <p className="truncate text-[10.5px] text-[#64748B] dark:text-[#94A3B8]">{vendor}</p>
                        )}
                      </div>
                    </div>
                    {selected ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#0084FF] px-2 py-0.5 text-[10px] font-semibold text-white">
                        <Check className="h-2.5 w-2.5" />
                        Active
                      </span>
                    ) : (
                      <span className="shrink-0 text-[10.5px] font-semibold text-[#0084FF]">Select</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!hasLabels && cameras.length > 0 && (
          <p className="text-[11px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
            Click <strong className="font-semibold text-[#0F172A] dark:text-white">Detect</strong> to show full camera names
            like <span className="font-mono text-[10.5px]">OBS Virtual Camera</span>, Camo, or ManyCam.
          </p>
        )}

        {selectedCameraMissing && (
          <div className="flex items-start gap-2 rounded-lg border border-[#D97706]/30 bg-[#D97706]/10 px-2.5 py-2 text-[11px] text-[#92400E] dark:text-[#FBBF24]">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Your saved camera isn’t currently detected. Start it or pick another device above. Calls fall back to your
              default camera until it reconnects.
            </span>
          </div>
        )}

        {/* Display orientation, resolution & FPS preferences */}
        <div className="space-y-2.5 border-t border-[#E2E6EC] pt-3 dark:border-[#1E2430]">
          {allowResolutionToggle && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Display orientation
                </label>
                <span className="font-mono text-[10px] tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                  {(() => {
                    const d = getTargetDimensions(prefs.preferredResolution, effectiveOrientation);
                    return `${d.width}×${d.height}`;
                  })()}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#E2E6EC]/70 p-0.5 dark:bg-[#141A24]">
                {(
                  [
                    { id: 'landscape', label: 'Landscape', Icon: RectangleHorizontal },
                    { id: 'portrait', label: 'Portrait', Icon: RectangleVertical },
                  ] as Array<{ id: VideoOrientation; label: string; Icon: typeof RectangleHorizontal }>
                ).map(({ id, label, Icon }) => {
                  const selected = prefs.preferredOrientation === id;
                  const d = getTargetDimensions(prefs.preferredResolution, id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        const next: MediaDevicePrefs = { ...prefs, preferredOrientation: id };
                        updatePrefs(next, `${label} (${d.width}×${d.height})`);
                        if (previewActive) void startPreview(next);
                      }}
                      className={`flex min-h-[34px] items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition-colors ${
                        selected
                          ? 'bg-white text-[#0F172A] shadow-xs dark:bg-[#0084FF] dark:text-white'
                          : 'text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white'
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

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                Resolution
              </label>
              <select
                value={prefs.preferredResolution}
                onChange={(e) => {
                  const res = e.target.value as MediaDevicePrefs['preferredResolution'];
                  const next = { ...prefs, preferredResolution: res };
                  updatePrefs(next, 'Resolution saved');
                  if (previewActive) void startPreview(next);
                }}
                className="min-h-[38px] w-full rounded-lg border border-[#D8DEE8] bg-white px-2.5 text-xs text-[#0F172A] outline-none focus:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
              >
                <option value="auto">Auto</option>
                <option value="720p">
                  720p ({effectiveOrientation === 'portrait' ? '720×1280' : '1280×720'})
                </option>
                <option value="1080p">
                  1080p ({effectiveOrientation === 'portrait' ? '1080×1920' : '1920×1080'})
                </option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                Frame rate
              </label>
              <select
                value={prefs.preferredFps}
                onChange={(e) => {
                  const fps = Number(e.target.value) === 60 ? 60 : 30;
                  const next = { ...prefs, preferredFps: fps as 30 | 60 };
                  updatePrefs(next, 'Frame rate saved');
                  if (previewActive) void startPreview(next);
                }}
                className="min-h-[38px] w-full rounded-lg border border-[#D8DEE8] bg-white px-2.5 text-xs text-[#0F172A] outline-none focus:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
              >
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Microphone Selector (for virtual audio cables, OBS audio, USB mics) */}
      <div className="space-y-2 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3.5 dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <div className="flex items-center gap-2">
          <Mic className="h-4 w-4 shrink-0 text-[#0084FF]" />
          <div>
            <p className="text-xs font-bold text-[#0F172A] dark:text-white">Microphone input</p>
            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
              Works with physical mics, USB interfaces, and virtual audio cables
            </p>
          </div>
        </div>
        <select
          aria-label="Select microphone device"
          value={prefs.preferredAudioDeviceId}
          onChange={(e) => handleSelectMic(e.target.value)}
          disabled={!supported}
          className="min-h-[40px] w-full rounded-xl border border-[#D8DEE8] bg-white px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0084FF] disabled:opacity-50 dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
        >
          <option value="">Default system microphone</option>
          {mics.map((mic, idx) => (
            <option key={mic.deviceId} value={mic.deviceId}>
              {formatDeviceLabel(mic, idx, 'Microphone')}
            </option>
          ))}
        </select>
      </div>

      {/* OBS Studio WebSocket Connector (Optional remote control) */}
      <div className="overflow-hidden rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <button
          type="button"
          onClick={() => setObsOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition-colors hover:bg-[#F1F5F9] dark:hover:bg-[#141A24]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                obsStatus.state === 'connected'
                  ? 'bg-[#16A34A]/15 text-[#16A34A]'
                  : 'bg-[#0084FF]/10 text-[#0084FF]'
              }`}
            >
              <Plug className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-bold text-[#0F172A] dark:text-white">OBS Studio Connector</p>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    obsStatus.state === 'connected'
                      ? 'bg-[#16A34A]/15 text-[#16A34A]'
                      : obsStatus.state === 'connecting'
                      ? 'bg-[#D97706]/15 text-[#D97706]'
                      : 'bg-[#E2E8F0] text-[#475569] dark:bg-[#1E2636] dark:text-[#94A3B8]'
                  }`}
                >
                  {obsStatus.state === 'connected'
                    ? 'Connected'
                    : obsStatus.state === 'connecting'
                    ? 'Connecting'
                    : 'Optional'}
                </span>
              </div>
              <p className="truncate text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Start OBS Virtual Camera & switch scenes via WebSocket v5
              </p>
            </div>
          </div>
          {obsOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-[#64748B]" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" />
          )}
        </button>

        {obsOpen && (
          <div className="space-y-3 border-t border-[#E2E6EC] p-3.5 dark:border-[#1E2430]">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                  WebSocket URL
                </label>
                <input
                  type="text"
                  value={obsUrl}
                  onChange={(e) => setObsUrl(e.target.value)}
                  disabled={obsStatus.state === 'connected'}
                  placeholder="ws://127.0.0.1:4455"
                  className="min-h-[38px] w-full rounded-lg border border-[#D8DEE8] bg-white px-2.5 font-mono text-xs text-[#0F172A] outline-none focus:border-[#0084FF] disabled:opacity-60 dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
                  Password (not saved)
                </label>
                <div className="relative">
                  <input
                    type={showObsPassword ? 'text' : 'password'}
                    value={obsPassword}
                    onChange={(e) => setObsPassword(e.target.value)}
                    disabled={obsStatus.state === 'connected'}
                    placeholder="Optional"
                    autoComplete="off"
                    className="min-h-[38px] w-full rounded-lg border border-[#D8DEE8] bg-white px-2.5 pr-8 text-xs text-[#0F172A] outline-none focus:border-[#0084FF] disabled:opacity-60 dark:border-[#242C3A] dark:bg-[#141A24] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowObsPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8]"
                    aria-label={showObsPassword ? 'Hide OBS password' : 'Show OBS password'}
                  >
                    {showObsPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            {isMixedContentObsUrl(obsUrl) && (
              <p className="rounded-lg border border-[#D97706]/30 bg-[#D97706]/10 px-2.5 py-2 text-[11px] leading-relaxed text-[#92400E] dark:text-[#FBBF24]">
                Browsers may block non-local <span className="font-mono">ws://</span> connections on HTTPS. Use{' '}
                <span className="font-mono">ws://127.0.0.1:4455</span> on the same computer, <span className="font-mono">wss://</span>, or select OBS Virtual Camera directly above.
              </p>
            )}

            <button
              type="button"
              onClick={handleObsConnectToggle}
              className={`flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-colors ${
                obsStatus.state === 'connected'
                  ? 'border border-[#D8DEE8] bg-white text-[#DC2626] hover:bg-[#FEF2F2] dark:border-[#242C3A] dark:bg-[#141A24] dark:hover:bg-[#2B171A]'
                  : 'bg-[#0084FF] text-white hover:bg-[#0073E0]'
              }`}
            >
              {obsStatus.state === 'connected' ? (
                <>
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>Disconnect OBS</span>
                </>
              ) : (
                <>
                  <Wifi className="h-3.5 w-3.5" />
                  <span>{obsStatus.state === 'connecting' ? 'Cancel connection' : 'Connect to OBS'}</span>
                </>
              )}
            </button>

            {obsStatus.error && (
              <div className="flex items-start gap-2 rounded-lg border border-[#DC2626]/25 bg-[#DC2626]/10 px-2.5 py-2 text-[11px] leading-relaxed text-[#B91C1C] dark:text-[#FCA5A5]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{obsStatus.error}</span>
              </div>
            )}

            {obsStatus.state === 'connected' && (
              <div className="space-y-3 rounded-lg border border-[#16A34A]/25 bg-white p-3 dark:bg-[#141A24]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Radio
                      className={`h-4 w-4 ${obsStatus.virtualCamActive ? 'text-[#16A34A]' : 'text-[#64748B]'}`}
                    />
                    <div>
                      <p className="text-xs font-semibold text-[#0F172A] dark:text-white">
                        Virtual Camera: {obsStatus.virtualCamActive ? 'Live' : 'Stopped'}
                      </p>
                      {obsStatus.obsVersion && (
                        <p className="text-[10.5px] text-[#64748B] dark:text-[#94A3B8]">
                          OBS Studio {obsStatus.obsVersion}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={obsBusy}
                    onClick={() => void handleToggleObsVirtualCam()}
                    className={`min-h-[34px] shrink-0 rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      obsStatus.virtualCamActive
                        ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                        : 'bg-[#16A34A] text-white hover:bg-[#15803D]'
                    }`}
                  >
                    {obsStatus.virtualCamActive ? 'Stop Virtual Cam' : 'Start Virtual Cam'}
                  </button>
                </div>

                {obsStatus.scenes.length > 0 && (
                  <div className="space-y-1.5 border-t border-[#E2E6EC] pt-2.5 dark:border-[#242C3A]">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569] dark:text-[#CBD5E1]">
                      <Layers className="h-3.5 w-3.5 text-[#0084FF]" />
                      <span>Switch OBS scene</span>
                    </div>
                    <select
                      aria-label="Switch OBS scene"
                      value={obsStatus.currentScene}
                      disabled={obsBusy}
                      onChange={(e) => void handleSwitchObsScene(e.target.value)}
                      className="min-h-[36px] w-full rounded-lg border border-[#D8DEE8] bg-[#F8FAFC] px-2.5 text-xs text-[#0F172A] outline-none focus:border-[#0084FF] dark:border-[#242C3A] dark:bg-[#0B0E14] dark:text-white"
                    >
                      {obsStatus.scenes.map((scene) => (
                        <option key={scene.name} value={scene.name}>
                          {scene.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            <p className="text-[10.5px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
              In OBS Studio, go to <strong className="font-semibold">Tools → WebSocket Server Settings</strong>, check{' '}
              <em>Enable WebSocket server</em>, and copy the port (default 4455) and password. Everything connects directly
              from your browser to your computer.
            </p>
          </div>
        )}
      </div>

      {/* Supported Virtual Cameras Quick Guide */}
      <div className="overflow-hidden rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-[#0F172A] transition-colors hover:bg-[#F1F5F9] dark:text-white dark:hover:bg-[#141A24]"
        >
          <span className="inline-flex items-center gap-2">
            <Video className="h-3.5 w-3.5 text-[#0084FF]" />
            How to connect virtual cameras
          </span>
          {guideOpen ? (
            <ChevronUp className="h-4 w-4 text-[#64748B]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#64748B]" />
          )}
        </button>

        {guideOpen && (
          <div className="space-y-2.5 border-t border-[#E2E6EC] px-3.5 py-3 text-[11px] leading-relaxed text-[#475569] dark:border-[#1E2430] dark:text-[#CBD5E1]">
            <ol className="list-decimal space-y-1 pl-4">
              <li>Open OBS Studio or your virtual camera app and click <strong>Start Virtual Camera</strong>.</li>
              <li>Click <strong>Detect</strong> above and allow camera permission in your browser.</li>
              <li>Choose your virtual camera from the <strong>Camera device</strong> dropdown, and your pick is saved automatically for all video calls.</li>
              <li>You can also switch cameras live inside any video call without hanging up.</li>
            </ol>
            <div className="pt-1">
              <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#94A3B8]">
                Compatible software
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                {SUPPORTED_VIRTUAL_CAMS.join(' · ')}
              </p>
            </div>
          </div>
        )}
      </div>
        </>
      )}

      {/* Inline errors / confirmations */}
      {deviceError && (
        <p className="flex items-start gap-1.5 text-xs font-medium text-[#DC2626]" role="alert">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{deviceError}</span>
        </p>
      )}
      {savedToast && (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-[#16A34A]" role="status">
          <Check className="h-3.5 w-3.5" />
          <span>{savedToast}</span>
        </p>
      )}
    </div>
  );
}
