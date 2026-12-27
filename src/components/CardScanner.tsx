import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  Camera,
  Check,
  Grid3x3,
  RefreshCw,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { compressCanvasToProofDataUrl, compressProofImageFile } from '../lib/ws';

export interface CardScannerProps {
  open: boolean;
  title: string;
  instruction: string;
  guideMode: 'card' | 'receipt';
  sampleImage?: string;
  sampleLabel?: string;
  onCapture: (dataUrl: string) => void;
  onClose: () => void;
}

export function CardScanner({
  open,
  title,
  instruction,
  guideMode,
  sampleImage,
  sampleLabel,
  onCapture,
  onClose,
}: CardScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const guideRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [showGrid, setShowGrid] = useState(true);
  const [showSample, setShowSample] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  function stopStream() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraReady(false);
  }

  useEffect(() => {
    if (!open) {
      stopStream();
      setCapturedUrl(null);
      setCameraError(null);
      setShowSample(false);
      return;
    }

    if (capturedUrl) {
      stopStream();
      return;
    }

    let cancelled = false;
    setCameraError(null);
    setCameraReady(false);

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled) {
          setCameraError('Live camera access is unavailable in this browser. Upload a clear photo instead.');
        }
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof DOMException && err.name === 'NotAllowedError'
              ? 'Camera permission was denied. Allow camera access or upload a clear photo instead.'
              : 'Could not start the camera on this device. You can upload a clear photo instead.';
          setCameraError(msg);
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, capturedUrl]);

  if (!open) return null;

  function handleSnap() {
    const video = videoRef.current;
    const stage = stageRef.current;
    const guide = guideRef.current;
    if (!video || !stage || !guide || !video.videoWidth || !video.videoHeight) return;

    setProcessing(true);
    setCameraError(null);

    try {
      const stageRect = stage.getBoundingClientRect();
      const guideRect = guide.getBoundingClientRect();
      const vw = video.videoWidth;
      const vh = video.videoHeight;

      // Compute exact visible video crop under object-cover
      const stageRatio = stageRect.width / Math.max(1, stageRect.height);
      const videoRatio = vw / Math.max(1, vh);
      let renderW = stageRect.width;
      let renderH = stageRect.height;
      let offsetX = 0;
      let offsetY = 0;

      if (videoRatio > stageRatio) {
        renderW = stageRect.height * videoRatio;
        offsetX = (renderW - stageRect.width) / 2;
      } else {
        renderH = stageRect.width / videoRatio;
        offsetY = (renderH - stageRect.height) / 2;
      }

      const scaleX = vw / Math.max(1, renderW);
      const scaleY = vh / Math.max(1, renderH);

      // Slight padding around the alignment box so card corners aren't clipped
      const padX = guideRect.width * 0.04;
      const padY = guideRect.height * 0.04;

      const relLeft = Math.max(0, guideRect.left - stageRect.left - padX);
      const relTop = Math.max(0, guideRect.top - stageRect.top - padY);
      const relW = Math.min(stageRect.width - relLeft, guideRect.width + padX * 2);
      const relH = Math.min(stageRect.height - relTop, guideRect.height + padY * 2);

      let sx = (relLeft + offsetX) * scaleX;
      let sy = (relTop + offsetY) * scaleY;
      let sw = relW * scaleX;
      let sh = relH * scaleY;

      sx = Math.max(0, Math.min(vw - 10, sx));
      sy = Math.max(0, Math.min(vh - 10, sy));
      sw = Math.max(10, Math.min(vw - sx, sw));
      sh = Math.max(10, Math.min(vh - sy, sh));

      const maxDim = 1280;
      let outW = Math.round(sw);
      let outH = Math.round(sh);
      if (outW > maxDim || outH > maxDim) {
        const s = Math.min(maxDim / outW, maxDim / outH);
        outW = Math.max(1, Math.round(outW * s));
        outH = Math.max(1, Math.round(outH * s));
      }

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, outW, outH);

      const dataUrl = compressCanvasToProofDataUrl(canvas, 380);
      setCapturedUrl(dataUrl);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Could not capture photo.');
    } finally {
      setProcessing(false);
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessing(true);
    setCameraError(null);
    try {
      const compressed = await compressProofImageFile(file, 380);
      setCapturedUrl(compressed);
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Could not load selected image.');
    } finally {
      setProcessing(false);
    }
  }

  function handleConfirm() {
    if (!capturedUrl) return;
    onCapture(capturedUrl);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex max-h-[95vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0D1117] text-white shadow-2xl">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div className="min-w-0">
            <h3 className="truncate font-display text-sm font-bold text-white">{title}</h3>
            <p className="truncate text-[11px] text-slate-300">{instruction}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {sampleImage && !capturedUrl && (
              <button
                type="button"
                onClick={() => setShowSample((v) => !v)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  showSample
                    ? 'border-[var(--sc-accent)] bg-[var(--sc-accent)]/25 text-white'
                    : 'border-white/20 text-slate-200 hover:bg-white/10'
                }`}
              >
                Sample
              </button>
            )}
            {!capturedUrl && (
              <>
                <button
                  type="button"
                  onClick={() => setShowGrid((g) => !g)}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                    showGrid
                      ? 'border-[var(--sc-accent)] bg-[var(--sc-accent)]/25 text-white'
                      : 'border-white/20 text-slate-300 hover:bg-white/10'
                  }`}
                  title={showGrid ? 'Hide alignment grid' : 'Show alignment grid'}
                  aria-label="Toggle alignment grid"
                >
                  <Grid3x3 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/20 text-slate-300 transition-colors hover:bg-white/10"
                  title="Switch camera"
                  aria-label="Switch camera"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
              aria-label="Close scanner"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Camera viewport / preview stage */}
        <div
          ref={stageRef}
          className="relative flex min-h-[340px] flex-1 items-center justify-center overflow-hidden bg-black sm:min-h-[420px]"
        >
          {capturedUrl ? (
            <img
              src={capturedUrl}
              alt={`${title} preview`}
              className="max-h-[58vh] w-full object-contain p-3"
            />
          ) : cameraError ? (
            <div className="flex max-w-sm flex-col items-center px-6 py-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-slate-200">
                <Camera className="h-6 w-6" />
              </div>
              <p className="mt-3 text-sm font-medium text-white">Camera unavailable</p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{cameraError}</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--sc-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
              >
                <Upload className="h-4 w-4" />
                <span>Upload photo from device</span>
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="h-full w-full object-cover"
              />

              {/* Darkened framing vignette + crisp alignment guide */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-5 sm:p-8">
                <div
                  ref={guideRef}
                  className={`relative rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.56)] ${
                    guideMode === 'receipt'
                      ? 'h-[82%] max-h-[360px] w-auto aspect-[3/4]'
                      : 'w-full max-w-[440px] aspect-[1.586/1]'
                  }`}
                >
                  {/* Alignment Grid lines (rule of thirds + center crosshair) */}
                  {showGrid && (
                    <>
                      <div className="absolute inset-y-0 left-1/3 w-px bg-white/30" />
                      <div className="absolute inset-y-0 left-2/3 w-px bg-white/30" />
                      <div className="absolute inset-x-0 top-1/3 h-px bg-white/30" />
                      <div className="absolute inset-x-0 top-2/3 h-px bg-white/30" />
                      {/* Center alignment tick */}
                      <div className="absolute left-1/2 top-1/2 h-4 w-px -translate-x-1/2 -translate-y-1/2 bg-[#38BDF8]/80" />
                      <div className="absolute left-1/2 top-1/2 h-px w-4 -translate-x-1/2 -translate-y-1/2 bg-[#38BDF8]/80" />
                    </>
                  )}

                  {/* High-contrast corner brackets */}
                  <span className="absolute -left-0.5 -top-0.5 h-7 w-7 rounded-tl-xl border-l-4 border-t-4 border-[#38BDF8]" />
                  <span className="absolute -right-0.5 -top-0.5 h-7 w-7 rounded-tr-xl border-r-4 border-t-4 border-[#38BDF8]" />
                  <span className="absolute -bottom-0.5 -left-0.5 h-7 w-7 rounded-bl-xl border-b-4 border-l-4 border-[#38BDF8]" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-7 w-7 rounded-br-xl border-b-4 border-r-4 border-[#38BDF8]" />

                  {/* Center label inside guide */}
                  <span className="absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/70 px-2.5 py-0.5 text-[11px] font-medium text-[#7DD3FC]">
                    {guideMode === 'receipt'
                      ? 'Fit full receipt showing date & total'
                      : 'Keep all 4 card edges inside frame'}
                  </span>
                </div>

                {!cameraReady && (
                  <p className="mt-4 rounded-md bg-black/70 px-3 py-1 text-xs text-slate-200">
                    Starting camera...
                  </p>
                )}
              </div>

              {/* Optional sample card reference overlay */}
              {showSample && sampleImage && (
                <div className="absolute bottom-3 right-3 w-36 overflow-hidden rounded-xl border border-white/25 bg-[#111620]/95 p-1.5 shadow-xl sm:w-44">
                  <img
                    src={sampleImage}
                    alt={sampleLabel || 'Sample reference'}
                    className="aspect-[3/2] w-full rounded-lg object-cover"
                  />
                  {sampleLabel && (
                    <div className="mt-1 text-center">
                      <p className="truncate text-[10px] font-medium text-slate-200">
                        {sampleLabel}
                      </p>
                      <p className="text-[9px] text-amber-300">
                        Example only. Match your plan total.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Bottom action bar */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#111620] px-4 py-3.5">
          {capturedUrl ? (
            <>
              <button
                type="button"
                onClick={() => setCapturedUrl(null)}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Retake</span>
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#16A34A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#15803D]"
              >
                <Check className="h-4 w-4" />
                <span>Use this photo</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={processing}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-white/20 px-4 py-2 text-xs font-semibold text-slate-100 hover:bg-white/10 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                <span>Upload photo</span>
              </button>

              <button
                type="button"
                onClick={handleSnap}
                disabled={!cameraReady || processing || Boolean(cameraError)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--sc-accent)] px-6 py-2 text-sm font-semibold text-white shadow-lg shadow-[var(--sc-accent)]/25 hover:bg-[var(--sc-accent-hover)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Camera className="h-4 w-4" />
                <span>{processing ? 'Capturing...' : 'Capture'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
