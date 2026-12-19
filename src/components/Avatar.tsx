import { getInitials } from '../lib/ws';

interface AvatarProps {
  name: string;
  color: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  online?: boolean;
  showPresence?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-4 w-4 text-[8px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
};

const DOT_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-1.5 w-1.5 border',
  sm: 'h-2.5 w-2.5 border-[1.5px]',
  md: 'h-3 w-3 border-2',
  lg: 'h-3.5 w-3.5 border-2',
};

export function Avatar({ name, color, size = 'md', online = false, showPresence = false }: AvatarProps) {
  return (
    <div className="relative inline-flex shrink-0 select-none">
      <div
        className={`${SIZE_CLASSES[size]} flex items-center justify-center rounded-full font-display font-semibold text-white`}
        style={{ backgroundColor: color }}
        aria-hidden="true"
      >
        {getInitials(name)}
      </div>
      {showPresence && (
        <span
          className={`${DOT_CLASSES[size]} absolute -bottom-0.5 -right-0.5 rounded-full border-white dark:border-[#111318] ${
            online ? 'bg-[#16A34A]' : 'bg-slate-400'
          }`}
          title={online ? 'Active now' : 'Offline'}
        />
      )}
    </div>
  );
}
