import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import type { Request, Response, NextFunction } from 'express';
import type {
  BillingDurationMonths,
  ChatMessage,
  DisappearingTimer,
  ClientFingerprintPayload,
  GeoLocationInfo,
  GeoRegionGroup,
  PaymentMethodType,
  PlanId,
  ReplyRef,
  RoomMember,
  SpamReportStatus,
  ThemeId,
  UserForensicEventType,
} from './shared/types.ts';
import {
  AVATAR_COLORS,
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_GEO_INFO,
  MIN_SUBSCRIPTION_TOTAL,
  THEME_PRESETS,
  buildGeoLocationInfo,
  canViewByAudience,
  classifyCookieName,
  filterPaymentMethodsForRegion,
  formatCookieAuditCsv,
  formatForensicsCsv,
  getDirectNumbersFromId,
  getDisappearingTimerMs,
  isDirectConversationId,
  isGroupConversationId,
  isSensitiveCookieName,
  makeDirectRoomId,
  normalizeDisplaySettings,
  normalizeSafeNumber,
} from './shared/types.ts';
import {
  normalizeRoomCode,
  sanitizeText,
  store,
} from './server/store.ts';
import { persistence } from './server/persistence.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const ALLOWED_REACTIONS = new Set(['❤️', '😂', '😮', '😢', '👍', '🔥']);
const VALID_PLANS: PlanId[] = ['free', 'pro', 'business'];
const VALID_THEMES = new Set<ThemeId>(THEME_PRESETS.map((t) => t.id));

function isPlanId(val: unknown): val is PlanId {
  return typeof val === 'string' && VALID_PLANS.includes(val as PlanId);
}

function isThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && VALID_THEMES.has(val as ThemeId);
}

const VALID_REGIONS: GeoRegionGroup[] = ['us', 'asia', 'russia', 'europe', 'africa', 'other'];

function parseAllowedRegions(raw: unknown): GeoRegionGroup[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const filtered = Array.from(
    new Set(raw.filter((r): r is GeoRegionGroup => typeof r === 'string' && VALID_REGIONS.includes(r as GeoRegionGroup)))
  );
  return filtered;
}

function parseAllowedCountries(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
    ? raw.split(/[,\s;]+/)
    : [];
  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const code = item.trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && !seen.has(code)) {
      seen.add(code);
      cleaned.push(code);
    }
  }
  return cleaned.slice(0, 120);
}

const SESSION_COOKIE_NAME = 'safechat_session';
const SESSION_MAX_AGE_SECONDS = 20 * 60; // 20 minutes inactivity timeout
const ADMIN_COOKIE_NAME = 'safechat_admin_session';
const ADMIN_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60; // 12 hours sliding session

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    const raw = part.slice(idx + 1).trim();
    try {
      return decodeURIComponent(raw) || null;
    } catch {
      return raw || null;
    }
  }
  return null;
}

function getSessionCookieMaxAgeSeconds(userId: string): number {
  const minutes = store.getUserIdleTimeoutMinutes(userId);
  if (minutes === 0) return 365 * 24 * 60 * 60; // 1 year cookie when inactivity logout is disabled
  return Math.max(minutes * 60, 60);
}

function sanitizeCookieMetadata(name: string, rawValue: string): {
  redacted: boolean;
  valuePreview: string;
  valueLength: number;
  valueFingerprint?: string;
} {
  const safeVal = typeof rawValue === 'string' ? rawValue : '';
  const sensitive = isSensitiveCookieName(name);
  const valueFingerprint = safeVal
    ? crypto.createHash('sha256').update(`${name}:${safeVal}`).digest('hex').slice(0, 8)
    : undefined;
  if (sensitive) {
    return {
      redacted: true,
      valuePreview: '[REDACTED]',
      valueLength: safeVal.length,
      valueFingerprint,
    };
  }
  const cleanPreview = safeVal.replace(/[\x00-\x1f\x7f]+/g, '').slice(0, 32);
  return {
    redacted: false,
    valuePreview: cleanPreview,
    valueLength: safeVal.length,
    valueFingerprint,
  };
}

function logCookieSetEvent(
  name: string,
  rawValue: string,
  opts: {
    action: 'set' | 'cleared';
    maxAgeSeconds?: number;
    path?: string;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: string;
    partitioned?: boolean;
    userId?: string;
    username?: string;
    ip?: string;
    method?: string;
    reqPath?: string;
    note?: string;
  }
): void {
  const meta = sanitizeCookieMetadata(name, rawValue);
  store.recordCookieAudit({
    action: opts.action,
    cookieName: name,
    category: classifyCookieName(name),
    redacted: meta.redacted,
    valuePreview: opts.action === 'cleared' && !rawValue ? '' : meta.valuePreview,
    valueLength: meta.valueLength,
    valueFingerprint: meta.valueFingerprint,
    httpOnly: opts.httpOnly,
    secure: opts.secure,
    sameSite: opts.sameSite,
    partitioned: opts.partitioned,
    maxAgeSeconds: opts.maxAgeSeconds,
    userId: opts.userId,
    username: opts.username,
    ip: opts.ip || 'server',
    method: opts.method || 'SET',
    path: opts.reqPath || opts.path || '/',
    note: opts.note,
    skipDedupe: true,
  });
}

function logIncomingCookies(req: Request, action: 'received' | 'rejected_origin' = 'received', note?: string): void {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader || typeof cookieHeader !== 'string') return;
  const reqPath = (req.originalUrl || req.path || '/').split('?')[0];
  // Skip noisy static assets and self-polling endpoints
  if (
    action === 'received' &&
    (/\.(js|css|map|png|jpe?g|webp|svg|ico|woff2?|ttf|webmanifest)$/i.test(reqPath) ||
      reqPath === '/api/admin/cookies')
  ) {
    return;
  }
  const ip = extractClientIp(req);
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined;
  const sessionTok = parseCookieValue(cookieHeader, SESSION_COOKIE_NAME);
  const user = sessionTok ? store.getSessionUser(sessionTok, false) : null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    const raw = part.slice(idx + 1).trim();
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      decoded = raw;
    }
    const meta = sanitizeCookieMetadata(key, decoded);
    store.recordCookieAudit({
      action,
      cookieName: key,
      category: classifyCookieName(key),
      redacted: meta.redacted,
      valuePreview: meta.valuePreview,
      valueLength: meta.valueLength,
      valueFingerprint: meta.valueFingerprint,
      userId: user?.userId,
      username: user?.username,
      ip,
      method: req.method,
      path: reqPath,
      userAgent: ua,
      note,
      skipDedupe: action === 'rejected_origin',
    });
  }
}

function setSessionCookie(res: Response, token: string, maxAgeSeconds = SESSION_MAX_AGE_SECONDS, skipAudit = false): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`
  );
  if (!skipAudit) {
    const user = store.getSessionUser(token, false);
    logCookieSetEvent(SESSION_COOKIE_NAME, token, {
      action: 'set',
      maxAgeSeconds,
      httpOnly: true,
      secure: true,
      sameSite: 'None',
      partitioned: true,
      userId: user?.userId,
      username: user?.username,
      reqPath: '/api/account/session',
      note: 'User session issued',
    });
  }
}

function clearSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
  logCookieSetEvent(SESSION_COOKIE_NAME, '', {
    action: 'cleared',
    maxAgeSeconds: 0,
    httpOnly: true,
    secure: true,
    sameSite: 'None',
    partitioned: true,
    reqPath: '/api/account/logout',
    note: 'User session cleared',
  });
}

function setAdminSessionCookie(res: Response, token: string, skipAudit = false): void {
  res.append(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${ADMIN_SESSION_MAX_AGE_SECONDS}`
  );
  if (!skipAudit) {
    logCookieSetEvent(ADMIN_COOKIE_NAME, token, {
      action: 'set',
      maxAgeSeconds: ADMIN_SESSION_MAX_AGE_SECONDS,
      httpOnly: true,
      secure: true,
      sameSite: 'None',
      partitioned: true,
      username: 'Admin',
      reqPath: '/api/admin/login',
      note: 'Admin session issued',
    });
  }
}

function clearAdminSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`
  );
  logCookieSetEvent(ADMIN_COOKIE_NAME, '', {
    action: 'cleared',
    maxAgeSeconds: 0,
    httpOnly: true,
    secure: true,
    sameSite: 'None',
    partitioned: true,
    username: 'Admin',
    reqPath: '/api/admin/logout',
    note: 'Admin session cleared',
  });
}

function getExpectedHost(headers: http.IncomingHttpHeaders): string {
  const raw = String(headers['x-forwarded-host'] ?? headers.host ?? '').split(',')[0].trim().toLowerCase();
  return raw;
}

function isSameOriginHeaders(headers: http.IncomingHttpHeaders): boolean {
  const expectedHost = getExpectedHost(headers);
  const originHeader = typeof headers.origin === 'string' ? headers.origin.trim() : '';
  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return Boolean(expectedHost) && originHost === expectedHost;
    } catch {
      return false;
    }
  }
  const refererHeader = typeof headers.referer === 'string' ? headers.referer.trim() : '';
  if (refererHeader) {
    try {
      const refHost = new URL(refererHeader).host.toLowerCase();
      return Boolean(expectedHost) && refHost === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

function isTrustedCookieMutation(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'SafeChat') return true;
  return isSameOriginHeaders(req.headers);
}

function getSessionTokenFromReq(req: Request): { token: string | null; viaCookie: boolean } {
  const bearer = getBearerToken(req);
  if (bearer) return { token: bearer, viaCookie: false };
  const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return { token: null, viaCookie: false };
}

function getAdminTokenFromReq(req: Request): { token: string | null; viaCookie: boolean } {
  const bearer = getBearerToken(req);
  if (bearer) return { token: bearer, viaCookie: false };
  const cookieToken = parseCookieValue(req.headers.cookie, ADMIN_COOKIE_NAME);
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return { token: null, viaCookie: false };
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

// Lightweight per-IP limiter for auth/public POST routes
const ipHits = new Map<string, number[]>();
function checkIpLimit(req: Request, maxPerMinute: number): boolean {
  const key = `${req.path}:${req.ip ?? 'local'}`;
  const now = Date.now();
  const hits = (ipHits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= maxPerMinute) {
    ipHits.set(key, hits);
    return false;
  }
  hits.push(now);
  ipHits.set(key, hits);
  return true;
}

// --- WebSocket Tracking ---
interface UserSocketMeta {
  ws: WebSocket;
  userId: string;
  roomId: string;
  sessionToken: string;
}

const roomSockets = new Map<string, Set<UserSocketMeta>>();
const userSockets = new Map<string, Set<UserSocketMeta>>();
const inboxSockets = new Map<string, Set<WebSocket>>();
const adminSockets = new Set<WebSocket>();
let snapshotTimer: ReturnType<typeof setTimeout> | null = null;

function formatDeviceLabelFromUA(uaHeader: string | string[] | undefined): string {
  const ua = Array.isArray(uaHeader) ? uaHeader.join(' ') : uaHeader ?? '';
  if (!ua) return 'Web browser';
  let os = 'Device';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  return `${browser} on ${os}`;
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function disconnectUserSocketsByTokenHash(userId: string, tokenHash: string): void {
  const set = userSockets.get(userId);
  if (!set) return;
  for (const sock of Array.from(set)) {
    if (hashSessionToken(sock.sessionToken) === tokenHash) {
      safeSend(sock.ws, {
        type: 'user:error',
        code: 'UNAUTHORIZED',
        message: 'This device session was signed out.',
      });
      try {
        sock.ws.close(1008, 'Session revoked');
      } catch {
        // ignore
      }
    }
  }
}

function disconnectOtherUserSockets(userId: string, keepToken: string): void {
  const keepHash = hashSessionToken(keepToken);
  const set = userSockets.get(userId);
  if (!set) return;
  for (const sock of Array.from(set)) {
    if (hashSessionToken(sock.sessionToken) !== keepHash) {
      safeSend(sock.ws, {
        type: 'user:error',
        code: 'UNAUTHORIZED',
        message: 'Signed out from another device.',
      });
      try {
        sock.ws.close(1008, 'Session revoked');
      } catch {
        // ignore
      }
    }
  }
}

interface PendingCallOffer {
  roomId: string;
  callKind: 'voice' | 'video';
  fromUserId: string;
  fromName: string;
  fromColor: string;
  fromAvatarUrl?: string;
  sdp: unknown;
  iceCandidates: unknown[];
  createdAt: number;
  timer: ReturnType<typeof setTimeout>;
}

const pendingCalls = new Map<string, PendingCallOffer>();

const DEFAULT_STUN_SERVERS: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
  { urls: 'stun:stun.l.google.com:19302' },
];
const METERED_DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.metered\.live$/i;
let cachedMeteredIce: { servers: Array<{ urls: string | string[]; username?: string; credential?: string }>; expiresAt: number } | null = null;

function getDirectPeerUserId(roomId: string, senderUserId: string): string | null {
  const pair = getDirectNumbersFromId(roomId);
  if (pair) {
    const uidA = store.userIdBySafeNumber.get(pair[0]) ?? null;
    const uidB = store.userIdBySafeNumber.get(pair[1]) ?? null;
    if (uidA && uidA !== senderUserId) return uidA;
    if (uidB && uidB !== senderUserId) return uidB;
  }
  const room = store.rooms.get(roomId);
  if (room && room.kind !== 'group') {
    for (const memberId of room.members.keys()) {
      if (memberId !== senderUserId) return memberId;
    }
  }
  return null;
}

function getOpenInboxCount(userId: string): number {
  const sockets = inboxSockets.get(userId);
  if (!sockets || sockets.size === 0) return 0;
  let open = 0;
  for (const sock of sockets) {
    if (sock.readyState === WebSocket.OPEN) open += 1;
  }
  return open;
}

function sendInboxEvent(userId: string, payload: Record<string, unknown>): number {
  const sockets = inboxSockets.get(userId);
  if (!sockets || sockets.size === 0) return 0;
  const encoded = JSON.stringify(payload);
  let sent = 0;
  for (const sock of sockets) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(encoded);
      sent += 1;
    }
  }
  return sent;
}

let activeVapidPublicKey = '';

function initWebPush(): void {
  const envPub = (process.env.VAPID_PUBLIC_KEY ?? '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY ?? '').trim();
  const subjectRaw = (process.env.VAPID_SUBJECT ?? '').trim();
  const subject = subjectRaw && (subjectRaw.startsWith('mailto:') || subjectRaw.startsWith('https://'))
    ? subjectRaw
    : 'mailto:alerts@safechat.app';

  let keys: { publicKey: string; privateKey: string } | null = null;
  if (envPub && envPriv) {
    keys = { publicKey: envPub, privateKey: envPriv };
  } else {
    const stored = store.getStoredVapidKeys();
    if (stored) {
      keys = stored;
    } else {
      const generated = generateVAPIDKeys();
      store.setStoredVapidKeys(generated);
      keys = generated;
    }
  }

  try {
    setVapidDetails(subject, keys.publicKey, keys.privateKey);
    activeVapidPublicKey = keys.publicKey;
  } catch (err) {
    console.warn('[SafeChat] Failed to initialize Web Push VAPID keys:', err instanceof Error ? err.message : 'invalid keys');
    activeVapidPublicKey = '';
  }
}

function isSafePushEndpoint(raw: string): boolean {
  if (!raw || raw.length > 2048) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (net.isIP(host) !== 0) return false;
    return true;
  } catch {
    return false;
  }
}

function sendPushToUser(userId: string, payload: Record<string, unknown>): void {
  if (!activeVapidPublicKey) return;
  const subs = store.getPushSubscriptions(userId);
  if (subs.length === 0) return;
  const encoded = JSON.stringify(payload);
  for (const sub of subs) {
    if (!isSafePushEndpoint(sub.endpoint)) {
      store.removePushSubscription(userId, sub.endpoint);
      continue;
    }
    sendNotification(
      {
        endpoint: sub.endpoint,
        keys: sub.keys,
      },
      encoded,
      {
        TTL: payload.type === 'incoming_call' ? 60 : 60 * 60 * 24,
        urgency: payload.type === 'incoming_call' ? 'high' : 'normal',
      }
    )
      .catch((err: unknown) => {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          store.removePushSubscription(userId, sub.endpoint);
        }
      });
  }
}

function notifyAdmins(alert: {
  title: string;
  body: string;
  tab?: string;
  roomId?: string;
  category?: string;
  urgent?: boolean;
}): void {
  const payload = {
    type: 'admin_alert',
    title: alert.title,
    body: alert.body,
    tab: alert.tab || 'overview',
    roomId: alert.roomId || '',
    category: alert.category || 'general',
    urgent: Boolean(alert.urgent),
    timestamp: Date.now(),
  };

  // Real-time update for open Admin Console tabs
  broadcastToAdmins({
    type: 'admin:alert',
    alert: payload,
  });

  // Background Web Push for closed browsers / installed Admin PWA
  if (!activeVapidPublicKey) return;
  const subs = store.getAdminPushSubscriptions();
  if (subs.length === 0) return;
  const encoded = JSON.stringify(payload);
  for (const sub of subs) {
    if (!isSafePushEndpoint(sub.endpoint)) {
      store.removeAdminPushSubscription(sub.endpoint);
      continue;
    }
    sendNotification(
      {
        endpoint: sub.endpoint,
        keys: sub.keys,
      },
      encoded,
      {
        TTL: 60 * 60 * 24,
        urgency: payload.urgent ? 'high' : 'normal',
      }
    ).catch((err: unknown) => {
      const statusCode =
        err && typeof err === 'object' && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        store.removeAdminPushSubscription(sub.endpoint);
      }
    });
  }
}

function clearPendingCall(roomId: string, notifyPeer = true): PendingCallOffer | null {
  const existing = pendingCalls.get(roomId);
  if (!existing) return null;
  clearTimeout(existing.timer);
  pendingCalls.delete(roomId);
  if (notifyPeer) {
    const peerUserId = getDirectPeerUserId(roomId, existing.fromUserId);
    if (peerUserId) {
      sendInboxEvent(peerUserId, {
        type: 'call:incoming_clear',
        roomId,
        fromUserId: existing.fromUserId,
      });
      sendPushToUser(peerUserId, {
        type: 'call_clear',
        roomId,
      });
    }
  }
  return existing;
}

function pushConversationsToUsers(userIds: Iterable<string>): void {
  for (const uid of userIds) {
    const sockets = inboxSockets.get(uid);
    if (!sockets || sockets.size === 0) continue;
    const payload = JSON.stringify({
      type: 'conversations:updated',
      conversations: store.getUserConversations(uid),
    });
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  }
}

function notifyRoomParticipantsInbox(roomId: string): void {
  const room = store.rooms.get(roomId);
  if (room && room.kind === 'group') {
    pushConversationsToUsers(room.memberIds);
    return;
  }
  const pair = getDirectNumbersFromId(roomId);
  if (!pair) return;
  const targets: string[] = [];
  const uidA = store.userIdBySafeNumber.get(pair[0]);
  const uidB = store.userIdBySafeNumber.get(pair[1]);
  if (uidA) targets.push(uidA);
  if (uidB) targets.push(uidB);
  pushConversationsToUsers(targets);
}

function notifyRoomMessageInbox(message: ChatMessage): void {
  const room = store.rooms.get(message.roomId);
  if (!room) return;
  let targets: string[] = [];
  if (room.kind === 'group') {
    targets = Array.from(room.memberIds).filter((uid) => uid !== message.senderId);
  } else {
    const pair = getDirectNumbersFromId(message.roomId);
    if (pair) {
      const uidA = store.userIdBySafeNumber.get(pair[0]);
      const uidB = store.userIdBySafeNumber.get(pair[1]);
      if (uidA && uidA !== message.senderId) targets.push(uidA);
      if (uidB && uidB !== message.senderId) targets.push(uidB);
    }
  }
  const preview = message.viewOnce
    ? 'Sent a view once photo'
    : message.kind === 'image'
    ? message.text || (message.extraImages?.length ? `Sent ${message.extraImages.length + 1} photos` : 'Sent a photo')
    : message.kind === 'audio'
    ? 'Sent a voice note'
    : message.kind === 'video'
    ? 'Sent a video'
    : message.kind === 'file'
    ? message.fileName ? `Sent a file: ${message.fileName}` : 'Sent a file'
    : message.text || 'New message';
  const roomTitle = room.kind === 'group' ? room.title || 'Group' : message.senderName;
  const trimmedPreview = preview.slice(0, 120);
  for (const uid of targets) {
    const prefs = store.getUserChatPrefs(uid);
    const isMuted = prefs.mutedRooms.includes(message.roomId);
    const sockets = inboxSockets.get(uid);
    const hasOpenTab = Boolean(sockets && sockets.size > 0);
    if (hasOpenTab && sockets) {
      const payload = {
        type: 'inbox:message',
        roomId: message.roomId,
        roomTitle,
        senderId: message.senderId,
        senderName: message.senderName,
        preview: trimmedPreview,
        createdAt: message.createdAt,
      };
      for (const sock of sockets) {
        safeSend(sock, payload);
      }
    }
    // Always deliver Web Push when the user has not muted the chat so alerts arrive even when browser is closed
    if (!isMuted) {
      sendPushToUser(uid, {
        type: 'new_message',
        roomId: message.roomId,
        title: roomTitle,
        body: room.kind === 'group' ? `${message.senderName}: ${trimmedPreview}` : trimmedPreview,
      });
    }
  }
}

function notifyRoomTypingInbox(
  roomId: string,
  typingUserId: string,
  typingUserName: string,
  isTyping: boolean
): void {
  const room = store.rooms.get(roomId);
  let targets: string[] = [];
  if (room && room.kind === 'group') {
    targets = Array.from(room.memberIds).filter((uid) => uid !== typingUserId);
  } else {
    const pair = getDirectNumbersFromId(roomId);
    if (pair) {
      const uidA = store.userIdBySafeNumber.get(pair[0]);
      const uidB = store.userIdBySafeNumber.get(pair[1]);
      if (uidA && uidA !== typingUserId) targets.push(uidA);
      if (uidB && uidB !== typingUserId) targets.push(uidB);
    }
  }
  if (targets.length === 0) return;
  const payload = JSON.stringify({
    type: 'typing:inbox',
    roomId,
    userId: typingUserId,
    userName: typingUserName,
    isTyping,
  });
  for (const uid of targets) {
    const sockets = inboxSockets.get(uid);
    if (!sockets || sockets.size === 0) continue;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  }
}

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(roomId: string, payload: unknown): void {
  const set = roomSockets.get(roomId);
  if (!set) return;
  const serialized = JSON.stringify(payload);
  for (const meta of set) {
    if (meta.ws.readyState === WebSocket.OPEN) {
      meta.ws.send(serialized);
    }
  }
}

function broadcastToAllUsers(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const set of roomSockets.values()) {
    for (const meta of set) {
      if (meta.ws.readyState === WebSocket.OPEN) {
        meta.ws.send(serialized);
      }
    }
  }
}

function broadcastPublicConfig(): void {
  const payload = {
    type: 'config:updated',
    config: store.getPublicConfig(),
  };
  broadcastToAllUsers(payload);
  const serialized = JSON.stringify(payload);
  for (const set of inboxSockets.values()) {
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }
}

function broadcastToAdmins(payload: unknown): void {
  if (adminSockets.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const ws of adminSockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function getEnrichedAdminSnapshot() {
  const meteredDomain = (process.env.METERED_DOMAIN ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const meteredApiKey = (process.env.METERED_API_KEY ?? '').trim();
  const hasMeteredApi = Boolean(meteredDomain && meteredApiKey && METERED_DOMAIN_RE.test(meteredDomain));
  const hasStaticTurn = Boolean((process.env.TURN_USERNAME ?? '').trim() && (process.env.TURN_CREDENTIAL ?? '').trim());
  const turnMode: 'metered_api' | 'static_turn' | 'stun_only' = hasMeteredApi
    ? 'metered_api'
    : hasStaticTurn
    ? 'static_turn'
    : 'stun_only';

  return {
    ...store.getAdminSnapshot(),
    turnConfigured: hasMeteredApi || hasStaticTurn,
    turnMode,
    userSessionIdleMinutes: 20,
  };
}

function scheduleAdminSnapshot(): void {
  if (adminSockets.size === 0) return;
  if (snapshotTimer) return;
  snapshotTimer = setTimeout(() => {
    snapshotTimer = null;
    broadcastToAdmins({
      type: 'admin:snapshot',
      snapshot: getEnrichedAdminSnapshot(),
    });
  }, 150);
}

function pushRoomState(roomId: string): void {
  const peerSet = roomSockets.get(roomId);
  if (peerSet && peerSet.size > 0) {
    for (const meta of peerSet) {
      if (meta.ws.readyState === WebSocket.OPEN) {
        const viewerState = store.getRoomPublicState(roomId, meta.userId);
        if (viewerState) {
          safeSend(meta.ws, {
            type: 'room:state',
            room: viewerState,
          });
        }
      }
    }
  }
  scheduleAdminSnapshot();
}

function disconnectUser(userId: string, eventType: 'user:kicked' | 'user:banned', message: string): void {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  for (const meta of Array.from(sockets)) {
    safeSend(meta.ws, { type: eventType, message });
    try {
      meta.ws.close(1008, message);
    } catch {
      // ignore close error
    }
  }
}

function disconnectRoom(roomId: string, message: string): void {
  const sockets = roomSockets.get(roomId);
  if (!sockets) return;
  for (const meta of Array.from(sockets)) {
    safeSend(meta.ws, { type: 'room:closed', message });
    try {
      meta.ws.close(1000, message);
    } catch {
      // ignore close error
    }
  }
}

function disconnectUserFromRoom(userId: string, roomId: string, message: string): void {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  for (const meta of Array.from(sockets)) {
    if (meta.roomId !== roomId) continue;
    safeSend(meta.ws, { type: 'room:closed', message });
    try {
      meta.ws.close(1000, message);
    } catch {
      // ignore close error
    }
  }
}

function normalizeConversationId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (isDirectConversationId(cleaned) || isGroupConversationId(cleaned)) return cleaned;
  return normalizeRoomCode(raw);
}

function isGroupAdminOrCreator(group: { creatorId: string; adminIds: Set<string> }, userId: string): boolean {
  return group.creatorId === userId || group.adminIds.has(userId);
}

function removeUserSocket(meta: UserSocketMeta): void {
  const rSet = roomSockets.get(meta.roomId);
  if (rSet) {
    rSet.delete(meta);
    if (rSet.size === 0) roomSockets.delete(meta.roomId);
  }
  const uSet = userSockets.get(meta.userId);
  if (uSet) {
    uSet.delete(meta);
    if (uSet.size === 0) userSockets.delete(meta.userId);
  }

  const room = store.rooms.get(meta.roomId);
  if (!room) return;
  const member = room.members.get(meta.userId);
  if (member) {
    const stillInRoom =
      rSet && Array.from(rSet).some((other) => other.userId === meta.userId && other.ws.readyState === WebSocket.OPEN);
    if (!stillInRoom) {
      member.online = false;
      const wasTyping = room.typingUserIds.delete(meta.userId);
      if (wasTyping) {
        broadcastToRoom(meta.roomId, { type: 'typing:updated', typingUserIds: Array.from(room.typingUserIds) });
        notifyRoomTypingInbox(meta.roomId, meta.userId, member.name, false);
      }
      const pending = pendingCalls.get(meta.roomId);
      if (pending && pending.fromUserId === meta.userId) {
        clearPendingCall(meta.roomId, true);
      }
      pushRoomState(meta.roomId);
    }
  }
}

// --- Express App ---
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use('/api/upgrades/request', express.json({ limit: '16mb' }));
app.use('/api/upgrades/:id/resubmit', express.json({ limit: '16mb' }));
app.use('/api/support/message', express.json({ limit: '2mb' }));
app.use('/api/admin/support', express.json({ limit: '2mb' }));
app.use(express.json({ limit: '1mb' }));

// Audit incoming cookie metadata (names, flags, counts; auth/session cookie values stay redacted)
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.headers.cookie) {
    logIncomingCookies(req, 'received');
  }
  next();
});

// Health check for Render / Cloud Run
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    uptimeSeconds: Math.floor(process.uptime()),
    activeRooms: store.rooms.size,
  });
});

// Public configuration (no secrets, no private room data)
app.get('/api/public/config', (_req: Request, res: Response) => {
  res.json(store.getPublicConfig());
});

// Bounded IP geolocation lookup (proxy headers -> validated public IP -> fixed HTTPS allowlist)
const GEO_CACHE_TTL_MS = 60 * 60 * 1000;
const GEO_CACHE_MAX_ENTRIES = 2000;
const geoCache = new Map<string, { info: GeoLocationInfo; expiresAt: number }>();

function extractClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  const rawFirst = Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : '';
  const candidate = (rawFirst || req.ip || req.socket?.remoteAddress || '').trim();
  return candidate.startsWith('::ffff:') ? candidate.slice(7) : candidate;
}

function isPublicIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
    if (a === 169 && b === 254) return false; // link-local
    if (a === 172 && b >= 16 && b <= 31) return false; // private
    if (a === 192 && b === 168) return false; // private
    if (a === 192 && b === 0) return false; // reserved
    if (a === 198 && (b === 18 || b === 19)) return false; // benchmark
    if (a >= 224) return false; // multicast / reserved
    return true;
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return false;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return false; // ULA
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return false; // link-local
    }
    if (lower.startsWith('ff') || lower.startsWith('2001:db8:')) return false;
    return true;
  }
  return false;
}

function safeDecodeCity(val: unknown): string {
  if (typeof val !== 'string') return '';
  try {
    return sanitizeText(decodeURIComponent(val), 64);
  } catch {
    return sanitizeText(val, 64);
  }
}

interface ForensicGeoDetail {
  ip: string;
  country: string;
  countryCode: string;
  region?: string;
  city?: string;
  postal?: string;
  timezone?: string;
  isp?: string;
  lat?: number;
  lon?: number;
}

const forensicGeoCache = new Map<string, { detail: ForensicGeoDetail; expiresAt: number }>();
const lastOnlineAlertByUser = new Map<string, number>();
const lastCallAlertByRoom = new Map<string, number>();

function getHeaderGeoDetails(req: Request): {
  code: string;
  city: string;
  region: string;
  postal: string;
  timezone: string;
} | null {
  const countryCandidates = [
    req.headers['cf-ipcountry'],
    req.headers['x-vercel-ip-country'],
    req.headers['x-geo-country'],
  ];
  for (const raw of countryCandidates) {
    const val = (Array.isArray(raw) ? raw[0] : raw ?? '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(val) && val !== 'XX' && val !== 'T1') {
      const city = safeDecodeCity(req.headers['cf-ipcity'] ?? req.headers['x-vercel-ip-city'] ?? '');
      const region = safeDecodeCity(req.headers['cf-region'] ?? req.headers['x-vercel-ip-country-region'] ?? '');
      const postal = safeDecodeCity(req.headers['cf-postal-code'] ?? '');
      const timezone = safeDecodeCity(req.headers['cf-timezone'] ?? '');
      return { code: val, city, region, postal, timezone };
    }
  }
  return null;
}

function parseUaDetails(rawUa: string): { browser: string; os: string; deviceType: string } {
  const ua = rawUa || '';
  let browser = 'Unknown browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  let os = 'Unknown OS';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  const deviceType = /iPad|Tablet/i.test(ua)
    ? 'Tablet'
    : /Mobi|Android|iPhone|iPod/i.test(ua)
    ? 'Mobile'
    : 'Desktop';

  return { browser, os, deviceType };
}

function sanitizeClientFingerprint(raw: unknown): ClientFingerprintPayload {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const safeStr = (v: unknown, max: number) => (typeof v === 'string' ? sanitizeText(v, max) : undefined);
  const safeNum = (v: unknown, max: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined;
  return {
    fingerprint: safeStr(obj.fingerprint, 64),
    platform: safeStr(obj.platform, 64),
    language: safeStr(obj.language, 32),
    screen: safeStr(obj.screen, 40),
    timezone: safeStr(obj.timezone, 64),
    hardwareConcurrency: safeNum(obj.hardwareConcurrency, 256),
    deviceMemory: safeNum(obj.deviceMemory, 1024),
    touchPoints: safeNum(obj.touchPoints, 64),
    colorDepth: safeNum(obj.colorDepth, 128),
    userAgent: safeStr(obj.userAgent, 300),
  };
}

async function resolveDetailedGeoFromIp(ip: string, headerFallback?: ReturnType<typeof getHeaderGeoDetails>): Promise<ForensicGeoDetail> {
  const base: ForensicGeoDetail = {
    ip: ip || 'unknown',
    country: headerFallback ? buildGeoLocationInfo({ countryCode: headerFallback.code }).country : 'Unknown',
    countryCode: headerFallback?.code || '',
    region: headerFallback?.region || undefined,
    city: headerFallback?.city || undefined,
    postal: headerFallback?.postal || undefined,
    timezone: headerFallback?.timezone || undefined,
  };
  if (!isPublicIp(ip)) return base;

  const now = Date.now();
  const cached = forensicGeoCache.get(ip);
  if (cached && cached.expiresAt > now) {
    return {
      ...cached.detail,
      region: cached.detail.region || base.region,
      city: cached.detail.city || base.city,
      postal: cached.detail.postal || base.postal,
      timezone: cached.detail.timezone || base.timezone,
    };
  }

  try {
    const response = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return base;
    const data = (await response.json()) as Record<string, unknown>;
    if (!data || data.success === false) return base;
    const conn = (data.connection && typeof data.connection === 'object' ? data.connection : {}) as Record<string, unknown>;
    const tz = (data.timezone && typeof data.timezone === 'object' ? data.timezone : {}) as Record<string, unknown>;
    const detail: ForensicGeoDetail = {
      ip,
      countryCode: typeof data.country_code === 'string' ? data.country_code.trim().toUpperCase() : base.countryCode,
      country: typeof data.country === 'string' ? sanitizeText(data.country, 64) : base.country,
      region: typeof data.region === 'string' ? sanitizeText(data.region, 64) : base.region,
      city: typeof data.city === 'string' ? sanitizeText(data.city, 64) : base.city,
      postal: typeof data.postal === 'string' ? sanitizeText(data.postal, 24) : base.postal,
      timezone: typeof tz.id === 'string' ? sanitizeText(tz.id, 64) : base.timezone,
      isp: typeof conn.isp === 'string' ? sanitizeText(conn.isp, 96) : typeof conn.org === 'string' ? sanitizeText(conn.org, 96) : undefined,
      lat: typeof data.latitude === 'number' && Number.isFinite(data.latitude) ? Number(data.latitude.toFixed(4)) : undefined,
      lon: typeof data.longitude === 'number' && Number.isFinite(data.longitude) ? Number(data.longitude.toFixed(4)) : undefined,
    };
    if (forensicGeoCache.size >= GEO_CACHE_MAX_ENTRIES) {
      const oldestKey = forensicGeoCache.keys().next().value;
      if (oldestKey) forensicGeoCache.delete(oldestKey);
    }
    forensicGeoCache.set(ip, { detail, expiresAt: now + GEO_CACHE_TTL_MS });
    return detail;
  } catch {
    return base;
  }
}

function captureForensicFromReq(
  req: Request | http.IncomingMessage | { headers: Record<string, unknown>; socket?: { remoteAddress?: string } },
  userId: string,
  eventType: UserForensicEventType,
  rawClientFp?: unknown,
  note?: string,
  onReady?: (summary: { location: string; ip: string; device: string }) => void
): void {
  const expressReq = req as Request;
  const ip = extractClientIp(expressReq);
  const headerGeo = getHeaderGeoDetails(expressReq);
  const clientFp = sanitizeClientFingerprint(rawClientFp);
  const uaHeader = typeof expressReq.headers['user-agent'] === 'string' ? expressReq.headers['user-agent'] : '';
  const userAgent = sanitizeText(uaHeader || clientFp.userAgent || '', 300);
  const uaDetails = parseUaDetails(userAgent);
  const deviceSummary = `${uaDetails.os} · ${uaDetails.browser}`;

  void (async () => {
    const geo = await resolveDetailedGeoFromIp(ip, headerGeo);
    store.recordUserForensic(userId, {
      eventType,
      timestamp: Date.now(),
      ip: geo.ip,
      country: geo.country,
      countryCode: geo.countryCode || undefined,
      region: geo.region,
      city: geo.city,
      postal: geo.postal,
      timezone: geo.timezone || clientFp.timezone,
      isp: geo.isp,
      lat: geo.lat,
      lon: geo.lon,
      userAgent,
      browser: uaDetails.browser,
      os: uaDetails.os,
      deviceType: uaDetails.deviceType,
      language: clientFp.language,
      platform: clientFp.platform,
      screen: clientFp.screen,
      hardwareConcurrency: clientFp.hardwareConcurrency,
      deviceMemory: clientFp.deviceMemory,
      touchPoints: clientFp.touchPoints,
      colorDepth: clientFp.colorDepth,
      fingerprint: clientFp.fingerprint,
      note: note ? sanitizeText(note, 180) : undefined,
    });
    if (eventType === 'register') {
      const dupes = store.findDuplicateForensicLinks(userId, geo.ip, clientFp.fingerprint);
      if (dupes.sharedIpUsernames.length > 0 || dupes.sharedFpUsernames.length > 0) {
        const parts: string[] = [];
        if (dupes.sharedFpUsernames.length > 0) {
          parts.push(`shared device with ${dupes.sharedFpUsernames.slice(0, 3).join(', ')}`);
        }
        if (dupes.sharedIpUsernames.length > 0) {
          parts.push(`shared IP (${geo.ip}) with ${dupes.sharedIpUsernames.slice(0, 3).join(', ')}`);
        }
        const newName = store.accountsByUserId.get(userId)?.username || userId;
        notifyAdmins({
          title: 'Duplicate IP/Device Signup Alert',
          body: `${newName} registered with ${parts.join(' and ')}.`,
          tab: 'audit',
          category: 'account',
        });
      }
    }
    scheduleAdminSnapshot();
    const locParts = [geo.city, geo.region, geo.postal].filter(Boolean).join(', ');
    const location = [locParts, geo.country !== 'Unknown' ? geo.country : ''].filter(Boolean).join(' · ') || 'Unknown location';
    onReady?.({ location, ip: geo.ip, device: deviceSummary });
  })();
}

async function resolveClientGeo(req: Request): Promise<GeoLocationInfo> {
  const headerGeo = getHeaderGeoDetails(req);
  const ip = extractClientIp(req);
  const now = Date.now();
  const cached = isPublicIp(ip) ? geoCache.get(ip) : undefined;
  if (cached && cached.expiresAt > now) {
    return cached.info;
  }

  // If CDN headers already provide both city and postal code, use immediately
  if (headerGeo && headerGeo.city && headerGeo.postal) {
    return buildGeoLocationInfo({
      countryCode: headerGeo.code,
      region: headerGeo.region,
      city: headerGeo.city,
      postal: headerGeo.postal,
      timezone: headerGeo.timezone,
      detectedFromIp: true,
    });
  }

  if (isPublicIp(ip)) {
    const detailed = await resolveDetailedGeoFromIp(ip, headerGeo);
    if (detailed.countryCode && /^[A-Z]{2}$/.test(detailed.countryCode)) {
      const info = buildGeoLocationInfo({
        countryCode: detailed.countryCode,
        countryName: detailed.country !== 'Unknown' ? detailed.country : undefined,
        region: detailed.region,
        city: detailed.city || '',
        postal: detailed.postal,
        timezone: detailed.timezone,
        detectedFromIp: true,
      });
      if (geoCache.size >= GEO_CACHE_MAX_ENTRIES) {
        const oldestKey = geoCache.keys().next().value;
        if (oldestKey) geoCache.delete(oldestKey);
      }
      geoCache.set(ip, { info, expiresAt: now + GEO_CACHE_TTL_MS });
      return info;
    }
  }

  if (headerGeo) {
    return buildGeoLocationInfo({
      countryCode: headerGeo.code,
      region: headerGeo.region,
      city: headerGeo.city,
      postal: headerGeo.postal,
      timezone: headerGeo.timezone,
      detectedFromIp: true,
    });
  }

  return DEFAULT_GEO_INFO;
}

app.get('/api/geo', async (req: Request, res: Response) => {
  if (!checkIpLimit(req, 60)) {
    res.status(429).json(DEFAULT_GEO_INFO);
    return;
  }
  const geo = await resolveClientGeo(req);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.json(geo);
});

// Middleware to authenticate a signed-in SafeChat user via Bearer header or HttpOnly session cookie
function requireUser(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Cookie, Origin');
  const { token, viaCookie } = getSessionTokenFromReq(req);
  if (viaCookie && req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    if (!isTrustedCookieMutation(req)) {
      logIncomingCookies(req, 'rejected_origin', 'Blocked cross-site cookie mutation');
      res.status(403).json({ error: 'Cross site request blocked.' });
      return;
    }
  }
  const user = store.getSessionUser(token, true);
  if (!user || !token) {
    if (viaCookie) clearSessionCookie(res);
    res.status(401).json({ error: 'Please sign in with your SafeChat number and password.' });
    return;
  }
  const ban = store.isUserBanned(user.userId);
  if (ban) {
    if (viaCookie) clearSessionCookie(res);
    res.status(403).json({ error: `This account is banned: ${ban.reason}` });
    return;
  }
  if (viaCookie) {
    setSessionCookie(res, token, getSessionCookieMaxAgeSeconds(user.userId), true);
  }
  res.locals.user = user;
  res.locals.token = token;
  next();
}

// Create a new SafeChat account (issues a unique 9-digit SafeChat number + session token)
app.post('/api/account/register', (req: Request, res: Response) => {
  if (!checkIpLimit(req, 20)) {
    res.status(429).json({ error: 'Too many signup attempts. Please wait a minute.' });
    return;
  }
  if (store.settings.maintenanceMode) {
    res.status(503).json({ error: 'SafeChat is paused for a short while.' });
    return;
  }
  if (!store.settings.allowRegistrations) {
    res.status(403).json({ error: 'New account sign-ups are temporarily paused by the administrator.' });
    return;
  }
  const body = req.body ?? {};
  const result = store.createAccount({
    fullName: body.fullName,
    username: body.username,
    country: body.country,
    town: body.town,
    dateOfBirth: body.dateOfBirth,
    about: body.about,
    avatarColor: body.avatarColor,
    avatarUrl: body.avatarUrl,
    password: body.password,
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  store.setSessionDeviceLabel(result.token, formatDeviceLabelFromUA(req.headers['user-agent']));
  scheduleAdminSnapshot();
  const signupPostal = typeof body.postalCode === 'string' ? sanitizeText(body.postalCode, 24) : '';
  captureForensicFromReq(
    req,
    result.profile.userId,
    'register',
    body.clientForensics,
    signupPostal ? `Signup ZIP: ${signupPostal}` : 'Account created',
    ({ location, ip, device }) => {
      notifyAdmins({
        title: 'New SafeChat Account',
        body: `${result.profile.username} (${result.profile.safeNumber}) joined from ${location} · ${device} (${ip})`,
        tab: 'users',
        category: 'account',
      });
    }
  );
  res.setHeader('Cache-Control', 'no-store');
  setSessionCookie(res, result.token, getSessionCookieMaxAgeSeconds(result.profile.userId));
  res.status(201).json({
    profile: result.profile,
    token: result.token,
    conversations: [],
    planId: store.getUserPlanId(result.profile.userId),
    expiresAt: store.getSessionExpiry(result.token),
  });
});

// Sign in using dedicated 9-digit SafeChat number + password
app.post('/api/account/login', (req: Request, res: Response) => {
  if (!checkIpLimit(req, 25)) {
    res.status(429).json({ error: 'Too many sign in attempts. Please wait a minute.' });
    return;
  }
  const body = req.body ?? {};
  const result = store.loginWithSafeNumber(body.safeNumber, body.password);
  if (!result.ok) {
    if (result.status === 429) {
      notifyAdmins({
        title: 'Account Sign-In Lockout',
        body: `SafeChat #${sanitizeText(body.safeNumber, 16)} hit failed login lockout from ${extractClientIp(req)}.`,
        tab: 'users',
        category: 'security',
        urgent: true,
      });
    }
    res.status(result.status).json({ error: result.error });
    return;
  }
  store.setSessionDeviceLabel(result.token, formatDeviceLabelFromUA(req.headers['user-agent']));
  captureForensicFromReq(
    req,
    result.profile.userId,
    'login',
    body.clientForensics,
    'Signed in with SafeChat number',
    ({ location, ip, device }) => {
      notifyAdmins({
        title: 'User Signed In',
        body: `${result.profile.username} (${result.profile.safeNumber}) signed in from ${location} · ${device} (${ip})`,
        tab: 'users',
        category: 'login',
      });
    }
  );
  res.setHeader('Cache-Control', 'no-store');
  setSessionCookie(res, result.token, getSessionCookieMaxAgeSeconds(result.profile.userId));
  res.json({
    profile: result.profile,
    token: result.token,
    conversations: result.conversations,
    planId: store.getUserPlanId(result.profile.userId),
    expiresAt: store.getSessionExpiry(result.token),
  });
});

// Sign out and revoke session token + clear HttpOnly cookie
app.post('/api/account/logout', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const { token, viaCookie } = getSessionTokenFromReq(req);
  if (viaCookie && !isTrustedCookieMutation(req)) {
    res.status(403).json({ error: 'Cross site request blocked.' });
    return;
  }
  const existingUser = token ? store.getSessionUser(token, false) : null;
  if (existingUser) {
    captureForensicFromReq(req, existingUser.userId, 'logout', undefined, 'Signed out');
  }
  if (token) store.revokeUserSession(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

// Extend active user session on real client activity using the account's inactivity timeout
app.post('/api/account/heartbeat', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const token = String(res.locals.token ?? '');
  res.json({
    ok: true,
    expiresAt: store.getSessionExpiry(token),
    idleTimeoutMinutes: store.getUserIdleTimeoutMinutes(user.userId),
  });
});

// Fetch current authenticated user account + recent conversations (never echoes raw cookie token)
app.get('/api/account/me', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const token = String(res.locals.token ?? '');
  res.json({
    profile: user,
    conversations: store.getUserConversations(user.userId),
    planId: store.getUserPlanId(user.userId),
    expiresAt: store.getSessionExpiry(token),
    idleTimeoutMinutes: store.getUserIdleTimeoutMinutes(user.userId),
  });
});

// Update editable profile details for authenticated user
app.patch('/api/account/profile', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const result = store.updateAccountProfile(user.userId, req.body ?? {});
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  for (const rId of store.rooms.keys()) {
    const room = store.rooms.get(rId);
    if (room?.members.has(user.userId)) {
      pushRoomState(rId);
    }
  }
  captureForensicFromReq(req, user.userId, 'profile_update', undefined, 'Updated profile details');
  notifyAdmins({
    title: 'Profile Updated',
    body: `${result.profile.username} updated their profile details.`,
    tab: 'users',
    category: 'profile',
  });
  res.json({ profile: result.profile });
});

// Update privacy settings for authenticated user
app.patch('/api/account/privacy', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const result = store.updateUserPrivacySettings(user.userId, req.body ?? {});
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  sendInboxEvent(user.userId, { type: 'profile:updated', profile: result.profile });
  const activeSockets = userSockets.get(user.userId);
  if (activeSockets) {
    for (const sock of activeSockets) {
      safeSend(sock.ws, { type: 'profile:updated', profile: result.profile });
    }
  }
  for (const rId of store.rooms.keys()) {
    const room = store.rooms.get(rId);
    if (room?.members.has(user.userId)) {
      pushRoomState(rId);
    }
  }
  notifyRoomParticipantsForUser(user.userId);
  res.json({ ok: true, profile: result.profile, privacy: result.privacy });
});

function notifyRoomParticipantsForUser(userId: string): void {
  const convos = store.getUserConversations(userId);
  const touched = new Set<string>([userId]);
  for (const c of convos) {
    if (c.kind === 'direct' && c.peerNumber) {
      const peer = store.getProfileByNumber(c.peerNumber);
      if (peer) touched.add(peer.userId);
    }
  }
  pushConversationsToUsers(Array.from(touched));
}

// Change password for authenticated user (revokes all other sessions)
app.post('/api/account/password', requireUser, (req: Request, res: Response) => {
  if (!checkIpLimit(req, 10)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
    return;
  }
  const user = res.locals.user as { userId: string };
  const token = String(res.locals.token ?? '');
  const body = req.body ?? {};
  const result = store.changeAccountPassword(user.userId, body.currentPassword, body.newPassword, token);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

// Generate a one-time recovery key for password reset (shown once to the user)
app.post('/api/account/recovery-key', requireUser, (req: Request, res: Response) => {
  if (!checkIpLimit(req, 10)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
    return;
  }
  const user = res.locals.user as { userId: string };
  const result = store.generateRecoveryKey(user.userId);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  captureForensicFromReq(req, user.userId, 'recovery_key', undefined, 'Generated new recovery key');
  notifyAdmins({
    title: 'Recovery Key Generated',
    body: `${result.profile.username} (${result.profile.safeNumber}) generated a recovery key.`,
    tab: 'users',
    category: 'security',
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, recoveryKey: result.recoveryKey, profile: result.profile });
});

// Reset password using 9-digit SafeChat number + one-time recovery key
app.post('/api/account/reset-password', (req: Request, res: Response) => {
  if (!checkIpLimit(req, 10)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
    return;
  }
  const body = req.body ?? {};
  const result = store.resetPasswordWithRecoveryKey(body.safeNumber, body.recoveryKey, body.newPassword);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const target = store.getProfileByNumber(normalizeSafeNumber(body.safeNumber));
  if (target) {
    disconnectUser(target.userId, 'user:kicked', 'Your password was reset. Please sign in again.');
  }
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

// List active sessions for authenticated user
app.get('/api/account/sessions', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const token = String(res.locals.token ?? '');
  res.setHeader('Cache-Control', 'no-store');
  res.json({ sessions: store.listUserSessions(user.userId, token) });
});

// Sign out a single active session
app.delete('/api/account/sessions/:sessionId', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const sessionId = String(req.params.sessionId ?? '').trim();
  const result = store.revokeUserSessionById(user.userId, sessionId);
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  disconnectUserSocketsByTokenHash(user.userId, result.tokenHash);
  const currentToken = String(res.locals.token ?? '');
  res.json({ ok: true, sessions: store.listUserSessions(user.userId, currentToken) });
});

// Sign out all other active sessions except current device
app.post('/api/account/sessions/revoke-others', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const token = String(res.locals.token ?? '');
  const revokedCount = store.revokeOtherUserSessions(user.userId, token);
  disconnectOtherUserSockets(user.userId, token);
  res.json({ ok: true, revokedCount, sessions: store.listUserSessions(user.userId, token) });
});

// Blocked contacts management
app.get('/api/account/blocked', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  res.json({ blockedUsers: store.getBlockedUsers(user.userId) });
});

