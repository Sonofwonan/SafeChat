import { Bell, Eye, MessageSquare, Phone, RotateCcw, Video } from 'lucide-react';
import type { DisplaySettings } from '../../shared/types';
import { DEFAULT_DISPLAY_SETTINGS, normalizeDisplaySettings } from '../../shared/types';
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
  const updateDisplay = (partial: Partial<DisplaySettings>, label?: string) =>
    onApply({ ...display, ...partial }, label);
  const previewDark = display.forcedThemeMode === 'dark';
  const previewLight = display.forcedThemeMode === 'light';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E6EB] bg-white p-4 dark:border-[#2A2E35] dark:bg-[#14171D]">
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-[#1C1E21] dark:text-white">
            User display settings
          </h2>
          <p className="text-xs text-[#65676B] dark:text-[#A0A6AE]">
            Changes apply live to all users without affecting Admin Control.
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
              Visibility & accessibility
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
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Eye className="h-4 w-4 text-[#0084FF]" />
              <h3 className="text-sm font-bold text-[#1C1E21] dark:text-white">Live preview</h3>
            </div>
            <span className="text-[11px] font-medium text-[#65676B] dark:text-[#A0A6AE]">
              {display.forcedThemeMode === 'user'
                ? 'User theme'
                : display.forcedThemeMode === 'dark'
                  ? 'Forced dark'
                  : 'Forced light'}
            </span>
          </div>

          <div
            className={`sc-user-root overflow-hidden rounded-xl border ${
              previewDark
                ? 'border-[#2A2E35] bg-[#0B0D10] text-[#F0F2F5]'
                : previewLight
                  ? 'border-[#E4E6EB] bg-[#F5F6F8] text-[#1C1E21]'
                  : 'border-[#E4E6EB] bg-[#F5F6F8] text-[#1C1E21] dark:border-[#2A2E35] dark:bg-[#0B0D10] dark:text-[#F0F2F5]'
            }`}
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
            <div
              className={`flex items-center justify-between border-b px-3 py-2.5 ${
                previewDark
                  ? 'border-[#2A2E35] bg-[#14171D]'
                  : previewLight
                    ? 'border-[#E4E6EB] bg-white'
                    : 'border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar name="Maya Lin" color="#0084FF" size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">Maya Lin</p>
                  <p className="text-xs text-[#16A34A]">Online</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-[#0084FF]">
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

            <div className="space-y-2.5 p-3">
              <div className="safechat-msg-enter flex justify-start">
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${
                    previewDark
                      ? 'bg-[#242833] text-[#F0F2F5]'
                      : previewLight
                        ? 'bg-white text-[#1C1E21]'
                        : 'bg-white text-[#1C1E21] dark:bg-[#242833] dark:text-[#F0F2F5]'
                  }`}
                >
                  <p>Are we still meeting at 6?</p>
                  <span className="sc-timestamp mt-0.5 block text-xs opacity-60">5:42 PM</span>
                </div>
              </div>
              <div className="safechat-msg-enter flex justify-end">
                <div className="max-w-[85%] rounded-2xl bg-[#0084FF] px-3.5 py-2 text-sm text-white">
                  <p>Yes, see you then!</p>
                  <span className="sc-timestamp mt-0.5 block text-right text-xs opacity-80">5:43 PM</span>
                </div>
              </div>
            </div>

            <aside
              className={`border-t ${
                previewDark
                  ? 'border-[#2A2E35] bg-[#14171D]'
                  : previewLight
                    ? 'border-[#E4E6EB] bg-white'
                    : 'border-[#E4E6EB] bg-white dark:border-[#2A2E35] dark:bg-[#14171D]'
              }`}
            >
              <ul className="divide-y divide-[#E4E6EB]/70 dark:divide-[#2A2E35]/70">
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
                    <MessageSquare className="h-4 w-4 shrink-0 text-[#0084FF]" />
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
