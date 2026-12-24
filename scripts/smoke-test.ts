import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_PRIVACY_SETTINGS,
  canViewByAudience,
  formatSafeNumber,
  getDisappearingTimerMs,
  normalizeDisplaySettings,
  normalizeIdleTimeoutMinutes,
  normalizePrivacySettings,
  normalizeSafeNumber,
} from '../shared/types.ts';
import { isObjectStorageConfigured } from '../server/storage.ts';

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
