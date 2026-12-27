import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_PRIVACY_SETTINGS,
  MIN_SUBSCRIPTION_TOTAL,
  type AdminForensicExportRow,
  type CookieAuditRecord,
  type PaymentMethodConfig,
  type SubscriptionPlan,
  canViewByAudience,
  classifyCookieName,
  computeCreditRedemption,
  computeForensicRiskScore,
  computeGiftCardBatchSummary,
  computeOverpaymentCredit,
  escapeCsvCell,
  filterPaymentMethodsForRegion,
  formatCookieAuditCsv,
  formatForensicsCsv,
  formatLastSeen,
  formatSafeNumber,
  getDisappearingTimerMs,
  getPlanTermQuote,
  isSensitiveCookieName,
  normalizeDisplaySettings,
  normalizeIdleTimeoutMinutes,
  normalizePrivacySettings,
  normalizeSafeNumber,
} from '../shared/types.ts';
import { isObjectStorageConfigured } from '../server/storage.ts';
import { SafeChatStore } from '../server/store.ts';
import { appendQueuedMessage } from '../src/lib/offlineQueue.ts';

test('normalizeDisplaySettings falls back safely on invalid values', () => {
  const normalized = normalizeDisplaySettings({
    textSize: 'giant',
    iconSize: 'large',
    uiDensity: 'compact',
    bubbleRadius: 'pill',
    avatarSize: 'tiny',
    fontWeightMode: 'bold',
    highContrast: true,
    reduceMotion: 'yes',
    compactChatList: true,
    showTimestamps: false,
    showAvatars: false,
    forcedThemeMode: 'dark',
    designStyle: 'emerald',
    tierWallpapersEnabled: false,
  });

  assert.equal(normalized.textSize, DEFAULT_DISPLAY_SETTINGS.textSize);
  assert.equal(normalized.iconSize, 'large');
  assert.equal(normalized.uiDensity, 'compact');
  assert.equal(normalized.bubbleRadius, 'pill');
  assert.equal(normalized.avatarSize, DEFAULT_DISPLAY_SETTINGS.avatarSize);
  assert.equal(normalized.fontWeightMode, 'bold');
  assert.equal(normalized.highContrast, true);
  assert.equal(normalized.reduceMotion, DEFAULT_DISPLAY_SETTINGS.reduceMotion);
  assert.equal(normalized.compactChatList, true);
  assert.equal(normalized.showTimestamps, false);
  assert.equal(normalized.showAvatars, false);
  assert.equal(normalized.forcedThemeMode, 'dark');
  assert.equal(normalized.designStyle, 'emerald');
  assert.equal(normalized.tierWallpapersEnabled, false);

  const fallbackStyle = normalizeDisplaySettings({ designStyle: 'neon-vaporwave', tierWallpapersEnabled: 'yes' });
  assert.equal(fallbackStyle.designStyle, 'classic');
  assert.equal(fallbackStyle.tierWallpapersEnabled, true);
});

test('normalizePrivacySettings and audience rules enforce defaults and visibility', () => {
  const p = normalizePrivacySettings({
    status: 'contacts',
    lastSeenAndOnline: 'nobody',
    readReceipts: false,
    defaultMessageTimer: '24h',
  });

  assert.equal(p.status, 'contacts');
  assert.equal(p.lastSeenAndOnline, 'nobody');
  assert.equal(p.readReceipts, false);
  assert.equal(p.defaultMessageTimer, '24h');
  assert.equal(p.profilePhoto, DEFAULT_PRIVACY_SETTINGS.profilePhoto);

  assert.equal(canViewByAudience('everyone', false), true);
  assert.equal(canViewByAudience('contacts', true), true);
  assert.equal(canViewByAudience('contacts', false), false);
  assert.equal(canViewByAudience('nobody', true), false);
});

test('safe number normalization and formatting stay consistent', () => {
  assert.equal(normalizeSafeNumber('742-819-304'), '742819304');
  assert.equal(formatSafeNumber('742819304'), '742 819 304');
  assert.equal(normalizeSafeNumber('abc123'), '123');
});