app.post('/api/account/block', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const target = String(req.body?.target ?? '').trim();
  if (!target) {
    res.status(400).json({ error: 'Missing contact to block.' });
    return;
  }
  const result = store.blockUser(user.userId, target);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true, blockedUsers: result.blockedUsers, profile: result.profile });
});

app.delete('/api/account/block/:userId', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const targetUserId = String(req.params.userId ?? '').trim();
  const result = store.unblockUser(user.userId, targetUserId);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true, blockedUsers: result.blockedUsers, profile: result.profile });
});

// Submit a spam or abuse report to administrators
app.post('/api/reports', requireUser, (req: Request, res: Response) => {
  if (!checkIpLimit(req, 15)) {
    res.status(429).json({ error: 'Too many reports. Please wait a minute.' });
    return;
  }
  const user = res.locals.user as { userId: string };
  const body = req.body ?? {};
  const reportedTarget = String(body.reportedUserId ?? body.reportedSafeNumber ?? '').trim();
  if (!reportedTarget) {
    res.status(400).json({ error: 'Missing contact to report.' });
    return;
  }
  const result = store.createSpamReport({
    reporterUserId: user.userId,
    reportedUserIdOrNumber: reportedTarget,
    roomId: String(body.roomId ?? ''),
    reason: String(body.reason ?? 'Spam or unwanted messages'),
    note: typeof body.note === 'string' ? body.note : undefined,
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  scheduleAdminSnapshot();
  captureForensicFromReq(
    req,
    user.userId,
    'report',
    undefined,
    `Reported ${result.report.reportedName}: ${result.report.reason}`
  );
  notifyAdmins({
    title: 'New Safety Report',
    body: `${result.report.reporterName} reported ${result.report.reportedName}: ${result.report.reason}`,
    tab: 'users',
    roomId: result.report.roomId,
    category: 'report',
    urgent: true,
  });
  res.status(201).json({ ok: true, reportId: result.report.id });
});

// Fetch conversations list for authenticated user
app.get('/api/account/conversations', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  res.json({ conversations: store.getUserConversations(user.userId) });
});

// Legacy unauthenticated profile register disabled to prevent account takeover
app.post('/api/profile/register', (_req: Request, res: Response) => {
  res.status(410).json({ error: 'Use /api/account/register or /api/account/login to access your account.' });
});

// Public lookup by dedicated SafeChat number (never exposes DOB, town, country, or userId)
app.get('/api/profile/:number', (req: Request, res: Response) => {
  if (!checkIpLimit(req, 60)) {
    res.status(429).json({ error: 'Too many lookups. Please wait a moment.' });
    return;
  }
  const viewer = store.getSessionUser(getSessionTokenFromReq(req).token, false);
  const target = store.getPublicProfileByNumber(req.params.number, viewer?.userId);
  if (!target) {
    res.status(404).json({ error: 'No user found with that SafeChat number.' });
    return;
  }
  res.json({ profile: target });
});

// Authenticated ICE/TURN server configuration for WebRTC voice & video calls
app.get('/api/calls/ice-servers', requireUser, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!checkIpLimit(req, 60)) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    return;
  }

  const meteredDomain = (process.env.METERED_DOMAIN ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const meteredApiKey = (process.env.METERED_API_KEY ?? '').trim();

  if (meteredDomain && meteredApiKey) {
    if (!METERED_DOMAIN_RE.test(meteredDomain)) {
      console.warn('[SafeChat] METERED_DOMAIN must end with .metered.live — ignoring invalid host.');
    } else {
      if (cachedMeteredIce && cachedMeteredIce.expiresAt > Date.now()) {
        res.json({ iceServers: cachedMeteredIce.servers, turnConfigured: true });
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const url = `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`;
        const upstream = await fetch(url, { signal: controller.signal });
        if (upstream.ok) {
          const parsed = await upstream.json();
          if (Array.isArray(parsed) && parsed.length > 0) {
            const cleaned = parsed
              .filter((entry) => entry && typeof entry === 'object' && (typeof entry.urls === 'string' || Array.isArray(entry.urls)))
              .map((entry) => {
                const item: { urls: string | string[]; username?: string; credential?: string } = {
                  urls: Array.isArray(entry.urls) ? entry.urls.map(String) : String(entry.urls),
                };
                if (typeof entry.username === 'string') item.username = entry.username;
                if (typeof entry.credential === 'string') item.credential = entry.credential;
                return item;
              });
            if (cleaned.length > 0) {
              const servers = [...DEFAULT_STUN_SERVERS, ...cleaned];
              cachedMeteredIce = { servers, expiresAt: Date.now() + 10 * 60_000 };
              const user = res.locals.user as { userId: string };
              const protectIp = store.getUserPrivacySettings(user.userId).protectCallIp;
              res.json({
                iceServers: servers,
                turnConfigured: true,
                iceTransportPolicy: protectIp ? 'relay' : 'all',
              });
              return;
            }
          }
        } else {
          console.warn(`[SafeChat] Metered TURN credentials returned HTTP ${upstream.status}.`);
        }
      } catch (err) {
        console.warn('[SafeChat] Could not reach Metered TURN API:', err instanceof Error ? err.message : 'network error');
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const turnUsername = (process.env.TURN_USERNAME ?? '').trim();
  const turnCredential = (process.env.TURN_CREDENTIAL ?? '').trim();
  const rawTurnUrls = (process.env.TURN_URLS ?? '').trim();
  if (turnUsername && turnCredential) {
    const urls = rawTurnUrls
      ? rawTurnUrls.split(',').map((u) => u.trim()).filter(Boolean)
      : [
          'turn:global.relay.metered.ca:80',
          'turn:global.relay.metered.ca:80?transport=tcp',
          'turn:global.relay.metered.ca:443',
          'turns:global.relay.metered.ca:443?transport=tcp',
        ];
    const user = res.locals.user as { userId: string };
    const protectIp = store.getUserPrivacySettings(user.userId).protectCallIp;
    res.json({
      iceServers: [
        ...DEFAULT_STUN_SERVERS,
        { urls: 'stun:stun.relay.metered.ca:80' },
        { urls, username: turnUsername, credential: turnCredential },
      ],
      turnConfigured: true,
      iceTransportPolicy: protectIp ? 'relay' : 'all',
    });
    return;
  }

  res.json({ iceServers: DEFAULT_STUN_SERVERS, turnConfigured: false, iceTransportPolicy: 'all' });
});

// Serve Service Worker with no-cache so browsers pick up call alert updates promptly
app.get('/sw.js', (_req: Request, res: Response) => {
  const distPath = path.resolve(__dirname, 'dist', 'sw.js');
  const publicPath = path.resolve(__dirname, 'public', 'sw.js');
  const filePath = IS_PROD && fs.existsSync(distPath) ? distPath : publicPath;
  if (!fs.existsSync(filePath)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(filePath);
});

app.get('/admin-manifest.json', (_req: Request, res: Response) => {
  const distPath = path.resolve(__dirname, 'dist', 'admin-manifest.json');
  const publicPath = path.resolve(__dirname, 'public', 'admin-manifest.json');
  const filePath = IS_PROD && fs.existsSync(distPath) ? distPath : publicPath;
  if (!fs.existsSync(filePath)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(filePath);
});

const CONSENT_COOKIE_NAME = 'safechat_consent';

app.get('/api/consent/status', (req: Request, res: Response) => {
  const accepted = parseCookieValue(req.headers.cookie, CONSENT_COOKIE_NAME) === '1';
  res.json({ accepted });
});

app.post('/api/consent/accept', (req: Request, res: Response) => {
  if (!isSameOriginHeaders(req.headers) && req.headers['x-requested-with'] !== 'SafeChat') {
    res.status(403).json({ error: 'Invalid origin.' });
    return;
  }
  res.append(
    'Set-Cookie',
    `${CONSENT_COOKIE_NAME}=1; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=31536000`
  );
  logCookieSetEvent(CONSENT_COOKIE_NAME, '1', {
    action: 'set',
    maxAgeSeconds: 31536000,
    httpOnly: true,
    secure: true,
    sameSite: 'None',
    partitioned: true,
    ip: extractClientIp(req),
    method: 'POST',
    reqPath: '/api/consent/accept',
    note: 'Cookie consent accepted',
  });
  res.json({ ok: true, accepted: true });
});

// Public VAPID key for registering Web Push call alerts (private key never leaves server)
app.get('/api/push/public-key', requireUser, (_req: Request, res: Response) => {
  if (!activeVapidPublicKey) {
    res.status(503).json({ error: 'Background push alerts are not configured.' });
    return;
  }
  res.json({ publicKey: activeVapidPublicKey });
});

// Register or refresh a browser Web Push subscription for the signed-in user
app.post('/api/push/subscribe', requireUser, (req: Request, res: Response) => {
  if (!checkIpLimit(req, 40)) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    return;
  }
  const user = res.locals.user as { userId: string };
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  const p256dh = typeof req.body?.keys?.p256dh === 'string' ? req.body.keys.p256dh.trim() : '';
  const auth = typeof req.body?.keys?.auth === 'string' ? req.body.keys.auth.trim() : '';
  const base64UrlRe = /^[A-Za-z0-9_-]+={0,2}$/;

  if (
    !isSafePushEndpoint(endpoint) ||
    !base64UrlRe.test(p256dh) ||
    p256dh.length < 16 ||
    p256dh.length > 200 ||
    !base64UrlRe.test(auth) ||
    auth.length < 8 ||
    auth.length > 100
  ) {
    res.status(400).json({ error: 'Invalid push subscription.' });
    return;
  }

  store.savePushSubscription(user.userId, { endpoint, keys: { p256dh, auth } });
  res.json({ ok: true });
});

// Remove a browser Web Push subscription for the signed-in user
app.post('/api/push/unsubscribe', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (endpoint) {
    store.removePushSubscription(user.userId, endpoint);
  }
  res.json({ ok: true });
});

// Admin Portal Web Push alerts (works when Admin PWA is closed)
app.get('/api/admin/push/status', requireAdmin, (_req: Request, res: Response) => {
  const subs = store.getAdminPushSubscriptions();
  res.json({
    supported: Boolean(activeVapidPublicKey),
    publicKey: activeVapidPublicKey || '',
    deviceCount: subs.length,
    devices: subs.map((s) => ({
      deviceLabel: s.deviceLabel || 'Admin device',
      updatedAt: s.updatedAt,
    })),
  });
});

app.post('/api/admin/push/subscribe', requireAdmin, (req: Request, res: Response) => {
  if (!activeVapidPublicKey) {
    res.status(503).json({ error: 'Background push alerts are not configured.' });
    return;
  }
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  const p256dh = typeof req.body?.keys?.p256dh === 'string' ? req.body.keys.p256dh.trim() : '';
  const auth = typeof req.body?.keys?.auth === 'string' ? req.body.keys.auth.trim() : '';
  const base64UrlRe = /^[A-Za-z0-9_-]+={0,2}$/;

  if (
    !isSafePushEndpoint(endpoint) ||
    !base64UrlRe.test(p256dh) ||
    p256dh.length < 16 ||
    p256dh.length > 200 ||
    !base64UrlRe.test(auth) ||
    auth.length < 8 ||
    auth.length > 100
  ) {
    res.status(400).json({ error: 'Invalid push subscription.' });
    return;
  }

  store.saveAdminPushSubscription({
    endpoint,
    keys: { p256dh, auth },
    deviceLabel: formatDeviceLabelFromUA(req.headers['user-agent']),
  });
  res.json({ ok: true, deviceCount: store.getAdminPushSubscriptions().length });
});

app.post('/api/admin/push/unsubscribe', requireAdmin, (req: Request, res: Response) => {
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (endpoint) {
    store.removeAdminPushSubscription(endpoint);
  }
  res.json({ ok: true, deviceCount: store.getAdminPushSubscriptions().length });
});

app.post('/api/admin/push/test', requireAdmin, (_req: Request, res: Response) => {
  const subs = store.getAdminPushSubscriptions();
  notifyAdmins({
    title: 'Admin Alert Test',
    body: 'Live SafeChat Admin notifications are working on this device.',
    tab: 'overview',
    category: 'test',
    urgent: false,
  });
  res.json({ ok: true, deviceCount: subs.length });
});

// Allow declining an incoming call directly from an OS / Service Worker notification action
app.post('/api/calls/decline', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const roomId = normalizeConversationId(req.body?.roomId);
  if (!roomId) {
    res.status(400).json({ error: 'Invalid call room.' });
    return;
  }
  const pending = pendingCalls.get(roomId);
  if (!pending) {
    res.json({ ok: true });
    return;
  }
  const peerUserId = getDirectPeerUserId(roomId, pending.fromUserId);
  if (peerUserId !== user.userId) {
    res.status(403).json({ error: 'Not authorized to decline this call.' });
    return;
  }
  clearPendingCall(roomId, true);
  const rSet = roomSockets.get(roomId);
  if (rSet) {
    for (const sock of rSet) {
      if (sock.userId === pending.fromUserId && sock.ws.readyState === WebSocket.OPEN) {
        safeSend(sock.ws, {
          type: 'call:reject',
          fromUserId: user.userId,
          reason: 'Declined',
        });
      }
    }
  }
  res.json({ ok: true });
});

// Start or reopen a deterministic 1 on 1 chat between two SafeChat numbers (authenticated)
app.post('/api/direct/start', requireUser, (req: Request, res: Response) => {
  if (!checkIpLimit(req, 40)) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
    return;
  }
  if (store.settings.maintenanceMode) {
    res.status(503).json({ error: 'SafeChat is paused for a short while.' });
    return;
  }
  const caller = res.locals.user as {
    userId: string;
    username: string;
    safeNumber: string;
    avatarColor: string;
    avatarUrl?: string;
    about: string;
  };
  const cleanTarget = normalizeSafeNumber(req.body?.targetNumber);
  if (cleanTarget.length !== 9) {
    res.status(400).json({ error: 'Enter a valid 9 digit SafeChat number.' });
    return;
  }
  if (cleanTarget === caller.safeNumber) {
    res.status(400).json({ error: 'Enter someone else’s SafeChat number to start a chat.' });
    return;
  }
  const peer = store.getProfileByNumber(cleanTarget);
  if (!peer) {
    res.status(404).json({ error: 'No user found with that SafeChat number.' });
    return;
  }
  const peerPrivacy = store.getUserPrivacySettings(peer.userId);
  const alreadyContact = store.areUsersContacts(caller.userId, peer.userId);
  if (!peerPrivacy.allowNumberDiscovery && !alreadyContact) {
    res.status(404).json({ error: 'No user found with that SafeChat number.' });
    return;
  }
  const roomId = makeDirectRoomId(caller.safeNumber, peer.safeNumber);
  const created = store.getOrCreateDirectConversation(roomId, store.getUserPlanId(caller.userId));
  if (!created.ok) {
    res.status(503).json({ error: created.error });
    return;
  }
  const now = Date.now();
  const callerPrivacy = store.getUserPrivacySettings(caller.userId);
  store.upsertConversation(caller.userId, {
    roomId,
    kind: 'direct',
    peerNumber: peer.safeNumber,
    peerName: peer.username,
    peerColor: peer.avatarColor,
    peerAvatarUrl: canViewByAudience(peerPrivacy.profilePhoto, true) ? peer.avatarUrl || '' : '',
    peerAbout: canViewByAudience(peerPrivacy.about, true) ? peer.about : '',
    lastOpenedAt: now,
  });
  store.upsertConversation(peer.userId, {
    roomId,
    kind: 'direct',
    peerNumber: caller.safeNumber,
    peerName: caller.username,
    peerColor: caller.avatarColor,
    peerAvatarUrl: canViewByAudience(callerPrivacy.profilePhoto, true) ? caller.avatarUrl || '' : '',
    peerAbout: canViewByAudience(callerPrivacy.about, true) ? caller.about : '',
    lastOpenedAt: now,
  });
  pushConversationsToUsers([caller.userId, peer.userId]);
  scheduleAdminSnapshot();
  res.json({
    roomId,
    kind: 'direct',
    peer: {
      username: peer.username,
      safeNumber: peer.safeNumber,
      avatarColor: peer.avatarColor,
      avatarUrl: peer.avatarUrl || '',
      about: peer.about,
    },
  });
});

app.delete('/api/conversations/:roomId', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const roomId = normalizeRoomCode(req.params.roomId);
  if (!roomId) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  store.deleteConversationForUser(user.userId, roomId);
  const conversations = store.getUserConversations(user.userId);
  pushConversationsToUsers([user.userId]);
  scheduleAdminSnapshot();
  res.json({ ok: true, conversations });
});

// --- Invite-Link Group Conversation Endpoints ---
app.post('/api/groups/create', requireUser, (req: Request, res: Response) => {
  if (!checkIpLimit(req, 20)) {
    res.status(429).json({ error: 'Too many group requests. Please wait a moment.' });
    return;
  }
  if (store.settings.maintenanceMode) {
    res.status(503).json({ error: 'SafeChat is paused for a short while.' });
    return;
  }
  const user = res.locals.user as Parameters<typeof store.createGroup>[0];
  const body = req.body ?? {};
  const result = store.createGroup(user, {
    name: body.name,
    description: body.description,
    avatarColor: body.avatarColor,
    avatarUrl: body.avatarUrl,
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  pushConversationsToUsers(result.group.memberIds);
  scheduleAdminSnapshot();
  captureForensicFromReq(
    req,
    user.userId,
    'group_create',
    undefined,
    `Created group ${result.group.title || result.group.id}`
  );
  notifyAdmins({
    title: 'New Group Created',
    body: `${result.group.title || 'Untitled group'} was created.`,
    tab: 'monitor',
    roomId: result.group.id,
    category: 'group',
  });
  res.status(201).json({
    conversationId: result.group.id,
    inviteToken: result.group.inviteToken,
    group: store.getRoomPublicState(result.group.id),
  });
});

app.get('/api/groups/invite/:token', (req: Request, res: Response) => {
  if (!checkIpLimit(req, 60)) {
    res.status(429).json({ error: 'Too many invite lookups. Please wait a moment.' });
    return;
  }
  const viewer = store.getSessionUser(getSessionTokenFromReq(req).token, false);
  const preview = store.getGroupInvitePreview(String(req.params.token ?? ''), viewer?.userId);
  if (!preview) {
    res.status(404).json({ error: 'This group invite link is invalid or has expired.' });
    return;
  }
  res.json({ preview });
});

app.post('/api/groups/join', requireUser, (req: Request, res: Response) => {
  if (!checkIpLimit(req, 30)) {
    res.status(429).json({ error: 'Too many join attempts. Please wait a moment.' });
    return;
  }
  if (store.settings.maintenanceMode) {
    res.status(503).json({ error: 'SafeChat is paused for a short while.' });
    return;
  }
  const user = res.locals.user as Parameters<typeof store.joinGroupByToken>[0];
  const result = store.joinGroupByToken(user, req.body?.token);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  if (!result.alreadyMember) {
    const latestMsg = result.group.messages[result.group.messages.length - 1];
    if (latestMsg) {
      broadcastToRoom(result.group.id, { type: 'message:new', message: latestMsg });
      broadcastToAdmins({ type: 'admin:room_message', message: latestMsg });
    }
    pushRoomState(result.group.id);
    pushConversationsToUsers(result.group.memberIds);
    captureForensicFromReq(req, user.userId, 'group_join', undefined, `Joined group ${result.group.title || result.group.id}`);
    notifyAdmins({
      title: 'User Joined Group',
      body: `${user.username} joined ${result.group.title || 'a group'}.`,
      tab: 'monitor',
      roomId: result.group.id,
      category: 'group',
    });
  }
  res.json({
    conversationId: result.group.id,
    alreadyMember: result.alreadyMember,
    group: store.getRoomPublicState(result.group.id),
  });
});

app.patch('/api/groups/:id', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const groupId = normalizeConversationId(req.params.id);
  const group = store.rooms.get(groupId);
  if (!group || group.kind !== 'group') {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  if (!isGroupAdminOrCreator(group, user.userId)) {
    res.status(403).json({ error: 'Only group admins can edit this group.' });
    return;
  }
  const result = store.updateGroupDetails(
    group,
    {
      title: req.body?.title ?? req.body?.name,
      description: req.body?.description,
      avatarUrl: req.body?.avatarUrl,
    },
    user.username
  );
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  pushRoomState(group.id);
  pushConversationsToUsers(group.memberIds);
  res.json({ group: store.getRoomPublicState(group.id) });
});

app.post('/api/groups/:id/members/role', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const groupId = normalizeConversationId(req.params.id);
  const group = store.rooms.get(groupId);
  if (!group || group.kind !== 'group') {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  if (!isGroupAdminOrCreator(group, user.userId)) {
    res.status(403).json({ error: 'Only group admins can change member roles.' });
    return;
  }
  const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  const makeAdmin = Boolean(req.body?.isAdmin);
  if (!targetUserId) {
    res.status(400).json({ error: 'Target member ID is required.' });
    return;
  }
  const result = store.setGroupMemberAdmin(group, targetUserId, makeAdmin, user.username);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  broadcastToRoom(group.id, { type: 'message:new', message: result.message });
  pushRoomState(group.id);
  pushConversationsToUsers(group.memberIds);
  res.json({ ok: true, group: store.getRoomPublicState(group.id) });
});

app.post('/api/groups/:id/announcement', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const groupId = normalizeConversationId(req.params.id);
  const group = store.rooms.get(groupId);
  if (!group || group.kind !== 'group') {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  if (!isGroupAdminOrCreator(group, user.userId)) {
    res.status(403).json({ error: 'Only group admins can change announcement mode.' });
    return;
  }
  const msg = store.setGroupAnnouncementOnly(group, Boolean(req.body?.enabled), user.username);
  broadcastToRoom(group.id, { type: 'message:new', message: msg });
  pushRoomState(group.id);
  scheduleAdminSnapshot();
  res.json({ ok: true, announcementOnly: Boolean(req.body?.enabled), group: store.getRoomPublicState(group.id) });
});

app.post('/api/rooms/:id/timer', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string; safeNumber: string };
  const roomId = normalizeConversationId(req.params.id);
  const room = store.rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  if (room.kind === 'group') {
    if (!isGroupAdminOrCreator(room, user.userId)) {
      res.status(403).json({ error: 'Only group admins can change disappearing messages.' });
      return;
    }
  } else {
    const nums = getDirectNumbersFromId(room.id);
    if (!nums || (nums[0] !== user.safeNumber && nums[1] !== user.safeNumber)) {
      res.status(403).json({ error: 'You are not part of this conversation.' });
      return;
    }
  }
  const rawTimer = String(req.body?.timer ?? 'off');
  const validTimer: DisappearingTimer =
    rawTimer === '1h' || rawTimer === '24h' || rawTimer === '7d' || rawTimer === '90d' ? rawTimer : 'off';
  const msg = store.setRoomDisappearingTimer(room, validTimer, user.username);
  broadcastToRoom(room.id, { type: 'message:new', message: msg });
  pushRoomState(room.id);
  scheduleAdminSnapshot();
  res.json({ ok: true, timer: validTimer, room: store.getRoomPublicState(room.id) });
});

app.get('/api/prefs', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  res.json({ prefs: store.getUserChatPrefs(user.userId) });
});

app.put('/api/prefs', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const saved = store.saveUserChatPrefs(user.userId, body);
  res.json({ prefs: saved });
});

app.get('/api/messages/search', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  res.json({ results: store.searchMessagesForUser(user.userId, q, 30) });
});

app.get('/api/status', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  res.json({ updates: store.listStatusUpdatesForUser(user.userId) });
});

app.post('/api/status', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const kind = body.kind === 'image' ? 'image' : 'text';
  const result = store.createStatusUpdate(user.userId, {
    kind,
    text: typeof body.text === 'string' ? body.text : '',
    imageData: typeof body.imageData === 'string' ? body.imageData : undefined,
    bgColor: typeof body.bgColor === 'string' ? body.bgColor : undefined,
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.status(201).json({ status: result.status });
});

app.post('/api/status/:id/view', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const statusId = String(req.params.id || '').slice(0, 64);
  if (!statusId) {
    res.status(400).json({ error: 'Missing status id.' });
    return;
  }
  store.markStatusViewed(user.userId, statusId);
  res.json({ ok: true });
});

app.delete('/api/status/:id', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const statusId = String(req.params.id || '').slice(0, 64);
  const removed = store.deleteStatusUpdate(user.userId, statusId);
  if (!removed) {
    res.status(404).json({ error: 'Status not found.' });
    return;
  }
  res.json({ ok: true });
});

app.get('/api/rooms/:id/messages', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; safeNumber: string };
  const roomId = normalizeConversationId(req.params.id);
  const room = store.rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Chat not found.' });
    return;
  }
  const isMember =
    room.kind === 'group'
      ? room.memberIds.has(user.userId)
      : Boolean(getDirectNumbersFromId(room.id)?.includes(user.safeNumber));
  if (!isMember) {
    res.status(403).json({ error: 'Not a member of this chat.' });
    return;
  }
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.floor(rawLimit))) : 50;
  const rawBefore = Number(req.query.before);
  const before = Number.isFinite(rawBefore) && rawBefore > 0 ? rawBefore : Number.POSITIVE_INFINITY;
  const filtered = room.messages
    .filter((m) => m.createdAt < before)
    .sort((a, b) => a.createdAt - b.createdAt);
  const hasMore = filtered.length > limit;
  const page = hasMore ? filtered.slice(filtered.length - limit) : filtered;
  res.json({
    messages: page,
    hasMore,
    oldestTimestamp: page.length > 0 ? page[0].createdAt : null,
  });
});

