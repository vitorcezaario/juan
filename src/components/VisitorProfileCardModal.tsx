import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ExternalLink,
  Globe,
  Instagram,
  MapPin,
  Music2,
  UserPen,
  X,
} from 'lucide-react';
import { SketchBox, SketchDivider } from './SketchPrimitives';
import { VisitorAvatar } from './VisitorAvatar';
import {
  useVisitorAuth,
  type PublicVisitorProfile,
  type VisitorSocialLink,
} from '../contexts/VisitorAuthContext';
import { apiFetch } from '../lib/apiClient';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';

interface VisitorProfileCardModalProps {
  username: string;
  onClose: () => void;
}

function formatMemberSince(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      month: 'short',
      year: 'numeric',
    })
      .format(new Date(timestamp))
      .replace(/\.$/, '');
  } catch {
    return '';
  }
}

function formatSocialDisplayHandle(link: VisitorSocialLink): string {
  try {
    const parsed = new URL(link.url);
    const path = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (link.platform === 'instagram' || link.platform === 'x' || link.platform === 'github' || link.platform === 'letterboxd') {
      const firstSegment = path.split('/')[0];
      if (firstSegment) return `@${firstSegment.replace(/^@/, '')}`;
    }
    if (link.platform === 'tiktok' || link.platform === 'youtube') {
      const firstSegment = path.split('/')[0];
      if (firstSegment) return firstSegment.startsWith('@') ? firstSegment : `@${firstSegment}`;
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return link.label;
  }
}

function renderSocialIcon(platform: VisitorSocialLink['platform']) {
  if (platform === 'instagram') {
    return <Instagram className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (platform === 'spotify') {
    return <Music2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (platform === 'website') {
    return <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export function VisitorProfileCardModal({
  username,
  onClose,
}: VisitorProfileCardModalProps) {
  useBodyScrollLock(true);
  const prefersReducedMotion = useReducedMotion();
  const { user, openAuthModal } = useVisitorAuth();

  const isOwnProfile = Boolean(
    user && user.username.toLowerCase() === username.toLowerCase(),
  );

  const [profile, setProfile] = useState<PublicVisitorProfile | null>(() =>
    isOwnProfile && user
      ? {
          username: user.username,
          displayName: user.displayName,
          bio: user.bio,
          location: user.location,
          pronouns: user.pronouns,
          avatarUrl: user.avatarUrl,
          socialLinks: user.socialLinks,
          createdAt: user.createdAt,
        }
      : null,
  );
  const [loading, setLoading] = useState(!isOwnProfile);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    if (isOwnProfile && user) {
      setProfile({
        username: user.username,
        displayName: user.displayName,
        bio: user.bio,
        location: user.location,
        pronouns: user.pronouns,
        avatarUrl: user.avatarUrl,
        socialLinks: user.socialLinks,
        createdAt: user.createdAt,
      });
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    void apiFetch<{ profile: PublicVisitorProfile }>(
      `/api/users/${encodeURIComponent(username)}`,
      { cache: 'no-store' },
    )
      .then((res) => {
        if (!active) return;
        setProfile(res.profile);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar este perfil.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOwnProfile, user, username]);

  const safeSocialLinks = (profile?.socialLinks ?? []).filter(
    (link) => typeof link.url === 'string' && link.url.startsWith('https://'),
  );
  const memberSince = profile ? formatMemberSince(profile.createdAt) : '';
  const metaParts = [profile?.pronouns, profile?.location].filter(Boolean);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={`Perfil de @${username}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={onClose}
      className="fixed inset-0 z-[92] flex items-center justify-center bg-[var(--page-scrim)] p-4 backdrop-blur-[1px]"
    >
      <motion.div
        initial={
          prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={
          prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }
        }
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[400px] pr-1.5 pb-1.5"
      >
        <SketchBox
          variant="a"
          doubleFrame
          cornerTicks
          crosshatchShadow
          className="paper-sheet-grain w-full"
          contentClassName="flex flex-col gap-4 px-5 py-6 sm:px-6 sm:py-6"
        >
          <div className="flex items-start justify-between gap-3">
            {loading ? (
              <div className="flex items-center gap-3.5">
                <VisitorAvatar username={username} size="lg" />
                <div className="flex flex-col gap-1">
                  <p className="font-sketch text-lg text-[var(--page-ink)]">
                    @{username}
                  </p>
                  <p className="font-sans text-xs text-[var(--page-ink-soft)]">
                    abrindo ficha...
                  </p>
                </div>
              </div>
            ) : profile ? (
              <div className="flex min-w-0 items-center gap-3.5">
                <VisitorAvatar
                  src={profile.avatarUrl}
                  name={profile.displayName}
                  username={profile.username}
                  size="lg"
                  accentRing={isOwnProfile}
                />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h2 className="truncate font-sketch text-xl leading-snug text-[var(--page-ink)]">
                    {profile.displayName}
                  </h2>
                  <p className="truncate font-sans text-xs text-[var(--page-ink-soft)]">
                    @{profile.username}
                  </p>
                  {metaParts.length > 0 && (
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-sans text-[11px] text-[var(--page-ink-soft)]">
                      {profile.pronouns && <span>{profile.pronouns}</span>}
                      {profile.pronouns && profile.location && (
                        <span aria-hidden="true" className="opacity-45">
                          ·
                        </span>
                      )}
                      {profile.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
                          <span>{profile.location}</span>
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <p className="font-sketch text-lg text-[var(--page-ink)]">
                @{username}
              </p>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar ficha do visitante"
              className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {error && (
            <p role="alert" className="font-sans text-xs text-[var(--page-accent)]">
              {error}
            </p>
          )}

          {!loading && profile && (
            <>
              {profile.bio ? (
                <p className="whitespace-pre-line font-sans text-sm leading-relaxed break-words text-[var(--page-ink)]/92">
                  {profile.bio}
                </p>
              ) : (
                <p className="font-sketch text-sm text-[var(--page-ink-soft)] opacity-75">
                  {isOwnProfile
                    ? 'você ainda não adicionou uma bio ou redes sociais.'
                    : 'sem bio preenchida por enquanto.'}
                </p>
              )}

              {safeSocialLinks.length > 0 && (
                <>
                  <SketchDivider className="opacity-35" dashed />
                  <div className="flex flex-col gap-1.5">
                    <span className="font-sketch text-xs text-[var(--page-ink-soft)]">
                      redes e links
                    </span>
                    <ul className="flex flex-col divide-y divide-[var(--page-ink)]/10">
                      {safeSocialLinks.map((link) => (
                        <li key={`${link.platform}-${link.url}`}>
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex min-h-[38px] items-center justify-between gap-2 py-1.5 font-sans text-xs text-[var(--page-ink)] transition-colors hover:text-[var(--page-accent)]"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              {renderSocialIcon(link.platform)}
                              <span className="font-medium">{link.label}</span>
                            </span>
                            <span className="truncate text-[11px] text-[var(--page-ink-soft)]">
                              {formatSocialDisplayHandle(link)}
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--page-ink)]/14 pt-3 font-sans text-[11px] text-[var(--page-ink-soft)]">
                <span>
                  {memberSince ? `no caderno desde ${memberSince}` : 'visitante do caderno'}
                </span>

                {isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => openAuthModal('profile')}
                    className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 font-medium text-[var(--page-ink)] underline underline-offset-4 transition-colors hover:text-[var(--page-accent)]"
                  >
                    <UserPen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar meu perfil</span>
                  </button>
                )}
              </div>
            </>
          )}
        </SketchBox>
      </motion.div>
    </motion.div>
  );
}
