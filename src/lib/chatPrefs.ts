export interface StarredMessageEntry {
  id: string;
  roomId: string;
  peerName: string;
  peerNumber: string;
  senderName: string;
  preview: string;
  createdAt: number;
}

export interface CallLogEntry {
  id: string;
  roomId: string;
  peerName: string;
  peerNumber: string;
  peerColor: string;
  peerAvatarUrl?: string;
  callKind: 'voice' | 'video';
  direction: 'incoming' | 'outgoing';
  status: 'missed' | 'declined' | 'ended';
  durationSec: number;
  createdAt: number;
}

export interface ChatPrefsState {
  pinnedRooms: string[];
  mutedRooms: string[];
  archivedRooms: string[];
  nicknames: Record<string, string>;
  lastReadAtByRoom: Record<string, number>;
  clearedAtByRoom: Record<string, number>;
  draftsByRoom: Record<string, string>;
  starredMessages: StarredMessageEntry[];
  callLogs: CallLogEntry[];
  muteSounds: boolean;
}

const STORAGE_KEY = 'safechat_chat_prefs_v1';
const EVENT_NAME = 'safechat:chat-prefs-changed';

const DEFAULT_STATE: ChatPrefsState = {
  pinnedRooms: [],
  mutedRooms: [],
  archivedRooms: [],
  nicknames: {},
  lastReadAtByRoom: {},
  clearedAtByRoom: {},
  draftsByRoom: {},
  starredMessages: [],
  callLogs: [],
  muteSounds: false,
};

let activeSyncToken = '';
let pushTimer: number | null = null;

export function setChatPrefsSyncToken(token: string): void {
  activeSyncToken = token || '';
}

function scheduleServerPush(state: ChatPrefsState): void {
  if (!activeSyncToken) return;
  if (pushTimer !== null) window.clearTimeout(pushTimer);
  const token = activeSyncToken;
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    void fetch('/api/prefs', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SafeChat',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        pinnedRooms: state.pinnedRooms,
        mutedRooms: state.mutedRooms,
        archivedRooms: state.archivedRooms,
        nicknames: state.nicknames,
        starredMessages: state.starredMessages,
      }),
    }).catch(() => {});
  }, 500);
}

export async function syncChatPrefsFromServer(token: string): Promise<void> {
  activeSyncToken = token || '';
  if (!token) return;
  try {
    const res = await fetch('/api/prefs', {
      credentials: 'same-origin',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    const remote = data?.prefs;
    if (!remote || typeof remote !== 'object') return;
    const local = loadChatPrefs();
    const remoteUpdated = Number(remote.updatedAt) || 0;
    if (remoteUpdated > 0) {
      const merged: ChatPrefsState = {
        ...local,
        pinnedRooms: Array.isArray(remote.pinnedRooms) ? remote.pinnedRooms : local.pinnedRooms,
        mutedRooms: Array.isArray(remote.mutedRooms) ? remote.mutedRooms : local.mutedRooms,
        archivedRooms: Array.isArray(remote.archivedRooms) ? remote.archivedRooms : local.archivedRooms,
        nicknames: remote.nicknames && typeof remote.nicknames === 'object' ? remote.nicknames : local.nicknames,
        starredMessages: Array.isArray(remote.starredMessages) ? remote.starredMessages : local.starredMessages,
      };
      saveChatPrefs(merged, false);
    } else if (
      local.pinnedRooms.length > 0 ||
      local.mutedRooms.length > 0 ||
      local.archivedRooms.length > 0 ||
      Object.keys(local.nicknames).length > 0 ||
      local.starredMessages.length > 0
    ) {
      scheduleServerPush(local);
    }
  } catch {
    // stay on local cache offline
  }
}

export function loadChatPrefs(): ChatPrefsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<ChatPrefsState>;
    return {
      pinnedRooms: Array.isArray(parsed.pinnedRooms) ? parsed.pinnedRooms : [],
      mutedRooms: Array.isArray(parsed.mutedRooms) ? parsed.mutedRooms : [],
      archivedRooms: Array.isArray(parsed.archivedRooms) ? parsed.archivedRooms : [],
      nicknames: parsed.nicknames && typeof parsed.nicknames === 'object' ? parsed.nicknames : {},
      lastReadAtByRoom:
        parsed.lastReadAtByRoom && typeof parsed.lastReadAtByRoom === 'object'
          ? parsed.lastReadAtByRoom
          : {},
      clearedAtByRoom:
        parsed.clearedAtByRoom && typeof parsed.clearedAtByRoom === 'object'
          ? parsed.clearedAtByRoom
          : {},
      draftsByRoom:
        parsed.draftsByRoom && typeof parsed.draftsByRoom === 'object'
          ? parsed.draftsByRoom
          : {},
      starredMessages: Array.isArray(parsed.starredMessages) ? parsed.starredMessages : [],
      callLogs: Array.isArray(parsed.callLogs) ? parsed.callLogs : [],
      muteSounds: Boolean(parsed.muteSounds),
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveChatPrefs(next: ChatPrefsState, syncServer = false): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(EVENT_NAME));
    if (syncServer) scheduleServerPush(next);
  } catch {
    // ignore storage quota errors
  }
}