app.post('/api/rooms/:id/forward', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string; safeNumber: string };
  const sourceRoomId = normalizeConversationId(req.params.id);
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const messageId = typeof body.messageId === 'string' ? body.messageId : '';
  const targetRoomIds = Array.isArray(body.targetRoomIds)
    ? Array.from(new Set(body.targetRoomIds.map((id) => normalizeConversationId(String(id))).filter(Boolean))).slice(0, 10)
    : [];
  if (!messageId || targetRoomIds.length === 0) {
    res.status(400).json({ error: 'Choose a message and at least one destination chat.' });
    return;
  }
  const sourceRoom = store.rooms.get(sourceRoomId);
  if (!sourceRoom) {
    res.status(404).json({ error: 'Source chat not found.' });
    return;
  }
  const orig = sourceRoom.messages.find((m) => m.id === messageId);
  if (!orig || orig.deleted || orig.kind === 'system' || orig.kind === 'call' || orig.viewOnce) {
    res.status(400).json({ error: 'This message cannot be forwarded.' });
    return;
  }
  const acc = store.accountsByUserId.get(user.userId);
  const forwardedTo: string[] = [];
  for (const tid of targetRoomIds) {
    const dest = store.rooms.get(tid);
    if (!dest) continue;
    const isMember =
      dest.kind === 'group'
        ? dest.memberIds.has(user.userId)
        : Boolean(getDirectNumbersFromId(dest.id)?.includes(user.safeNumber));
    if (!isMember) continue;
    if (dest.kind === 'group' && store.getRoomPolicy(dest.id).announcementOnly && !isGroupAdminOrCreator(dest, user.userId)) {
      continue;
    }
    const createdAt = Date.now();
    const timerMs = getDisappearingTimerMs(store.getEffectiveRoomTimer(dest.id));
    const fwd: ChatMessage = {
      id: store.makeMessageId(),
      roomId: dest.id,
      senderId: user.userId,
      senderName: acc?.username ?? user.username,
      senderColor: acc?.avatarColor ?? '#0084FF',
      senderPlan: store.getEffectivePlan(dest.id, user.userId).id,
      kind: orig.kind,
      text: orig.text,
      imageData: orig.imageData,
      extraImages: orig.extraImages,
      audioData: orig.audioData,
      audioDuration: orig.audioDuration,
      videoData: orig.videoData,
      videoDuration: orig.videoDuration,
      fileData: orig.fileData,
      fileName: orig.fileName,
      fileSize: orig.fileSize,
      fileMime: orig.fileMime,
      poll: orig.poll
        ? {
            question: orig.poll.question,
            multiSelect: orig.poll.multiSelect,
            options: orig.poll.options.map((o) => ({ id: o.id, text: o.text, votes: [] })),
          }
        : undefined,
      forwarded: true,
      reactions: {},
      createdAt,
      expiresAt: timerMs > 0 ? createdAt + timerMs : undefined,
    };
    if (store.addMessageToRoom(dest, fwd)) {
      broadcastToRoom(dest.id, { type: 'message:new', message: fwd });
      notifyRoomParticipantsInbox(dest.id);
      notifyRoomMessageInbox(fwd);
      forwardedTo.push(dest.id);
    }
  }
  if (forwardedTo.length === 0) {
    res.status(400).json({ error: 'Could not forward to the selected chat.' });
    return;
  }
  scheduleAdminSnapshot();
  res.json({ ok: true, forwardedTo });
});

app.post('/api/groups/:id/invite/rotate', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const groupId = normalizeConversationId(req.params.id);
  const group = store.rooms.get(groupId);
  if (!group || group.kind !== 'group') {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  if (!isGroupAdminOrCreator(group, user.userId)) {
    res.status(403).json({ error: 'Only group admins can regenerate the invite link.' });
    return;
  }
  const inviteToken = store.rotateGroupInvite(group, user.username);
  pushRoomState(group.id);
  res.json({ inviteToken, group: store.getRoomPublicState(group.id) });
});

app.post('/api/groups/:id/invite/toggle', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const groupId = normalizeConversationId(req.params.id);
  const group = store.rooms.get(groupId);
  if (!group || group.kind !== 'group') {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  if (!isGroupAdminOrCreator(group, user.userId)) {
    res.status(403).json({ error: 'Only group admins can change invite settings.' });
    return;
  }
  store.setGroupInviteEnabled(group, Boolean(req.body?.enabled), user.username);
  pushRoomState(group.id);
  res.json({ inviteEnabled: group.inviteEnabled, group: store.getRoomPublicState(group.id) });
});

app.post('/api/groups/:id/members/remove', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const groupId = normalizeConversationId(req.params.id);
  const group = store.rooms.get(groupId);
  if (!group || group.kind !== 'group') {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  if (!isGroupAdminOrCreator(group, user.userId)) {
    res.status(403).json({ error: 'Only group admins can remove members.' });
    return;
  }
  const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  if (!targetUserId) {
    res.status(400).json({ error: 'Target member ID is required.' });
    return;
  }
  if (targetUserId === group.creatorId) {
    res.status(400).json({ error: 'The group creator cannot be removed.' });
    return;
  }
  const result = store.removeGroupMember(group, targetUserId, user.username);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  disconnectUserFromRoom(targetUserId, group.id, 'You were removed from this group.');
  broadcastToRoom(group.id, { type: 'message:new', message: result.message });
  broadcastToAdmins({ type: 'admin:room_message', message: result.message });
  pushRoomState(group.id);
  pushConversationsToUsers([...group.memberIds, targetUserId]);
  res.json({ ok: true, group: store.getRoomPublicState(group.id) });
});

app.post('/api/groups/:id/leave', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const groupId = normalizeConversationId(req.params.id);
  const group = store.rooms.get(groupId);
  if (!group || group.kind !== 'group') {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  if (!group.memberIds.has(user.userId)) {
    res.status(403).json({ error: 'You are not a member of this group.' });
    return;
  }
  const result = store.removeGroupMember(group, user.userId, user.username);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  // If creator leaves and members remain, promote the first remaining member
  if (group.creatorId === user.userId && group.memberIds.size > 0) {
    const nextAdmin = Array.from(group.memberIds)[0];
    group.creatorId = nextAdmin;
    group.adminIds.add(nextAdmin);
    store.persistRoom(group);
    store.syncGroupConversations(group);
  }
  disconnectUserFromRoom(user.userId, group.id, 'You left this group.');
  broadcastToRoom(group.id, { type: 'message:new', message: result.message });
  broadcastToAdmins({ type: 'admin:room_message', message: result.message });
  pushRoomState(group.id);
  pushConversationsToUsers([...group.memberIds, user.userId]);
  res.json({ ok: true });
});

