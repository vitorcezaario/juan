import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  BookOpen,
  Check,
  Globe,
  Instagram,
  Link2,
  MapPin,
  MessageSquare,
  Music2,
  Palette,
  PenLine,
  Sparkles,
  UserPen,
} from 'lucide-react';
import { SignatureSvg } from '../components/SignaturePad';
import { SketchBox, SketchDivider } from '../components/SketchPrimitives';
import { TactilePaperTilt } from '../components/TactilePaperTilt';
import { VisitorAvatar } from '../components/VisitorAvatar';
import {
  dispatchAppNavigate,
  useVisitorAuth,
  type PublicVisitorProfile,
  type VisitorSocialLink,
} from '../contexts/VisitorAuthContext';
import { apiFetch, subscribeTopicChange } from '../lib/apiClient';
import { useResolvedMediaUrl } from '../lib/mediaStore';
import type {
  CommentTargetType,
  GuestbookEntryRecord,
  SavedProfileItem,
} from '../lib/portfolioData';
import { getVisitorInkColor } from '../lib/visitorInk';

interface ProfilePageProps {
  username: string;
}

interface ProfileRecentComment {
  id: string;
  targetType: CommentTargetType;
  targetId: string;
  targetLabel: string;
  targetSlug: string;
  body: string;
  createdAt: number;
}

interface ProfileApiResponse {
  profile: PublicVisitorProfile;
  stats: {
    commentCount: number;
    guestbookCount: number;
    bookmarkCount?: number;
  };
  recentComments: ProfileRecentComment[];
  recentGuestbook: GuestbookEntryRecord[];
  savedItems?: SavedProfileItem[];
}

type ActivityTab = 'comments' | 'guestbook' | 'saved';

function SavedItemThumb({ src, alt }: { src: string; alt: string }) {
  const { resolvedUrl } = useResolvedMediaUrl(src, { preferDirect: true });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src, resolvedUrl]);

  if (!src || !resolvedUrl || failed) return null;

  return (
    <div className="h-14 w-14 shrink-0 overflow-hidden border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/60 sm:h-16 sm:w-16">
      <img
        src={resolvedUrl}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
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

function formatShortDate(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
      .format(new Date(timestamp))
      .replace(/\./g, '');
  } catch {
    return '';
  }
}