export function subscribeChatPrefs(cb: () => void): () => void {
  const onChange = () => cb();
  window.addEventListener(EVENT_NAME, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(EVENT_NAME, onChange);
    window.removeEventListener('storage', onChange);
  };
}

function toggleInList(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [id, ...list];
}

export function togglePinnedRoom(roomId: string): ChatPrefsState {
  const curr = loadChatPrefs();
  const next = { ...curr, pinnedRooms: toggleInList(curr.pinnedRooms, roomId) };
  saveChatPrefs(next, true);
  return next;
}

export function toggleMutedRoom(roomId: string): ChatPrefsState {
  const curr = loadChatPrefs();
  const next = { ...curr, mutedRooms: toggleInList(curr.mutedRooms, roomId) };
  saveChatPrefs(next, true);
  return next;
}

export function toggleArchivedRoom(roomId: string): ChatPrefsState {
  const curr = loadChatPrefs();
  const next = { ...curr, archivedRooms: toggleInList(curr.archivedRooms, roomId) };
  saveChatPrefs(next, true);
  return next;
}

export function setContactNickname(key: string, nickname: string): ChatPrefsState {
  const curr = loadChatPrefs();
  const nextNicknames = { ...curr.nicknames };
  const clean = nickname.trim().slice(0, 40);
  if (clean) nextNicknames[key] = clean;
  else delete nextNicknames[key];
  const next = { ...curr, nicknames: nextNicknames };
  saveChatPrefs(next, true);
  return next;
}

export function getDisplayContactName(
  prefs: ChatPrefsState,
  peerNumber: string | undefined,
  roomId: string,
  fallback: string
): string {
  if (peerNumber && prefs.nicknames[peerNumber]) return prefs.nicknames[peerNumber];
  if (prefs.nicknames[roomId]) return prefs.nicknames[roomId];
  return fallback;
}

export function markRoomRead(roomId: string, at = Date.now()): void {
  const curr = loadChatPrefs();
  if ((curr.lastReadAtByRoom[roomId] ?? 0) >= at) return;
  saveChatPrefs({
    ...curr,
    lastReadAtByRoom: { ...curr.lastReadAtByRoom, [roomId]: at },
  });
}

export function setRoomClearedAt(roomId: string, at = Date.now()): ChatPrefsState {
  const curr = loadChatPrefs();
  const next = {
    ...curr,
    clearedAtByRoom: { ...curr.clearedAtByRoom, [roomId]: at },
  };
  saveChatPrefs(next);
  return next;
}

export function setRoomDraft(roomId: string, text: string): void {
  const curr = loadChatPrefs();
  const nextDrafts = { ...curr.draftsByRoom };
  if (text.trim()) {
    nextDrafts[roomId] = text.slice(0, 2000);
  } else {
    delete nextDrafts[roomId];
  }
  saveChatPrefs({ ...curr, draftsByRoom: nextDrafts });
}

export function toggleStarredMessage(entry: StarredMessageEntry): ChatPrefsState {
  const curr = loadChatPrefs();
  const exists = curr.starredMessages.some((m) => m.id === entry.id);
  const next = {
    ...curr,
    starredMessages: exists
      ? curr.starredMessages.filter((m) => m.id !== entry.id)
      : [entry, ...curr.starredMessages].slice(0, 120),
  };
  saveChatPrefs(next, true);
  return next;
}

export function appendCallLog(entry: CallLogEntry): void {
  const curr = loadChatPrefs();
  const deduped = curr.callLogs.filter((c) => c.id !== entry.id);
  saveChatPrefs({
    ...curr,
    callLogs: [entry, ...deduped].slice(0, 80),
  });
}

export function clearCallLogs(): ChatPrefsState {
  const curr = loadChatPrefs();
  const next = { ...curr, callLogs: [] };
  saveChatPrefs(next);
  return next;
}

export function isSoundsMuted(): boolean {
  return loadChatPrefs().muteSounds;
}

export function setSoundsMuted(muted: boolean): ChatPrefsState {
  const curr = loadChatPrefs();
  const next = { ...curr, muteSounds: muted };
  saveChatPrefs(next);
  return next;
}