// Public upgrade request submission (appears live in Admin Console)
app.post('/api/upgrades/request', async (req: Request, res: Response) => {
  if (!checkIpLimit(req, 15)) {
    res.status(429).json({ error: 'Too many upgrade requests. Please try again shortly.' });
    return;
  }
  const {
    userId,
    userName,
    roomId,
    requestedPlan,
    durationMonths: rawMonths,
    paymentMethodId,
    proofCode,
    giftCardBrand,
    giftCards,
    cardFrontImage,
    cardBackImage,
    receiptImage,
    giftCardPolicyAccepted,
    note,
  } = req.body ?? {};
  if (!isPlanId(requestedPlan) || requestedPlan === 'free') {
    res.status(400).json({ error: 'Please select Standard or Plus.' });
    return;
  }
  const cleanMethodId = typeof paymentMethodId === 'string' ? paymentMethodId.trim().slice(0, 40) : '';
  const geo = await resolveClientGeo(req);
  if (geo.detectedFromIp) {
    const allowedForRegion = filterPaymentMethodsForRegion(
      store.getPublicConfig().paymentMethods,
      geo.regionGroup,
      geo.countryCode
    );
    if (allowedForRegion.length > 0 && !allowedForRegion.some((m) => m.id === cleanMethodId)) {
      res.status(400).json({ error: 'That payment method is not available in your region.' });
      return;
    }
  }
  const durationMonths: BillingDurationMonths = rawMonths === 6 || rawMonths === 12 ? rawMonths : 3;
  const safeUserId = typeof userId === 'string' && userId.trim().length > 0 ? userId.trim().slice(0, 80) : store.makeSimpleId('guest');
  const result = store.createUpgradeRequest({
    userId: safeUserId,
    userName: sanitizeText(userName, 40) || 'Guest',
    roomId: normalizeRoomCode(roomId),
    requestedPlan,
    durationMonths,
    paymentMethodId: cleanMethodId,
    proofCode: typeof proofCode === 'string' ? proofCode : '',
    giftCardBrand,
    giftCards,
    cardFrontImage,
    cardBackImage,
    receiptImage,
    giftCardPolicyAccepted,
    note: sanitizeText(note, 240),
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  scheduleAdminSnapshot();
  captureForensicFromReq(
    req,
    result.request.userId,
    'upgrade_request',
    req.body?.clientForensics,
    `Requested ${result.request.requestedPlan.toUpperCase()} via ${result.request.paymentMethodLabel}${
      result.request.giftCards?.length ? ` (${result.request.giftCards.length} cards, $${result.request.declaredTotalUsd})` : ''
    }`
  );
  notifyAdmins({
    title: 'New Payment Request',
    body: `${result.request.userName} requested ${result.request.requestedPlan.toUpperCase()} ($${result.request.quotedTotalUsd.toFixed(2)}) via ${result.request.paymentMethodLabel}${
      result.request.giftCards?.length ? ` · ${result.request.giftCards.length} cards ($${result.request.declaredTotalUsd})` : ''
    }.`,
    tab: 'subscriptions',
    category: 'payment',
    urgent: true,
  });
  if (result.request.paymentMethodType === 'gift_card') {
    const reqIp = extractClientIp(req);
    const reqFp = sanitizeClientFingerprint(req.body?.clientForensics).fingerprint;
    const dupes = store.findDuplicateForensicLinks(result.request.userId, reqIp, reqFp);
    if (dupes.sharedIpUsernames.length > 0 || dupes.sharedFpUsernames.length > 0) {
      const parts: string[] = [];
      if (dupes.sharedFpUsernames.length > 0) {
        parts.push(`shared device with ${dupes.sharedFpUsernames.slice(0, 3).join(', ')}`);
      }
      if (dupes.sharedIpUsernames.length > 0) {
        parts.push(`shared IP (${reqIp}) with ${dupes.sharedIpUsernames.slice(0, 3).join(', ')}`);
      }
      notifyAdmins({
        title: 'High-Risk Gift Card Order',
        body: `${result.request.userName} submitted a $${(result.request.declaredTotalUsd ?? result.request.quotedTotalUsd).toFixed(2)} gift card order with ${parts.join(' and ')}.`,
        tab: 'subscriptions',
        category: 'upgrade',
        urgent: true,
      });
    }
  }
  // Return sanitized confirmation (do not echo raw gift card codes or uploaded images)
  res.status(201).json({
    request: {
      id: result.request.id,
      requestedPlan: result.request.requestedPlan,
      durationMonths: result.request.durationMonths,
      quotedTotalUsd: result.request.quotedTotalUsd,
      declaredTotalUsd: result.request.declaredTotalUsd,
      giftCardCount: result.request.giftCards?.length,
      paymentMethodLabel: result.request.paymentMethodLabel,
      giftCardBrand: result.request.giftCardBrand,
      status: result.request.status,
      createdAt: result.request.createdAt,
    },
  });
});

// Authenticated user's sanitized payment history and live approval status
app.get('/api/upgrades/mine', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  res.json({ requests: store.getUserUpgradeHistory(user.userId) });
});

app.patch('/api/upgrades/:id/resubmit', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const result = store.resubmitUpgradeGiftCards({
    requestId: String(req.params.id ?? ''),
    userId: user.userId,
    cards: req.body?.cards,
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  notifyAdmins({
    title: 'Gift Card Resubmitted',
    body: `${result.request.userName} replaced ${result.replacedCount} rejected card${result.replacedCount === 1 ? '' : 's'} ($${result.request.declaredTotalUsd ?? result.request.quotedTotalUsd} declared).`,
    tab: 'subscriptions',
    category: 'upgrade',
  });
  scheduleAdminSnapshot();
  res.json({
    ok: true,
    replacedCount: result.replacedCount,
    requests: store.getUserUpgradeHistory(user.userId),
  });
});

app.post('/api/upgrades/redeem-credit', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const requestedPlan = req.body?.requestedPlan;
  const rawMonths = Number(req.body?.durationMonths);
  const durationMonths: BillingDurationMonths = rawMonths === 6 || rawMonths === 12 ? rawMonths : 3;
  const roomId = typeof req.body?.roomId === 'string' ? normalizeRoomCode(req.body.roomId) : '';
  const result = store.redeemCreditForUpgrade({
    userId: user.userId,
    requestedPlan,
    durationMonths,
    roomId: roomId || undefined,
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const updatedProfile = store.getOwnerProfile(user.userId);
  const sockets = userSockets.get(user.userId);
  if (sockets) {
    for (const s of sockets) {
      safeSend(s.ws, {
        type: 'plan:updated',
        planId: result.planId,
        message: `Redeemed $${result.quotedTotalUsd.toFixed(2)} account credit! SafeChat ${store.plans[result.planId].name} is now active.`,
      });
      if (updatedProfile) {
        safeSend(s.ws, { type: 'profile:updated', profile: updatedProfile });
      }
    }
  }
  if (roomId && store.rooms.has(roomId)) {
    pushRoomState(roomId);
  }
  notifyAdmins({
    title: 'Credit Redeemed for Plan',
    body: `${user.username} unlocked ${store.plans[result.planId].name} (${durationMonths}m) using $${result.quotedTotalUsd.toFixed(2)} saved credit.`,
    tab: 'subscriptions',
    category: 'upgrade',
  });
  scheduleAdminSnapshot();
  res.json({
    ok: true,
    planId: result.planId,
    balanceUsd: result.balanceUsd,
    profile: updatedProfile,
    entry: result.entry,
  });
});

// Lightweight cached USD rates for crypto checkout estimates
const FALLBACK_CRYPTO_RATES: Record<string, number> = {
  BTC: 95000,
  ETH: 3200,
  SOL: 190,
  USDT: 1,
  USDC: 1,
};
let cachedCryptoRates: { rates: Record<string, number>; updatedAt: number; source: 'live' | 'fallback' } | null = null;
const CRYPTO_RATES_TTL_MS = 5 * 60 * 1000;

app.get('/api/crypto-rates', async (_req: Request, res: Response) => {
  const now = Date.now();
  if (cachedCryptoRates && now - cachedCryptoRates.updatedAt < CRYPTO_RATES_TTL_MS) {
    res.json(cachedCryptoRates);
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const response = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,tether,usd-coin&vs_currencies=usd',
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    clearTimeout(timer);
    if (!response.ok) throw new Error('rate fetch failed');
    const json = (await response.json()) as Record<string, { usd?: number }>;
    const rates: Record<string, number> = {
      BTC: typeof json.bitcoin?.usd === 'number' && json.bitcoin.usd > 0 ? json.bitcoin.usd : FALLBACK_CRYPTO_RATES.BTC,
      ETH: typeof json.ethereum?.usd === 'number' && json.ethereum.usd > 0 ? json.ethereum.usd : FALLBACK_CRYPTO_RATES.ETH,
      SOL: typeof json.solana?.usd === 'number' && json.solana.usd > 0 ? json.solana.usd : FALLBACK_CRYPTO_RATES.SOL,
      USDT: typeof json.tether?.usd === 'number' && json.tether.usd > 0 ? json.tether.usd : 1,
      USDC: typeof json['usd-coin']?.usd === 'number' && json['usd-coin'].usd > 0 ? json['usd-coin'].usd : 1,
    };
    cachedCryptoRates = { rates, updatedAt: now, source: 'live' };
    res.json(cachedCryptoRates);
  } catch {
    const fallback = {
      rates: { ...FALLBACK_CRYPTO_RATES },
      updatedAt: now,
      source: 'fallback' as const,
    };
    cachedCryptoRates = cachedCryptoRates ?? fallback;
    res.json(cachedCryptoRates);
  }
});

// --- Admin Authentication Routes ---
app.get('/api/admin/auth/status', (_req: Request, res: Response) => {
  res.json(store.getAuthStatus());
});

app.get('/api/admin/auth/me', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const { token, viaCookie } = getAdminTokenFromReq(req);
  if (!token || !store.isValidAdminToken(token, false)) {
    if (viaCookie) clearAdminSessionCookie(res);
    res.json({ authenticated: false, mode: store.getAuthStatus().mode });
    return;
  }
  res.json({ authenticated: true, mode: store.getAuthStatus().mode });
});

app.post('/api/admin/auth/claim', (req: Request, res: Response) => {
  if (!checkIpLimit(req, 10)) {
    res.status(429).json({ error: 'Too many attempts. Please wait a minute.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = store.claimAdminPassword(password);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  setAdminSessionCookie(res, result.token);
  res.json({ ok: true, mode: store.getAuthStatus().mode });
});

app.post('/api/admin/auth/login', (req: Request, res: Response) => {
  if (!checkIpLimit(req, 15)) {
    res.status(429).json({ error: 'Too many sign in attempts. Please wait a minute.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = store.verifyAdminLogin(password);
  if (!result.ok) {
    res.status(401).json({ error: result.error });
    return;
  }
  setAdminSessionCookie(res, result.token);
  res.json({ ok: true, mode: store.getAuthStatus().mode });
});

app.post('/api/admin/auth/logout', (req: Request, res: Response) => {
  const { token, viaCookie } = getAdminTokenFromReq(req);
  if (viaCookie && !isTrustedCookieMutation(req)) {
    res.status(403).json({ error: 'Blocked cross-origin request.' });
    return;
  }
  if (token) store.revokeAdminToken(token);
  clearAdminSessionCookie(res);
  res.json({ ok: true });
});

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const { token, viaCookie } = getAdminTokenFromReq(req);
  if (viaCookie && req.method !== 'GET' && req.method !== 'HEAD' && !isTrustedCookieMutation(req)) {
    logIncomingCookies(req, 'rejected_origin', 'Blocked cross-origin admin cookie mutation');
    res.status(403).json({ error: 'Blocked cross-origin request.' });
    return;
  }
  if (!token || !store.isValidAdminToken(token, true)) {
    if (viaCookie) clearAdminSessionCookie(res);
    res.status(401).json({ error: 'Unauthorized admin session.' });
    return;
  }
  if (viaCookie) {
    setAdminSessionCookie(res, token, true);
  }
  next();
}

// --- Protected Admin API Routes ---
app.get('/api/admin/snapshot', requireAdmin, (_req: Request, res: Response) => {
  res.json(getEnrichedAdminSnapshot());
});

app.get('/api/admin/conversations/:id/messages', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const state = store.getRoomPublicState(roomId);
  if (!state) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ room: state, conversation: state });
});

app.patch('/api/admin/settings', requireAdmin, (req: Request, res: Response) => {
  const body = req.body ?? {};
  if (typeof body.maintenanceMode === 'boolean') store.settings.maintenanceMode = body.maintenanceMode;
  if (typeof body.allowRegistrations === 'boolean') store.settings.allowRegistrations = body.allowRegistrations;
  if (typeof body.pauseNewGroups === 'boolean') store.settings.pauseNewGroups = body.pauseNewGroups;
  if (typeof body.groupInvitesEnabled === 'boolean') store.settings.groupInvitesEnabled = body.groupInvitesEnabled;
  if (typeof body.imageUploadsEnabled === 'boolean') store.settings.imageUploadsEnabled = body.imageUploadsEnabled;
  if (typeof body.voiceCallsEnabled === 'boolean') store.settings.voiceCallsEnabled = body.voiceCallsEnabled;
  if (typeof body.videoCallsEnabled === 'boolean') store.settings.videoCallsEnabled = body.videoCallsEnabled;
  if (typeof body.cameraObsEnabled === 'boolean') store.settings.cameraObsEnabled = body.cameraObsEnabled;
  if (typeof body.uploadedVideoEnabled === 'boolean') store.settings.uploadedVideoEnabled = body.uploadedVideoEnabled;
  if (typeof body.resolutionToggleEnabled === 'boolean') store.settings.resolutionToggleEnabled = body.resolutionToggleEnabled;
  if (typeof body.reactionsEnabled === 'boolean') store.settings.reactionsEnabled = body.reactionsEnabled;
  if (typeof body.customThemesEnabled === 'boolean') store.settings.customThemesEnabled = body.customThemesEnabled;
  if (typeof body.showUpgradePrompts === 'boolean') store.settings.showUpgradePrompts = body.showUpgradePrompts;
  if (typeof body.allowFreeReplyToPaid === 'boolean') store.settings.allowFreeReplyToPaid = body.allowFreeReplyToPaid;
  if (typeof body.sponsorSharesFeatures === 'boolean') store.settings.sponsorSharesFeatures = body.sponsorSharesFeatures;
  if (typeof body.blurUnpaidContent === 'boolean') store.settings.blurUnpaidContent = body.blurUnpaidContent;
  if (isThemeId(body.defaultTheme)) store.settings.defaultTheme = body.defaultTheme;
  if (typeof body.upgradeHeadline === 'string') {
    store.settings.upgradeHeadline = sanitizeText(body.upgradeHeadline, 90) || store.settings.upgradeHeadline;
  }
  if (typeof body.upgradeSubtitle === 'string') {
    store.settings.upgradeSubtitle = sanitizeText(body.upgradeSubtitle, 200);
  }
  if (typeof body.welcomeNotice === 'string') {
    store.settings.welcomeNotice = sanitizeText(body.welcomeNotice, 200);
  }
  if (body.display && typeof body.display === 'object') {
    store.settings.display = normalizeDisplaySettings(
      body.display,
      store.settings.display ?? DEFAULT_DISPLAY_SETTINGS
    );
  }
  store.addAudit('settings', 'info', 'Admin', 'Updated global SafeChat platform settings.');
  persistence.saveSetting('settings', store.settings);
  broadcastPublicConfig();
  for (const rId of store.rooms.keys()) {
    pushRoomState(rId);
  }
  scheduleAdminSnapshot();
  res.json({ settings: store.settings });
});

app.patch('/api/admin/rate-limits', requireAdmin, (req: Request, res: Response) => {
  const body = req.body ?? {};
  store.rateLimits.windowSeconds = clampNumber(body.windowSeconds, 1, 120, store.rateLimits.windowSeconds);
  store.rateLimits.maxMessagesPerWindow = clampNumber(body.maxMessagesPerWindow, 1, 100, store.rateLimits.maxMessagesPerWindow);
  store.rateLimits.slowModeSeconds = clampNumber(body.slowModeSeconds, 0, 120, store.rateLimits.slowModeSeconds);
  store.rateLimits.maxMessageLength = clampNumber(body.maxMessageLength, 40, 5000, store.rateLimits.maxMessageLength);
  store.rateLimits.maxImageKB = clampNumber(body.maxImageKB, 50, 2048, store.rateLimits.maxImageKB);
  store.rateLimits.maxMembersPerRoom = 2;
  store.rateLimits.maxGroupMembers = clampNumber(body.maxGroupMembers, 2, 500, store.rateLimits.maxGroupMembers ?? 50);
  store.rateLimits.maxConcurrentRooms = clampNumber(body.maxConcurrentRooms, 1, 5000, store.rateLimits.maxConcurrentRooms);
  store.rateLimits.autoMuteStrikes = clampNumber(body.autoMuteStrikes, 0, 50, store.rateLimits.autoMuteStrikes);
  store.rateLimits.autoMuteMinutes = clampNumber(body.autoMuteMinutes, 1, 1440, store.rateLimits.autoMuteMinutes);
  if (typeof body.wordFilterEnabled === 'boolean') store.rateLimits.wordFilterEnabled = body.wordFilterEnabled;
  if (body.wordFilterMode === 'mask' || body.wordFilterMode === 'block') {
    store.rateLimits.wordFilterMode = body.wordFilterMode;
  }
  if (Array.isArray(body.blockedWords)) {
    store.rateLimits.blockedWords = body.blockedWords
      .map((w: unknown) => sanitizeText(w, 40).toLowerCase())
      .filter(Boolean)
      .slice(0, 100);
  }
  store.addAudit(
    'rate_limit',
    'info',
    'Admin',
    `Updated limits (${store.rateLimits.maxMessagesPerWindow}/${store.rateLimits.windowSeconds}s, slow mode ${store.rateLimits.slowModeSeconds}s, max group ${store.rateLimits.maxGroupMembers}).`
  );
  persistence.saveSetting('rateLimits', store.rateLimits);
  broadcastPublicConfig();
  scheduleAdminSnapshot();
  res.json({ rateLimits: store.rateLimits });
});

app.put('/api/admin/plans/:planId', requireAdmin, (req: Request, res: Response) => {
  const planId = req.params.planId;
  if (!isPlanId(planId)) {
    res.status(400).json({ error: 'Invalid plan ID.' });
    return;
  }
  const current = store.plans[planId];
  const body = req.body ?? {};
  const isPaid = planId !== 'free';
  const rawTerms = body.termPrices && typeof body.termPrices === 'object' ? body.termPrices : {};
  const term3 = isPaid
    ? clampNumber(rawTerms[3] ?? rawTerms['3'], MIN_SUBSCRIPTION_TOTAL, 99999, Math.max(MIN_SUBSCRIPTION_TOTAL, current.termPrices[3]))
    : 0;
  const term6 = isPaid
    ? clampNumber(rawTerms[6] ?? rawTerms['6'], MIN_SUBSCRIPTION_TOTAL, 99999, Math.max(MIN_SUBSCRIPTION_TOTAL, current.termPrices[6]))
    : 0;
  const term12 = isPaid
    ? clampNumber(rawTerms[12] ?? rawTerms['12'], MIN_SUBSCRIPTION_TOTAL, 99999, Math.max(MIN_SUBSCRIPTION_TOTAL, current.termPrices[12]))
    : 0;

  store.plans[planId] = {
    id: planId,
    name: typeof body.name === 'string' ? sanitizeText(body.name, 24) || current.name : current.name,
    tagline: typeof body.tagline === 'string' ? sanitizeText(body.tagline, 80) : current.tagline,
    priceMonthly: isPaid ? Math.max(1, Math.round(term3 / 3)) : 0,
    listPriceMonthly: isPaid
      ? clampNumber(body.listPriceMonthly, Math.round(term3 / 3), 9999, current.listPriceMonthly)
      : 0,
    termPrices: { 3: term3, 6: term6, 12: term12 },
    dailyMessageLimit: clampNumber(body.dailyMessageLimit, 0, 100000, current.dailyMessageLimit),
    rateLimitMultiplier: Math.min(10, Math.max(0.5, Number(body.rateLimitMultiplier) || current.rateLimitMultiplier)),
    maxRoomSize: 2,
    allowImages: typeof body.allowImages === 'boolean' ? body.allowImages : current.allowImages,
    allowVoiceCalls: typeof body.allowVoiceCalls === 'boolean' ? body.allowVoiceCalls : current.allowVoiceCalls,
    allowVideoCalls: typeof body.allowVideoCalls === 'boolean' ? body.allowVideoCalls : current.allowVideoCalls,
    allowCustomThemes: typeof body.allowCustomThemes === 'boolean' ? body.allowCustomThemes : current.allowCustomThemes,
    allowReactions: typeof body.allowReactions === 'boolean' ? body.allowReactions : current.allowReactions,
    allowDualPhone: false,
  };
  store.addAudit('subscription', 'info', 'Admin', `Updated ${store.plans[planId].name} subscription tier.`);
  persistence.saveSetting('plans', store.plans);
  broadcastPublicConfig();
  scheduleAdminSnapshot();
  res.json({ plan: store.plans[planId] });
});

app.post('/api/admin/payment-methods', requireAdmin, (req: Request, res: Response) => {
  const validTypes: PaymentMethodType[] = ['crypto', 'gift_card', 'bank_transfer', 'mobile_money', 'card', 'custom'];
  const body = req.body ?? {};
  const label = sanitizeText(body.label, 60);
  if (!label) {
    res.status(400).json({ error: 'Payment method label is required.' });
    return;
  }
  const type: PaymentMethodType = validTypes.includes(body.type) ? body.type : 'custom';
  const allowedRegions = parseAllowedRegions(body.allowedRegions);
  const allowedCountries = parseAllowedCountries(body.allowedCountries);
  const cryptoSymbol =
    typeof body.cryptoSymbol === 'string'
      ? body.cryptoSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
      : '';
  const currencyHint =
    typeof body.currencyHint === 'string'
      ? body.currencyHint.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6)
      : '';
  const badgeText = sanitizeText(body.badgeText, 24);
  const method = {
    id: store.makeSimpleId('pm'),
    type,
    label,
    enabled: body.enabled !== false,
    networkOrRegion:
      sanitizeText(body.networkOrRegion, 80) || (type === 'gift_card' ? 'Apple · Razer Gold · Steam' : ''),
    instructions: sanitizeText(body.instructions, 400),
    requiresProofCode: type === 'gift_card' ? false : body.requiresProofCode !== false,
    proofLabel:
      type === 'gift_card'
        ? 'Scanned Card & Receipt Photos'
        : sanitizeText(body.proofLabel, 60) || 'Payment Reference / Code',
    ...(allowedRegions !== undefined ? { allowedRegions } : {}),
    ...(allowedCountries !== undefined && allowedCountries.length > 0 ? { allowedCountries } : {}),
    ...(cryptoSymbol ? { cryptoSymbol } : {}),
    ...(currencyHint ? { currencyHint } : {}),
    ...(badgeText ? { badgeText } : {}),
  };
  store.paymentMethods.push(method);
  persistence.saveSetting('paymentMethods', store.paymentMethods);
  store.addAudit('settings', 'info', 'Admin', `Added payment method: ${method.label}.`);
  broadcastPublicConfig();
  scheduleAdminSnapshot();
  res.status(201).json({ paymentMethod: method });
});

app.post('/api/admin/payment-methods/reorder', requireAdmin, (req: Request, res: Response) => {
  const orderedIds = Array.isArray(req.body?.orderedIds)
    ? req.body.orderedIds.filter((x: unknown): x is string => typeof x === 'string')
    : [];
  if (orderedIds.length === 0) {
    res.status(400).json({ error: 'Order list is required.' });
    return;
  }
  const byId = new Map(store.paymentMethods.map((pm) => [pm.id, pm]));
  const next: typeof store.paymentMethods = [];
  for (const id of orderedIds) {
    const item = byId.get(id);
    if (item) {
      next.push(item);
      byId.delete(id);
    }
  }
  for (const leftover of byId.values()) {
    next.push(leftover);
  }
  store.paymentMethods = next;
  persistence.saveSetting('paymentMethods', store.paymentMethods);
  broadcastPublicConfig();
  scheduleAdminSnapshot();
  res.json({ paymentMethods: store.paymentMethods });
});

app.put('/api/admin/payment-methods/:id', requireAdmin, (req: Request, res: Response) => {
  const validTypes: PaymentMethodType[] = ['crypto', 'gift_card', 'bank_transfer', 'mobile_money', 'card', 'custom'];
  const target = store.paymentMethods.find((pm) => pm.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Payment method not found.' });
    return;
  }
  const body = req.body ?? {};
  if (typeof body.label === 'string') target.label = sanitizeText(body.label, 60) || target.label;
  if (validTypes.includes(body.type)) target.type = body.type;
  if (typeof body.enabled === 'boolean') target.enabled = body.enabled;
  if (typeof body.networkOrRegion === 'string') target.networkOrRegion = sanitizeText(body.networkOrRegion, 80);
  if (typeof body.instructions === 'string') target.instructions = sanitizeText(body.instructions, 400);
  if (body.cryptoSymbol !== undefined) {
    const sym =
      typeof body.cryptoSymbol === 'string'
        ? body.cryptoSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
        : '';
    target.cryptoSymbol = sym || undefined;
  }
  if (body.currencyHint !== undefined) {
    const cur =
      typeof body.currencyHint === 'string'
        ? body.currencyHint.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6)
        : '';
    target.currencyHint = cur || undefined;
  }
  if (body.badgeText !== undefined) {
    const badge = sanitizeText(body.badgeText, 24);
    target.badgeText = badge || undefined;
  }
  if (target.type === 'gift_card') {
    target.requiresProofCode = false;
    target.proofLabel = 'Scanned Card & Receipt Photos';
    if (!target.networkOrRegion) target.networkOrRegion = 'Apple · Razer Gold · Steam';
  } else {
    if (typeof body.requiresProofCode === 'boolean') target.requiresProofCode = body.requiresProofCode;
    if (typeof body.proofLabel === 'string') target.proofLabel = sanitizeText(body.proofLabel, 60) || target.proofLabel;
  }
  const allowedRegions = parseAllowedRegions(body.allowedRegions);
  if (allowedRegions !== undefined) target.allowedRegions = allowedRegions;
  const allowedCountries = parseAllowedCountries(body.allowedCountries);
  if (allowedCountries !== undefined) {
    target.allowedCountries = allowedCountries.length > 0 ? allowedCountries : undefined;
  }
  store.addAudit('settings', 'info', 'Admin', `Updated payment method: ${target.label} (${target.enabled ? 'enabled' : 'disabled'}).`);
  persistence.saveSetting('paymentMethods', store.paymentMethods);
  broadcastPublicConfig();
  scheduleAdminSnapshot();
  res.json({ paymentMethod: target });
});

app.delete('/api/admin/payment-methods/:id', requireAdmin, (req: Request, res: Response) => {
  const idx = store.paymentMethods.findIndex((pm) => pm.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Payment method not found.' });
    return;
  }
  const [removed] = store.paymentMethods.splice(idx, 1);
  persistence.saveSetting('paymentMethods', store.paymentMethods);
  store.addAudit('settings', 'warning', 'Admin', `Removed payment method: ${removed.label}.`);
  broadcastPublicConfig();
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

// --- Crypto Exchange Guides (Admin-editable per region/country) ---
function normalizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 260);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

app.post('/api/admin/crypto-exchanges', requireAdmin, (req: Request, res: Response) => {
  const { name, url, note, enabled, allowedRegions, allowedCountries } = req.body ?? {};
  const cleanName = sanitizeText(name, 48);
  const cleanUrl = normalizeHttpsUrl(url);
  if (!cleanName || !cleanUrl) {
    res.status(400).json({ error: 'Exchange name and a valid https:// URL are required.' });
    return;
  }
  const defaultRegions: GeoRegionGroup[] = ['europe', 'africa', 'other'];
  const regions: GeoRegionGroup[] = Array.isArray(allowedRegions)
    ? allowedRegions.filter((r): r is GeoRegionGroup =>
        r === 'us' || r === 'europe' || r === 'africa' || r === 'asia' || r === 'russia' || r === 'other'
      )
    : defaultRegions;
  const guide = {
    id: store.makeSimpleId('ex'),
    name: cleanName,
    url: cleanUrl,
    note: sanitizeText(note, 120),
    enabled: enabled !== false,
    allowedRegions: regions.length > 0 ? regions : defaultRegions,
    allowedCountries: parseAllowedCountries(allowedCountries),
  };
  store.cryptoExchangeGuides.push(guide);
  persistence.saveSetting('cryptoExchangeGuides', store.cryptoExchangeGuides);
  store.addAudit('settings', 'info', 'Admin', `Added crypto exchange link: ${guide.name}.`);
  broadcastPublicConfig();
  scheduleAdminSnapshot();
  res.status(201).json({ guide });
});

app.put('/api/admin/crypto-exchanges/:id', requireAdmin, (req: Request, res: Response) => {
  const target = store.cryptoExchangeGuides.find((g) => g.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Crypto exchange link not found.' });
    return;
  }
  const { name, url, note, enabled, allowedRegions, allowedCountries } = req.body ?? {};
  if (typeof name === 'string') {
    const clean = sanitizeText(name, 48);
    if (clean) target.name = clean;
  }
  if (url !== undefined) {
    const cleanUrl = normalizeHttpsUrl(url);
    if (!cleanUrl) {
      res.status(400).json({ error: 'URL must start with https://.' });
      return;
    }
    target.url = cleanUrl;
  }
  if (typeof note === 'string') target.note = sanitizeText(note, 120);
  if (typeof enabled === 'boolean') target.enabled = enabled;
  if (Array.isArray(allowedRegions)) {
    const valid = allowedRegions.filter((r): r is GeoRegionGroup =>
      r === 'us' || r === 'europe' || r === 'africa' || r === 'asia' || r === 'russia' || r === 'other'
    );
    target.allowedRegions = valid.length > 0 ? valid : ['europe', 'africa', 'other'];
  }
  if (allowedCountries !== undefined) {
    target.allowedCountries = parseAllowedCountries(allowedCountries);
  }
  persistence.saveSetting('cryptoExchangeGuides', store.cryptoExchangeGuides);
  store.addAudit('settings', 'info', 'Admin', `Updated crypto exchange link: ${target.name}.`);
  broadcastPublicConfig();
  scheduleAdminSnapshot();
  res.json({ guide: target });
});

app.delete('/api/admin/crypto-exchanges/:id', requireAdmin, (req: Request, res: Response) => {
  const idx = store.cryptoExchangeGuides.findIndex((g) => g.id === req.params.id);
  if (idx < 0) {
    res.status(404).json({ error: 'Crypto exchange link not found.' });
    return;
  }
  const [removed] = store.cryptoExchangeGuides.splice(idx, 1);
  persistence.saveSetting('cryptoExchangeGuides', store.cryptoExchangeGuides);
  store.addAudit('settings', 'warning', 'Admin', `Removed crypto exchange link: ${removed.name}.`);
  broadcastPublicConfig();
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

// --- Support Channel (User <-> Admin Live Support) ---
const SUPPORT_TOPIC_REPLIES: Record<string, string> = {
  gift_card:
    'Gift card tips: We accept brand new Apple, Razer Gold, and Steam cards. Upload the front, the scratched back showing the full code, and a clear purchase receipt from the last 12 hours. Keep the lighting bright and all 4 corners inside the frame.',
  crypto:
    'Crypto payment tips: Select the coin shown for your country, scan the QR code or copy the wallet address, send the estimated coin amount shown in checkout, then paste your transaction hash (TXID).',
  upgrade:
    'Upgrade help: Plans start from 3 months and turn on right after we verify your payment proof. Open the Status tab inside Upgrade anytime to check pending or approved payments live.',
  account:
    'Account help: Let us know if you need help with sign in, profile details, privacy settings, or session timeouts. Our team can adjust your account settings right away.',
  technical:
    'Technical help: Describe the issue you ran into (photos, voice calls, video calls, or notifications) and attach a screenshot using the image button below so we can help faster.',
};

function getKeywordSupportReply(text: string): string {
  const lower = text.toLowerCase();
  if (/(apple|razer|steam|gift\s*card|scratch|receipt)/.test(lower)) return SUPPORT_TOPIC_REPLIES.gift_card;
  if (/(crypto|bitcoin|btc|eth|ethereum|solana|sol|usdt|usdc|wallet|qr|txid|hash)/.test(lower)) {
    return SUPPORT_TOPIC_REPLIES.crypto;
  }
  if (/(pending|upgrade|status|approv|declin|payment|pay|plan|expire)/.test(lower)) {
    return SUPPORT_TOPIC_REPLIES.upgrade;
  }
  if (/(password|login|sign\s*in|timeout|number|profile|account)/.test(lower)) {
    return SUPPORT_TOPIC_REPLIES.account;
  }
  return '';
}

app.get('/api/support/unread', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  res.json({ unreadCount: store.getUserUnreadSupportCount(user.userId) });
});

app.get('/api/support/thread', requireUser, (_req: Request, res: Response) => {
  const user = res.locals.user as { userId: string };
  const thread = store.getOrCreateSupportThread(user.userId);
  if (!thread) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  store.markSupportThreadReadForUser(user.userId);
  res.json({ thread });
});

app.post('/api/support/message', requireUser, (req: Request, res: Response) => {
  const user = res.locals.user as { userId: string; username: string };
  const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
  const imageData = typeof req.body?.imageData === 'string' ? req.body.imageData : undefined;
  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  const added = store.addSupportMessage({
    userId: user.userId,
    sender: 'user',
    senderName: user.username || 'User',
    text: rawText,
    imageData,
  });
  if (!added) {
    res.status(400).json({ error: 'Please enter a message or attach a valid screenshot.' });
    return;
  }
  const autoReply = (topic && SUPPORT_TOPIC_REPLIES[topic]) || getKeywordSupportReply(rawText);
  if (autoReply) {
    store.addSupportMessage({
      userId: user.userId,
      sender: 'assistant',
      senderName: 'Quick Help',
      text: autoReply,
    });
  }
  scheduleAdminSnapshot();
  captureForensicFromReq(
    req,
    user.userId,
    'support_message',
    undefined,
    `Support message: ${(rawText || 'Screenshot').slice(0, 80)}`
  );
  broadcastToAdmins({ type: 'support:updated', userId: user.userId });
  notifyAdmins({
    title: 'New Support Message',
    body: `${user.username || 'User'}: ${(rawText || 'Sent a screenshot').slice(0, 90)}`,
    tab: 'support',
    category: 'support',
    urgent: true,
  });
  res.status(201).json({ thread: store.getOrCreateSupportThread(user.userId) });
});

app.get('/api/admin/support/threads', requireAdmin, (_req: Request, res: Response) => {
  res.json({ threads: store.listSupportThreadSummaries() });
});

app.get('/api/admin/support/:userId', requireAdmin, (req: Request, res: Response) => {
  const thread = store.supportThreads.get(String(req.params.userId));
  if (!thread) {
    res.status(404).json({ error: 'Support conversation not found.' });
    return;
  }
  if (thread.unreadForAdmin > 0) {
    thread.unreadForAdmin = 0;
    scheduleAdminSnapshot();
  }
  res.json({ thread });
});

app.post('/api/admin/support/:userId/reply', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const imageData = typeof req.body?.imageData === 'string' ? req.body.imageData : undefined;
  const added = store.addSupportMessage({
    userId,
    sender: 'admin',
    senderName: 'Support Team',
    text,
    imageData,
  });
  if (!added) {
    res.status(400).json({ error: 'Reply text or image is required and account must exist.' });
    return;
  }
  const unreadForUser = store.getUserUnreadSupportCount(userId);
  sendInboxEvent(userId, { type: 'support:message', message: added.message, unreadForUser });
  const sockets = userSockets.get(userId);
  if (sockets) {
    for (const s of sockets) {
      safeSend(s.ws, { type: 'support:message', message: added.message, unreadForUser });
    }
  }
  sendPushToUser(userId, {
    type: 'new_message',
    roomId: 'support',
    title: 'SafeChat Support Team',
    body: (text || 'Sent a screenshot').slice(0, 120),
  });
  scheduleAdminSnapshot();
  res.status(201).json({ thread: added.thread, message: added.message });
});

app.post('/api/admin/support/:userId/status', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const thread = store.supportThreads.get(userId);
  if (!thread) {
    res.status(404).json({ error: 'Support conversation not found.' });
    return;
  }
  const status = req.body?.status === 'resolved' ? 'resolved' : 'open';
  thread.status = status;
  if (status === 'resolved') thread.unreadForAdmin = 0;
  thread.updatedAt = Date.now();
  store.addAudit('account', 'info', 'Admin', `Marked support chat for ${thread.username} as ${status}.`);
  scheduleAdminSnapshot();
  res.json({ thread });
});

app.patch('/api/admin/upgrades/:id/cards/:cardId', requireAdmin, (req: Request, res: Response) => {
  const status = req.body?.status;
  if (status !== 'pending' && status !== 'approved' && status !== 'rejected') {
    res.status(400).json({ error: 'Card status must be pending, approved, or rejected.' });
    return;
  }
  const result = store.reviewUpgradeGiftCard({
    requestId: String(req.params.id ?? ''),
    cardId: String(req.params.cardId ?? ''),
    status,
    reviewerNote: typeof req.body?.reviewerNote === 'string' ? req.body.reviewerNote : undefined,
  });
  if (!result.ok) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  sendInboxEvent(result.request.userId, {
    type: 'upgrade:updated',
    requestId: result.request.id,
    status: result.request.status,
    planId: store.getUserPlanId(result.request.userId),
  });
  const notifySockets = userSockets.get(result.request.userId);
  if (notifySockets) {
    for (const s of notifySockets) {
      safeSend(s.ws, {
        type: 'upgrade:updated',
        requestId: result.request.id,
        status: result.request.status,
        planId: store.getUserPlanId(result.request.userId),
      });
    }
  }
  scheduleAdminSnapshot();
  res.json({ ok: true, card: result.card });
});

app.post('/api/admin/upgrades/:id/resolve', requireAdmin, (req: Request, res: Response) => {
  const target = store.upgradeRequests.find((r) => r.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Upgrade request not found.' });
    return;
  }
  const decision = req.body?.decision;
  if (decision !== 'approve' && decision !== 'decline') {
    res.status(400).json({ error: 'Decision must be approve or decline.' });
    return;
  }
  const adminNote =
    typeof req.body?.adminNote === 'string'
      ? req.body.adminNote.trim().slice(0, 240)
      : '';
  target.status = decision === 'approve' ? 'approved' : 'declined';
  target.resolvedAt = Date.now();

  if (decision === 'approve') {
    const creditedUsd = store.applyOverpaymentCreditOnApproval(target);
    store.setUserPlan(target.userId, target.requestedPlan);
    const room = target.roomId ? store.rooms.get(target.roomId) : undefined;
    if (room) {
      room.planId = target.requestedPlan;
      const msg = store.makeSystemMessage(
        room.id,
        `${target.userName} upgraded to ${store.plans[target.requestedPlan].name}. Both people can reply freely.`
      );
      store.addMessageToRoom(room, msg);
      broadcastToRoom(room.id, { type: 'message:new', message: msg });
      broadcastToAdmins({ type: 'admin:room_message', message: msg });
      pushRoomState(room.id);
    }
    const creditNote = creditedUsd > 0 ? ` $${creditedUsd.toFixed(2)} overpayment added to your account credit.` : '';
    const sockets = userSockets.get(target.userId);
    if (sockets) {
      for (const s of sockets) {
        safeSend(s.ws, {
          type: 'plan:updated',
          planId: target.requestedPlan,
          message: adminNote
            ? `Approved! You are now on SafeChat ${store.plans[target.requestedPlan].name}.${creditNote} Note: ${adminNote}`
            : `Approved! You are now on SafeChat ${store.plans[target.requestedPlan].name}.${creditNote}`,
        });
      }
    }
    store.addAudit(
      'subscription',
      'info',
      'Admin',
      `Approved ${target.userName}'s upgrade to ${store.plans[target.requestedPlan].name}.${creditedUsd > 0 ? ` Credited $${creditedUsd.toFixed(2)} overpayment.` : ''}${adminNote ? ` Note: ${adminNote}` : ''}`,
      target.roomId || undefined
    );
  } else {
    const sockets = userSockets.get(target.userId);
    if (sockets) {
      for (const s of sockets) {
        safeSend(s.ws, {
          type: 'plan:updated',
          planId: store.getUserPlanId(target.userId),
          message: adminNote
            ? `Your upgrade request for ${store.plans[target.requestedPlan].name} was declined: ${adminNote}`
            : `Your upgrade request for ${store.plans[target.requestedPlan].name} was declined by the admin.`,
        });
      }
    }
    store.addAudit(
      'subscription',
      'warning',
      'Admin',
      `Declined ${target.userName}'s upgrade request for ${store.plans[target.requestedPlan].name}.${adminNote ? ` Reason: ${adminNote}` : ''}`,
      target.roomId || undefined
    );
  }

  persistence.saveUpgradeRequest(target);
  sendInboxEvent(target.userId, {
    type: 'upgrade:updated',
    requestId: target.id,
    status: target.status,
    planId: store.getUserPlanId(target.userId),
  });
  const notifySockets = userSockets.get(target.userId);
  if (notifySockets) {
    for (const s of notifySockets) {
      safeSend(s.ws, {
        type: 'upgrade:updated',
        requestId: target.id,
        status: target.status,
        planId: store.getUserPlanId(target.userId),
      });
    }
  }
  const decisionPlanName = store.plans[target.requestedPlan]?.name || target.requestedPlan;
  sendPushToUser(target.userId, {
    type: 'new_message',
    roomId: target.roomId || 'upgrade',
    title: decision === 'approve' ? 'Upgrade Approved' : 'Upgrade Update',
    body:
      decision === 'approve'
        ? `Your SafeChat ${decisionPlanName} plan is now active.${adminNote ? ` ${adminNote}` : ''}`
        : adminNote
        ? `Your ${decisionPlanName} request was declined: ${adminNote}`
        : `Your ${decisionPlanName} request was declined. Open SafeChat for details.`,
  });
  scheduleAdminSnapshot();
  res.json({ request: target });
});

app.delete('/api/admin/upgrades/:id', requireAdmin, (req: Request, res: Response) => {
  const removed = store.adminDeleteUpgradeRequest(String(req.params.id));
  if (!removed) {
    res.status(404).json({ error: 'Upgrade request not found.' });
    return;
  }
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/upgrades/clear-resolved', requireAdmin, (_req: Request, res: Response) => {
  const count = store.adminClearResolvedUpgrades();
  scheduleAdminSnapshot();
  res.json({ ok: true, removedCount: count });
});

// Global Emergency Conversation Actions (declared before /:id routes)
app.post('/api/admin/conversations/lock-all', requireAdmin, (req: Request, res: Response) => {
  const locked = Boolean(req.body?.locked);
  let count = 0;
  for (const room of store.rooms.values()) {
    room.locked = locked;
    count += 1;
    const msg = store.makeSystemMessage(
      room.id,
      locked ? 'Messaging has been paused across SafeChat.' : 'Messaging is open again.'
    );
    store.addMessageToRoom(room, msg);
    broadcastToRoom(room.id, { type: 'message:new', message: msg });
    broadcastToAdmins({ type: 'admin:room_message', message: msg });
    pushRoomState(room.id);
  }
  store.addAudit('moderation', locked ? 'critical' : 'info', 'Admin', `${locked ? 'Locked' : 'Unlocked'} all ${count} conversations.`);
  scheduleAdminSnapshot();
  res.json({ ok: true, locked, count });
});

app.post('/api/admin/conversations/broadcast-system', requireAdmin, (req: Request, res: Response) => {
  const text = sanitizeText(req.body?.text, 500);
  if (!text) {
    res.status(400).json({ error: 'Notice text cannot be empty.' });
    return;
  }
  let count = 0;
  for (const room of store.rooms.values()) {
    const msg = store.makeSystemMessage(room.id, text);
    store.addMessageToRoom(room, msg);
    broadcastToRoom(room.id, { type: 'message:new', message: msg });
    broadcastToAdmins({ type: 'admin:room_message', message: msg });
    count += 1;
  }
  store.addAudit('broadcast', 'warning', 'Admin', `Sent system notice to ${count} conversations: "${text}".`);
  scheduleAdminSnapshot();
  res.json({ ok: true, count });
});

app.patch('/api/admin/conversations/:id', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const room = store.rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const body = req.body ?? {};
  if (room.kind === 'group') {
    if (body.title !== undefined || body.description !== undefined) {
      const upd = store.updateGroupDetails(room, { title: body.title, description: body.description }, 'Admin');
      if (!upd.ok) {
        res.status(400).json({ error: upd.error });
        return;
      }
    }
    if (typeof body.inviteEnabled === 'boolean') {
      store.setGroupInviteEnabled(room, body.inviteEnabled, 'Admin');
    }
    if (body.rotateInvite === true) {
      store.rotateGroupInvite(room, 'Admin');
    }
  }
  if (isThemeId(body.theme)) {
    room.theme = body.theme;
  }
  if (typeof body.locked === 'boolean') {
    room.locked = body.locked;
  }
  if (isPlanId(body.planId)) {
    room.planId = body.planId;
  }
  store.persistRoom(room);
  pushRoomState(roomId);
  res.json({ conversation: store.getRoomPublicState(roomId) });
});

app.post('/api/admin/conversations/:id/lock', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const room = store.rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  room.locked = Boolean(req.body?.locked);
  const msg = store.makeSystemMessage(
    roomId,
    room.locked ? 'Messaging is paused for this conversation.' : 'Messaging is open again.'
  );
  store.addMessageToRoom(room, msg);
  broadcastToRoom(roomId, { type: 'message:new', message: msg });
  broadcastToAdmins({ type: 'admin:room_message', message: msg });
  pushRoomState(roomId);
  store.addAudit(
    'moderation',
    room.locked ? 'warning' : 'info',
    'Admin',
    `${room.locked ? 'Locked' : 'Unlocked'} conversation ${roomId}.`,
    roomId
  );
  res.json({ locked: room.locked });
});

