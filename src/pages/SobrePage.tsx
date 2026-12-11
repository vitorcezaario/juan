import { useEffect, useState } from 'react';
import { ArrowUpRight, Instagram, Mail, MapPin } from 'lucide-react';
import { GalleryArtworkImage } from '../components/GalleryArtworkImage';
import { SketchBox, SketchDivider } from '../components/SketchPrimitives';
import { TactilePaperTilt } from '../components/TactilePaperTilt';
import { useAdminAuth } from '../contexts/AdminAuthContext';
import {
  getCachedArtistProfile,
  hasCachedArtistProfile,
  subscribeArtistProfile,
  type ArtistProfileRecord,
} from '../lib/portfolioData';

interface SobrePageProps {
  onOpenAdmin?: () => void;
}

// Créditos fixos do desenvolvedor — mantidos exclusivamente no código, fora do painel admin
const SITE_CREATOR_CREDIT = {
  label: 'site feito por vitor cezario',
  socials: [
    {
      label: 'instagram',
      url: 'https://instagram.com/kiroavi',
    },
    {
      label: 'github',
      url: 'https://github.com/kiroavi',
    },
  ],
} as const;

function isSafeHttpsUrl(url: string): boolean {
  return /^https:\/\/.+/i.test(url.trim());
}

function isSafeEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function formatInstagramHandle(url: string): string {
  const match = url.match(/instagram\.com\/([^/?#]+)/i);
  if (match && match[1]) {
    return `@${match[1].replace(/^@/, '')}`;
  }
  return 'instagram';
}

export function SobrePage({ onOpenAdmin }: SobrePageProps) {
  const { isAdmin } = useAdminAuth();
  const [profile, setProfile] = useState<ArtistProfileRecord>(() =>
    getCachedArtistProfile(),
  );
  const [loading, setLoading] = useState(() => !hasCachedArtistProfile());

  useEffect(() => {
    const unsubscribe = subscribeArtistProfile(
      (data) => {
        setProfile(data);
        setLoading(false);
      },
      () => {
        setLoading(false);
      },
    );
    return unsubscribe;
  }, []);

  const hasArtistContent = Boolean(
    profile.displayName ||
      profile.role ||
      profile.city ||
      profile.bio ||
      profile.avatarUrl ||
      profile.contactEmail ||
      profile.instagramUrl ||
      profile.links.length > 0,
  );

  const safeInstagram = isSafeHttpsUrl(profile.instagramUrl)
    ? profile.instagramUrl
    : '';
  const safeEmail = isSafeEmail(profile.contactEmail)
    ? profile.contactEmail.trim()
    : '';
  const safeLinks = profile.links.filter((item) => isSafeHttpsUrl(item.url));
  const hasAnyContact = Boolean(
    safeInstagram || safeEmail || safeLinks.length > 0,
  );
  const displayName = profile.displayName || 'fr0ggy';

  return (
    <section
      aria-label="Sobre o artista"
      className="mx-auto flex w-full max-w-[780px] flex-col items-center px-0.5 py-2 sm:px-2 sm:py-4"
    >
      {/* Palco principal do artista — destaque central da página */}
      <div className="w-full pr-2 pb-2">
        <SketchBox
          variant="b"
          doubleFrame
          cornerTicks
          crosshatchShadow
          contentClassName="px-6 py-8 sm:px-12 sm:py-11"
        >
          {loading && !hasArtistContent ? (
            <div className="flex min-h-[260px] items-center justify-center">
              <p className="font-sketch text-lg text-[var(--page-ink-soft)]">
                abrindo caderno...
              </p>
            </div>
          ) : !hasArtistContent ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 text-center">
              <h1 className="font-sketch text-2xl text-[var(--page-ink)] sm:text-3xl">
                sobre o artista em breve
              </h1>
              <p className="max-w-[360px] text-sm leading-relaxed text-[var(--page-ink-soft)]">
                Esta folha do caderno ainda está esperando a apresentação,
                retrato e links do artista.
              </p>
              {isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="font-sketch mt-2 inline-flex min-h-[42px] cursor-pointer items-center border-2 border-[var(--page-ink)] bg-[var(--page-surface-inner)]/65 px-5 py-1.5 text-base text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                >
                  preencher no estúdio
                </button>
              )}
            </div>
          ) : (
            <article className="flex flex-col gap-6 sm:gap-7">
              {/* Cabeçalho do artista: retrato + identidade */}
              <div
                className={
                  profile.avatarUrl
                    ? 'grid grid-cols-1 items-center gap-6 sm:grid-cols-[185px_1fr] sm:items-start sm:gap-9'
                    : 'flex flex-col items-start gap-2'
                }
              >
                {profile.avatarUrl && (
                  <div className="mx-auto w-full max-w-[185px] sm:mx-0">
                    <TactilePaperTilt maxTilt={3}>
                      <SketchBox
                        variant="a"
                        photoCorners
                        crosshatchShadow={false}
                        contentClassName="overflow-hidden p-2"
                      >
                        <div className="relative aspect-[4/5] w-full overflow-hidden bg-[var(--page-surface-inner)]/55">
                          <GalleryArtworkImage
                            src={profile.avatarUrl}
                            alt={`Retrato de ${displayName}`}
                            width={profile.avatarWidth || 800}
                            height={profile.avatarHeight || 1000}
                            priority
                            sizes="(max-width: 640px) 185px, 185px"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      </SketchBox>
                    </TactilePaperTilt>
                  </div>
                )}

                <div className="flex min-w-0 flex-col gap-3 text-center sm:pt-1 sm:text-left">
                  <div className="flex flex-col gap-1.5">
                    <h1 className="font-sketch text-[32px] leading-[1.1] tracking-[0.01em] text-[var(--page-ink)] sm:text-[40px]">
                      {displayName}
                    </h1>

                    {(profile.role || profile.city) && (
                      <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs tracking-[0.01em] text-[var(--page-ink-soft)] sm:justify-start sm:text-[13px]">
                        {profile.role && <span>{profile.role}</span>}
                        {profile.role && profile.city && (
                          <span aria-hidden="true" className="opacity-45">
                            ·
                          </span>
                        )}
                        {profile.city && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin
                              className="h-3.5 w-3.5 opacity-70"
                              aria-hidden="true"
                            />
                            <span>{profile.city}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {profile.bio && (
                    <>
                      <div className="w-full opacity-40">
                        <SketchDivider
                          orientation="horizontal"
                          variant="c"
                          dashed
                        />
                      </div>

                      <p className="break-words whitespace-pre-line text-left text-[14.5px] leading-[1.82] text-[var(--page-ink)] sm:text-[15.5px]">
                        {profile.bio}
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* Contato e redes do artista */}
              {hasAnyContact && (
                <div className="flex flex-col gap-3.5 pt-1">
                  <div className="w-full opacity-35">
                    <SketchDivider
                      orientation="horizontal"
                      variant="a"
                      dashed
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
                    {safeInstagram && (
                      <a
                        href={safeInstagram}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-sketch inline-flex min-h-[40px] max-w-full items-center gap-1.5 border border-[var(--page-ink)]/55 bg-[var(--page-surface-inner)]/55 px-3.5 py-1.5 text-[15px] text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                      >
                        <Instagram
                          className="h-3.5 w-3.5 shrink-0 opacity-80"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {formatInstagramHandle(safeInstagram)}
                        </span>
                      </a>
                    )}

                    {safeEmail && (
                      <a
                        href={`mailto:${safeEmail}`}
                        className="inline-flex min-h-[40px] max-w-full items-center gap-1.5 border border-[var(--page-ink)]/40 bg-[var(--page-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                      >
                        <Mail
                          className="h-3.5 w-3.5 shrink-0 opacity-75"
                          aria-hidden="true"
                        />
                        <span className="break-all">{safeEmail}</span>
                      </a>
                    )}

                    {safeLinks.map((item, idx) => (
                      <a
                        key={`${item.url}-${idx}`}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] max-w-full items-center gap-1 border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                      >
                        <span className="truncate">{item.label}</span>
                        <ArrowUpRight
                          className="h-3.5 w-3.5 shrink-0 opacity-70"
                          aria-hidden="true"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {isAdmin && onOpenAdmin && (
                <div className="flex justify-center pt-1 sm:justify-end">
                  <button
                    type="button"
                    onClick={onOpenAdmin}
                    className="cursor-pointer text-[11px] text-[var(--page-ink-soft)] opacity-60 underline-offset-4 transition-opacity hover:text-[var(--page-ink)] hover:underline hover:opacity-100"
                  >
                    editar sobre no estúdio
                  </button>
                </div>
              )}
            </article>
          )}
        </SketchBox>
      </div>

      {/* Crédito discreto e fixo de autoria do site (fora da moldura do artista para preservar o destaque dele) */}
      <aside
        aria-label="Créditos de desenvolvimento do site"
        className="mt-9 flex flex-col items-center gap-1.5 text-center opacity-55 transition-opacity duration-200 hover:opacity-90 focus-within:opacity-95 sm:mt-11"
      >
        <p className="text-[11px] tracking-[0.02em] text-[var(--page-ink-soft)]">
          {SITE_CREATOR_CREDIT.label}
        </p>
        <nav
          aria-label="Redes sociais de Vitor Cezario"
          className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-[var(--page-ink-soft)]"
        >
          {SITE_CREATOR_CREDIT.socials.map((social, idx) => (
            <span key={social.label} className="inline-flex items-center gap-2">
              {idx > 0 && (
                <span aria-hidden="true" className="opacity-45">
                  ·
                </span>
              )}
              <a
                href={social.url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-4 transition-colors hover:text-[var(--page-ink)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
              >
                {social.label}
              </a>
            </span>
          ))}
        </nav>
      </aside>
    </section>
  );
}