function formatSocialDisplayHandle(link: VisitorSocialLink): string {
  try {
    const parsed = new URL(link.url);
    const path = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (
      link.platform === 'instagram' ||
      link.platform === 'x' ||
      link.platform === 'github' ||
      link.platform === 'letterboxd'
    ) {
      const firstSegment = path.split('/')[0];
      if (firstSegment) return `@${firstSegment.replace(/^@/, '')}`;
    }
    if (link.platform === 'tiktok' || link.platform === 'youtube') {
      const firstSegment = path.split('/')[0];
      if (firstSegment) {
        return firstSegment.startsWith('@') ? firstSegment : `@${firstSegment}`;
      }
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return link.label;
  }
}

function renderSocialIcon(platform: VisitorSocialLink['platform']) {
  if (platform === 'instagram') {
    return <Instagram className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />;
  }
  if (platform === 'spotify') {
    return <Music2 className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />;
  }
  if (platform === 'website') {
    return <Globe className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />;
  }
  return <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />;
}

function getTargetMeta(comment: ProfileRecentComment): {
  prefix: string;
  href: string;
} {
  if (comment.targetType === 'blog') {
    return {
      prefix: 'no diário',
      href: comment.targetSlug
        ? `/diario/${encodeURIComponent(comment.targetSlug)}`
        : '/diario',
    };
  }
  if (comment.targetType === 'recommendation') {
    return {
      prefix: 'em recomendações',
      href: '/recomendacoes',
    };
  }
  return {
    prefix: 'na arte',
    href: '/',
  };
}

/** Sublinhado de marcador com a cor escolhida pelo dono da ficha */
function ProfileInkUnderline({ color }: { color: string }) {
  return (
    <svg
      viewBox="0 0 180 12"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none h-2.5 w-full overflow-visible"
      fill="none"
    >
      <path
        d="M 2 7.2 C 44 4.0, 118 9.2, 178 5.2"
        stroke={color}
        strokeWidth="3.6"
        strokeLinecap="round"
        opacity="0.72"
      />
      <path
        d="M 8 9.4 C 58 7.0, 128 10.0, 172 7.6"
        stroke="var(--page-ink)"
        strokeWidth="1.15"
        strokeLinecap="round"
        opacity="0.45"
      />
    </svg>
  );
}

export function ProfilePage({ username }: ProfilePageProps) {
  const prefersReducedMotion = useReducedMotion();
  const { user, openAuthModal } = useVisitorAuth();

  const normalizedUsername = username.trim().replace(/^@+/, '').toLowerCase();
  const isOwnProfile = Boolean(
    user && user.username.toLowerCase() === normalizedUsername,
  );

  const [data, setData] = useState<ProfileApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActivityTab>('comments');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;

    const loadProfile = (isInitial: boolean) => {
      if (isInitial) {
        setLoading(true);
        setNotFound(false);
        setError(null);
      }

      void apiFetch<ProfileApiResponse>(
        `/api/users/${encodeURIComponent(normalizedUsername)}`,
        { cache: 'no-store' },
      )
        .then((res) => {
          if (!active) return;
          setData(res);
          if (isInitial) {
            const savedCount = res.savedItems?.length ?? 0;
            if (
              res.recentComments.length === 0 &&
              res.recentGuestbook.length > 0
            ) {
              setActiveTab('guestbook');
            } else if (
              res.recentComments.length === 0 &&
              res.recentGuestbook.length === 0 &&
              savedCount > 0
            ) {
              setActiveTab('saved');
            } else {
              setActiveTab('comments');
            }
          }
        })
        .catch((err) => {
          if (!active || !isInitial) return;
          const status =
            typeof err === 'object' && err !== null && 'status' in err
              ? Number((err as { status?: number }).status)
              : 0;
          if (status === 404) {
            setNotFound(true);
          } else {
            setError(
              err instanceof Error
                ? err.message
                : 'Não foi possível abrir esta ficha agora.',
            );
          }
        })
        .finally(() => {
          if (active && isInitial) setLoading(false);
        });
    };

    loadProfile(true);
    const unsubscribeBookmarks = subscribeTopicChange('bookmarks', () => {
      if (active) loadProfile(false);
    });

    return () => {
      active = false;
      unsubscribeBookmarks();
    };
  }, [normalizedUsername]);

  // Reflete imediatamente edições feitas pelo próprio visitante no modal de perfil
  useEffect(() => {
    if (!isOwnProfile || !user) return;
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        profile: {
          ...prev.profile,
          displayName: user.displayName,
          bio: user.bio,
          location: user.location,
          pronouns: user.pronouns,
          statusNote: user.statusNote,
          accentInk: user.accentInk,
          doodleStrokes: user.doodleStrokes,
          avatarUrl: user.avatarUrl,
          socialLinks: user.socialLinks,
          isSiteAuthor: user.isSiteAuthor,
        },
      };
    });
  }, [isOwnProfile, user]);

  const handleCopyProfileLink = async () => {
    try {
      const url = `${window.location.origin}/@${normalizedUsername}`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard indisponível em contextos restritos
    }
  };

  if (loading) {
    return (
      <section
        aria-label={`Carregando ficha de @${normalizedUsername}`}
        className="mx-auto flex w-full max-w-[780px] flex-col gap-5 py-6"
      >
        <div className="flex items-center gap-4">
          <VisitorAvatar
            username={normalizedUsername}
            size="lg"
            frame="sketch"
          />
          <div className="flex flex-col gap-1">
            <h1 className="font-sketch text-2xl text-[var(--page-ink)]">
              @{normalizedUsername}
            </h1>
            <p className="font-sketch text-sm text-[var(--page-ink-soft)] opacity-75">
              folheando ficha no caderno...
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (notFound || error || !data) {
    return (
      <section
        aria-label="Ficha não encontrada"
        className="mx-auto flex w-full max-w-[680px] flex-col items-start gap-4 py-8"
      >
        <SketchBox
          variant="b"
          doubleFrame
          crosshatchShadow
          className="paper-sheet-grain w-full"
          contentClassName="flex flex-col items-start gap-4 px-6 py-7 sm:px-8"
        >
          <h1 className="font-sketch text-2xl text-[var(--page-ink)] sm:text-3xl">
            {notFound
              ? `ficha @${normalizedUsername} não encontrada`
              : 'não foi possível abrir esta ficha'}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--page-ink-soft)]">
            {notFound
              ? 'Esse endereço ainda não tem uma página no caderno — confira o @ ou volte para explorar o portfólio.'
              : error || 'Tente recarregar daqui a pouquinho.'}
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="button"
              onClick={() => dispatchAppNavigate('/')}
              className="sketch-stamp-btn font-sketch inline-flex min-h-[40px] cursor-pointer items-center gap-2 px-4 py-1.5 text-[15px]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>voltar às artes</span>
            </button>
            <button
              type="button"
              onClick={() => dispatchAppNavigate('/diario')}
              className="font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 text-[15px] text-[var(--page-ink-soft)] underline decoration-dotted underline-offset-4 hover:text-[var(--page-ink)]"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>ir para o diário</span>
            </button>
          </div>
        </SketchBox>
      </section>
    );
  }

  const { profile, stats, recentComments, recentGuestbook } = data;
  const savedItems = data.savedItems ?? [];
  const bookmarkCount = stats.bookmarkCount ?? savedItems.length;
  const inkColor = getVisitorInkColor(profile.accentInk);
  const safeSocialLinks = (profile.socialLinks ?? []).filter(
    (link) => typeof link.url === 'string' && link.url.startsWith('https://'),
  );
  const memberSince = formatMemberSince(profile.createdAt);
  const metaParts = [profile.pronouns, profile.location].filter(Boolean);

  return (
    <section
      aria-label={`Ficha pública de ${profile.displayName}`}
      className="mx-auto flex w-full max-w-[780px] flex-col gap-6 pb-4"
    >
      {/* Barra superior discreta */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => dispatchAppNavigate('/diario')}
          className="font-sketch inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 text-[14.5px] text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>diário</span>
        </button>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleCopyProfileLink()}
            className="font-sketch inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 text-[14px] text-[var(--page-ink-soft)] transition-colors hover:text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-[var(--page-accent)]" aria-hidden="true" />
                <span className="text-[var(--page-accent)]">link copiado</span>
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>copiar link</span>
              </>
            )}
          </button>

          {isOwnProfile && (
            <button
              type="button"
              onClick={() => openAuthModal('profile')}
              className="sketch-stamp-btn-secondary font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 px-3.5 py-1 text-[14px]"
            >
              <UserPen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>editar minha ficha</span>
            </button>
          )}
        </div>
      </div>

      {/* Folha principal da ficha de visitante */}
      <SketchBox
        variant="a"
        doubleFrame
        cornerTicks
        crosshatchShadow
        className="paper-sheet-grain w-full"
        contentClassName="flex flex-col gap-5 px-5 py-6 sm:px-8 sm:py-8"
      >
        <div className="flex flex-col items-start gap-5 sm:flex-row sm:gap-7">
          {/* Coluna esquerda: retrato Polaroid com cantoneiras na cor de tinta escolhida */}
          <div className="flex shrink-0 flex-col items-center gap-2.5 self-start">
            <TactilePaperTilt maxTilt={3.5}>
              <VisitorAvatar
                src={profile.avatarUrl}
                name={profile.displayName}
                username={profile.username}
                size="xl"
                frame="sketch"
                accentRing
                accentColor={inkColor}
              />
            </TactilePaperTilt>

            {memberSince && (
              <span className="text-[11px] text-[var(--page-ink-soft)] opacity-80">
                desde {memberSince}
              </span>
            )}
          </div>

          {/* Coluna direita: identidade, status do momento, bio e redes */}
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div className="flex flex-col gap-1">
              <div className="inline-flex max-w-full flex-col self-start">
                <h1 className="font-sketch text-3xl leading-[1.12] break-words text-[var(--page-ink)] sm:text-[34px]">
                  {profile.displayName}
                </h1>
                <div className="mt-0.5 max-w-[220px]">
                  <ProfileInkUnderline color={inkColor} />
                </div>
              </div>

              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                <span
                  style={{ color: inkColor }}
                  className="font-medium tracking-[0.01em]"
                >
                  @{profile.username}
                </span>

                {profile.isSiteAuthor && (
                  <span
                    style={{ color: inkColor }}
                    className="font-sketch text-[13px] opacity-95"
                  >
                    · autor do caderno
                  </span>
                )}

                {metaParts.length > 0 && (
                  <span className="text-[var(--page-ink-soft)]">
                    <span aria-hidden="true" className="mr-1.5 opacity-45">
                      ·
                    </span>
                    {profile.pronouns && <span>{profile.pronouns}</span>}
                    {profile.pronouns && profile.location && (
                      <span aria-hidden="true" className="mx-1.5 opacity-45">
                        ·
                      </span>
                    )}
                    {profile.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin
                          className="h-3 w-3 shrink-0 opacity-75"
                          aria-hidden="true"
                        />
                        <span>{profile.location}</span>
                      </span>
                    )}
                  </span>
                )}
              </div>
            </div>

            {/* Frase de status do momento — recorte de margem sem borda pesada */}
            {profile.statusNote && (
              <div className="sketch-note-slip flex items-start gap-2 px-3.5 py-2.5">
                <Sparkles
                  style={{ color: inkColor }}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-85"
                  aria-hidden="true"
                />
                <p className="text-[13.5px] leading-relaxed italic text-[var(--page-ink)]">
                  “{profile.statusNote}”
                </p>
              </div>
            )}

            {/* Bio legível */}
            {profile.bio ? (
              <p className="whitespace-pre-line text-[14.5px] leading-[1.75] break-words text-[var(--page-ink)]/95">
                {profile.bio}
              </p>
            ) : (
              <p className="font-sketch text-sm text-[var(--page-ink-soft)] opacity-75">
                {isOwnProfile
                  ? 'esta folha da sua ficha ainda está em branco — conte um pouco sobre você ou faça um rabisco!'
                  : 'passando pelo caderno sem bio por enquanto.'}
              </p>
            )}

            {/* Redes sociais carimbadas */}
            {safeSocialLinks.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {safeSocialLinks.map((link) => (
                  <a
                    key={`${link.platform}-${link.url}`}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sketch-social-stamp inline-flex min-h-[38px] max-w-full items-center gap-2 px-3 py-1.5 text-[var(--page-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                  >
                    {renderSocialIcon(link.platform)}
                    <span className="font-sketch text-[14px] leading-none">
                      {link.label.toLowerCase()}
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-[11px] opacity-40"
                    >
                      ·
                    </span>
                    <span className="max-w-[160px] truncate text-[11.5px] text-[var(--page-ink-soft)]">
                      {formatSocialDisplayHandle(link)}
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Rabisco / assinatura pessoal desenhada à mão */}
        {profile.doodleStrokes && profile.doodleStrokes.length > 0 && (
          <>
            <SketchDivider
              orientation="horizontal"
              variant="c"
              dashed
              className="opacity-45"
            />
            <div className="flex flex-col gap-1.5">
              <span className="font-sketch text-[13px] text-[var(--page-ink-soft)]">
                rabisco pessoal
              </span>
              <div className="border border-dashed border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/55 px-3 py-2">
                <SignatureSvg
                  strokes={profile.doodleStrokes}
                  strokeColor={inkColor}
                  strokeWidth={2.25}
                  className="mx-auto h-16 w-full max-w-[340px] sm:h-20"
                  label={`Rabisco pessoal de ${profile.displayName}`}
                />
              </div>
            </div>
          </>
        )}

        {/* Linha editorial de atividade (sem caixas/pílulas) */}
        <SketchDivider
          orientation="horizontal"
          variant="b"
          dashed
          className="opacity-40"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--page-ink-soft)]">
          <p className="tabular-nums">
            {stats.commentCount}{' '}
            {stats.commentCount === 1 ? 'comentário' : 'comentários'}
            <span aria-hidden="true" className="mx-2 opacity-45">
              ·
            </span>
            {stats.guestbookCount}{' '}
            {stats.guestbookCount === 1 ? 'recado assinado' : 'recados assinados'}
            <span aria-hidden="true" className="mx-2 opacity-45">
              ·
            </span>
            {bookmarkCount}{' '}
            {bookmarkCount === 1 ? 'item salvo' : 'itens salvos'}
          </p>
          {profile.isSiteAuthor && (
            <button
              type="button"
              onClick={() => dispatchAppNavigate('/diario')}
              className="font-sketch cursor-pointer text-[13.5px] text-[var(--page-ink)] underline decoration-dotted underline-offset-4 hover:text-[var(--page-accent)]"
            >
              ler o diário →
            </button>
          )}
        </div>
      </SketchBox>

      {/* Participação no caderno: comentários & recados */}
      <div className="flex flex-col gap-4 pt-1">
        <div
          role="tablist"
          aria-label="Participações no caderno"
          className="flex items-center gap-6 border-b border-dashed border-[var(--page-ink)]/25 pb-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'comments'}
            onClick={() => setActiveTab('comments')}
            className={`font-sketch relative inline-flex min-h-[38px] cursor-pointer flex-col items-start justify-center px-1 text-[17px] whitespace-nowrap transition-colors ${
              activeTab === 'comments'
                ? 'text-[var(--page-ink)]'
                : 'text-[var(--page-ink-soft)] opacity-65 hover:opacity-100'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>comentários</span>
              <span className="text-[11px] tabular-nums opacity-75">
                ({stats.commentCount})
              </span>
            </span>
            <span className="mt-0.5 block h-2.5 w-full">
              {activeTab === 'comments' && (
                <ProfileInkUnderline color={inkColor} />
              )}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'guestbook'}
            onClick={() => setActiveTab('guestbook')}
            className={`font-sketch relative inline-flex min-h-[38px] cursor-pointer flex-col items-start justify-center px-1 text-[17px] whitespace-nowrap transition-colors ${
              activeTab === 'guestbook'
                ? 'text-[var(--page-ink)]'
                : 'text-[var(--page-ink-soft)] opacity-65 hover:opacity-100'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>recados</span>
              <span className="text-[11px] tabular-nums opacity-75">
                ({stats.guestbookCount})
              </span>
            </span>
            <span className="mt-0.5 block h-2.5 w-full">
              {activeTab === 'guestbook' && (
                <ProfileInkUnderline color={inkColor} />
              )}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'saved'}
            onClick={() => setActiveTab('saved')}
            className={`font-sketch relative inline-flex min-h-[38px] cursor-pointer flex-col items-start justify-center px-1 text-[17px] whitespace-nowrap transition-colors ${
              activeTab === 'saved'
                ? 'text-[var(--page-ink)]'
                : 'text-[var(--page-ink-soft)] opacity-65 hover:opacity-100'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              <span>salvos</span>
              <span className="text-[11px] tabular-nums opacity-75">
                ({bookmarkCount})
              </span>
            </span>
            <span className="mt-0.5 block h-2.5 w-full">
              {activeTab === 'saved' && (
                <ProfileInkUnderline color={inkColor} />
              )}
            </span>
          </button>
        </div>

        {activeTab === 'comments' ? (
          recentComments.length === 0 ? (
            <p className="py-4 font-sketch text-[15px] text-[var(--page-ink-soft)] opacity-80">
              {isOwnProfile
                ? 'você ainda não comentou em nenhuma arte, recomendação ou nota do diário.'
                : 'nenhum comentário publicado por aqui ainda.'}
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-dashed divide-[var(--page-ink)]/18">
              {recentComments.map((comment) => {
                const target = getTargetMeta(comment);
                const dateLabel = formatShortDate(comment.createdAt);
                return (
                  <motion.article
                    key={comment.id}
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16 }}
                    className="flex flex-col gap-1.5 py-3.5 first:pt-1"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => dispatchAppNavigate(target.href)}
                        className="group inline-flex max-w-full cursor-pointer items-baseline gap-1.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                      >
                        <span className="text-[11.5px] text-[var(--page-ink-soft)]">
                          {target.prefix}
                        </span>
                        <span
                          style={{ color: inkColor }}
                          className="truncate font-sketch text-[14.5px] underline-offset-4 group-hover:underline"
                        >
                          {comment.targetLabel}
                        </span>
                      </button>

                      {dateLabel && (
                        <span className="shrink-0 text-[11px] tabular-nums text-[var(--page-ink-soft)] opacity-75">
                          {dateLabel}
                        </span>
                      )}
                    </div>

                    <p className="whitespace-pre-line text-[14px] leading-[1.68] break-words text-[var(--page-ink)]/95">
                      {comment.body}
                    </p>
                  </motion.article>
                );
              })}
            </div>
          )
        ) : activeTab === 'guestbook' ? (
          recentGuestbook.length === 0 ? (
            <p className="py-4 font-sketch text-[15px] text-[var(--page-ink-soft)] opacity-80">
              {isOwnProfile
                ? 'você ainda não deixou um recado no caderno.'
                : 'nenhum recado assinado no caderno ainda.'}
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-dashed divide-[var(--page-ink)]/18">
              {recentGuestbook.map((entry) => {
                const dateLabel = formatShortDate(entry.createdAt);
                return (
                  <motion.article
                    key={entry.id}
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16 }}
                    className="flex flex-col gap-2 py-3.5 first:pt-1"
                  >
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => dispatchAppNavigate('/recados')}
                        style={{ color: inkColor }}
                        className="cursor-pointer font-sketch text-[14px] underline-offset-4 hover:underline"
                      >
                        no caderno de recados
                      </button>
                      {dateLabel && (
                        <span className="shrink-0 text-[11px] tabular-nums text-[var(--page-ink-soft)] opacity-75">
                          {dateLabel}
                        </span>
                      )}
                    </div>

                    {entry.message && (
                      <p className="whitespace-pre-line text-[14px] leading-[1.68] break-words text-[var(--page-ink)]/95">
                        {entry.message}
                      </p>
                    )}

                    {entry.signatureStrokes && entry.signatureStrokes.length > 0 && (
                      <div className="max-w-[260px] pt-0.5">
                        <SignatureSvg
                          strokes={entry.signatureStrokes}
                          strokeWidth={2}
                          className="h-12 w-full"
                          label={`Assinatura de ${entry.author}`}
                        />
                      </div>
                    )}
                  </motion.article>
                );
              })}
            </div>
          )
        ) : savedItems.length === 0 ? (
          <p className="py-4 font-sketch text-[15px] text-[var(--page-ink-soft)] opacity-80">
            {isOwnProfile
              ? 'você ainda não salvou nenhuma arte ou nota do diário.'
              : 'nenhuma arte ou nota salva por aqui ainda.'}
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-dashed divide-[var(--page-ink)]/18">
            {savedItems.map((item) => {
              const dateLabel = formatShortDate(item.savedAt);
              const isArtwork = item.targetType === 'artwork';
              const targetHref = isArtwork
                ? `/?arte=${encodeURIComponent(item.targetId)}`
                : item.slug
                  ? `/diario/${encodeURIComponent(item.slug)}`
                  : '/diario';

              return (
                <motion.article
                  key={item.id}
                  initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16 }}
                  className="py-3.5 first:pt-1"
                >
                  <button
                    type="button"
                    onClick={() => dispatchAppNavigate(targetHref)}
                    className="group flex w-full cursor-pointer items-start gap-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                  >
                    {item.imageUrl && (
                      <SavedItemThumb src={item.imageUrl} alt={item.title} />
                    )}

                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--page-ink-soft)]">
                          {isArtwork ? (
                            <Palette className="h-3 w-3 opacity-80" aria-hidden="true" />
                          ) : (
                            <BookOpen className="h-3 w-3 opacity-80" aria-hidden="true" />
                          )}
                          <span>{isArtwork ? 'arte salva' : 'nota do diário'}</span>
                          {!isArtwork && item.mood && (
                            <>
                              <span aria-hidden="true" className="opacity-45">
                                ·
                              </span>
                              <span>{item.mood}</span>
                            </>
                          )}
                        </span>

                        {dateLabel && (
                          <span className="shrink-0 text-[11px] tabular-nums text-[var(--page-ink-soft)] opacity-75">
                            {dateLabel}
                          </span>
                        )}
                      </div>

                      <h3
                        style={{ color: inkColor }}
                        className="font-sketch text-[16px] leading-snug underline-offset-4 group-hover:underline"
                      >
                        {item.title || (isArtwork ? 'Arte sem título' : 'Nota do diário')}
                      </h3>

                      {!isArtwork && item.excerpt && (
                        <p className="line-clamp-2 text-[13.5px] leading-relaxed text-[var(--page-ink)]/85">
                          {item.excerpt}
                        </p>
                      )}
                    </div>
                  </button>
                </motion.article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
