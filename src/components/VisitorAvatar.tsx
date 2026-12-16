import { useEffect, useState } from 'react';
import { useResolvedMediaUrl } from '../lib/mediaStore';

export type VisitorAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface VisitorAvatarProps {
  src?: string | null;
  name?: string | null;
  username?: string | null;
  size?: VisitorAvatarSize;
  accentRing?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<
  VisitorAvatarSize,
  { box: string; text: string; ringStroke: number }
> = {
  xs: { box: 'h-6 w-6', text: 'text-[11px]', ringStroke: 2.2 },
  sm: { box: 'h-7 w-7', text: 'text-xs', ringStroke: 2.0 },
  md: { box: 'h-9 w-9', text: 'text-sm', ringStroke: 1.9 },
  lg: { box: 'h-16 w-16', text: 'text-2xl', ringStroke: 1.6 },
  xl: { box: 'h-20 w-20', text: 'text-3xl', ringStroke: 1.5 },
};

export function VisitorAvatar({
  src,
  name,
  username,
  size = 'sm',
  accentRing = false,
  className = '',
}: VisitorAvatarProps) {
  const { resolvedUrl } = useResolvedMediaUrl(src, { preferDirect: true });
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl, src]);

  const label = (name || username || '').trim();
  const initial = label.replace(/^@+/, '').charAt(0).toUpperCase() || '@';
  const spec = SIZE_CLASSES[size];
  const showImage = Boolean(resolvedUrl && !imgFailed);

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--page-surface-inner)] select-none ${spec.box} ${className}`}
    >
      {showImage && resolvedUrl ? (
        <img
          src={resolvedUrl}
          alt={label ? `Foto de perfil de ${label}` : 'Foto de perfil'}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className={`font-sketch leading-none font-bold text-[var(--page-ink)] ${spec.text}`}
        >
          {initial}
        </span>
      )}

      {/* Aro circular desenhado à mão sobreposto ao avatar */}
      <svg
        viewBox="0 0 40 40"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
        fill="none"
      >
        <path
          d="M 20.2 1.8 C 30.8 1.3, 38.6 9.3, 38.2 20.4 C 37.8 31.1, 29.9 38.7, 19.3 38.2 C 8.6 37.7, 1.5 29.8, 1.9 19.2 C 2.3 8.8, 9.8 2.3, 20.2 1.8 Z"
          stroke={accentRing ? 'var(--page-accent)' : 'var(--page-ink)'}
          strokeOpacity={accentRing ? 0.9 : 0.72}
          strokeWidth={spec.ringStroke}
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
