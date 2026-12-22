import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Film,
  Pause,
  Play,
  RectangleHorizontal,
  RectangleVertical,
  Repeat,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  deleteUploadedVideo,
  formatVideoBytes,
  formatVideoDuration,
  loadUploadedVideo,
  MAX_UPLOADED_VIDEO_BYTES,
  MAX_UPLOADED_VIDEO_MB,
  saveUploadedVideo,
  type SavedVideoMeta,
} from '../lib/videoSourceStore';
import {
  getTargetDimensions,
  type FileAudioMode,
  type MediaDevicePrefs,
  type VideoOrientation,
} from '../lib/mediaDevices';

interface UploadedVideoSectionProps {
  active: boolean;
  prefs: MediaDevicePrefs;
  onUpdatePrefs: (next: MediaDevicePrefs, toastMsg?: string) => void;
  allowResolutionToggle?: boolean;
}

export function UploadedVideoSection({
  active,
  prefs,
  onUpdatePrefs,
  allowResolutionToggle = true,
}: UploadedVideoSectionProps) {
  const effectiveOrientation: VideoOrientation = allowResolutionToggle ? prefs.preferredOrientation : 'landscape';
  const [videoMeta, setVideoMeta] = useState<SavedVideoMeta | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const objectUrlRef = useRef<string>('');

  const revokeUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = '';
    }
    setPreviewUrl('');
  }, []);

  const hydrate = useCallback(async () => {
    setLoading(true);
    const saved = await loadUploadedVideo();
    revokeUrl();
    if (saved) {
      const url = URL.createObjectURL(saved.blob);
      objectUrlRef.current = url;
      setPreviewUrl(url);
      setVideoMeta({
        name: saved.name,
        type: saved.type,
        size: saved.size,
        duration: saved.duration,
        updatedAt: saved.updatedAt,
      });
      setDuration(saved.duration || 0);
    } else {
      setVideoMeta(null);
      setDuration(0);
    }
    setCurrentTime(0);
    setIsPlaying(false);
    setLoading(false);
  }, [revokeUrl]);

  useEffect(() => {
    if (!active) {
      videoRef.current?.pause();
      setIsPlaying(false);
      return;
    }
    void hydrate();
  }, [active, hydrate]);

  useEffect(() => {
    return () => {
      revokeUrl();
    };
  }, [revokeUrl]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.loop = prefs.fileLoop;
    }
  }, [prefs.fileLoop]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('video/')) {
      setError('Choose a video file (MP4, WebM, MOV, or M4V).');
      return;
    }
    if (file.size > MAX_UPLOADED_VIDEO_BYTES) {
      setError(
        `This video is ${formatVideoBytes(file.size)}. Maximum allowed size is ${MAX_UPLOADED_VIDEO_MB} MB.`
      );
      return;
    }
    setUploading(true);
    try {
      const meta = await saveUploadedVideo(file);
      revokeUrl();
      const url = URL.createObjectURL(file);
      objectUrlRef.current = url;
      setPreviewUrl(url);
      setVideoMeta(meta);
      setDuration(meta.duration || 0);
      setCurrentTime(0);
      setIsPlaying(false);
      onUpdatePrefs(
        {
          ...prefs,
          videoSourceMode: 'file',
          mirrorLocalPreview: false,
        },
        'Video ready for calls'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that video file.');
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    setError(null);
    videoRef.current?.pause();
    await deleteUploadedVideo();
    revokeUrl();
    setVideoMeta(null);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    if (prefs.videoSourceMode === 'file') {
      onUpdatePrefs({ ...prefs, videoSourceMode: 'camera' }, 'Switched back to camera');
    } else {
      onUpdatePrefs(prefs, 'Video removed');
    }
  }

  function handleTogglePlay() {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {
        setError('Could not play this video format in your browser. Try MP4 (H.264) or WebM.');
      });
    } else {
      el.pause();
    }
  }

  function handleSeek(e: React.ChangeEvent<HTMLInputElement>) {
    const el = videoRef.current;
    const nextTime = Number(e.target.value);
    if (el && Number.isFinite(nextTime)) {
      el.currentTime = nextTime;
      setCurrentTime(nextTime);
    }
  }

  const isSelectedForCalls = prefs.videoSourceMode === 'file' && Boolean(videoMeta);

  return (
    <div className="space-y-3.5">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Preview Player */}
      <div className="overflow-hidden rounded-xl border border-[#E2E6EC] bg-[#0B0E14] dark:border-[#242C3A]">
        <div
          className={`relative overflow-hidden bg-[#0B0E14] transition-all ${
            effectiveOrientation === 'portrait' ? 'mx-auto aspect-[9/16] max-h-[340px]' : 'aspect-video w-full'
          }`}
        >
          {previewUrl ? (
            <video
              ref={videoRef}
              src={previewUrl}
              playsInline
              loop={prefs.fileLoop}
              muted={muted}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => {
                if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
                  setDuration(e.currentTarget.duration);
                }
              }}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-4 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white/80">
                <Film className="h-5 w-5" />
              </div>
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-white">
                  {loading ? 'Loading saved video...' : 'No pre-uploaded video yet'}
                </p>
                <p className="max-w-[270px] text-[11px] text-white/60">
                  Upload an MP4, WebM, or MOV clip (max {MAX_UPLOADED_VIDEO_MB} MB, up to 3 minutes) to stream during video calls. Stored locally on this device only.
                </p>
              </div>
              {!loading && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-1 inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0] disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{uploading ? 'Saving...' : 'Upload video'}</span>
                </button>
              )}
            </div>
          )}

          {videoMeta && isSelectedForCalls && (
            <span className="pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A]/90 px-2 py-0.5 text-[10px] font-semibold text-white shadow-xs">
              <Check className="h-3 w-3" />
              <span>Active call source</span>
            </span>
          )}
          {previewUrl && (
            <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-lg bg-black/65 px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-white/85 backdrop-blur-xs">
              {(() => {
                const d = getTargetDimensions(prefs.preferredResolution, effectiveOrientation);
                return `${d.width}×${d.height}`;
              })()}
            </span>
          )}
        </div>

        {/* Playback toolbar when a video is loaded */}
        {previewUrl && (
          <div className="space-y-2 border-t border-white/10 bg-[#111620] px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="w-8 font-mono text-[10px] tabular-nums text-white/70">
                {formatVideoDuration(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 1}
                step={0.1}
                value={Math.min(currentTime, duration > 0 ? duration : 1)}
                onChange={handleSeek}
                aria-label="Seek video preview"
                className="h-1 flex-1 cursor-pointer accent-[#0084FF]"
              />
              <span className="w-8 text-right font-mono text-[10px] tabular-nums text-white/70">
                {formatVideoDuration(duration)}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[#0084FF] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0073E0]"
                >
                  {isPlaying ? <Pause className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 fill-current" />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white/80 hover:bg-white/20 hover:text-white"
                  aria-label={muted ? 'Unmute preview audio' : 'Mute preview audio'}
                  title={muted ? 'Unmute preview' : 'Mute preview'}
                >
                  {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  onUpdatePrefs(
                    { ...prefs, fileLoop: !prefs.fileLoop },
                    !prefs.fileLoop ? 'Video loop enabled' : 'Video loop disabled'
                  )
                }
                className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                  prefs.fileLoop
                    ? 'bg-[#0084FF]/25 text-[#60A5FA]'
                    : 'bg-white/10 text-white/75 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Repeat className="h-3.5 w-3.5" />
                <span>Loop</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Saved File Card + Replace/Remove */}
      {videoMeta && (
        <div className="space-y-2.5 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3.5 dark:border-[#242C3A] dark:bg-[#0B0E14]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0084FF]/10 text-[#0084FF]">
                <Film className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-[#0F172A] dark:text-white">{videoMeta.name}</p>
                <p className="font-mono text-[10.5px] text-[#64748B] dark:text-[#94A3B8]">
                  {formatVideoBytes(videoMeta.size)}
                  {duration > 0 ? ` · ${formatVideoDuration(duration)}` : ''}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#D8DEE8] bg-white px-2.5 text-[11px] font-semibold text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#242C3A] dark:bg-[#161C28] dark:text-white dark:hover:bg-[#1E2636]"
              >
                <Upload className="h-3 w-3" />
                <span>Replace</span>
              </button>
              <button
                type="button"
                onClick={() => void handleRemove()}
                className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-[#DC2626] hover:bg-[#DC2626]/10"
                aria-label="Remove uploaded video"
                title="Remove video"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onUpdatePrefs(
                {
                  ...prefs,
                  videoSourceMode: prefs.videoSourceMode === 'file' ? 'camera' : 'file',
                  mirrorLocalPreview: prefs.videoSourceMode === 'file' ? prefs.mirrorLocalPreview : false,
                },
                prefs.videoSourceMode === 'file' ? 'Calls will use camera / OBS' : 'Calls will stream this video'
              )
            }
            className={`flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-colors ${
              isSelectedForCalls
                ? 'border border-[#16A34A]/40 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
                : 'bg-[#0084FF] text-white hover:bg-[#0073E0]'
            }`}
          >
            {isSelectedForCalls ? (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>Selected for video calls (tap to switch to camera)</span>
              </>
            ) : (
              <span>Use this video for video calls</span>
            )}
          </button>
        </div>
      )}

      {/* Display Orientation & Output Resolution */}
      <div className="space-y-2.5 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3.5 dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-[#0F172A] dark:text-white">Display resolution</p>
            <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
              {allowResolutionToggle
                ? 'Switch between landscape (16:9) and portrait (9:16) framing'
                : 'Choose output resolution for uploaded video calls'}
            </p>
          </div>
          <span className="shrink-0 font-mono text-[10.5px] font-semibold tabular-nums text-[#475569] dark:text-[#CBD5E1]">
            {(() => {
              const d = getTargetDimensions(prefs.preferredResolution, effectiveOrientation);
              return `${d.width}×${d.height}`;
            })()}
          </span>
        </div>
        {allowResolutionToggle && (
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
                  onClick={() =>
                    onUpdatePrefs(
                      { ...prefs, preferredOrientation: id },
                      `${label} (${d.width}×${d.height})`
                    )
                  }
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
        )}
        <div>
          <label className="mb-1 block text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1]">
            Output resolution
          </label>
          <select
            value={prefs.preferredResolution}
            onChange={(e) => {
              const res = e.target.value as MediaDevicePrefs['preferredResolution'];
              onUpdatePrefs({ ...prefs, preferredResolution: res }, 'Resolution saved');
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
      </div>

      {/* Audio Routing Option */}
      <div className="space-y-2 rounded-xl border border-[#E2E6EC] bg-[#F8FAFC] p-3.5 dark:border-[#242C3A] dark:bg-[#0B0E14]">
        <p className="text-xs font-bold text-[#0F172A] dark:text-white">Call audio source</p>
        <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
          Choose what the other person hears while this video plays.
        </p>
        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
          {(
            [
              { id: 'mic', label: 'My mic only' },
              { id: 'video', label: 'Video audio' },
              { id: 'both', label: 'Mix both' },
            ] as Array<{ id: FileAudioMode; label: string }>
          ).map((opt) => {
            const activeOpt = prefs.fileAudioMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onUpdatePrefs({ ...prefs, fileAudioMode: opt.id }, `Audio: ${opt.label}`)}
                className={`min-h-[36px] rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                  activeOpt
                    ? 'border-[#0084FF] bg-[#0084FF]/10 text-[#0084FF] dark:bg-[#0084FF]/20 dark:text-[#60A5FA]'
                    : 'border-[#E2E6EC] bg-white text-[#475569] hover:border-[#0084FF]/40 dark:border-[#242C3A] dark:bg-[#141A24] dark:text-[#CBD5E1]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <p className="text-[10.5px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
          Max {MAX_UPLOADED_VIDEO_MB} MB and 3 minutes (3:00). Your video file stays stored privately in this browser (IndexedDB) and is never uploaded to the server.
          Works best with MP4 (H.264) or WebM files.
        </p>
      </div>

      {error && (
        <p className="flex items-start gap-1.5 text-xs font-medium text-[#DC2626]" role="alert">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
