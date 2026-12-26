import { useState } from 'react';
import { Bell, Check, Eye, Image as ImageIcon, MessageSquare, Palette, Phone, RotateCcw, Video } from 'lucide-react';
import type { DisplaySettings, PlanId } from '../../shared/types';
import {
  DEFAULT_DISPLAY_SETTINGS,
  DESIGN_STYLE_PRESETS,
  normalizeDisplaySettings,
} from '../../shared/types';
import { TIER_WALLPAPER_LIST, getTierWallpaperStyle } from '../lib/wallpapers';
import { Avatar } from './Avatar';

interface DisplaySettingsTabProps {
  display: DisplaySettings | undefined;
  onApply: (next: DisplaySettings, label?: string) => void;
}

function SegmentedGroup<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#F0F2F5]">{label}</span>
        {hint && <span className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{hint}</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={`min-h-[34px] flex-1 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                active
                  ? 'border-[#0084FF] bg-[#0084FF] text-white'
                  : 'border-[#E4E6EB] bg-[#F5F6F8] text-[#1C1E21] hover:bg-[#E8EAEE] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-[#D1D5DB] dark:hover:bg-[#252A34]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-3 py-2 text-left transition-colors hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:bg-[#1A1E26] dark:hover:bg-[#222732]"
    >
      <span className="text-xs font-semibold text-[#1C1E21] dark:text-[#F0F2F5]">{label}</span>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[#0084FF]' : 'bg-[#CBD5E1] dark:bg-[#3A404D]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}

export function DisplaySettingsTab({ display: rawDisplay, onApply }: DisplaySettingsTabProps) {
  const display = normalizeDisplaySettings(rawDisplay, DEFAULT_DISPLAY_SETTINGS);
  const [previewTier, setPreviewTier] = useState<PlanId>('free');
  const [previewDarkToggle, setPreviewDarkToggle] = useState(false);

  const updateDisplay = (partial: Partial<DisplaySettings>, label?: string) =>
    onApply({ ...display, ...partial }, label);

  const effectivePreviewDark =
    display.forcedThemeMode === 'dark'
      ? true
      : display.forcedThemeMode === 'light'
        ? false
        : previewDarkToggle;

  const activeStylePreset =
    DESIGN_STYLE_PRESETS.find((s) => s.id === display.designStyle) ?? DESIGN_STYLE_PRESETS[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-[#1C1E21] dark:text-white">
            User display &amp; design styles
          </h2>
          <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
            Switch SafeChat between 3 distinct looks and preview tier wallpapers live without affecting Admin Control.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onApply(DEFAULT_DISPLAY_SETTINGS, 'Display reset to defaults.')}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E4E6EB] bg-[#F5F6F8] px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#E8EAEE] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-[#F0F2F5] dark:hover:bg-[#252A34]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() =>
              onApply(
                {
                  ...DEFAULT_DISPLAY_SETTINGS,
                  designStyle: display.designStyle,
                  tierWallpapersEnabled: display.tierWallpapersEnabled,
                  textSize: 'large',
                  iconSize: 'large',
                  avatarSize: 'large',
                  uiDensity: 'spacious',
                  fontWeightMode: 'medium',
                  highContrast: true,
                },
                'Easy read preset applied.'
              )
            }
            className="min-h-[36px] rounded-lg border border-[#0084FF]/30 bg-[#EBF5FF] px-3 text-xs font-semibold text-[#0066CC] hover:bg-[#DCEEFF] dark:border-[#0084FF]/40 dark:bg-[#0D2540] dark:text-[#60A5FA]"
          >
            Easy read
          </button>
          <button
            type="button"
            onClick={() =>
              onApply(
                {
                  ...DEFAULT_DISPLAY_SETTINGS,
                  designStyle: display.designStyle,
                  tierWallpapersEnabled: display.tierWallpapersEnabled,
                  textSize: 'compact',
                  iconSize: 'small',
                  avatarSize: 'small',
                  uiDensity: 'compact',
                  compactChatList: true,
                },
                'Compact preset applied.'
              )
            }
            className="min-h-[36px] rounded-lg border border-[#E4E6EB] bg-white px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#F5F6F8] dark:border-[#2A2E35] dark:bg-[#14171D] dark:text-[#F0F2F5] dark:hover:bg-[#1C1F26]"
          >
            Compact
          </button>
        </div>
      </div>

      {/* 3 Switchable SafeChat Design Styles */}
      <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-[#0084FF]" />
            <div>
              <h3 className="text-sm font-bold text-[#1C1E21] dark:text-white">SafeChat design style</h3>
              <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                Applies globally across Home, sidebar, headers, bubbles, and composer while keeping all structure and logic intact.
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-[#65676B] dark:text-[#A0A6AE]">
            Active: {activeStylePreset.name}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {DESIGN_STYLE_PRESETS.map((preset) => {
            const active = display.designStyle === preset.id;
            const canvas = effectivePreviewDark ? preset.canvasDark : preset.canvasLight;
            const surface = effectivePreviewDark ? preset.surfaceDark : preset.surfaceLight;
            const accent = effectivePreviewDark ? preset.accentDark : preset.accentLight;
            const bubbleIn = effectivePreviewDark ? preset.bubbleInDark : preset.bubbleInLight;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => updateDisplay({ designStyle: preset.id }, `Design style: ${preset.name}`)}
                className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                  active
                    ? 'border-[#0084FF] ring-2 ring-[#0084FF]/25'
                    : 'border-[#E4E6EB] hover:border-[#94A3B8] dark:border-[#2A2E35] dark:hover:border-[#475569]'
                }`}
              >
                {/* Miniature UI swatch */}
                <div
                  className="flex h-24 w-full flex-col justify-between p-2.5"
                  style={{ backgroundColor: canvas }}
                >
                  <div
                    className="flex items-center justify-between rounded-md px-2 py-1"
                    style={{ backgroundColor: surface }}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: accent }} />
                      <span
                        className="h-1.5 w-10 rounded-full opacity-35"
                        style={{ backgroundColor: effectivePreviewDark ? '#F8FAFC' : '#0F172A' }}
                      />
                    </span>
                    <span
                      className="h-1.5 w-5 rounded-full opacity-25"
                      style={{ backgroundColor: effectivePreviewDark ? '#F8FAFC' : '#0F172A' }}
                    />
                  </div>
                  <div className="space-y-1.5 px-0.5">
                    <div
                      className="h-4 w-28 rounded-lg"
                      style={{ backgroundColor: bubbleIn, border: '1px solid rgba(128,128,128,0.18)' }}
                    />
                    <div className="flex justify-end">
                      <div className="h-4 w-20 rounded-lg" style={{ backgroundColor: accent }} />
                    </div>
                  </div>
                </div>

                {/* Label & description */}
                <div className="flex flex-1 items-start justify-between gap-2 border-t border-[#E4E6EB] bg-white p-3 dark:border-[#2A2E35] dark:bg-[#14171D]">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1C1E21] dark:text-white">{preset.name}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#65676B] dark:text-[#A0A6AE]">
                      {preset.subtitle}
                    </p>
                  </div>
                  {active && (
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0084FF] text-white">
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tier-based custom wallpapers gallery */}
      <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-[#0084FF]" />
            <div>
              <h3 className="text-sm font-bold text-[#1C1E21] dark:text-white">Tier-based chat wallpapers</h3>
              <p className="text-[11px] text-[#65676B] dark:text-[#A0A6AE]">
                Each plan gets its own clean, text-free backdrop automatically matched to Light and Dark mode.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={display.tierWallpapersEnabled}
            onClick={() =>
              updateDisplay(
                { tierWallpapersEnabled: !display.tierWallpapersEnabled },
                !display.tierWallpapersEnabled ? 'Tier wallpapers enabled.' : 'Tier wallpapers turned off.'
              )
            }
            className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-[#E4E6EB] bg-[#F8F9FB] px-3 text-xs font-semibold text-[#1C1E21] hover:bg-[#F0F2F5] dark:border-[#2A2E35] dark:bg-[#1A1E26] dark:text-[#F0F2F5] dark:hover:bg-[#222732]"
          >
            <span>{display.tierWallpapersEnabled ? 'Enabled' : 'Disabled'}</span>
            <span
              className={`relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full transition-colors ${
                display.tierWallpapersEnabled ? 'bg-[#0084FF]' : 'bg-[#CBD5E1] dark:bg-[#3A404D]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                  display.tierWallpapersEnabled ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {TIER_WALLPAPER_LIST.map((wp) => {
            const selected = previewTier === wp.planId;
            return (
              <button
                key={wp.planId}
                type="button"
                onClick={() => setPreviewTier(wp.planId)}
                className={`overflow-hidden rounded-xl border text-left transition-all ${
                  selected
                    ? 'border-[#0084FF] ring-2 ring-[#0084FF]/25'
                    : 'border-[#E4E6EB] hover:border-[#94A3B8] dark:border-[#2A2E35] dark:hover:border-[#475569]'
                } ${display.tierWallpapersEnabled ? '' : 'opacity-50'}`}
              >
                <div
                  className="h-28 w-full bg-cover bg-center"
                  style={getTierWallpaperStyle(wp.planId, effectivePreviewDark, true)}
                />
                <div className="flex items-center justify-between gap-2 border-t border-[#E4E6EB] px-3 py-2 dark:border-[#2A2E35]">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1C1E21] dark:text-white">{wp.label}</p>
                    <p className="truncate text-[11px] text-[#65676B] dark:text-[#A0A6AE]">{wp.subtitle}</p>
                  </div>
                  {selected && (
                    <span className="text-[11px] font-semibold text-[#0084FF]">Previewing</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="space-y-4 rounded-xl border border-[#E4E6EB] bg-white p-4 xl:col-span-7 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <SegmentedGroup
            label="Text size"
            value={display.textSize}
            options={[
              { value: 'compact', label: 'Compact' },
              { value: 'normal', label: 'Normal' },
              { value: 'large', label: 'Large' },
              { value: 'xlarge', label: 'XL' },
            ]}
            onChange={(textSize) => updateDisplay({ textSize }, `Text size: ${textSize}`)}
          />

          <SegmentedGroup
            label="Icon size"
            value={display.iconSize}
            options={[
              { value: 'small', label: 'Small' },
              { value: 'normal', label: 'Normal' },
              { value: 'large', label: 'Large' },
            ]}
            onChange={(iconSize) => updateDisplay({ iconSize }, `Icon size: ${iconSize}`)}
          />

          <SegmentedGroup
            label="Avatar size"
            value={display.avatarSize}
            options={[
              { value: 'small', label: 'Small' },
              { value: 'normal', label: 'Normal' },
              { value: 'large', label: 'Large' },
            ]}
            onChange={(avatarSize) => updateDisplay({ avatarSize }, `Avatar size: ${avatarSize}`)}
          />

          <SegmentedGroup
            label="UI density"
            value={display.uiDensity}
            options={[
              { value: 'compact', label: 'Compact' },
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'spacious', label: 'Spacious' },
            ]}
            onChange={(uiDensity) => updateDisplay({ uiDensity }, `Density: ${uiDensity}`)}
          />

          <SegmentedGroup
            label="Message bubbles"
            value={display.bubbleRadius}
            options={[
              { value: 'sharp', label: 'Sharp' },
              { value: 'rounded', label: 'Rounded' },
              { value: 'pill', label: 'Pill' },
            ]}
            onChange={(bubbleRadius) => updateDisplay({ bubbleRadius }, `Bubbles: ${bubbleRadius}`)}
          />

          <SegmentedGroup
            label="Text weight"
            value={display.fontWeightMode}
            options={[
              { value: 'normal', label: 'Normal' },
              { value: 'medium', label: 'Medium' },
              { value: 'bold', label: 'Bold' },
            ]}
            onChange={(fontWeightMode) => updateDisplay({ fontWeightMode }, `Weight: ${fontWeightMode}`)}
          />

          <SegmentedGroup
            label="Theme mode"
            hint={display.forcedThemeMode === 'user' ? 'Users pick' : 'Forced globally'}
            value={display.forcedThemeMode}
            options={[
              { value: 'user', label: 'User choice' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
            onChange={(forcedThemeMode) => updateDisplay({ forcedThemeMode }, `Theme: ${forcedThemeMode}`)}
          />

          <div className="border-t border-[#E4E6EB] pt-3 dark:border-[#2A2E35]">
            <p className="mb-2 text-xs font-semibold text-[#1C1E21] dark:text-[#F0F2F5]">
              Visibility &amp; accessibility
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <ToggleRow
                label="High contrast"
                checked={display.highContrast}
                onToggle={() => updateDisplay({ highContrast: !display.highContrast })}
              />
              <ToggleRow
                label="Reduce motion"
                checked={display.reduceMotion}
                onToggle={() => updateDisplay({ reduceMotion: !display.reduceMotion })}
              />
              <ToggleRow
                label="Compact chat list"
                checked={display.compactChatList}
                onToggle={() => updateDisplay({ compactChatList: !display.compactChatList })}
              />
              <ToggleRow
                label="Show timestamps"
                checked={display.showTimestamps}
                onToggle={() => updateDisplay({ showTimestamps: !display.showTimestamps })}
              />
              <ToggleRow
                label="Show avatars"
                checked={display.showAvatars}
                onToggle={() => updateDisplay({ showAvatars: !display.showAvatars })}
              />
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#E4E6EB] bg-white p-4 xl:col-span-5 dark:border-[#2A2E35] dark:bg-[#14171D]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Eye className="h-4 w-4 text-[#0084FF]" />
              <h3 className="text-sm font-bold text-[#1C1E21] dark:text-white">Live preview</h3>
            </div>
            <div className="flex items-center gap-1.5">
              {display.forcedThemeMode === 'user' && (
                <button
                  type="button"
                  onClick={() => setPreviewDarkToggle((d) => !d)}
                  className="rounded-md border border-[#E4E6EB] bg-[#F5F6F8] px-2 py-1 text-[11px] font-semibold text-[#1C1E21] hover:bg-[#E8EAEE] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-[#E5E7EB]"
                >
                  {previewDarkToggle ? 'Dark' : 'Light'}
                </button>
              )}
              <span className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">
                {activeStylePreset.name} · {TIER_WALLPAPER_LIST.find((w) => w.planId === previewTier)?.label}
              </span>
            </div>
          </div>

          <div
            className="sc-user-root sc-canvas sc-border overflow-hidden rounded-xl border"
            data-sc-style={display.designStyle}
            data-sc-preview-dark={String(effectivePreviewDark)}
            data-sc-text={display.textSize}
            data-sc-icons={display.iconSize}
            data-sc-avatars={display.avatarSize}
            data-sc-show-avatars={String(display.showAvatars)}
            data-sc-show-timestamps={String(display.showTimestamps)}
            data-sc-weight={display.fontWeightMode}
            data-sc-radius={display.bubbleRadius}
            data-sc-density={display.uiDensity}
            data-sc-compact-list={String(display.compactChatList)}
            data-sc-contrast={display.highContrast ? 'high' : 'normal'}
            data-sc-motion={display.reduceMotion ? 'reduced' : 'normal'}
          >
            <div className="sc-surface-header sc-border flex items-center justify-between border-b px-3 py-2.5 backdrop-blur-sm">
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar name="Maya Lin" color={effectivePreviewDark ? activeStylePreset.accentDark : activeStylePreset.accentLight} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">Maya Lin</p>
                  <p className="text-xs text-[#16A34A]">Online</p>
                </div>
              </div>
              <div className="sc-accent-text flex items-center gap-1.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full">
                  <Phone className="h-4 w-4" />
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-full">
                  <Video className="h-4 w-4" />
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-full">
                  <Bell className="h-4 w-4" />
                </span>
              </div>
            </div>

            <div
              className="space-y-2.5 px-3 py-5"
              style={getTierWallpaperStyle(previewTier, effectivePreviewDark, display.tierWallpapersEnabled)}
            >
              <div className="flex justify-center">
                <span className="sc-date-chip rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                  Today
                </span>
              </div>
              <div className="safechat-msg-enter flex justify-start">
                <div className="sc-bubble-in max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-2xs">
                  <p>Are we still meeting at 6?</p>
                  <span className="sc-timestamp mt-0.5 block text-xs opacity-65">5:42 PM</span>
                </div>
              </div>
              <div className="safechat-msg-enter flex justify-end">
                <div className="sc-accent-bg max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-xs">
                  <p>Yes, see you then!</p>
                  <span className="sc-timestamp mt-0.5 block text-right text-xs opacity-85">5:43 PM</span>
                </div>
              </div>
            </div>

            <aside className="sc-surface sc-border border-t">
              <ul className="divide-y divide-[#E4E6EB]/50 dark:divide-[#2A2E35]/60">
                <li>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
                  >
                    <Avatar name="Alex Reid" color="#7C3AED" size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold">Alex Reid</span>
                        <time className="text-xs opacity-60">2m</time>
                      </div>
                      <p className="truncate text-xs opacity-70">Sent the photos</p>
                    </div>
                    <MessageSquare className="sc-accent-text h-4 w-4 shrink-0" />
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
                  >
                    <Avatar name="Samira" color="#059669" size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold">Samira</span>
                        <time className="text-xs opacity-60">1h</time>
                      </div>
                      <p className="truncate text-xs opacity-70">Call me later</p>
                    </div>
                  </button>
                </li>
              </ul>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