test('idle timeout and disappearing timer helpers return expected bounds', () => {
  assert.equal(normalizeIdleTimeoutMinutes(0), 0);
  assert.equal(normalizeIdleTimeoutMinutes(30), 30);
  assert.equal(normalizeIdleTimeoutMinutes(-5), null);
  assert.equal(normalizeIdleTimeoutMinutes(99999), null);
  assert.equal(getDisappearingTimerMs('off'), 0);
  assert.equal(getDisappearingTimerMs('1h'), 3_600_000);
  assert.equal(getDisappearingTimerMs('24h'), 86_400_000);
  assert.equal(getDisappearingTimerMs('7d'), 7 * 86_400_000);
});

test('object storage helper returns false when bucket env vars are unset', () => {
  const prev = process.env.SUPABASE_STORAGE_BUCKET;
  delete process.env.SUPABASE_STORAGE_BUCKET;
  assert.equal(isObjectStorageConfigured(), false);
  if (prev !== undefined) process.env.SUPABASE_STORAGE_BUCKET = prev;
});

test('filterPaymentMethodsForRegion unlocks enabled methods for USA and keeps regional locks', () => {
  const base = {
    networkOrRegion: 'Global',
    instructions: '',
    requiresProofCode: false,
    proofLabel: 'Proof',
  };
  const methods: PaymentMethodConfig[] = [
    { ...base, id: 'gc', label: 'Gift Card', type: 'gift_card', enabled: true, allowedRegions: ['us', 'europe'] },
    { ...base, id: 'btc', label: 'Bitcoin', type: 'crypto', cryptoSymbol: 'BTC', enabled: true, allowedRegions: ['us', 'europe'] },
    { ...base, id: 'eu-only', label: 'SEPA', type: 'bank_transfer', enabled: true, allowedRegions: ['europe'] },
    { ...base, id: 'bank-us', label: 'US Bank', type: 'bank_transfer', enabled: true },
    { ...base, id: 'disabled-us', label: 'Disabled', type: 'card', enabled: false, allowedRegions: ['us'] },
    { ...base, id: 'ca-only', label: 'Interac', type: 'bank_transfer', enabled: true, allowedCountries: ['CA'] },
    { ...base, id: 'card', label: 'Card', type: 'card', enabled: true, allowedRegions: ['asia', 'russia'] },
  ];

  const usIds = filterPaymentMethodsForRegion(methods, 'us', 'US').map((m) => m.id);
  assert.deepEqual(usIds, ['gc', 'btc', 'bank-us']);

  const asiaIds = filterPaymentMethodsForRegion(methods, 'asia', 'JP').map((m) => m.id);
  assert.deepEqual(asiaIds, ['card']);

  const euIds = filterPaymentMethodsForRegion(methods, 'europe', 'DE').map((m) => m.id);
  assert.deepEqual(euIds, ['gc', 'btc']);
});

test('getPlanTermQuote honors $50 minimum and gift-card-friendly tiers', () => {
  assert.equal(MIN_SUBSCRIPTION_TOTAL, 50);

  const proPlan: SubscriptionPlan = {
    id: 'pro',
    name: 'Standard',
    tagline: '',
    priceMonthly: 17,
    listPriceMonthly: 20,
    termPrices: { 3: 50, 6: 100, 12: 150 },
    dailyMessageLimit: 0,
    rateLimitMultiplier: 2,
    maxRoomSize: 2,
    allowImages: true,
    allowVoiceCalls: true,
    allowVideoCalls: true,
    allowCustomThemes: true,
    allowReactions: true,
    allowDualPhone: true,
  };

  assert.equal(getPlanTermQuote(proPlan, 3).total, 50);
  assert.equal(getPlanTermQuote(proPlan, 6).total, 100);
  assert.equal(getPlanTermQuote(proPlan, 12).total, 150);

  const plusPlan: SubscriptionPlan = {
    ...proPlan,
    id: 'business',
    name: 'Plus',
    priceMonthly: 33,
    listPriceMonthly: 40,
    termPrices: { 3: 100, 6: 150, 12: 250 },
  };
  assert.equal(getPlanTermQuote(plusPlan, 3).total, 100);
  assert.equal(getPlanTermQuote(plusPlan, 6).total, 150);
  assert.equal(getPlanTermQuote(plusPlan, 12).total, 250);
});

