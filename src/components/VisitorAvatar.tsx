import { useEffect, useState } from 'react';
import { useResolvedMediaUrl } from '../lib/mediaStore';

export type VisitorAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type VisitorAvatarFrame = 'circle' | 'sketch';

interface VisitorAvatarProps {
  src?: string | null;
  name?: string | null;
  username?: string | null;
  size?: VisitorAvatarSize;
  frame?: VisitorAvatarFrame;
  accentRing?: boolean;
  accentColor?: string;
  className?: string;
}

const SIZE_CLASSES: Record<
  VisitorAvatarSize,
  { box: string; sketchBox: string; text: string; ringStroke: number }
> = {
  xs: { box: 'h-6 w-6', sketchBox: 'h-7 w-7', text: 'text-[11px]', ringStroke: 2.2 },
  sm: { box: 'h-8 w-8', sketchBox: 'h-9 w-9', text: 'text-[13px]', ringStroke: 2.0 },
  md: { box: 'h-10 w-10', sketchBox: 'h-12 w-12', text: 'text-[15px]', ringStroke: 1.9 },
  lg: { box: 'h-16 w-16', sketchBox: 'h-[76px] w-[76px]', text: 'text-2xl', ringStroke: 1.75 },
  xl: { box: 'h-20 w-20', sketchBox: 'h-24 w-24', text: 'text-3xl', ringStroke: 1.7 },
};

export function VisitorAvatar({
  src,
  name,
  username,
  size = 'sm',
  frame = 'circle',
  accentRing = false,
  accentColor = 'var(--page-accent)',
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
  const ringStrokeColor = accentRing ? accentColor : 'var(--page-ink)';

  if (frame === 'sketch') {
    return (
      <span
        className={`relative inline-flex shrink-0 items-center justify-center rounded-[4px_7px_5px_6px/6px_4px_7px_5px] bg-[var(--page-surface-inner)] shadow-[3px_3px_0_var(--page-hatch)] select-none ${spec.sketchBox} ${className}`}
      >
        <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[4px_7px_5px_6px/6px_4px_7px_5px]">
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
        </span>

        {/* Borda estilizada desenhada à mão sobre a própria imagem (duplo traço irregular) */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[2px] h-[calc(100%+4px)] w-[calc(100%+4px)] overflow-visible"
          fill="none"
        >
          <path
            d="M 4.5 3.6 C 31 1.9, 68 4.4, 96.2 3.1 C 98.1 33, 95.8 67, 96.7 95.8 C 69 98.1, 32 95.6, 3.6 96.6 C 1.9 68, 4.1 31, 4.5 3.6 Z"
            stroke="var(--page-ink)"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d="M 6.8 5.4 C 35 4.2, 65 2.4, 94.4 5.2 C 95.9 36, 97.6 66, 94.6 94.2 C 65 95.7, 35 97.4, 5.4 94.5 C 3.8 65, 2.5 34, 6.8 5.4 Z"
            stroke={ringStrokeColor}
            strokeOpacity={accentRing ? 0.85 : 0.45}
            strokeWidth={spec.ringStroke}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </span>
    );
  }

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

      {/* Aro circular desenhado à mão com duplo traço irregular */}
      <svg
        viewBox="0 0 40 40"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        fill="none"
      >
        <path
          d="M 20.8 2.6 C 30.2 2.4, 37.9 9.8, 37.5 19.8 C 37.1 30.4, 29.4 37.6, 19.6 37.4 C 9.4 37.1, 2.4 29.6, 2.7 19.6 C 3.0 9.8, 10.6 2.9, 20.8 2.6 Z"
          stroke="var(--page-ink-soft)"
          strokeOpacity="0.34"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <path
          d="M 20.2 1.8 C 30.8 1.3, 38.6 9.3, 38.2 20.4 C 37.8 31.1, 29.9 38.7, 19.3 38.2 C 8.6 37.7, 1.5 29.8, 1.9 19.2 C 2.3 8.8, 9.8 2.3, 20.2 1.8 Z"
          stroke={ringStrokeColor}
          strokeOpacity={accentRing ? 0.94 : 0.8}
          strokeWidth={spec.ringStroke}
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
