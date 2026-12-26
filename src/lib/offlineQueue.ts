export interface QueuedOfflineMessage {
  id: string;
  roomId: string;
  payload: Record<string, unknown>;
  createdAt: number;
}

const STORAGE_KEY_PREFIX = 'safechat:offline-queue:';
const MAX_QUEUED_PER_ROOM = 50;

function readRaw(roomId: string): QueuedOfflineMessage[] {
  if (!roomId) return [];
  try {
    const ls = typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? globalThis.localStorage : null;
    if (!ls) return [];
    const raw = ls.getItem(`${STORAGE_KEY_PREFIX}${roomId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedOfflineMessage =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        item.roomId === roomId &&
        typeof item.payload === 'object' &&
        item.payload !== null &&
        typeof item.createdAt === 'number'
    );
  } catch {
    return [];
  }
}

function writeRaw(roomId: string, items: QueuedOfflineMessage[]): void {
  if (!roomId) return;
  try {
    const ls = typeof globalThis !== 'undefined' && 'localStorage' in globalThis ? globalThis.localStorage : null;
    if (!ls) return;
    if (items.length === 0) {
      ls.removeItem(`${STORAGE_KEY_PREFIX}${roomId}`);
    } else {
      ls.setItem(`${STORAGE_KEY_PREFIX}${roomId}`, JSON.stringify(items.slice(-MAX_QUEUED_PER_ROOM)));
    }
  } catch {
    // ignore storage quota or private browsing errors
  }
}

/** Pure in-memory list helper exported for deterministic unit tests. */
export function appendQueuedMessage(
  existing: QueuedOfflineMessage[],
  entry: QueuedOfflineMessage,
  maxItems = MAX_QUEUED_PER_ROOM
): QueuedOfflineMessage[] {
  const withoutDup = existing.filter((item) => item.id !== entry.id);
  const next = [...withoutDup, entry].sort((a, b) => a.createdAt - b.createdAt);
  return next.length > maxItems ? next.slice(next.length - maxItems) : next;
}

export function getOfflineQueue(roomId: string): QueuedOfflineMessage[] {
  return readRaw(roomId);
}

export function enqueueOfflineMessage(
  roomId: string,
  id: string,
  payload: Record<string, unknown>,
  createdAt = Date.now()
): QueuedOfflineMessage[] {
  const next = appendQueuedMessage(readRaw(roomId), { id, roomId, payload, createdAt });
  writeRaw(roomId, next);
  return next;
}

export function removeOfflineMessage(roomId: string, id: string): QueuedOfflineMessage[] {
  const next = readRaw(roomId).filter((item) => item.id !== id);
  writeRaw(roomId, next);
  return next;
}

export function clearOfflineQueue(roomId: string): void {
  writeRaw(roomId, []);
}