app.post('/api/admin/conversations/:id/clear', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const room = store.rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  room.messages = [];
  persistence.clearRoomMessages(roomId);
  const notice = store.makeSystemMessage(roomId, 'Conversation history cleared.');
  store.addMessageToRoom(room, notice);
  pushRoomState(roomId);
  broadcastToAdmins({ type: 'admin:room_message', message: notice });
  store.addAudit('moderation', 'warning', 'Admin', `Cleared message history in ${roomId}.`, roomId);
  res.json({ ok: true });
});

app.post('/api/admin/conversations/:id/close', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const room = store.rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  disconnectRoom(roomId, 'This conversation was deleted by the administrator.');
  store.removeConversationFromAllUsers(roomId);
  const kindLabel = room.kind === 'group' ? 'group' : 'conversation';
  store.rooms.delete(roomId);
  roomSockets.delete(roomId);
  persistence.deleteRoom(roomId);
  store.addAudit(room.kind === 'group' ? 'group' : 'conversation', 'critical', 'Admin', `Deleted ${kindLabel} ${roomId}.`, roomId);
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/conversations/:id/system-message', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const room = store.rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const text = sanitizeText(req.body?.text, 500);
  if (!text) {
    res.status(400).json({ error: 'System message cannot be empty.' });
    return;
  }
  const msg = store.makeSystemMessage(roomId, text);
  store.addMessageToRoom(room, msg);
  broadcastToRoom(roomId, { type: 'message:new', message: msg });
  broadcastToAdmins({ type: 'admin:room_message', message: msg });
  store.addAudit('message', 'info', 'Admin', `Sent system notice into ${roomId}.`, roomId);
  scheduleAdminSnapshot();
  res.json({ message: msg });
});

app.post('/api/admin/conversations/:id/plan', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const room = store.rooms.get(roomId);
  const planId = req.body?.planId;
  if (!room || !isPlanId(planId)) {
    res.status(400).json({ error: 'Valid conversation and plan required.' });
    return;
  }
  room.planId = planId;
  const notice = store.makeSystemMessage(roomId, `Conversation plan updated to ${store.plans[planId].name}.`);
  store.addMessageToRoom(room, notice);
  broadcastToRoom(roomId, { type: 'message:new', message: notice });
  pushRoomState(roomId);
  store.addAudit('subscription', 'info', 'Admin', `Assigned ${store.plans[planId].name} plan to ${roomId}.`, roomId);
  res.json({ planId });
});

app.post('/api/admin/conversations/:id/members/add', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const group = store.rooms.get(roomId);
  if (!group || group.kind !== 'group') {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  let targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  if (!targetUserId && req.body?.safeNumber) {
    const profile = store.getProfileByNumber(String(req.body.safeNumber));
    if (profile) targetUserId = profile.userId;
  }
  if (!targetUserId) {
    res.status(404).json({ error: 'No registered user found with that SafeChat number or ID.' });
    return;
  }
  const result = store.addGroupMemberById(group, targetUserId, 'Admin');
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  broadcastToRoom(group.id, { type: 'message:new', message: result.message });
  broadcastToAdmins({ type: 'admin:room_message', message: result.message });
  pushRoomState(group.id);
  res.json({ ok: true, conversation: store.getRoomPublicState(group.id) });
});

app.post('/api/admin/conversations/:id/members/remove', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const group = store.rooms.get(roomId);
  if (!group || group.kind !== 'group') {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
  if (!targetUserId) {
    res.status(400).json({ error: 'Member userId is required.' });
    return;
  }
  const result = store.removeGroupMember(group, targetUserId, 'Admin');
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  disconnectUserFromRoom(targetUserId, group.id, 'You were removed from this group by an administrator.');
  broadcastToRoom(group.id, { type: 'message:new', message: result.message });
  broadcastToAdmins({ type: 'admin:room_message', message: result.message });
  pushRoomState(group.id);
  res.json({ ok: true, conversation: store.getRoomPublicState(group.id) });
});

app.patch('/api/admin/conversations/:id/messages/:messageId', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const result = store.adminEditMessage(roomId, String(req.params.messageId), req.body?.text);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  broadcastToRoom(roomId, { type: 'message:edited', message: result.message });
  broadcastToAdmins({ type: 'admin:room_message', message: result.message });
  scheduleAdminSnapshot();
  res.json({ message: result.message });
});

app.delete('/api/admin/conversations/:id/messages/:messageId', requireAdmin, (req: Request, res: Response) => {
  const roomId = normalizeConversationId(req.params.id);
  const room = store.rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const before = room.messages.length;
  room.messages = room.messages.filter((m) => m.id !== req.params.messageId);
  if (room.messages.length === before) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  persistence.deleteMessage(req.params.messageId);
  broadcastToRoom(roomId, { type: 'message:deleted', messageId: req.params.messageId });
  store.addAudit('moderation', 'warning', 'Admin', `Deleted a message in ${roomId}.`, roomId);
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

// Admin Registered Account Controls (online & offline)
app.patch('/api/admin/accounts/:userId', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const result = store.adminUpdateAccount(userId, req.body ?? {});
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  for (const room of store.rooms.values()) {
    if (room.members.has(userId) || room.memberIds.has(userId)) {
      pushRoomState(room.id);
    }
  }
  const sockets = userSockets.get(userId);
  const updatedProfile = store.getOwnerProfile(userId);
  if (updatedProfile) {
    sendInboxEvent(userId, { type: 'profile:updated', profile: updatedProfile });
    if (sockets) {
      for (const s of sockets) {
        safeSend(s.ws, { type: 'profile:updated', profile: updatedProfile });
      }
    }
  }
  const rawPlanId = req.body?.planId;
  if (sockets && isPlanId(rawPlanId)) {
    for (const s of sockets) {
      safeSend(s.ws, {
        type: 'plan:updated',
        planId: rawPlanId,
        message: `Your account plan was updated to SafeChat ${store.plans[rawPlanId].name}.`,
      });
    }
  }
  scheduleAdminSnapshot();
  res.json({ ok: true, profile: updatedProfile });
});

app.post('/api/admin/accounts/:userId/reset-password', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const result = store.adminResetPassword(userId, req.body?.newPassword);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  disconnectUser(userId, 'user:kicked', 'Your password was reset by an administrator. Please sign in again.');
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/accounts/:userId/logout', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  store.adminForceLogoutUser(userId);
  disconnectUser(userId, 'user:kicked', 'You were signed out by an administrator.');
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.get('/api/admin/accounts/:userId/detail', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const detail = store.getAdminUserDetail(userId);
  if (!detail) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  res.json({ detail });
});

app.post('/api/admin/users/:userId/credits', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const deltaUsd = Number(req.body?.deltaUsd);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
  const result = store.adjustUserCredit(userId, deltaUsd, reason, 'Admin');
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const updatedProfile = store.getOwnerProfile(userId);
  const sockets = userSockets.get(userId);
  if (sockets && updatedProfile) {
    for (const s of sockets) {
      safeSend(s.ws, { type: 'profile:updated', profile: updatedProfile });
    }
  }
  scheduleAdminSnapshot();
  res.json({
    ok: true,
    balanceUsd: result.balanceUsd,
    entry: result.entry,
    creditLedger: store.getUserCreditLedger(userId),
  });
});

app.get('/api/admin/forensics/summary', requireAdmin, (_req: Request, res: Response) => {
  res.json(store.getForensicRiskStats());
});

app.get('/api/admin/forensics/export', requireAdmin, (req: Request, res: Response) => {
  const rawFormat = String(req.query.format ?? 'csv').toLowerCase();
  const format = rawFormat === 'json' ? 'json' : 'csv';
  const rawUserId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
  const userId = rawUserId && rawUserId.length <= 120 ? rawUserId : undefined;
  const rows = store.getAllForensicRows(userId);
  const dateTag = new Date().toISOString().slice(0, 10);
  const scopeSlug = userId ? userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) : 'all-users';

  store.addAudit(
    'account',
    'info',
    'Admin',
    `Exported forensic telemetry (${format.toUpperCase()}, ${rows.length} events, scope: ${userId ? scopeSlug : 'all users'}).`
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="safechat-forensics-${scopeSlug}-${dateTag}.json"`);
    res.send(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          scope: userId ? userId : 'all',
          eventCount: rows.length,
          events: rows.map((r) => ({
            userId: r.userId,
            username: r.username,
            safeNumber: r.safeNumber,
            ...r.record,
          })),
        },
        null,
        2
      )
    );
    return;
  }
  const csv = formatForensicsCsv(rows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="safechat-forensics-${scopeSlug}-${dateTag}.csv"`);
  res.send(csv);
});

app.get('/api/admin/cookies', requireAdmin, (_req: Request, res: Response) => {
  res.json(store.getCookieAuditReport());
});

app.post('/api/admin/cookies/clear', requireAdmin, (_req: Request, res: Response) => {
  const cleared = store.clearCookieAuditLog();
  res.json({ ok: true, cleared });
});

app.get('/api/admin/cookies/export', requireAdmin, (_req: Request, res: Response) => {
  const report = store.getCookieAuditReport();
  const dateTag = new Date().toISOString().slice(0, 10);
  const csv = formatCookieAuditCsv(report.entries);
  store.addAudit('auth', 'info', 'Admin', `Exported cookie audit log (${report.entries.length} entries, CSV).`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="safechat-cookies-${dateTag}.csv"`);
  res.send(csv);
});

app.get('/api/admin/system/health', requireAdmin, (_req: Request, res: Response) => {
  const mem = process.memoryUsage();
  let activeUserSockets = 0;
  for (const set of userSockets.values()) {
    activeUserSockets += set.size;
  }
  let groupRooms = 0;
  let lockedRooms = 0;
  let cachedMessages = 0;
  for (const room of store.rooms.values()) {
    if (room.kind === 'group') groupRooms += 1;
    if (room.locked) lockedRooms += 1;
    cachedMessages += room.messages.length;
  }
  let pendingUpgrades = 0;
  for (const reqItem of store.upgradeRequests) {
    if (reqItem.status === 'pending') pendingUpgrades += 1;
  }
  const cookieSummary = store.getCookieAuditReport().summary;
  res.json({
    ok: true,
    timestamp: Date.now(),
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(process.uptime()),
    memory: {
      rssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      heapUsedMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
      heapTotalMb: Math.round((mem.heapTotal / (1024 * 1024)) * 10) / 10,
    },
    persistenceMode: persistence.isConfigured() ? 'supabase' : 'memory',
    sockets: {
      activeUsers: userSockets.size,
      activeUserSockets,
      adminStreams: adminSockets.size,
    },
    counts: {
      accounts: store.accountsByUserId.size,
      rooms: store.rooms.size,
      groupRooms,
      lockedRooms,
      cachedMessages,
      bans: store.bans.size,
      pendingUpgrades,
      auditEntries: store.auditLog.length,
    },
    cookies: cookieSummary,
    display: store.settings.display ?? DEFAULT_DISPLAY_SETTINGS,
  });
});

app.post('/api/admin/accounts/bulk', requireAdmin, (req: Request, res: Response) => {
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const action =
    body.action === 'revoke_sessions' ||
    body.action === 'ban' ||
    body.action === 'unban' ||
    body.action === 'set_plan' ||
    body.action === 'grant_credit'
      ? body.action
      : null;

  const userIds = Array.isArray(body.userIds)
    ? Array.from(
        new Set(
          body.userIds
            .filter((u): u is string => typeof u === 'string')
            .map((u) => u.trim())
            .filter((u) => u.length > 0 && u.length <= 120)
        )
      ).slice(0, 100)
    : [];

  if (!action || userIds.length === 0) {
    res.status(400).json({ error: 'Choose a valid bulk action and at least one account.' });
    return;
  }

  let planId: PlanId | null = null;
  if (action === 'set_plan') {
    if (!isPlanId(body.planId)) {
      res.status(400).json({ error: 'Select a valid subscription plan.' });
      return;
    }
    planId = body.planId;
  }

  let creditAmount = 0;
  let creditReason = '';
  if (action === 'grant_credit') {
    const rawAmount = Number(body.creditAmount);
    if (!Number.isFinite(rawAmount) || rawAmount < 1 || rawAmount > 500) {
      res.status(400).json({ error: 'Credit amount must be between $1 and $500.' });
      return;
    }
    creditAmount = Math.round(rawAmount * 100) / 100;
    creditReason = sanitizeText(body.reason, 160);
    if (!creditReason) {
      res.status(400).json({ error: 'Enter a short reason for granting credit.' });
      return;
    }
  }

  const banReason = sanitizeText(body.reason, 160) || 'Violated SafeChat rules';

  let affected = 0;
  let skipped = 0;
  const affectedRooms = new Set<string>();

  for (const userId of userIds) {
    const account = store.accountsByUserId.get(userId);
    if (!account) {
      skipped += 1;
      continue;
    }

    if (action === 'revoke_sessions') {
      store.adminForceLogoutUser(userId);
      disconnectUser(userId, 'user:kicked', 'You were signed out by an administrator.');
      affected += 1;
    } else if (action === 'ban') {
      if (store.bans.has(userId)) {
        skipped += 1;
        continue;
      }
      let userName = account.username || userId;
      for (const room of store.rooms.values()) {
        const m = room.members.get(userId);
        if (m) userName = m.name;
      }
      const ban = {
        id: store.makeSimpleId('ban'),
        userId,
        userName,
        reason: banReason,
        createdAt: Date.now(),
      };
      store.bans.set(userId, ban);
      persistence.saveBan(ban);
      disconnectUser(userId, 'user:banned', `You have been banned: ${banReason}`);
      for (const room of store.rooms.values()) {
        if (room.members.delete(userId)) {
          room.typingUserIds.delete(userId);
          affectedRooms.add(room.id);
        }
      }
      affected += 1;
    } else if (action === 'unban') {
      if (!store.bans.has(userId)) {
        skipped += 1;
        continue;
      }
      store.bans.delete(userId);
      persistence.deleteBan(userId);
      affected += 1;
    } else if (action === 'set_plan' && planId) {
      store.setUserPlan(userId, planId);
      for (const room of store.rooms.values()) {
        const member = room.members.get(userId);
        if (!member) continue;
        if (planId === 'free') {
          const hasOtherPaid = Array.from(room.members.values()).some(
            (m) => m.id !== userId && store.getUserPlanId(m.id) !== 'free'
          );
          if (!hasOtherPaid) {
            room.planId = 'free';
          }
        }
        affectedRooms.add(room.id);
      }
      const sockets = userSockets.get(userId);
      if (sockets) {
        const msg =
          planId === 'free'
            ? 'Your account is now Unsubscribed (Free).'
            : `Your account is now Subscribed (SafeChat ${store.plans[planId].name})!`;
        for (const s of sockets) {
          safeSend(s.ws, { type: 'plan:updated', planId, message: msg });
        }
      }
      affected += 1;
    } else if (action === 'grant_credit') {
      const result = store.adjustUserCredit(userId, creditAmount, creditReason, 'Admin');
      if (!result.ok) {
        skipped += 1;
        continue;
      }
      const updatedProfile = store.getOwnerProfile(userId);
      const sockets = userSockets.get(userId);
      if (sockets && updatedProfile) {
        for (const s of sockets) {
          safeSend(s.ws, { type: 'profile:updated', profile: updatedProfile });
        }
      }
      affected += 1;
    }
  }

  for (const roomId of affectedRooms) {
    pushRoomState(roomId);
  }

  if (affected > 0) {
    if (action === 'revoke_sessions') {
      store.addAudit('auth', 'warning', 'Admin', `Bulk revoked sessions for ${affected} account${affected === 1 ? '' : 's'}.`);
    } else if (action === 'ban') {
      store.addAudit('moderation', 'critical', 'Admin', `Bulk banned ${affected} account${affected === 1 ? '' : 's'} (${banReason}).`);
    } else if (action === 'unban') {
      store.addAudit('moderation', 'info', 'Admin', `Bulk unbanned ${affected} account${affected === 1 ? '' : 's'}.`);
    } else if (action === 'set_plan' && planId) {
      store.addAudit('subscription', 'info', 'Admin', `Bulk set plan to ${planId === 'free' ? 'Free' : store.plans[planId].name} for ${affected} account${affected === 1 ? '' : 's'}.`);
    } else if (action === 'grant_credit') {
      store.addAudit('subscription', 'info', 'Admin', `Bulk granted $${creditAmount.toFixed(2)} credit to ${affected} account${affected === 1 ? '' : 's'} (${creditReason}).`);
    }
    scheduleAdminSnapshot();
  }

  res.json({ ok: true, action, affected, skipped });
});

app.post('/api/admin/accounts/:userId/unlock-login', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  if (!store.adminUnlockLogin(userId)) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/accounts/:userId/clear-recovery-key', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  if (!store.adminClearRecoveryKey(userId)) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  const updatedProfile = store.getOwnerProfile(userId);
  if (updatedProfile) {
    sendInboxEvent(userId, { type: 'profile:updated', profile: updatedProfile });
    const sockets = userSockets.get(userId);
    if (sockets) {
      for (const s of sockets) {
        safeSend(s.ws, { type: 'profile:updated', profile: updatedProfile });
      }
    }
  }
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/accounts/:userId/clear-push', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const removed = store.adminClearPushSubscriptions(userId);
  scheduleAdminSnapshot();
  res.json({ ok: true, removed });
});

app.post('/api/admin/accounts/:userId/sessions/:sessionId/revoke', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const sessionId = String(req.params.sessionId ?? '').trim();
  const result = store.revokeUserSessionById(userId, sessionId);
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  store.addAudit('auth', 'warning', 'Admin', `Revoked a session for user ${userId}.`);
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/accounts/:userId/clear-strikes', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  if (!store.adminClearStrikes(userId)) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.patch('/api/admin/accounts/:userId/privacy', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const result = store.updateUserPrivacySettings(userId, req.body ?? {});
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  store.addAudit('account', 'info', 'Admin', `Updated privacy settings for ${result.profile.username}.`);
  sendInboxEvent(userId, { type: 'profile:updated', profile: result.profile });
  const sockets = userSockets.get(userId);
  if (sockets) {
    for (const s of sockets) {
      safeSend(s.ws, { type: 'profile:updated', profile: result.profile });
    }
  }
  for (const room of store.rooms.values()) {
    if (room.members.has(userId) || room.memberIds.has(userId)) {
      pushRoomState(room.id);
    }
  }
  scheduleAdminSnapshot();
  res.json({ ok: true, privacy: result.privacy });
});

app.delete('/api/admin/accounts/:userId/blocked/:targetUserId', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const targetUserId = String(req.params.targetUserId);
  const result = store.unblockUser(userId, targetUserId);
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  store.addAudit('account', 'info', 'Admin', `Removed a blocked contact from ${result.profile.username}'s block list.`);
  sendInboxEvent(userId, { type: 'profile:updated', profile: result.profile });
  const sockets = userSockets.get(userId);
  if (sockets) {
    for (const s of sockets) {
      safeSend(s.ws, { type: 'profile:updated', profile: result.profile });
    }
  }
  scheduleAdminSnapshot();
  res.json({ ok: true, blockedUsers: result.blockedUsers });
});

app.delete('/api/admin/accounts/:userId', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  disconnectUser(userId, 'user:banned', 'Your account was deleted by an administrator.');
  const affectedRooms = Array.from(store.rooms.values())
    .filter((r) => r.members.has(userId) || r.memberIds.has(userId))
    .map((r) => r.id);
  const result = store.adminDeleteAccount(userId);
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  for (const rId of affectedRooms) {
    if (store.rooms.has(rId)) pushRoomState(rId);
  }
  scheduleAdminSnapshot();
  res.json({ ok: true, username: result.username });
});

app.post('/api/admin/reports/:id/status', requireAdmin, (req: Request, res: Response) => {
  const reportId = String(req.params.id ?? '').trim();
  const rawStatus = String(req.body?.status ?? '');
  if (rawStatus !== 'open' && rawStatus !== 'resolved' && rawStatus !== 'dismissed') {
    res.status(400).json({ error: 'Invalid report status.' });
    return;
  }
  const result = store.updateSpamReportStatus(reportId, rawStatus as SpamReportStatus);
  if (!result.ok) {
    res.status(404).json({ error: result.error });
    return;
  }
  scheduleAdminSnapshot();
  res.json({ ok: true, report: result.report });
});

app.post('/api/admin/reports/clear-resolved', requireAdmin, (_req: Request, res: Response) => {
  const cleared = store.clearResolvedSpamReports();
  scheduleAdminSnapshot();
  res.json({ ok: true, cleared });
});

app.post('/api/admin/rooms/bulk', requireAdmin, (req: Request, res: Response) => {
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const action = body.action === 'lock' || body.action === 'unlock' || body.action === 'clear' ? body.action : null;
  const roomIds = Array.isArray(body.roomIds)
    ? Array.from(new Set(body.roomIds.map((r) => normalizeConversationId(String(r))).filter(Boolean))).slice(0, 100)
    : [];
  if (!action || roomIds.length === 0) {
    res.status(400).json({ error: 'Choose an action and at least one conversation.' });
    return;
  }
  let affected = 0;
  for (const rid of roomIds) {
    const room = store.rooms.get(rid);
    if (!room) continue;
    if (action === 'lock') {
      room.locked = true;
      store.persistRoom(room);
      pushRoomState(room.id);
      affected += 1;
    } else if (action === 'unlock') {
      room.locked = false;
      store.persistRoom(room);
      pushRoomState(room.id);
      affected += 1;
    } else if (action === 'clear') {
      room.messages = [];
      persistence.clearRoomMessages(room.id);
      pushRoomState(room.id);
      affected += 1;
    }
  }
  store.addAudit(
    'moderation',
    action === 'clear' ? 'warning' : 'info',
    'Admin',
    `Bulk ${action} applied to ${affected} conversation${affected === 1 ? '' : 's'}.`
  );
  scheduleAdminSnapshot();
  res.json({ ok: true, affected });
});

// Admin System Controls
app.post('/api/admin/system/force-logout-all', requireAdmin, (_req: Request, res: Response) => {
  const count = store.adminForceLogoutAllUsers();
  for (const userId of Array.from(userSockets.keys())) {
    disconnectUser(userId, 'user:kicked', 'All sessions were signed out by the administrator.');
  }
  scheduleAdminSnapshot();
  res.json({ ok: true, revokedSessions: count });
});

app.post('/api/admin/system/reset-quotas', requireAdmin, (_req: Request, res: Response) => {
  store.adminResetAllDailyQuotas();
  for (const rId of store.rooms.keys()) pushRoomState(rId);
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/system/clear-audit', requireAdmin, (_req: Request, res: Response) => {
  store.adminClearAuditLog();
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/system/revoke-other-admins', requireAdmin, (req: Request, res: Response) => {
  const token = getAdminTokenFromReq(req).token ?? '';
  const revoked = store.adminRevokeOtherAdminSessions(token);
  scheduleAdminSnapshot();
  res.json({ ok: true, revoked });
});

app.post('/api/admin/system/change-password', requireAdmin, (req: Request, res: Response) => {
  const result = store.adminChangeClaimedPassword(req.body?.newPassword);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/users/:userId/mute', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const minutes = clampNumber(req.body?.minutes, 1, 1440, 5);
  const until = Date.now() + minutes * 60_000;
  let foundName = userId;
  for (const room of store.rooms.values()) {
    const member = room.members.get(userId);
    if (member) {
      member.mutedUntil = until;
      foundName = member.name;
      pushRoomState(room.id);
    }
  }
  store.addAudit('moderation', 'warning', 'Admin', `Muted ${foundName} for ${minutes} min.`);
  scheduleAdminSnapshot();
  res.json({ ok: true, mutedUntil: until });
});

