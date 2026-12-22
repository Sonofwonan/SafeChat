// Local browser-only IndexedDB store for pre-uploaded call video files.
// Videos stay strictly on the user's device and are never uploaded to the server.

export interface SavedVideoMeta {
  name: string;
  type: string;
  size: number;
  duration: number;
  updatedAt: number;
}

export interface SavedVideoRecord extends SavedVideoMeta {
  blob: Blob;
}

const DB_NAME = 'safechat_media_db';
const DB_VERSION = 1;
const STORE_NAME = 'uploaded_videos';
const ACTIVE_KEY = 'primary';

export const MAX_UPLOADED_VIDEO_MB = 200;
export const MAX_UPLOADED_VIDEO_BYTES = MAX_UPLOADED_VIDEO_MB * 1024 * 1024;
export const MAX_UPLOADED_VIDEO_SECONDS = 3 * 60;
const DURATION_TOLERANCE_SECONDS = 0.5;

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Local video storage is not supported in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open local video storage.'));
  });
}

function readVideoDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(0);
      return;
    }
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const done = (secs: number) => {
      video.onloadedmetadata = null;
      video.onerror = null;
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(secs) && secs > 0 ? secs : 0);
    };
    const timer = window.setTimeout(() => done(0), 8000);
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      done(video.duration);
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      done(0);
    };
    video.src = url;
  });
}

export async function saveUploadedVideo(file: File): Promise<SavedVideoMeta> {
  if (!file.type.startsWith('video/')) {
    throw new Error('Choose a video file (MP4, WebM, MOV, or M4V).');
  }
  if (file.size > MAX_UPLOADED_VIDEO_BYTES) {
    throw new Error(
      `This video is ${formatVideoBytes(file.size)}. Maximum allowed size is ${MAX_UPLOADED_VIDEO_MB} MB.`
    );
  }
  const duration = await readVideoDuration(file);
  if (duration > MAX_UPLOADED_VIDEO_SECONDS + DURATION_TOLERANCE_SECONDS) {
    throw new Error(
      `This video is ${formatVideoDuration(duration)} long. Maximum allowed length is 3 minutes (3:00).`
    );
  }
  const record: SavedVideoRecord = {
    blob: file,
    name: file.name || 'Uploaded video',
    type: file.type || 'video/mp4',
    size: file.size,
    duration,
    updatedAt: Date.now(),
  };
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record, ACTIVE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not save video locally.'));
    tx.onabort = () => reject(tx.error ?? new Error('Saving video was interrupted.'));
  });
  db.close();
  try {
    window.dispatchEvent(new CustomEvent('safechat:uploaded-video-changed'));
  } catch {
    // ignore
  }
  return {
    name: record.name,
    type: record.type,
    size: record.size,
    duration: record.duration,
    updatedAt: record.updatedAt,
  };
}

export async function loadUploadedVideo(): Promise<SavedVideoRecord | null> {
  try {
    const db = await openMediaDb();
    const record = await new Promise<SavedVideoRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
      req.onsuccess = () => {
        const val = req.result as SavedVideoRecord | undefined;
        resolve(val && val.blob ? val : null);
      };
      req.onerror = () => reject(req.error ?? new Error('Could not read saved video.'));
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function loadUploadedVideoMeta(): Promise<SavedVideoMeta | null> {
  const rec = await loadUploadedVideo();
  if (!rec) return null;
  return {
    name: rec.name,
    type: rec.type,
    size: rec.size,
    duration: rec.duration,
    updatedAt: rec.updatedAt,
  };
}

export async function deleteUploadedVideo(): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Could not remove saved video.'));
    });
    db.close();
  } catch {
    // ignore
  }
  try {
    window.dispatchEvent(new CustomEvent('safechat:uploaded-video-changed'));
  } catch {
    // ignore
  }
}

export function formatVideoBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatVideoDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