test('computeGiftCardBatchSummary computes shortfall, exact match, and overpayment', () => {
  const shortfall = computeGiftCardBatchSummary([{ valueUsd: 50 }], 100);
  assert.equal(shortfall.cardCount, 1);
  assert.equal(shortfall.totalDeclaredUsd, 50);
  assert.equal(shortfall.remainingUsd, 50);
  assert.equal(shortfall.overpaymentUsd, 0);
  assert.equal(shortfall.meetsTotal, false);

  const exact = computeGiftCardBatchSummary([{ valueUsd: 50 }, { valueUsd: 50 }], 100);
  assert.equal(exact.cardCount, 2);
  assert.equal(exact.totalDeclaredUsd, 100);
  assert.equal(exact.remainingUsd, 0);
  assert.equal(exact.overpaymentUsd, 0);
  assert.equal(exact.meetsTotal, true);

  const over = computeGiftCardBatchSummary([{ valueUsd: 100 }], 50);
  assert.equal(over.totalDeclaredUsd, 100);
  assert.equal(over.remainingUsd, 0);
  assert.equal(over.overpaymentUsd, 50);
  assert.equal(over.meetsTotal, true);
});

test('escapeCsvCell and formatForensicsCsv neutralize formula injection and align columns', () => {
  assert.equal(escapeCsvCell('=CMD()'), `"'=CMD()"`);
  assert.equal(escapeCsvCell('+1+2'), `"'+1+2"`);
  assert.equal(escapeCsvCell('-5'), `"'-5"`);
  assert.equal(escapeCsvCell('@SUM(A1)'), `"'@SUM(A1)"`);
  assert.equal(escapeCsvCell('hello "world"'), '"hello ""world"""');

  const row: AdminForensicExportRow = {
    userId: 'u1',
    username: '=evil',
    safeNumber: '742819304',
    record: {
      id: 'ev1',
      eventType: 'login',
      timestamp: Date.parse('2026-12-25T00:00:00.000Z'),
      ip: '1.2.3.4',
      country: 'United States',
      countryCode: 'US',
      region: 'California',
      city: 'Los Angeles',
      postal: '90001',
      timezone: 'America/Los_Angeles',
      userAgent: 'Mozilla/5.0',
      fingerprint: 'fp-123',
      platform: 'Linux',
      language: 'en-US',
      screen: '1920x1080',
      hardwareConcurrency: 8,
      deviceMemory: 16,
      note: '+note',
    },
  };

  const csv = formatForensicsCsv([row]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  const headerCols = lines[0].split(',');
  assert.ok(lines[1].includes(`"'=evil"`));
  assert.ok(lines[1].includes(`"'+note"`));
  assert.ok(headerCols.length >= 25);
});

test('appendQueuedMessage orders chronologically, deduplicates by id, and caps queue size', () => {
  let queue = appendQueuedMessage([], { id: 'm2', roomId: 'r1', payload: { text: 'second' }, createdAt: 200 }, 3);
  queue = appendQueuedMessage(queue, { id: 'm1', roomId: 'r1', payload: { text: 'first' }, createdAt: 100 }, 3);
  queue = appendQueuedMessage(queue, { id: 'm2', roomId: 'r1', payload: { text: 'second-dup' }, createdAt: 250 }, 3);
  assert.deepEqual(queue.map((q) => q.id), ['m1', 'm2']);
  assert.equal(queue[1].payload.text, 'second-dup');

  queue = appendQueuedMessage(queue, { id: 'm3', roomId: 'r1', payload: { text: 'third' }, createdAt: 300 }, 3);
  queue = appendQueuedMessage(queue, { id: 'm4', roomId: 'r1', payload: { text: 'fourth' }, createdAt: 400 }, 3);
  assert.deepEqual(queue.map((q) => q.id), ['m2', 'm3', 'm4']);
});

test('computeOverpaymentCredit calculates positive surplus safely', () => {
  assert.equal(computeOverpaymentCredit(100, 50), 50);
  assert.equal(computeOverpaymentCredit(150, 100), 50);
  assert.equal(computeOverpaymentCredit(50, 50), 0);
  assert.equal(computeOverpaymentCredit(25, 50), 0);
  assert.equal(computeOverpaymentCredit(undefined, 50), 0);
});

test('computeForensicRiskScore scores shared devices and IPs cleanly', () => {
  assert.deepEqual(computeForensicRiskScore({ sharedIpPeers: 0, sharedFingerprintPeers: 0 }), {
    score: 0,
    level: 'low',
    reasons: [],
  });

  const ipOnly = computeForensicRiskScore({ sharedIpPeers: 1, sharedFingerprintPeers: 0 });
  assert.equal(ipOnly.level, 'medium');
  assert.equal(ipOnly.score, 25);

  const both = computeForensicRiskScore({ sharedIpPeers: 2, sharedFingerprintPeers: 2 });
  assert.equal(both.level, 'high');
  assert.equal(both.score, 90);
  assert.equal(both.reasons.length, 2);
});

test('computeCreditRedemption handles exact, surplus, insufficient, and zero totals', () => {
  assert.deepEqual(computeCreditRedemption(50, 50), {
    canRedeemFull: true,
    creditToUseUsd: 50,
    remainingDueUsd: 0,
  });
  assert.deepEqual(computeCreditRedemption(125.5, 100), {
    canRedeemFull: true,
    creditToUseUsd: 100,
    remainingDueUsd: 0,
  });
  assert.deepEqual(computeCreditRedemption(30, 50), {
    canRedeemFull: false,
    creditToUseUsd: 30,
    remainingDueUsd: 20,
  });
  assert.deepEqual(computeCreditRedemption(100, 0), {
    canRedeemFull: false,
    creditToUseUsd: 0,
    remainingDueUsd: 0,
  });
  assert.deepEqual(computeCreditRedemption(-10, 50), {
    canRedeemFull: false,
    creditToUseUsd: 0,
    remainingDueUsd: 50,
  });
});

test('SafeChatStore end-to-end gift card review, overpayment credit, ledger, redemption, and forensics', () => {
  const s = new SafeChatStore();
  const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

  const alice = s.createAccount({
    fullName: 'Alice Tester',
    username: 'Alice',
    country: 'United States',
    town: 'Austin',
    dateOfBirth: '1994-05-10',
    about: 'Testing billing',
    avatarColor: '#10b981',
    password: 'StrongPassword123!',
  });
  assert.equal(alice.ok, true);
  if (!alice.ok) return;

  const bob = s.createAccount({
    fullName: 'Bob Tester',
    username: 'Bob',
    country: 'United States',
    town: 'Austin',
    dateOfBirth: '1992-08-22',
    about: 'Testing forensics',
    avatarColor: '#3b82f6',
    password: 'StrongPassword456!',
  });
  assert.equal(bob.ok, true);
  if (!bob.ok) return;

  // Submit 2 gift cards totaling $100 for a $50 Standard 3-month plan
  const created = s.createUpgradeRequest({
    userId: alice.profile.userId,
    userName: alice.profile.username,
    roomId: 'ROOM01',
    requestedPlan: 'pro',
    durationMonths: 3,
    paymentMethodId: 'gift-card',
    proofCode: '',
    giftCards: [
      { brand: 'apple', valueUsd: 50, cardFrontImage: samplePng, cardBackImage: samplePng, receiptImage: samplePng },
      { brand: 'steam', valueUsd: 50, cardFrontImage: samplePng, cardBackImage: samplePng, receiptImage: samplePng },
    ],
    giftCardPolicyAccepted: true,
    note: 'Multi-card test',
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.request.quotedTotalUsd, 50);
  assert.equal(created.request.declaredTotalUsd, 100);
  assert.equal(created.request.giftCards?.length, 2);

  // Admin rejects second card with reason
  const card2Id = created.request.giftCards![1].id;
  const rejected = s.reviewUpgradeGiftCard({
    requestId: created.request.id,
    cardId: card2Id,
    status: 'rejected',
    reviewerNote: 'Blurry receipt photo',
  });
  assert.equal(rejected.ok, true);
  assert.equal(created.request.giftCards![1].status, 'rejected');

  // User resubmits replacement for rejected card
  const resub = s.resubmitUpgradeGiftCards({
    requestId: created.request.id,
    userId: alice.profile.userId,
    cards: [
      {
        id: card2Id,
        brand: 'steam',
        valueUsd: 50,
        cardFrontImage: samplePng,
        cardBackImage: samplePng,
        receiptImage: samplePng,
      },
    ],
  });
  assert.equal(resub.ok, true);
  if (resub.ok) assert.equal(resub.replacedCount, 1);
  assert.equal(created.request.giftCards![1].status, 'pending');

  // Overpayment auto-credits $50 exactly once (double-call guarded)
  const creditedFirst = s.applyOverpaymentCreditOnApproval(created.request);
  assert.equal(creditedFirst, 50);
  assert.equal(s.applyOverpaymentCreditOnApproval(created.request), 0);
  assert.equal(s.getUserCreditBalance(alice.profile.userId), 50);

  // Manual credit adjustment requires reason and updates ledger
  const noReason = s.adjustUserCredit(alice.profile.userId, 10, '   ', 'Admin');
  assert.equal(noReason.ok, false);
  const added = s.adjustUserCredit(alice.profile.userId, 20, 'Loyalty bonus', 'Admin');
  assert.equal(added.ok, true);
  assert.equal(s.getUserCreditBalance(alice.profile.userId), 70);
  const deducted = s.adjustUserCredit(alice.profile.userId, -20, 'Correction', 'Admin');
  assert.equal(deducted.ok, true);
  assert.equal(s.getUserCreditBalance(alice.profile.userId), 50);

  // Credit redemption fails when insufficient ($100 needed, $50 available)
  const insufficient = s.redeemCreditForUpgrade({
    userId: alice.profile.userId,
    requestedPlan: 'pro',
    durationMonths: 6,
  });
  assert.equal(insufficient.ok, false);

  // Credit redemption succeeds when full credit covers plan ($50 needed, $50 available)
  const redeemed = s.redeemCreditForUpgrade({
    userId: alice.profile.userId,
    requestedPlan: 'pro',
    durationMonths: 3,
  });
  assert.equal(redeemed.ok, true);
  if (redeemed.ok) {
    assert.equal(redeemed.balanceUsd, 0);
    assert.equal(redeemed.planId, 'pro');
  }
  assert.equal(s.getUserCreditBalance(alice.profile.userId), 0);
  assert.equal(s.getUserCreditLedger(alice.profile.userId).length, 4);

  // Duplicate forensic link detection catches shared IP and device fingerprint
  s.recordUserForensic(alice.profile.userId, {
    eventType: 'register',
    timestamp: Date.now(),
    ip: '198.51.100.42',
    country: 'United States',
    countryCode: 'US',
    region: 'Texas',
    city: 'Austin',
    postal: '78701',
    timezone: 'America/Chicago',
    userAgent: 'TestAgent/1.0',
    fingerprint: 'fp-shared-abc',
  });
  const dupes = s.findDuplicateForensicLinks(bob.profile.userId, '198.51.100.42', 'fp-shared-abc');
  assert.deepEqual(dupes.sharedIpUsernames, ['Alice']);
  assert.deepEqual(dupes.sharedFpUsernames, ['Alice']);

  const clean = s.findDuplicateForensicLinks(bob.profile.userId, '203.0.113.9', 'fp-unique-xyz');
  assert.deepEqual(clean.sharedIpUsernames, []);
  assert.deepEqual(clean.sharedFpUsernames, []);

  // Verify admin detail exposes credit balance and ledger
  const detail = s.getAdminUserDetail(alice.profile.userId);
  assert.ok(detail);
  assert.equal(detail.account.creditBalanceUsd, 0);
  assert.equal(detail.creditLedger?.length, 4);
});

test('formatLastSeen handles online, never, relative minutes/hours/days, and dates', () => {
  const now = Date.parse('2026-12-27T12:00:00.000Z');
  assert.equal(formatLastSeen(now - 5 * 60_000, true, now), 'Online now');
  assert.equal(formatLastSeen(undefined, false, now), 'Never');
  assert.equal(formatLastSeen(0, false, now), 'Never');
  assert.equal(formatLastSeen(now - 20_000, false, now), 'Just now');
  assert.equal(formatLastSeen(now - 5 * 60_000, false, now), '5m ago');
  assert.equal(formatLastSeen(now - 2 * 3_600_000, false, now), '2h ago');
  assert.equal(formatLastSeen(now - 26 * 3_600_000, false, now), 'Yesterday');
  assert.equal(formatLastSeen(now - 3 * 86_400_000, false, now), '3d ago');
  const older = formatLastSeen(now - 20 * 86_400_000, false, now);
  assert.ok(older.includes('Dec') && older.includes('7'));
});

test('cookie audit helpers classify names, flag sensitive cookies, and neutralize CSV formulas', () => {
  assert.equal(isSensitiveCookieName('safechat_session'), true);
  assert.equal(isSensitiveCookieName('safechat_admin_session'), true);
  assert.equal(isSensitiveCookieName('csrf_token'), true);
  assert.equal(isSensitiveCookieName('safechat_consent'), false);
  assert.equal(isSensitiveCookieName('theme_pref'), false);

  assert.equal(classifyCookieName('safechat_admin_session'), 'admin_auth');
  assert.equal(classifyCookieName('safechat_session'), 'session');
  assert.equal(classifyCookieName('safechat_consent'), 'consent');
  assert.equal(classifyCookieName('theme_pref'), 'preference');
  assert.equal(classifyCookieName('_ga_123'), 'analytics');
  assert.equal(classifyCookieName('custom_flag'), 'other');

  const sample: CookieAuditRecord = {
    id: 'ck1',
    timestamp: Date.parse('2026-12-27T12:00:00.000Z'),
    action: 'received',
    cookieName: 'safechat_session',
    category: 'session',
    redacted: true,
    valuePreview: '[REDACTED]',
    valueLength: 48,
    valueFingerprint: 'a1b2c3d4',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    userId: 'u1',
    username: '=admin',
    ip: '198.51.100.1',
    method: 'GET',
    path: '/api/me',
    note: '+check',
  };

  const csv = formatCookieAuditCsv([sample]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes('[REDACTED]'));
  assert.ok(lines[1].includes('a1b2c3d4'));
  assert.ok(lines[1].includes(`"'=admin"`));
  assert.ok(lines[1].includes(`"'+check"`));
});

test('SafeChatStore tracks user lastSeenAt and deduplicates redacted cookie audit events', () => {
  const s = new SafeChatStore();
  const alice = s.createAccount({
    fullName: 'Alice Seen',
    username: 'AliceSeen',
    country: 'United States',
    town: 'Austin',
    dateOfBirth: '1994-05-10',
    about: 'Testing last seen',
    avatarColor: '#10b981',
    password: 'StrongPassword123!',
  });
  assert.equal(alice.ok, true);
  if (!alice.ok) return;

  const t1 = Date.now() + 5000;
  s.markUserLastSeen(alice.profile.userId, t1);
  // Older timestamp should not regress lastSeen
  s.markUserLastSeen(alice.profile.userId, t1 - 10_000);
  const snap = s.getAdminSnapshot();
  const acc = snap.accounts.find((a) => a.userId === alice.profile.userId);
  assert.ok(acc);
  assert.equal(acc.lastSeenAt, t1);

  const baseEvent = {
    action: 'received' as const,
    cookieName: 'safechat_session',
    category: 'session' as const,
    redacted: true,
    valuePreview: '[REDACTED]',
    valueLength: 44,
    valueFingerprint: 'deadbeef',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    userId: alice.profile.userId,
    username: alice.profile.username,
    ip: '198.51.100.10',
    method: 'GET',
    path: '/api/me',
  };

  const first = s.recordCookieAudit({ ...baseEvent, timestamp: t1 });
  const duplicate = s.recordCookieAudit({ ...baseEvent, timestamp: t1 + 10_000 });
  const afterWindow = s.recordCookieAudit({ ...baseEvent, timestamp: t1 + 35_000 });
  const consentSet = s.recordCookieAudit({
    action: 'set',
    cookieName: 'safechat_consent',
    category: 'consent',
    redacted: false,
    valuePreview: 'accepted',
    valueLength: 8,
    httpOnly: false,
    secure: true,
    sameSite: 'Lax',
    ip: '198.51.100.10',
    method: 'POST',
    path: '/api/consent/accept',
    timestamp: t1 + 1000,
  });

  assert.ok(first);
  assert.equal(duplicate, null);
  assert.ok(afterWindow);
  assert.ok(consentSet);

  const report = s.getCookieAuditReport();
  assert.equal(report.summary.totalEvents, 3);
  assert.equal(report.summary.uniqueCookieNames, 2);
  assert.equal(report.summary.redactedAuthEvents, 2);
  assert.equal(report.summary.consentEvents, 1);
  assert.equal(report.summary.rejectedOriginEvents, 0);
  const sessStat = report.summary.byName.find((x) => x.cookieName === 'safechat_session');
  assert.ok(sessStat);
  assert.equal(sessStat.count, 2);
  assert.equal(sessStat.redactedCount, 2);

  const cleared = s.clearCookieAuditLog();
  assert.equal(cleared, 3);
  assert.equal(s.getCookieAuditReport().summary.totalEvents, 0);
});

