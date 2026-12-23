// Web Audio API telephone ringing tone generator (no external audio assets required).
// Produces classic North American dual-tone (440 Hz + 480 Hz) ringback for callers
// and a crisp telephone double-ring cadence for incoming calls.

import { isSoundsMuted } from './chatPrefs';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Call synchronously inside a user click/tap handler (e.g., Call / Accept button)
 * so browsers unlock Web Audio playback immediately.
 */
export function unlockCallAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function playDualToneBurst(
  ctx: AudioContext,
  freqA: number,
  freqB: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number
): Array<{ stop: () => void }> {
  const now = ctx.currentTime + startOffsetSec;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.02);
  gain.gain.setValueAtTime(peakGain, Math.max(now + 0.02, now + durationSec - 0.04));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  gain.connect(ctx.destination);

  const oscA = ctx.createOscillator();
  const oscB = ctx.createOscillator();
  oscA.type = 'sine';
  oscB.type = 'sine';
  oscA.frequency.setValueAtTime(freqA, now);
  oscB.frequency.setValueAtTime(freqB, now);
  oscA.connect(gain);
  oscB.connect(gain);

  oscA.start(now);
  oscB.start(now);
  oscA.stop(now + durationSec + 0.02);
  oscB.stop(now + durationSec + 0.02);

  const stop = () => {
    try {
      oscA.stop();
      oscB.stop();
    } catch {
      // already stopped
    }
    try {
      gain.disconnect();
    } catch {
      // already disconnected
    }
  };

  return [{ stop }];
}

function startLoopingPattern(
  playCycle: (ctx: AudioContext, activeNodes: Array<{ stop: () => void }>) => void,
  cycleMs: number
): () => void {
  let stopped = false;
  let intervalId: ReturnType<typeof setInterval> | null = null;
  const activeNodes: Array<{ stop: () => void }> = [];

  const cleanupNodes = () => {
    while (activeNodes.length > 0) {
      const node = activeNodes.pop();
      node?.stop();
    }
  };

  const runOnce = () => {
    if (stopped) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      return;
    }
    cleanupNodes();
    try {
      playCycle(ctx, activeNodes);
    } catch {
      // ignore audio scheduling issues
    }
  };

  // If browser blocked autoplay initially, resume on the user's next interaction
  const onGesture = () => {
    if (stopped) return;
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (!stopped) runOnce();
        })
        .catch(() => {});
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
  }

  runOnce();
  intervalId = setInterval(runOnce, cycleMs);

  return () => {
    stopped = true;
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    }
    cleanupNodes();
  };
}

/**
 * Classic outgoing ringback tone for the caller (440 Hz + 480 Hz, 2s on / 4s off).
 */
export function startRingbackTone(): () => void {
  if (isSoundsMuted()) return () => {};
  return startLoopingPattern((ctx, activeNodes) => {
    activeNodes.push(...playDualToneBurst(ctx, 440, 480, 0, 2.0, 0.08));
  }, 6000);
}

/**
 * Classic telephone incoming ringtone for the callee (440 Hz + 480 Hz double ring).
 */
export function startIncomingRingtone(): () => void {
  if (isSoundsMuted()) return () => {};
  return startLoopingPattern((ctx, activeNodes) => {
    // Classic bright double ring (0.45s on, 0.2s gap, 0.45s on, then ~2.4s silence)
    activeNodes.push(...playDualToneBurst(ctx, 440, 480, 0, 0.45, 0.12));
    activeNodes.push(...playDualToneBurst(ctx, 480, 620, 0, 0.45, 0.05));
    activeNodes.push(...playDualToneBurst(ctx, 440, 480, 0.65, 0.45, 0.12));
    activeNodes.push(...playDualToneBurst(ctx, 480, 620, 0.65, 0.45, 0.05));
  }, 3500);
}
