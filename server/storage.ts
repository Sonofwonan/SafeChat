import crypto from 'node:crypto';

interface StorageConfig {
  baseUrl: string;
  serviceKey: string;
  bucket: string;
}

const ALLOWED_MIME_TYPES = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['audio/webm', 'webm'],
  ['audio/ogg', 'ogg'],
  ['audio/mpeg', 'mp3'],
  ['audio/mp4', 'm4a'],
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['application/pdf', 'pdf'],
]);

function getStorageConfig(): StorageConfig | null {
  const rawUrl = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET ?? '').trim();
  if (!rawUrl || !serviceKey || !bucket) return null;
  if (!/^[a-z0-9][a-z0-9-_]{1,62}$/i.test(bucket)) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    return { baseUrl: parsed.origin, serviceKey, bucket };
  } catch {
    return null;
  }
}

export function isObjectStorageConfigured(): boolean {
  return getStorageConfig() !== null;
}

function parseDataUrl(dataUrl: string): { mime: string; buffer: Buffer } | null {
  const match = /^data:([a-z0-9/+.-]+);base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase().split(';')[0];
  if (!ALLOWED_MIME_TYPES.has(mime)) return null;
  try {
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) return null;
    return { mime, buffer };
  } catch {
    return null;
  }
}

function safeFolder(folder: string): string {
  const cleaned = folder.replace(/[^a-z0-9/_-]/gi, '').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  if (!cleaned || cleaned.includes('..')) return 'uploads';
  return cleaned;
}

export async function uploadDataUrlToStorage(
  dataUrl: string,
  folder: string
): Promise<{ path: string; bucket: string } | null> {
  const cfg = getStorageConfig();
  if (!cfg) return null;
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) return null;

  const ext = ALLOWED_MIME_TYPES.get(parsed.mime) ?? 'bin';
  const objectPath = `${safeFolder(folder)}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  const url = `${cfg.baseUrl}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodedPath}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
        'Content-Type': parsed.mime,
        'x-upsert': 'false',
      },
      body: new Uint8Array(parsed.buffer),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return { path: objectPath, bucket: cfg.bucket };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function createSignedMediaUrl(objectPath: string, expiresInSeconds = 3600): Promise<string | null> {
  const cfg = getStorageConfig();
  if (!cfg || !objectPath || objectPath.includes('..')) return null;
  const encodedPath = objectPath.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
  const url = `${cfg.baseUrl}/storage/v1/object/sign/${encodeURIComponent(cfg.bucket)}/${encodedPath}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: Math.max(60, Math.min(86_400, Math.floor(expiresInSeconds))) }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { signedURL?: string };
    if (!data?.signedURL) return null;
    return data.signedURL.startsWith('http')
      ? data.signedURL
      : `${cfg.baseUrl}/storage/v1${data.signedURL.startsWith('/') ? '' : '/'}${data.signedURL}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
