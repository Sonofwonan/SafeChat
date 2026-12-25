import type { ClientFingerprintPayload } from '../../shared/types';

let cachedFingerprintPromise: Promise<ClientFingerprintPayload> | null = null;

function fallbackHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, 16);
}

async function computeSha256Hex(raw: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(raw);
      const buf = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 24);
    }
  } catch {
    // Fall back to deterministic non-crypto hash
  }
  return fallbackHash(raw);
}

/**
 * Collects standard non-invasive browser/device signals and a deterministic hash
 * so administrators can spot unusual sign-ins or shared devices in the Admin Portal.
 */
export function collectClientFingerprint(): Promise<ClientFingerprintPayload> {
  if (cachedFingerprintPromise) return cachedFingerprintPromise;
  cachedFingerprintPromise = (async () => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return {};
    }
    const nav = navigator as Navigator & { deviceMemory?: number };
    const scr = window.screen;
    const timezone = (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      } catch {
        return '';
      }
    })();
    const screen = scr ? `${scr.width}x${scr.height}@${window.devicePixelRatio || 1}x` : '';
    const colorDepth = scr?.colorDepth ?? 0;
    const platform = nav.platform || '';
    const language = nav.language || '';
    const hardwareConcurrency = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : undefined;
    const deviceMemory = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined;
    const touchPoints = typeof nav.maxTouchPoints === 'number' ? nav.maxTouchPoints : undefined;
    const userAgent = nav.userAgent || '';

    const sig = [
      userAgent,
      platform,
      language,
      timezone,
      screen,
      String(colorDepth),
      String(hardwareConcurrency ?? ''),
      String(deviceMemory ?? ''),
      String(touchPoints ?? ''),
    ].join('|');

    const fingerprint = await computeSha256Hex(sig);
    return {
      fingerprint,
      platform,
      language,
      screen,
      timezone,
      hardwareConcurrency,
      deviceMemory,
      touchPoints,
      colorDepth,
      userAgent,
    };
  })();
  return cachedFingerprintPromise;
}