app.post('/api/admin/users/:userId/unmute', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  let foundName = userId;
  for (const room of store.rooms.values()) {
    const member = room.members.get(userId);
    if (member) {
      member.mutedUntil = null;
      foundName = member.name;
      pushRoomState(room.id);
    }
  }
  store.addAudit('moderation', 'info', 'Admin', `Unmuted ${foundName}.`);
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/users/:userId/kick', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  disconnectUser(userId, 'user:kicked', 'You were removed from the room by an administrator.');
  for (const room of store.rooms.values()) {
    if (room.members.delete(userId)) {
      room.typingUserIds.delete(userId);
      pushRoomState(room.id);
    }
  }
  store.addAudit('moderation', 'warning', 'Admin', `Kicked user ${userId}.`);
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/users/:userId/restrict', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const restricted = Boolean(req.body?.restricted);
  store.setUserRestricted(userId, restricted);
  let foundName = userId;
  for (const room of store.rooms.values()) {
    const member = room.members.get(userId);
    if (member) {
      foundName = member.name;
      if (restricted) room.typingUserIds.delete(userId);
      pushRoomState(room.id);
    }
  }
  const sockets = userSockets.get(userId);
  if (sockets) {
    for (const s of sockets) {
      if (restricted) {
        safeSend(s.ws, {
          type: 'user:error',
          code: 'RESTRICTED',
          message: 'Messaging is currently unavailable for your account.',
        });
      } else {
        safeSend(s.ws, {
          type: 'user:notice',
          tone: 'success',
          message: 'Messaging is active again.',
        });
      }
    }
  }
  store.addAudit(
    'moderation',
    restricted ? 'warning' : 'info',
    'Admin',
    `${restricted ? 'Restricted' : 'Allowed'} messaging for ${foundName}.`
  );
  scheduleAdminSnapshot();
  res.json({ ok: true, restricted });
});

app.post('/api/admin/users/:userId/plan', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const planId = req.body?.planId;
  if (!isPlanId(planId)) {
    res.status(400).json({ error: 'Invalid plan.' });
    return;
  }
  store.setUserPlan(userId, planId);
  let foundName = userId;
  for (const room of store.rooms.values()) {
    const member = room.members.get(userId);
    if (member) {
      foundName = member.name;
      if (planId === 'free') {
        // Recompute room plan if no other paid member remains in this room
        const hasOtherPaid = Array.from(room.members.values()).some(
          (m) => m.id !== userId && store.getUserPlanId(m.id) !== 'free'
        );
        if (!hasOtherPaid) {
          room.planId = 'free';
        }
      }
      pushRoomState(room.id);
    }
  }
  const sockets = userSockets.get(userId);
  if (sockets) {
    for (const s of sockets) {
      safeSend(s.ws, {
        type: 'plan:updated',
        planId,
        message:
          planId === 'free'
            ? 'Your account is now Unsubscribed (Free).'
            : `Your account is now Subscribed (SafeChat ${store.plans[planId].name})!`,
      });
    }
  }
  store.addAudit(
    'subscription',
    'info',
    'Admin',
    `Set ${foundName} to ${planId === 'free' ? 'Unsubscribed (Free)' : `Subscribed (${store.plans[planId].name})`}.`
  );
  scheduleAdminSnapshot();
  res.json({ ok: true, planId });
});

app.post('/api/admin/users/:userId/ban', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const reason = sanitizeText(req.body?.reason, 160) || 'Violated SafeChat rules';
  let userName = sanitizeText(req.body?.userName, 40) || userId;
  for (const room of store.rooms.values()) {
    const m = room.members.get(userId);
    if (m) userName = m.name;
  }
  const ban = {
    id: store.makeSimpleId('ban'),
    userId,
    userName,
    reason,
    createdAt: Date.now(),
  };
  store.bans.set(userId, ban);
  persistence.saveBan(ban);
  disconnectUser(userId, 'user:banned', `You have been banned: ${reason}`);
  for (const room of store.rooms.values()) {
    if (room.members.delete(userId)) {
      room.typingUserIds.delete(userId);
      pushRoomState(room.id);
    }
  }
  store.addAudit('moderation', 'critical', 'Admin', `Banned ${userName} (${reason}).`);
  scheduleAdminSnapshot();
  res.json({ ban });
});

app.delete('/api/admin/bans/:userId', requireAdmin, (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const removed = store.bans.get(userId);
  if (!removed) {
    res.status(404).json({ error: 'Ban not found.' });
    return;
  }
  store.bans.delete(userId);
  persistence.deleteBan(userId);
  store.addAudit('moderation', 'info', 'Admin', `Unbanned ${removed.userName}.`);
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.post('/api/admin/broadcast', requireAdmin, (req: Request, res: Response) => {
  const message = sanitizeText(req.body?.message, 240);
  if (!message) {
    res.status(400).json({ error: 'Broadcast message cannot be empty.' });
    return;
  }
  const targetRaw = req.body?.targetRoomId ? normalizeConversationId(req.body.targetRoomId) : null;
  const tone = req.body?.tone === 'warning' || req.body?.tone === 'promo' ? req.body.tone : 'info';
  store.broadcast = {
    id: store.makeSimpleId('bcast'),
    message,
    targetRoomId: targetRaw || null,
    tone,
    createdAt: Date.now(),
  };
  if (store.broadcast.targetRoomId) {
    broadcastToRoom(store.broadcast.targetRoomId, { type: 'broadcast:updated', broadcast: store.broadcast });
  } else {
    broadcastToAllUsers({ type: 'broadcast:updated', broadcast: store.broadcast });
  }
  store.addAudit(
    'broadcast',
    tone === 'warning' ? 'warning' : 'info',
    'Admin',
    `Sent broadcast${store.broadcast.targetRoomId ? ` to ${store.broadcast.targetRoomId}` : ' to all conversations'}: "${message}".`,
    store.broadcast.targetRoomId ?? undefined
  );
  scheduleAdminSnapshot();
  res.json({ broadcast: store.broadcast });
});

app.delete('/api/admin/broadcast', requireAdmin, (_req: Request, res: Response) => {
  store.broadcast = null;
  broadcastToAllUsers({ type: 'broadcast:updated', broadcast: null });
  store.addAudit('broadcast', 'info', 'Admin', 'Cleared active broadcast banner.');
  scheduleAdminSnapshot();
  res.json({ ok: true });
});

app.get('/api/admin/export', requireAdmin, (_req: Request, res: Response) => {
  const snapshot = store.getAdminSnapshot();
  const transcripts: Record<string, ChatMessage[]> = {};
  for (const [id, room] of store.rooms.entries()) {
    transcripts[id] = room.messages;
  }
  res.setHeader('Content-Disposition', 'attachment; filename="safechat-export.json"');
  res.json({ exportedAt: new Date().toISOString(), snapshot, transcripts });
});

// Unknown API route handler
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// --- HTTP Server + Dual WebSocket Upgrade Routing ---
const server = http.createServer(app);
const userWss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 * 6 });
const adminWss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

server.on('upgrade', (request, socket, head) => {
  let pathname = '';
  try {
    const parsed = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    pathname = parsed.pathname;
  } catch {
    socket.destroy();
    return;
  }

  if (pathname === '/ws') {
    const cookieToken = parseCookieValue(request.headers.cookie, SESSION_COOKIE_NAME);
    const trustedCookieToken =
      cookieToken && (!request.headers.origin || isSameOriginHeaders(request.headers)) ? cookieToken : null;
    userWss.handleUpgrade(request, socket, head, (ws) => {
      userWss.emit('connection', ws, trustedCookieToken, request);
    });
  } else if (pathname === '/ws-admin') {
    const adminCookieToken = parseCookieValue(request.headers.cookie, ADMIN_COOKIE_NAME);
    const trustedAdminCookie =
      adminCookieToken && (!request.headers.origin || isSameOriginHeaders(request.headers)) ? adminCookieToken : null;
    adminWss.handleUpgrade(request, socket, head, (ws) => {
      adminWss.emit('connection', ws, trustedAdminCookie);
    });
  } else {
    socket.destroy();
  }
});

