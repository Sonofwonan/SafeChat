import type { PlanId } from '../../shared/types';
import freeLight from '../assets/images/wallpaper_free_light.webp';
import freeDark from '../assets/images/wallpaper_free_dark.webp';
import standardLight from '../assets/images/wallpaper_standard_light.webp';
import standardDark from '../assets/images/wallpaper_standard_dark.webp';
import plusLight from '../assets/images/wallpaper_plus_light.webp';
import plusDark from '../assets/images/wallpaper_plus_dark.webp';

export interface TierWallpaperPreset {
  planId: PlanId;
  label: string;
  subtitle: string;
  lightSrc: string;
  darkSrc: string;
  scrimLight: string;
  scrimDark: string;
}

export const TIER_WALLPAPERS: Record<PlanId, TierWallpaperPreset> = {
  free: {
    planId: 'free',
    label: 'Free',
    subtitle: 'Quiet mist arcs',
    lightSrc: freeLight,
    darkSrc: freeDark,
    scrimLight: 'rgba(248, 250, 252, 0.28)',
    scrimDark: 'rgba(11, 14, 20, 0.34)',
  },
  pro: {
    planId: 'pro',
    label: 'Standard',
    subtitle: 'Sea-glass silk',
    lightSrc: standardLight,
    darkSrc: standardDark,
    scrimLight: 'rgba(242, 248, 246, 0.26)',
    scrimDark: 'rgba(8, 17, 17, 0.30)',
  },
  business: {
    planId: 'business',
    label: 'Plus',
    subtitle: 'Champagne & obsidian silk',
    lightSrc: plusLight,
    darkSrc: plusDark,
    scrimLight: 'rgba(250, 247, 242, 0.22)',
    scrimDark: 'rgba(8, 10, 18, 0.26)',
  },
};

export const TIER_WALLPAPER_LIST: TierWallpaperPreset[] = [
  TIER_WALLPAPERS.free,
  TIER_WALLPAPERS.pro,
  TIER_WALLPAPERS.business,
];

export function getTierWallpaperStyle(
  planId: PlanId,
  isDark: boolean,
  enabled = true
): { backgroundImage?: string; backgroundSize?: string; backgroundPosition?: string; backgroundRepeat?: string } {
  if (!enabled) return {};
  const preset = TIER_WALLPAPERS[planId] ?? TIER_WALLPAPERS.free;
  const src = isDark ? preset.darkSrc : preset.lightSrc;
  const scrim = isDark ? preset.scrimDark : preset.scrimLight;
  return {
    backgroundImage: `linear-gradient(${scrim}, ${scrim}), url("${src}")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center center',
    backgroundRepeat: 'no-repeat',
  };
}
