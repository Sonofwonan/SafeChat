import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface VoiceNotePlayerProps {
  src: string;
  durationSec?: number;
  isOwn: boolean;
}

const SPEEDS = [1, 1.5, 2] as const;

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function VoiceNotePlayer({ src, durationSec = 0, isOwn }: VoiceNotePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(durationSec);
  const [speedIdx, setSpeedIdx] = useState(0);

  useEffect(() => {
    setDuration((prev) => (prev > 0 ? prev : durationSec));
  }, [durationSec]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = SPEEDS[speedIdx];
  }, [speedIdx]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  };

  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

  return (
    <div className="flex w-[200px] items-center gap-2 sm:w-[230px]">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
      />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          togglePlay();
        }}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
          isOwn
            ? 'bg-white/25 text-white hover:bg-white/35'
            : 'bg-[var(--sc-accent)] text-white hover:bg-[var(--sc-accent-hover)]'
        }`}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
      >
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div
          onClick={(e) => {
            e.stopPropagation();
            const el = audioRef.current;
            if (!el || duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            el.currentTime = pct * duration;
            setCurrent(el.currentTime);
          }}
          className={`h-1.5 w-full cursor-pointer overflow-hidden rounded-full ${
            isOwn ? 'bg-white/30' : 'bg-black/15 dark:bg-white/20'
          }`}
        >
          <div
            className={`h-full rounded-full transition-all ${isOwn ? 'bg-white' : 'bg-[var(--sc-accent)]'}`}
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className={`mt-1 flex items-center justify-between text-[10px] tabular-nums ${isOwn ? 'text-white/85' : 'text-[#65676B] dark:text-[#A0A6AE]'}`}>
          <span>{playing || current > 0 ? formatSec(current) : formatSec(duration)}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSpeedIdx((i) => (i + 1) % SPEEDS.length);
            }}
            className={`rounded px-1 py-0.5 font-semibold leading-none ${
              isOwn ? 'bg-white/20 text-white' : 'bg-black/10 text-[#1C1E21] dark:bg-white/15 dark:text-white'
            }`}
            aria-label="Change playback speed"
          >
            {SPEEDS[speedIdx]}x
          </button>
        </div>
      </div>
    </div>
  );
}
