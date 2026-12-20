export function getWsUrl(path: '/ws' | '/ws-admin'): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${path}`;
}

export function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'G';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatDateDivider(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return `Today, ${formatTime(ts)}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${formatTime(ts)}`;
}

export function makeClientId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

/**
 * Resize and JPEG-compress a selected photo file client-side so it fits cleanly
 * under the server's configured maxImageKB WebSocket limit.
 */
export async function compressImageFile(file: File, maxKB: number): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode the selected image.'));
    el.src = dataUrl;
  });

  const maxDim = 960;
  let width = img.width;
  let height = img.height;
  if (width > maxDim || height > maxDim) {
    const scale = Math.min(maxDim / width, maxDim / height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.82;
  let result = canvas.toDataURL('image/jpeg', quality);
  const maxBytes = maxKB * 1024;
  const estimateBytes = (url: string) => Math.ceil(((url.split(',')[1]?.length ?? 0) * 3) / 4);

  while (estimateBytes(result) > maxBytes && quality > 0.35) {
    quality -= 0.12;
    result = canvas.toDataURL('image/jpeg', quality);
  }

  if (estimateBytes(result) > maxBytes) {
    throw new Error(`Image is still larger than ${maxKB} KB after compression. Try a smaller photo.`);
  }

  return result;
}

/**
 * Center-crop and JPEG-compress a profile photo into a crisp small square
 * suitable for fast loading and storage (<= 140 KB).
 */
export async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected photo.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode the selected photo.'));
    el.src = dataUrl;
  });

  const side = Math.min(img.width, img.height);
  const sx = Math.max(0, Math.floor((img.width - side) / 2));
  const sy = Math.max(0, Math.floor((img.height - side) / 2));

  const target = 320;
  const canvas = document.createElement('canvas');
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.drawImage(img, sx, sy, side, side, 0, 0, target, target);

  let quality = 0.84;
  let result = canvas.toDataURL('image/jpeg', quality);
  const maxBytes = 140 * 1024;
  const estimateBytes = (url: string) => Math.ceil(((url.split(',')[1]?.length ?? 0) * 3) / 4);

  while (estimateBytes(result) > maxBytes && quality > 0.4) {
    quality -= 0.1;
    result = canvas.toDataURL('image/jpeg', quality);
  }

  if (estimateBytes(result) > maxBytes) {
    throw new Error('Photo is too large. Please try another image.');
  }

  return result;
}

/**
 * Compress a canvas snapshot or uploaded gift card / receipt photo to a crisp
 * JPEG data URL sized cleanly for server validation and readable code digits.
 */
export function compressCanvasToProofDataUrl(canvas: HTMLCanvasElement, maxKB = 380): string {
  let quality = 0.86;
  let result = canvas.toDataURL('image/jpeg', quality);
  const maxBytes = maxKB * 1024;
  const estimateBytes = (url: string) => Math.ceil(((url.split(',')[1]?.length ?? 0) * 3) / 4);

  while (estimateBytes(result) > maxBytes && quality > 0.42) {
    quality -= 0.08;
    result = canvas.toDataURL('image/jpeg', quality);
  }

  if (estimateBytes(result) > maxBytes) {
    throw new Error(`Image is still larger than ${maxKB} KB. Please move slightly closer and retake.`);
  }
  return result;
}

export async function compressProofImageFile(file: File, maxKB = 380): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Please upload a JPG, PNG, or WebP photo.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode the selected image.'));
    el.src = dataUrl;
  });

  const maxDim = 1280;
  let width = img.width;
  let height = img.height;
  if (width > maxDim || height > maxDim) {
    const scale = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser.');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  return compressCanvasToProofDataUrl(canvas, maxKB);
}