// --- User WebSocket Handler ---
userWss.on('connection', (ws: WebSocket, cookieToken?: string | null, req?: http.IncomingMessage) => {
  let meta: UserSocketMeta | null = null;
  let inboxUserId: string | null = null;

  ws.on('message', (raw) => {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      safeSend(ws, { type: 'user:error', code: 'INVALID', message: 'Invalid JSON message.' });
      return;
    }

    const type = data.type;

    if (type === 'ping') {
      safeSend(ws, { type: 'pong', ts: Date.now() });
      return;
    }

    if (type === 'user:subscribe') {
      const rawBearer = typeof data.sessionToken === 'string' && data.sessionToken.trim() ? data.sessionToken.trim() : '';
      const sessionToken = rawBearer || (cookieToken ?? '');
      // Do not slide inactivity expiry on passive inbox subscription
      const sessionUser = store.getSessionUser(sessionToken, false);
      if (!sessionUser) {
        safeSend(ws, { type: 'user:error', code: 'UNAUTHORIZED', message: 'Your session expired. Please sign in again.' });
        ws.close(1008, 'Unauthorized');
        return;
      }
      if (inboxUserId && inboxUserId !== sessionUser.userId) {
        const prevSet = inboxSockets.get(inboxUserId);
        if (prevSet) {
          prevSet.delete(ws);
          if (prevSet.size === 0) inboxSockets.delete(inboxUserId);
        }
      }
      inboxUserId = sessionUser.userId;
      if (!inboxSockets.has(inboxUserId)) inboxSockets.set(inboxUserId, new Set());
      inboxSockets.get(inboxUserId)!.add(ws);
      safeSend(ws, {
        type: 'conversations:updated',
        conversations: store.getUserConversations(inboxUserId),
      });
      safeSend(ws, {
        type: 'config:updated',
        config: store.getPublicConfig(),
      });
      const currentProfile = store.getOwnerProfile(inboxUserId);
      if (currentProfile) {
        safeSend(ws, {
          type: 'profile:updated',
          profile: currentProfile,
        });
      }
      // Replay any active incoming call waiting for this user so reconnects never miss a ring
      const now = Date.now();
      for (const pending of pendingCalls.values()) {
        if (now - pending.createdAt >= 60_000) continue;
        if (pending.fromUserId === inboxUserId) continue;
        const targetPeerId = getDirectPeerUserId(pending.roomId, pending.fromUserId);
        if (targetPeerId === inboxUserId) {
          safeSend(ws, {
            type: 'call:incoming_inbox',
            roomId: pending.roomId,
            callKind: pending.callKind,
            fromUserId: pending.fromUserId,
            fromName: pending.fromName,
            fromColor: pending.fromColor,
            fromAvatarUrl: pending.fromAvatarUrl || '',
          });
        }
      }
      return;
    }

    if (type === 'call:decline_inbox') {
      if (!inboxUserId) return;
      const roomId = normalizeConversationId(data.roomId);
      if (!roomId) return;
      const pending = pendingCalls.get(roomId);
      if (!pending) return;
      const peerUserId = getDirectPeerUserId(roomId, pending.fromUserId);
      if (peerUserId !== inboxUserId) return;
      clearPendingCall(roomId, true);
      const rSet = roomSockets.get(roomId);
      if (rSet) {
        for (const sock of rSet) {
          if (sock.userId === pending.fromUserId && sock.ws.readyState === WebSocket.OPEN) {
            safeSend(sock.ws, {
              type: 'call:reject',
              fromUserId: inboxUserId,
              reason: 'Declined',
            });
          }
        }
      }
      return;
    }

    if (type === 'conversation:join' || type === 'room:join') {
      if (store.settings.maintenanceMode) {
        safeSend(ws, { type: 'user:error', code: 'MAINTENANCE', message: 'SafeChat is currently under maintenance. Please check back soon.' });
        return;
      }

      const rawBearer = typeof data.sessionToken === 'string' && data.sessionToken.trim() ? data.sessionToken.trim() : '';
      const sessionToken = rawBearer || (cookieToken ?? '');
      const sessionUser = store.getSessionUser(sessionToken, true);
      if (!sessionUser) {
        safeSend(ws, { type: 'user:error', code: 'UNAUTHORIZED', message: 'Your session expired. Please sign in again.' });
        ws.close(1008, 'Unauthorized');
        return;
      }

      const roomId = normalizeConversationId(data.conversationId ?? data.roomId);
      if (!roomId || !store.canUserAccessConversation(roomId, sessionUser)) {
        safeSend(ws, {
          type: 'user:error',
          code: 'FORBIDDEN',
          message: 'You do not have access to this conversation.',
        });
        return;
      }

      const userId = sessionUser.userId;
      const userName = sessionUser.username;
      const avatarColor = AVATAR_COLORS.includes(sessionUser.avatarColor)
        ? sessionUser.avatarColor
        : AVATAR_COLORS[0];

      const ban = store.isUserBanned(userId);
      if (ban) {
        safeSend(ws, { type: 'user:banned', message: `You are banned from SafeChat: ${ban.reason}` });
        ws.close(1008, 'Banned');
        return;
      }

      const roomResult = store.getOrCreateRoom(roomId, store.getUserPlanId(userId));
      if (!roomResult.ok) {
        safeSend(ws, { type: 'user:error', code: 'PAUSED', message: roomResult.error });
        return;
      }
      const { room } = roomResult;

      const existingMember = room.members.get(userId);
      if (!existingMember) {
        const cap = room.kind === 'group' ? Math.max(2, store.rateLimits.maxGroupMembers || 50) : 2;
        if (room.members.size >= cap) {
          safeSend(ws, {
            type: 'user:error',
            code: 'ROOM_FULL',
            message:
              room.kind === 'group'
                ? 'This group has reached its maximum member capacity.'
                : 'This private one on one conversation is limited to two people.',
          });
          return;
        }
        const userPlan = store.getUserPlanId(userId);
        const member: RoomMember = {
          id: userId,
          name: userName,
          safeNumber: sessionUser.safeNumber,
          avatarColor,
          avatarUrl: sessionUser.avatarUrl || '',
          planId: userPlan,
          isSubscribed: userPlan !== 'free',
          isGroupAdmin: room.kind === 'group' ? isGroupAdminOrCreator(room, userId) : undefined,
          restrictedFromMessaging: store.isUserRestricted(userId),
          online: true,
          joinedAt: Date.now(),
          lastSeenMsgId: room.messages.length > 0 ? room.messages[room.messages.length - 1].id : null,
          messagesSentToday: store.getDailyCount(userId),
          rateLimitHits: 0,
          mutedUntil: null,
          roomId,
        };
        room.members.set(userId, member);
        store.addAudit(
          room.kind === 'group' ? 'group' : 'conversation',
          'info',
          userName,
          `Opened ${room.kind === 'group' ? 'group' : 'one on one'} ${roomId}.`,
          roomId
        );
      } else {
        const userPlan = store.getUserPlanId(userId);
        existingMember.name = userName;
        existingMember.safeNumber = sessionUser.safeNumber;
        existingMember.avatarColor = avatarColor;
        existingMember.avatarUrl = sessionUser.avatarUrl || '';
        existingMember.online = true;
        existingMember.planId = userPlan;
        existingMember.isSubscribed = userPlan !== 'free';
        existingMember.isGroupAdmin = room.kind === 'group' ? isGroupAdminOrCreator(room, userId) : undefined;
        existingMember.restrictedFromMessaging = store.isUserRestricted(userId);
      }

      if (meta) removeUserSocket(meta);
      meta = { ws, userId, roomId, sessionToken };
      if (!roomSockets.has(roomId)) roomSockets.set(roomId, new Set());
      roomSockets.get(roomId)!.add(meta);
      if (!userSockets.has(userId)) userSockets.set(userId, new Set());
      userSockets.get(userId)!.add(meta);

      safeSend(ws, {
        type: 'config:updated',
        config: store.getPublicConfig(),
      });
      safeSend(ws, {
        type: 'room:joined',
        userId,
        roomId,
        room: store.getRoomPublicState(roomId, userId),
      });
      const lastOnlineAt = lastOnlineAlertByUser.get(userId) ?? 0;
      if (Date.now() - lastOnlineAt > 10 * 60 * 1000) {
        lastOnlineAlertByUser.set(userId, Date.now());
        if (req) {
          captureForensicFromReq(
            req,
            userId,
            'online',
            undefined,
            `Connected in ${roomId}`,
            ({ location, device }) => {
              const acc = store.accountsByUserId.get(userId);
              notifyAdmins({
                title: 'User Online',
                body: `${acc?.username || userId} is online from ${location} · ${device}.`,
                tab: 'users',
                roomId,
                category: 'presence',
              });
            }
          );
        } else {
          const acc = store.accountsByUserId.get(userId);
          notifyAdmins({
            title: 'User Online',
            body: `${acc?.username || userId} came online.`,
            tab: 'users',
            roomId,
            category: 'presence',
          });
        }
      }
      const pending = pendingCalls.get(roomId);
      if (pending && pending.fromUserId !== userId && Date.now() - pending.createdAt < 60_000) {
        safeSend(ws, {
          type: 'call:offer',
          callKind: pending.callKind,
          fromUserId: pending.fromUserId,
          fromName: pending.fromName,
          fromColor: pending.fromColor,
          fromAvatarUrl: pending.fromAvatarUrl,
          sdp: pending.sdp,
        });
        for (const candidate of pending.iceCandidates) {
          safeSend(ws, {
            type: 'call:ice',
            fromUserId: pending.fromUserId,
            candidate,
          });
        }
      }
      pushRoomState(roomId);
      return;
    }

    if (!meta) {
      safeSend(ws, { type: 'user:error', code: 'NOT_JOINED', message: 'Open a conversation first.' });
      return;
    }

    // Slide the 20-minute inactivity session on user activity (and disconnect if expired)
    if (!store.touchUserSession(meta.sessionToken)) {
      safeSend(ws, { type: 'user:error', code: 'UNAUTHORIZED', message: 'Your session expired due to inactivity. Please sign in again.' });
      ws.close(1008, 'Unauthorized');
      return;
    }

    const room = store.rooms.get(meta.roomId);
    const member = room?.members.get(meta.userId);
    if (!room || !member) return;

    if (type === 'message:send') {
      const kind =
        data.kind === 'image' ||
        data.kind === 'audio' ||
        data.kind === 'video' ||
        data.kind === 'file' ||
        data.kind === 'like' ||
        data.kind === 'poll'
          ? data.kind
          : 'text';
      const rawText =
        kind === 'like'
          ? '👍'
          : kind === 'image' || kind === 'video' || kind === 'file'
          ? sanitizeText(data.text, 240)
          : kind === 'audio'
          ? sanitizeText(data.text, 120)
          : sanitizeText(data.text, store.rateLimits.maxMessageLength + 10);
      const imageData = kind === 'image' && typeof data.imageData === 'string' ? data.imageData : undefined;
      const viewOnce = kind === 'image' && data.viewOnce === true ? true : undefined;
      const extraImages =
        kind === 'image' && Array.isArray(data.extraImages)
          ? data.extraImages
              .filter(
                (u): u is string =>
                  typeof u === 'string' && u.startsWith('data:image/') && u.length <= 900_000
              )
              .slice(0, 5)
          : undefined;
      const audioData = kind === 'audio' && typeof data.audioData === 'string' ? data.audioData : undefined;
      const audioDuration =
        kind === 'audio' && typeof data.audioDuration === 'number' && Number.isFinite(data.audioDuration)
          ? Math.max(0, Math.min(300, Math.round(data.audioDuration)))
          : undefined;
      const videoData = kind === 'video' && typeof data.videoData === 'string' ? data.videoData : undefined;
      const videoDuration =
        kind === 'video' && typeof data.videoDuration === 'number' && Number.isFinite(data.videoDuration)
          ? Math.max(0, Math.min(180, Math.round(data.videoDuration)))
          : undefined;
      const fileData = kind === 'file' && typeof data.fileData === 'string' ? data.fileData : undefined;
      const fileName = kind === 'file' ? sanitizeText(data.fileName, 120) || 'document' : undefined;
      const fileSize =
        kind === 'file' && typeof data.fileSize === 'number' && Number.isFinite(data.fileSize)
          ? Math.max(0, Math.min(5 * 1024 * 1024, Math.round(data.fileSize)))
          : undefined;
      const fileMime = kind === 'file' && typeof data.fileMime === 'string' ? data.fileMime.slice(0, 120) : undefined;

      const check = store.checkSendAllowed(
        room,
        member,
        kind === 'poll' ? 'text' : kind,
        rawText,
        imageData,
        {
          audioData,
          videoData,
          fileData,
        }
      );
      if (!check.ok) {
        safeSend(ws, {
          type: 'user:error',
          code: check.code,
          message: check.error,
          retryAfterMs: check.retryAfterMs,
          requiredPlan: check.requiredPlan,
          clientTempId: typeof data.clientTempId === 'string' ? data.clientTempId : undefined,
        });
        scheduleAdminSnapshot();
        return;
      }

      let replyTo: ReplyRef | undefined;
      if (data.replyTo && typeof data.replyTo === 'object') {
        const refObj = data.replyTo as Record<string, unknown>;
        if (typeof refObj.id === 'string') {
          replyTo = {
            id: refObj.id.slice(0, 80),
            senderName: sanitizeText(refObj.senderName, 36) || 'User',
            preview: sanitizeText(refObj.preview, 80),
          };
        }
      }

      if (room.kind === 'group' && store.getRoomPolicy(room.id).announcementOnly && !isGroupAdminOrCreator(room, member.id)) {
        safeSend(ws, {
          type: 'user:error',
          code: 'ANNOUNCEMENT_ONLY',
          message: 'Only group admins can send messages in announcement mode.',
          clientTempId: typeof data.clientTempId === 'string' ? data.clientTempId : undefined,
        });
        return;
      }

      const clientId = typeof data.id === 'string' && data.id.length > 0 && data.id.length <= 80 ? data.id : store.makeMessageId();
      const createdAt = Date.now();
      const timerMs = getDisappearingTimerMs(store.getEffectiveRoomTimer(room.id));
      let pollObj: ChatMessage['poll'];
      if (kind === 'poll' && data.poll && typeof data.poll === 'object') {
        const rawPoll = data.poll as Record<string, unknown>;
        const question = sanitizeText(rawPoll.question, 160);
        const rawOpts = Array.isArray(rawPoll.options) ? rawPoll.options : [];
        const options = rawOpts
          .map((opt, idx) => {
            const text = sanitizeText(typeof opt === 'string' ? opt : (opt as Record<string, unknown>)?.text, 80);
            return text ? { id: `opt_${idx + 1}`, text, votes: [] as string[] } : null;
          })
          .filter((o): o is { id: string; text: string; votes: string[] } => Boolean(o))
          .slice(0, 6);
        if (!question || options.length < 2) {
          safeSend(ws, { type: 'user:error', code: 'INVALID', message: 'A poll needs a question and at least 2 options.' });
          return;
        }
        pollObj = {
          question,
          options,
          multiSelect: rawPoll.multiSelect === true,
        };
      }
      const message: ChatMessage = {
        id: clientId,
        roomId: room.id,
        senderId: member.id,
        senderName: member.name,
        senderColor: member.avatarColor,
        senderPlan: store.getEffectivePlan(room.id, member.id).id,
        kind,
        text: kind === 'poll' && pollObj ? pollObj.question : check.finalText,
        imageData,
        extraImages: extraImages && extraImages.length > 0 ? extraImages : undefined,
        viewOnce,
        viewedBy: viewOnce ? [] : undefined,
        poll: pollObj,
        audioData,
        audioDuration,
        videoData,
        videoDuration,
        fileData,
        fileName,
        fileSize,
        fileMime,
        replyTo,
        reactions: {},
        createdAt,
        expiresAt: timerMs > 0 ? createdAt + timerMs : undefined,
        moderated: check.moderated,
      };

      const wasReplyUnlocked = store.getRoomPublicState(room.id)?.paidReplyUnlocked ?? false;
      const added = store.addMessageToRoom(room, message);
      if (added) {
        room.typingUserIds.delete(member.id);
        member.lastSeenMsgId = message.id;
        broadcastToRoom(room.id, { type: 'message:new', message });
        broadcastToRoom(room.id, { type: 'typing:updated', typingUserIds: Array.from(room.typingUserIds) });
        notifyRoomTypingInbox(room.id, member.id, member.name, false);
        broadcastToAdmins({ type: 'admin:room_message', message });
        notifyRoomParticipantsInbox(room.id);
        notifyRoomMessageInbox(message);
        const nowReplyUnlocked = store.getRoomPublicState(room.id)?.paidReplyUnlocked ?? false;
        if (!wasReplyUnlocked && nowReplyUnlocked) {
          pushRoomState(room.id);
        } else {
          scheduleAdminSnapshot();
        }
      }
      return;
    }

    if (type === 'message:view-once') {
      const messageId = typeof data.messageId === 'string' ? data.messageId : '';
      if (!messageId) return;
      const result = store.markMessageViewOnceOpened(room, messageId, member.id);
      if (!result.ok) return;
      broadcastToRoom(room.id, {
        type: 'message:view-once-opened',
        messageId,
        viewerId: member.id,
        viewedBy: result.viewedBy,
        cleared: result.cleared,
      });
      return;
    }

    if (type === 'message:vote') {
      const messageId = typeof data.messageId === 'string' ? data.messageId : '';
      const optionId = typeof data.optionId === 'string' ? data.optionId : '';
      if (!messageId || !optionId) return;
      const updated = store.votePollOption(room, messageId, optionId, member.id);
      if (updated && updated.poll) {
        broadcastToRoom(room.id, {
          type: 'message:poll-updated',
          messageId,
          poll: updated.poll,
        });
      }
      return;
    }

    if (type === 'call:reaction') {
      const allowed = ['👍', '❤️', '😂', '👏', '😮', '🎉'];
      const emoji = typeof data.emoji === 'string' && allowed.includes(data.emoji) ? data.emoji : '';
      if (!emoji) return;
      broadcastToRoom(room.id, {
        type: 'call:reaction',
        emoji,
        senderId: member.id,
        senderName: member.name,
      });
      return;
    }

    if (type === 'message:edit') {
      const messageId = typeof data.messageId === 'string' ? data.messageId : '';
      const nextText = sanitizeText(data.text, store.rateLimits.maxMessageLength);
      if (!messageId || !nextText) return;
      const msg = room.messages.find((m) => m.id === messageId);
      if (!msg || msg.kind !== 'text' || msg.deleted || msg.senderId !== member.id) {
        safeSend(ws, { type: 'user:error', code: 'FORBIDDEN', message: 'You can only edit your own text messages.' });
        return;
      }
      if (msg.text === nextText) return;
      msg.text = nextText;
      msg.editedAt = Date.now();
      persistence.saveMessage(msg);
      broadcastToRoom(room.id, { type: 'message:edited', message: msg });
      notifyRoomParticipantsInbox(room.id);
      return;
    }

    if (type === 'message:delete') {
      const messageId = typeof data.messageId === 'string' ? data.messageId : '';
      if (!messageId) return;
      const msg = room.messages.find((m) => m.id === messageId);
      if (!msg || msg.kind === 'system' || msg.senderId !== member.id) {
        safeSend(ws, { type: 'user:error', code: 'FORBIDDEN', message: 'You can only delete your own messages.' });
        return;
      }
      if (msg.deleted) return;
      msg.deleted = true;
      msg.deletedAt = Date.now();
      msg.text = 'This message was deleted';
      msg.imageData = undefined;
      msg.audioData = undefined;
      msg.audioDuration = undefined;
      msg.videoData = undefined;
      msg.videoDuration = undefined;
      msg.fileData = undefined;
      msg.fileName = undefined;
      msg.fileSize = undefined;
      msg.fileMime = undefined;
      msg.pinnedAt = undefined;
      msg.pinnedBy = undefined;
      msg.reactions = {};
      persistence.saveMessage(msg);
      broadcastToRoom(room.id, { type: 'message:deleted_soft', message: msg });
      broadcastToRoom(room.id, {
        type: 'message:pinned',
        messageId: msg.id,
        pinnedMessageId: room.messages.find((m) => m.pinnedAt && !m.deleted)?.id,
      });
      notifyRoomParticipantsInbox(room.id);
      return;
    }

    if (type === 'message:pin') {
      const messageId = typeof data.messageId === 'string' ? data.messageId : '';
      if (!messageId) return;
      const msg = room.messages.find((m) => m.id === messageId);
      if (!msg || msg.kind === 'system' || msg.deleted) return;
      const shouldPin = !msg.pinnedAt;
      for (const m of room.messages) {
        if (m.pinnedAt && m.id !== msg.id) {
          m.pinnedAt = undefined;
          m.pinnedBy = undefined;
          persistence.saveMessage(m);
        }
      }
      if (shouldPin) {
        msg.pinnedAt = Date.now();
        msg.pinnedBy = member.name;
      } else {
        msg.pinnedAt = undefined;
        msg.pinnedBy = undefined;
      }
      persistence.saveMessage(msg);
      const pinnedMessageId = shouldPin ? msg.id : undefined;
      broadcastToRoom(room.id, { type: 'message:pinned', messageId: msg.id, pinnedMessageId, pinnedBy: shouldPin ? member.name : undefined });
      return;
    }

    if (type === 'typing:set') {
      const privacy = store.getUserPrivacySettings(member.id);
      if (!privacy.typingIndicators) {
        if (room.typingUserIds.delete(member.id)) {
          broadcastToRoom(room.id, { type: 'typing:updated', typingUserIds: Array.from(room.typingUserIds) });
          notifyRoomTypingInbox(room.id, member.id, member.name, false);
        }
        return;
      }
      const isTyping = Boolean(data.isTyping);
      const changed = isTyping ? !room.typingUserIds.has(member.id) : room.typingUserIds.has(member.id);
      if (changed) {
        if (isTyping) room.typingUserIds.add(member.id);
        else room.typingUserIds.delete(member.id);
        broadcastToRoom(room.id, { type: 'typing:updated', typingUserIds: Array.from(room.typingUserIds) });
      }
      if (isTyping || changed) {
        notifyRoomTypingInbox(room.id, member.id, member.name, isTyping);
      }
      return;
    }

    if (type === 'message:react') {
      if (!store.settings.reactionsEnabled) {
        safeSend(ws, {
          type: 'user:error',
          code: 'DISABLED',
          message: 'Emoji reactions are currently turned off by the administrator.',
        });
        return;
      }
      const plan = store.getEffectivePlan(room.id, member.id);
      if (!plan.allowReactions) {
        safeSend(ws, {
          type: 'user:error',
          code: 'PLAN_FEATURE',
          message: 'Emoji reactions are disabled on your current plan.',
          requiredPlan: 'pro',
        });
        return;
      }
      const messageId = typeof data.messageId === 'string' ? data.messageId : '';
      const emoji = typeof data.emoji === 'string' ? data.emoji : '';
      if (!ALLOWED_REACTIONS.has(emoji)) return;
      const msg = room.messages.find((m) => m.id === messageId);
      if (!msg || msg.kind === 'system') return;

      const list = msg.reactions[emoji] ?? [];
      const idx = list.indexOf(member.id);
      if (idx >= 0) {
        list.splice(idx, 1);
      } else {
        list.push(member.id);
      }
      if (list.length === 0) delete msg.reactions[emoji];
      else msg.reactions[emoji] = list;

      persistence.saveMessage(msg);
      broadcastToRoom(room.id, {
        type: 'message:reactions',
        messageId: msg.id,
        reactions: msg.reactions,
      });
      return;
    }

    if (type === 'message:read') {
      const messageId = typeof data.messageId === 'string' ? data.messageId : '';
      if (!messageId) return;
      if (member.lastSeenMsgId !== messageId && room.messages.some((m) => m.id === messageId)) {
        member.lastSeenMsgId = messageId;
        if (room.kind === 'direct') {
          const readerPrivacy = store.getUserPrivacySettings(member.id);
          const peerUserId = getDirectPeerUserId(room.id, member.id);
          const peerPrivacy = peerUserId ? store.getUserPrivacySettings(peerUserId) : null;
          if (!readerPrivacy.readReceipts || (peerPrivacy && !peerPrivacy.readReceipts)) {
            return;
          }
        }
        broadcastToRoom(room.id, {
          type: 'read:updated',
          userId: member.id,
          lastSeenMsgId: messageId,
        });
      }
      return;
    }

    if (type === 'theme:update') {
      if (!store.settings.customThemesEnabled) {
        safeSend(ws, {
          type: 'user:error',
          code: 'DISABLED',
          message: 'Custom chat themes are currently turned off by the administrator.',
        });
        return;
      }
      const theme = data.theme;
      if (!isThemeId(theme)) return;
      const plan = store.getEffectivePlan(room.id, member.id);
      if (theme !== 'messenger' && !plan.allowCustomThemes) {
        safeSend(ws, {
          type: 'user:error',
          code: 'PLAN_FEATURE',
          message: `Custom chat themes are included in Standard and Plus.`,
          requiredPlan: 'pro',
        });
        return;
      }
      room.theme = theme;
      const notice = store.makeSystemMessage(
        room.id,
        `${member.name} changed the chat color to ${THEME_PRESETS.find((t) => t.id === theme)?.name ?? theme}.`
      );
      store.addMessageToRoom(room, notice);
      broadcastToRoom(room.id, { type: 'message:new', message: notice });
      pushRoomState(room.id);
      return;
    }

    // Peer to peer WebRTC call signaling strictly inside this 1 on 1 chat
    if (
      type === 'call:offer' ||
      type === 'call:answer' ||
      type === 'call:ice' ||
      type === 'call:reject' ||
      type === 'call:end'
    ) {
      const peerSet = roomSockets.get(room.id);
      if (!peerSet) return;
      const otherSockets = Array.from(peerSet).filter(
        (other) => other.userId !== member.id && other.ws.readyState === WebSocket.OPEN
      );

      if (type === 'call:offer') {
        if (room.kind === 'group') {
          safeSend(ws, {
            type: 'user:error',
            code: 'GROUP_CALL_UNSUPPORTED',
            message: 'Voice and video calls are only available in one on one conversations.',
          });
          return;
        }
        const callKind = data.callKind === 'video' ? 'video' : 'voice';
        const isIceRestart = Boolean(data.iceRestart);
        if (isIceRestart) {
          for (const other of otherSockets) {
            safeSend(other.ws, {
              type: 'call:offer',
              callKind,
              sdp: data.sdp,
              fromUserId: member.id,
              fromName: member.name,
              fromColor: member.avatarColor,
              iceRestart: true,
            });
          }
          return;
        }
        const lastCallAt = lastCallAlertByRoom.get(room.id) ?? 0;
        if (Date.now() - lastCallAt > 60_000) {
          lastCallAlertByRoom.set(room.id, Date.now());
          if (req) {
            captureForensicFromReq(req, member.id, 'call_start', undefined, `Started ${callKind} call in ${room.id}`);
          }
          notifyAdmins({
            title: `Live ${callKind === 'video' ? 'Video' : 'Voice'} Call`,
            body: `${member.name} started a ${callKind} call.`,
            tab: 'monitor',
            roomId: room.id,
            category: 'call',
          });
        }
        if (callKind === 'voice' && !store.settings.voiceCallsEnabled) {
          safeSend(ws, {
            type: 'user:error',
            code: 'DISABLED',
            message: 'Voice calls are currently turned off by the administrator.',
          });
          return;
        }
        if (callKind === 'video' && !store.settings.videoCallsEnabled) {
          safeSend(ws, {
            type: 'user:error',
            code: 'DISABLED',
            message: 'Video calls are currently turned off by the administrator.',
          });
          return;
        }
        if (room.locked || store.isUserRestricted(member.id)) {
          safeSend(ws, {
            type: 'user:error',
            code: 'RESTRICTED',
            message: 'Calling is currently unavailable.',
          });
          return;
        }
        const plan = store.getEffectivePlan(room.id, member.id);
        if (callKind === 'voice' && !plan.allowVoiceCalls) {
          safeSend(ws, {
            type: 'user:error',
            code: 'PLAN_FEATURE',
            message: 'Voice calls are included on Standard and Plus.',
            requiredPlan: 'pro',
          });
          return;
        }
        if (callKind === 'video' && !plan.allowVideoCalls) {
          safeSend(ws, {
            type: 'user:error',
            code: 'PLAN_FEATURE',
            message: 'Video calls are included on Plus.',
            requiredPlan: 'business',
          });
          return;
        }
        const peerUserId = getDirectPeerUserId(room.id, member.id);
        if (peerUserId && store.isBlockedEitherWay(member.id, peerUserId)) {
          safeSend(ws, {
            type: 'call:unavailable',
            message: 'Unable to place call.',
          });
          return;
        }
        let silenced = false;
        if (peerUserId) {
          const peerPrivacy = store.getUserPrivacySettings(peerUserId);
          const callerIsContact = store.areUsersContacts(peerUserId, member.id);
          if (!canViewByAudience(peerPrivacy.callsFrom, callerIsContact)) {
            safeSend(ws, {
              type: 'call:unavailable',
              message: 'This person is not accepting calls right now.',
            });
            return;
          }
          if (peerPrivacy.silenceUnknownCallers && !callerIsContact) {
            silenced = true;
          }
        }
        const peerInboxCount = peerUserId ? getOpenInboxCount(peerUserId) : 0;
        const peerPushCount = peerUserId ? store.getPushSubscriptions(peerUserId).length : 0;
        if (otherSockets.length === 0 && peerInboxCount === 0 && peerPushCount === 0) {
          safeSend(ws, {
            type: 'call:unavailable',
            message: 'The other person is not online right now.',
          });
          return;
        }

        // Hold active call offer briefly so answering from another chat connects seamlessly
        clearPendingCall(room.id, false);
        const timer = setTimeout(() => {
          const expired = clearPendingCall(room.id, true);
          if (expired) {
            const missedMsg: ChatMessage = {
              id: store.makeMessageId(),
              roomId: room.id,
              senderId: expired.fromUserId,
              senderName: expired.fromName,
              senderColor: expired.fromColor,
              senderPlan: store.getEffectivePlan(room.id, expired.fromUserId).id,
              kind: 'call',
              text: expired.callKind === 'video' ? 'Missed video call' : 'Missed voice call',
              callKind: expired.callKind,
              callStatus: 'missed',
              callDuration: 0,
              reactions: {},
              createdAt: Date.now(),
            };
            if (store.addMessageToRoom(room, missedMsg)) {
              broadcastToRoom(room.id, { type: 'message:new', message: missedMsg });
              notifyRoomParticipantsInbox(room.id);
            }
            const rSet = roomSockets.get(room.id);
            if (rSet) {
              for (const sock of rSet) {
                if (sock.userId === expired.fromUserId && sock.ws.readyState === WebSocket.OPEN) {
                  safeSend(sock.ws, {
                    type: 'call:unavailable',
                    message: 'No answer.',
                  });
                }
              }
            }
          }
        }, 60_000);
        pendingCalls.set(room.id, {
          roomId: room.id,
          callKind,
          fromUserId: member.id,
          fromName: member.name,
          fromColor: member.avatarColor,
          fromAvatarUrl: member.avatarUrl || '',
          sdp: data.sdp,
          iceCandidates: [],
          createdAt: Date.now(),
          timer,
        });

        const offerPayload = {
          type: 'call:offer',
          callKind,
          fromUserId: member.id,
          fromName: member.name,
          fromColor: member.avatarColor,
          fromAvatarUrl: member.avatarUrl || '',
          sdp: data.sdp,
          silenced,
        };
        for (const other of otherSockets) {
          safeSend(other.ws, offerPayload);
        }
        if (peerUserId && !silenced) {
          sendInboxEvent(peerUserId, {
            type: 'call:incoming_inbox',
            roomId: room.id,
            callKind,
            fromUserId: member.id,
            fromName: member.name,
            fromColor: member.avatarColor,
            fromAvatarUrl: member.avatarUrl || '',
          });
          // Send background Web Push so calls reach the user on another website tab or when offline/closed
          const safeAvatarUrl =
            member.avatarUrl && /^https?:\/\//i.test(member.avatarUrl) ? member.avatarUrl : '';
          sendPushToUser(peerUserId, {
            type: 'incoming_call',
            roomId: room.id,
            callKind,
            fromUserId: member.id,
            fromName: member.name,
            fromColor: member.avatarColor,
            fromAvatarUrl: safeAvatarUrl,
          });
        }
        return;
      }

      if (type === 'call:ice' && data.candidate) {
        const pending = pendingCalls.get(room.id);
        if (pending && pending.fromUserId === member.id && pending.iceCandidates.length < 30) {
          pending.iceCandidates.push(data.candidate);
        }
      }

      if (type === 'call:answer' || type === 'call:reject' || type === 'call:end') {
        const cleared = clearPendingCall(room.id, true);
        if (type === 'call:reject' || type === 'call:end') {
          const callKind = data.callKind === 'video' || cleared?.callKind === 'video' ? 'video' : 'voice';
          const durationSec =
            typeof data.durationSec === 'number' && Number.isFinite(data.durationSec)
              ? Math.max(0, Math.round(data.durationSec))
              : 0;
          const status: 'missed' | 'declined' | 'ended' =
            type === 'call:reject' ? 'declined' : durationSec > 0 ? 'ended' : 'missed';
          const shouldLog = type === 'call:reject' || durationSec > 0 || Boolean(cleared);
          if (shouldLog && room.kind === 'direct') {
            const label =
              status === 'declined'
                ? callKind === 'video'
                  ? 'Declined video call'
                  : 'Declined voice call'
                : status === 'missed'
                ? callKind === 'video'
                  ? 'Missed video call'
                  : 'Missed voice call'
                : callKind === 'video'
                ? 'Video call'
                : 'Voice call';
            const callMsg: ChatMessage = {
              id: store.makeMessageId(),
              roomId: room.id,
              senderId: member.id,
              senderName: member.name,
              senderColor: member.avatarColor,
              senderPlan: store.getEffectivePlan(room.id, member.id).id,
              kind: 'call',
              text: label,
              callKind,
              callStatus: status,
              callDuration: durationSec,
              reactions: {},
              createdAt: Date.now(),
            };
            if (store.addMessageToRoom(room, callMsg)) {
              broadcastToRoom(room.id, { type: 'message:new', message: callMsg });
              notifyRoomParticipantsInbox(room.id);
            }
          }
        }
      }

      const relayPayload: Record<string, unknown> = {
        type,
        fromUserId: member.id,
      };
      if (type === 'call:answer') relayPayload.sdp = data.sdp;
      if (type === 'call:ice') relayPayload.candidate = data.candidate;
      if (type === 'call:reject' || type === 'call:end') {
        relayPayload.reason = typeof data.reason === 'string' ? sanitizeText(data.reason, 60) : '';
      }
      for (const other of otherSockets) {
        safeSend(other.ws, relayPayload);
      }
      return;
    }
  });

  ws.on('close', () => {
    if (inboxUserId) {
      store.markUserLastSeen(inboxUserId);
      const set = inboxSockets.get(inboxUserId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) inboxSockets.delete(inboxUserId);
      }
      inboxUserId = null;
    }
    if (meta) {
      store.markUserLastSeen(meta.userId);
      removeUserSocket(meta);
      meta = null;
    }
  });
});

// --- Admin Live Monitoring WebSocket Handler ---
adminWss.on('connection', (ws: WebSocket, cookieToken?: string | null) => {
  let authed = false;
  let authTimer: ReturnType<typeof setTimeout> | null = null;

  if (cookieToken && store.isValidAdminToken(cookieToken, true)) {
    authed = true;
    adminSockets.add(ws);
    safeSend(ws, {
      type: 'admin:authed',
      snapshot: getEnrichedAdminSnapshot(),
    });
  } else {
    authTimer = setTimeout(() => {
      if (!authed) {
        ws.close(1008, 'Authentication timeout');
      }
    }, 5000);
  }

  ws.on('message', (raw) => {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    if (!authed) {
      if (data.type === 'admin:auth' && typeof data.token === 'string' && store.isValidAdminToken(data.token, true)) {
        authed = true;
        if (authTimer) {
          clearTimeout(authTimer);
          authTimer = null;
        }
        adminSockets.add(ws);
        safeSend(ws, {
          type: 'admin:authed',
          snapshot: getEnrichedAdminSnapshot(),
        });
      } else {
        safeSend(ws, { type: 'admin:error', message: 'Unauthorized.' });
        ws.close(1008, 'Unauthorized');
      }
      return;
    }

    if (data.type === 'ping') {
      safeSend(ws, { type: 'pong', ts: Date.now() });
    } else if (data.type === 'admin:request_snapshot') {
      safeSend(ws, { type: 'admin:snapshot', snapshot: getEnrichedAdminSnapshot() });
    }
  });

  ws.on('close', () => {
    if (authTimer) clearTimeout(authTimer);
    adminSockets.delete(ws);
  });
});

app.get('/api/public/inviter/:safeNumber', (req: Request, res: Response) => {
  const num = normalizeSafeNumber(String(req.params.safeNumber ?? ''));
  if (num.length !== 9) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  const uid = store.userIdBySafeNumber.get(num);
  const acc = uid ? store.accountsByUserId.get(uid) : undefined;
  if (!acc) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  const privacy = store.getUserPrivacySettings(acc.userId);
  if (privacy.allowNumberDiscovery === false) {
    res.json({ safeNumber: num, displayName: 'a friend' });
    return;
  }
  res.json({
    safeNumber: num,
    displayName: (acc.username || 'SafeChat user').slice(0, 32),
  });
});

// --- Frontend Serving (Vite Dev Middleware or Static Production dist/) ---
async function start() {
  await store.hydrateFromPersistence();
  initWebPush();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      const indexPath = path.join(distDir, 'index.html');
      const cachedHtml = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf-8') : '';
      app.use(express.static(distDir, { index: false }));

      const escapeHtmlAttr = (val: string) =>
        val
          .replaceAll('&', '&amp;')
          .replaceAll('"', '&quot;')
          .replaceAll("'", '&#39;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;');

      app.get('*', (req: Request, res: Response) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'Not found' });
          return;
        }
        if (!cachedHtml) {
          res.sendFile(indexPath);
          return;
        }
        const envAppUrl = (process.env.APP_URL ?? '').trim().replace(/\/+$/, '');
        let origin = '';
        if (envAppUrl.startsWith('https://') || envAppUrl.startsWith('http://')) {
          try {
            origin = new URL(envAppUrl).origin;
          } catch {
            origin = '';
          }
        }
        if (!origin) {
          const rawHost = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '')
            .split(',')[0]
            .trim();
          const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : '';
          const rawProto = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'https')
            .split(',')[0]
            .trim();
          const safeProto = rawProto === 'http' ? 'http' : 'https';
          if (safeHost) origin = `${safeProto}://${safeHost}`;
        }
        if (!origin) {
          res.type('html').send(cachedHtml);
          return;
        }

        const ogImageUrl = `${origin}/og-image.jpg`;
        const logoUrl = `${origin}/safechat-logo.jpg`;

        let pageTitle = 'SafeChat – Private Messaging with Your Own Number';
        let pageDescription =
          "Hey! I'm using SafeChat for private texting and calls. Grab your free 9-digit SafeChat number and chat with me.";
        let pageUrl = `${origin}/`;

        const refParam = normalizeSafeNumber(String(req.query.ref ?? req.query.number ?? ''));
        const inviteParam = String(req.query.invite ?? '').trim().slice(0, 64);

        if (refParam.length === 9) {
          const refUid = store.userIdBySafeNumber.get(refParam);
          const acc = refUid ? store.accountsByUserId.get(refUid) : undefined;
          const privacy = acc ? store.getUserPrivacySettings(acc.userId) : null;
          const inviterName =
            acc && privacy?.allowNumberDiscovery !== false
              ? (acc.username || 'a friend').slice(0, 32)
              : '';
          if (inviterName) {
            pageTitle = `Join ${inviterName} on SafeChat`;
            pageDescription = `Hey! I'm using SafeChat for private texting and calls. Get your free 9-digit SafeChat number and chat with ${inviterName}.`;
          } else {
            pageTitle = 'You are invited to SafeChat';
            pageDescription =
              "Hey! I'm using SafeChat for private texting and calls. Claim your free 9-digit SafeChat number in seconds.";
          }
          pageUrl = `${origin}/?ref=${encodeURIComponent(refParam)}`;
        } else if (inviteParam) {
          const group = Array.from(store.rooms.values()).find(
            (r) => r.kind === 'group' && r.inviteEnabled !== false && r.inviteToken === inviteParam
          );
          if (group?.title) {
            pageTitle = `Join "${group.title.slice(0, 40)}" on SafeChat`;
            pageDescription =
              'You are invited to a private SafeChat group conversation. Tap to claim your free 9-digit number and join.';
          } else {
            pageTitle = 'Group Invite – SafeChat';
            pageDescription =
              'You are invited to a private SafeChat group conversation. Tap to join in seconds.';
          }
          pageUrl = `${origin}/?invite=${encodeURIComponent(inviteParam)}`;
        }

        const safeTitle = escapeHtmlAttr(pageTitle);
        const safeDesc = escapeHtmlAttr(pageDescription);
        const safeUrl = escapeHtmlAttr(pageUrl);

        const enriched = cachedHtml
          .replace(/<title>[^<]*<\/title>/, `<title>${safeTitle}</title>`)
          .replace(
            /(<meta\s+name="description"\s+content=")[^"]*(")/,
            `$1${safeDesc}$2`
          )
          .replace(
            /(<meta\s+property="og:title"\s+content=")[^"]*(")/,
            `$1${safeTitle}$2`
          )
          .replace(
            /(<meta\s+property="og:description"\s+content=")[^"]*(")/,
            `$1${safeDesc}$2`
          )
          .replace(
            /(<meta\s+name="twitter:title"\s+content=")[^"]*(")/,
            `$1${safeTitle}$2`
          )
          .replace(
            /(<meta\s+name="twitter:description"\s+content=")[^"]*(")/,
            `$1${safeDesc}$2`
          )
          .replaceAll('content="/og-image.jpg"', `content="${ogImageUrl}"`)
          .replaceAll('content="/safechat-logo.jpg"', `content="${logoUrl}"`)
          .replaceAll('"image": "/og-image.jpg"', `"image": "${ogImageUrl}"`)
          .replace(
            '</head>',
            `    <meta property="og:url" content="${safeUrl}" />\n    <link rel="canonical" href="${safeUrl}" />\n  </head>`
          );
        res.type('html').send(enriched);
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SafeChat server listening on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start SafeChat server:', err);
  process.exit(1);
});
