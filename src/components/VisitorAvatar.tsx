import { useEffect, useState } from 'react';
import { useResolvedMediaUrl } from '../lib/mediaStore';

export type VisitorAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type VisitorAvatarFrame = 'circle' | 'polaroid';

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
  { box: string; polaroidBox: string; text: string; ringStroke: number }
> = {
  xs: { box: 'h-6 w-6', polaroidBox: 'h-8 w-8 p-0.5', text: 'text-[11px]', ringStroke: 2.2 },
  sm: { box: 'h-8 w-8', polaroidBox: 'h-10 w-10 p-1', text: 'text-[13px]', ringStroke: 2.0 },
  md: { box: 'h-10 w-10', polaroidBox: 'h-12 w-12 p-1', text: 'text-[15px]', ringStroke: 1.9 },
  lg: { box: 'h-16 w-16', polaroidBox: 'h-[86px] w-[82px] px-1.5 pt-1.5 pb-3', text: 'text-2xl', ringStroke: 1.65 },
  xl: { box: 'h-20 w-20', polaroidBox: 'h-[98px] w-[92px] px-1.5 pt-1.5 pb-3.5', text: 'text-3xl', ringStroke: 1.55 },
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

  if (frame === 'polaroid') {
    return (
      <span
        className={`relative inline-flex shrink-0 -rotate-[1.6deg] flex-col items-center justify-start border-[1.7px] border-[var(--page-ink)] bg-[var(--page-surface)] shadow-[3px_3px_0_var(--page-hatch)] select-none ${spec.polaroidBox} ${className}`}
      >
        {/* Cantoneiras mínimas de álbum de caderno */}
        <svg
          viewBox="0 0 14 14"
          aria-hidden="true"
          className="pointer-events-none absolute -top-1 -left-1 h-3 w-3 opacity-75"
          fill="none"
        >
          <path
            d="M 1.5 11.5 L 1.8 2 L 11.5 1.5"
            stroke={ringStrokeColor}
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
        <svg
          viewBox="0 0 14 14"
          aria-hidden="true"
          className="pointer-events-none absolute -right-1 -bottom-1 h-3 w-3 rotate-180 opacity-75"
          fill="none"
        >
          <path
            d="M 1.5 11.5 L 1.8 2 L 11.5 1.5"
            stroke={ringStrokeColor}
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>

        <span className="relative flex aspect-square w-full items-center justify-center overflow-hidden border border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]">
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
