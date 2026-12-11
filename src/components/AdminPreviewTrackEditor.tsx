import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Disc3,
  Link2,
  Loader2,
  Music2,
  Pause,
  Play,
  Search,
  Trash2,
} from 'lucide-react';
import {
  resolveSoundCloudPreview,
  resolveSpotifyPreview,
  searchMusicPreviews,
  type DiscographyItem,
  type PreviewTrack,
  type SpotifyPreviewResolution,
} from '../lib/portfolioData';
import {
  getPreviewTrackKey,
  startPreviewFromGesture,
  stopPreviewAudio,
  togglePreviewPlayPause,
  usePreviewAudioState,
} from '../lib/previewAudio';

type PickerMode = 'spotify' | 'search' | 'soundcloud';

const COMPLETE_SPOTIFY_URL_RE =
  /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z0-9-]+\/)?(?:embed\/)?(track|album|artist)\/[A-Za-z0-9]{10,40}(?:[/?#].*)?$/i;

function isCompleteSpotifyUrl(raw: string): boolean {
  return COMPLETE_SPOTIFY_URL_RE.test(raw.trim());
}

function providerLabel(provider: PreviewTrack['provider']): string {
  switch (provider) {
    case 'itunes':
      return 'prévia 30s · iTunes';
    case 'deezer':
      return 'prévia 30s · Deezer';
    case 'spotify':
      return 'player compacto · Spotify';
    case 'soundcloud':
      return 'player compacto · SoundCloud';
  }
}

interface AdminPreviewTrackEditorProps {
  value: PreviewTrack | null;
  artistHint?: string;
  spotifyUrlHint?: string;
  soundcloudUrlHint?: string;
  discography?: DiscographyItem[];
  onChange: (next: PreviewTrack | null) => void;
}

export function AdminPreviewTrackEditor({
  value,
  artistHint = '',
  spotifyUrlHint = '',
  soundcloudUrlHint = '',
  discography = [],
  onChange,
}: AdminPreviewTrackEditorProps) {
  const initialSpotifySource =
    value?.sourceUrl && isCompleteSpotifyUrl(value.sourceUrl)
      ? value.sourceUrl
      : '';
  const [mode, setMode] = useState<PickerMode>('spotify');
  const [spotifyInput, setSpotifyInput] = useState(initialSpotifySource);
  const [searchInput, setSearchInput] = useState('');
  const [soundcloudInput, setSoundcloudInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [spotifyResult, setSpotifyResult] =
    useState<SpotifyPreviewResolution | null>(null);
  const [searchResults, setSearchResults] = useState<PreviewTrack[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const resolveSeqRef = useRef(0);
  const lastResolvedUrlRef = useRef(initialSpotifySource);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const audioState = usePreviewAudioState();

  // Pausa qualquer pré-escuta quando o editor desmontar
  useEffect(() => {
    return () => {
      stopPreviewAudio();
    };
  }, []);

  const spotifyDiscShortcuts = discography.filter(
    (disc) =>
      disc.listenUrl &&
      /open\.spotify\.com\/(?:intl-[a-z0-9-]+\/)?track\//i.test(disc.listenUrl),
  );

  const handleResolveSpotify = useCallback(
    async (overrideUrl?: string) => {
      const targetUrl = (overrideUrl ?? spotifyInput).trim();
      if (!targetUrl) {
        setError('Cole o link de uma música do Spotify.');
        return;
      }
      if (overrideUrl !== undefined) {
        setSpotifyInput(overrideUrl);
      }

      lastResolvedUrlRef.current = targetUrl;
      resolveSeqRef.current += 1;
      const currentSeq = resolveSeqRef.current;

      setError(null);
      setLoading(true);
      setSpotifyResult(null);
      stopPreviewAudio();

      try {
        const resolved = await resolveSpotifyPreview(targetUrl, artistHint);
        if (currentSeq !== resolveSeqRef.current) return;
        setSpotifyResult(resolved);
        if (resolved.primaryMatch) {
          onChangeRef.current(resolved.primaryMatch);
        } else if (resolved.spotifyFallback) {
          // Aplica automaticamente o fallback seguro do player compacto oficial do Spotify
          onChangeRef.current(resolved.spotifyFallback);
        }
      } catch (err) {
        if (currentSeq !== resolveSeqRef.current) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível localizar a prévia para este link.',
        );
      } finally {
        if (currentSeq === resolveSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [artistHint, spotifyInput],
  );

  // Conversão automática ao colar ou digitar um link completo do Spotify
  useEffect(() => {
    if (mode !== 'spotify') return;
    const trimmed = spotifyInput.trim();
    if (!trimmed || !isCompleteSpotifyUrl(trimmed)) return;
    if (trimmed === lastResolvedUrlRef.current) return;

    const timer = window.setTimeout(() => {
      void handleResolveSpotify(trimmed);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [handleResolveSpotify, mode, spotifyInput]);

  const handleSearchByName = async () => {
    const query = searchInput.trim() || artistHint.trim();
    if (query.length < 2) {
      setError('Digite o nome da música ou artista para buscar.');
      return;
    }
    if (!searchInput.trim() && artistHint.trim()) {
      setSearchInput(artistHint.trim());
    }

    setError(null);
    setLoading(true);
    setHasSearched(false);
    stopPreviewAudio();

    try {
      const items = await searchMusicPreviews(query, artistHint);
      setSearchResults(items);
      setHasSearched(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao buscar prévias musicais.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResolveSoundCloud = async (overrideUrl?: string) => {
    const targetUrl = (overrideUrl ?? soundcloudInput).trim();
    if (!targetUrl) {
      setError('Cole o link da música ou perfil no SoundCloud.');
      return;
    }
    if (overrideUrl) setSoundcloudInput(overrideUrl);

    setError(null);
    setLoading(true);
    stopPreviewAudio();

    try {
      const track = await resolveSoundCloudPreview(targetUrl, artistHint);
      onChange(track);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível validar o link do SoundCloud.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAudition = (track: PreviewTrack) => {
    const key = getPreviewTrackKey(track);
    if (audioState.activeKey === key && audioState.status === 'playing') {
      togglePreviewPlayPause(track);
    } else {
      startPreviewFromGesture(track);
    }
  };

  const isTrackAuditioning = (track: PreviewTrack) =>
    audioState.activeKey === getPreviewTrackKey(track) &&
    (audioState.status === 'playing' || audioState.status === 'loading');

  const isSelected = (track: PreviewTrack) =>
    Boolean(value && getPreviewTrackKey(value) === getPreviewTrackKey(track));

  const renderCandidateRow = (track: PreviewTrack, idx: number) => {
    const active = isTrackAuditioning(track);
    const selected = isSelected(track);
    const canAudition =
      track.provider === 'itunes' || track.provider === 'deezer';

    return (
      <div
        key={`${getPreviewTrackKey(track)}-${idx}`}
        className={`flex items-center gap-2.5 border p-2 text-xs transition-colors ${
          selected
            ? 'border-[var(--page-ink)] bg-[var(--page-surface)]'
            : 'border-[var(--page-ink)]/20 bg-[var(--page-surface)]/80 hover:border-[var(--page-ink)]/50'
        }`}
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden bg-[var(--page-surface-inner)]">
          {track.artworkUrl ? (
            <img
              src={track.artworkUrl}
              alt={track.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <Disc3
              className="h-4 w-4 text-[var(--page-ink-soft)] opacity-60"
              aria-hidden="true"
            />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-[var(--page-ink)]">
            {track.title}
          </p>
          <p className="truncate text-[11px] text-[var(--page-ink-soft)]">
            {[track.artistName, providerLabel(track.provider)]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>

        {canAudition && (
          <button
            type="button"
            onClick={() => handleAudition(track)}
            aria-label={active ? `Pausar ${track.title}` : `Ouvir 30s de ${track.title}`}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 border border-[var(--page-ink)]/35 bg-[var(--page-surface-inner)]/60 px-2 text-[11px] text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]"
          >
            {active ? (
              <Pause className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Play className="h-3 w-3" aria-hidden="true" />
            )}
            <span className="whitespace-nowrap">{active ? 'Pausar' : '30s'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onChange(track);
            setError(null);
          }}
          className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 border px-2.5 text-[11px] whitespace-nowrap transition-colors ${
            selected
              ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
              : 'border-[var(--page-ink)]/45 bg-[var(--page-surface)] text-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]'
          }`}
        >
          {selected && <Check className="h-3 w-3" aria-hidden="true" />}
          <span>{selected ? 'Selecionada' : 'Usar'}</span>
        </button>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/25 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--page-ink)]">
          <Music2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Prévia musical ao clicar no artista (opcional)</span>
        </div>
        <span className="text-[11px] text-[var(--page-ink-soft)]">
          Sem upload de arquivo
        </span>
      </div>

      {/* Resumo da prévia selecionada atualmente */}
      {value && (
        <div className="flex items-center gap-2.5 border border-[var(--page-ink)] bg-[var(--page-surface)] p-2 text-xs">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden bg-[var(--page-surface-inner)]">
            {value.artworkUrl ? (
              <img
                src={value.artworkUrl}
                alt={value.title}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <Music2
                className="h-4 w-4 text-[var(--page-ink-soft)]"
                aria-hidden="true"
              />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-[var(--page-ink)]">
              {value.title}
            </p>
            <p className="truncate text-[11px] text-[var(--page-ink-soft)]">
              {[value.artistName, providerLabel(value.provider)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          {(value.provider === 'itunes' || value.provider === 'deezer') && (
            <button
              type="button"
              onClick={() => handleAudition(value)}
              aria-label={
                isTrackAuditioning(value) ? 'Pausar prévia' : 'Testar prévia 30s'
              }
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 border border-[var(--page-ink)]/40 bg-[var(--page-surface-inner)]/60 px-2.5 text-[11px] text-[var(--page-ink)] hover:border-[var(--page-ink)]"
            >
              {isTrackAuditioning(value) ? (
                <Pause className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Play className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{isTrackAuditioning(value) ? 'Pausar' : 'Testar'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              stopPreviewAudio();
              onChange(null);
            }}
            aria-label="Remover prévia musical"
            title="Remover prévia"
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] hover:text-[var(--page-accent)]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Abas de entrada: Link Spotify (principal) | Buscar por nome | SoundCloud */}
      <div
        role="tablist"
        aria-label="Como escolher a prévia musical"
        className="flex flex-wrap gap-1.5"
      >
        {(
          [
            { id: 'spotify', label: 'Link do Spotify' },
            { id: 'search', label: 'Buscar por nome' },
            { id: 'soundcloud', label: 'Link SoundCloud' },
          ] as const
        ).map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setMode(tab.id);
                setError(null);
              }}
              className={`min-h-[32px] cursor-pointer border px-2.5 py-1 text-xs whitespace-nowrap transition-colors ${
                active
                  ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                  : 'border-[var(--page-ink)]/30 bg-[var(--page-surface)] text-[var(--page-ink-soft)] hover:border-[var(--page-ink)] hover:text-[var(--page-ink)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* MODO 1 (PRINCIPAL): Colar link do Spotify e encontrar prévia 30s no iTunes/Deezer */}
      {mode === 'spotify' && (
        <div className="flex flex-col gap-2">
          <p className="text-[11px] leading-relaxed text-[var(--page-ink-soft)]">
            Cole o link de uma música do Spotify. Ao colar, o painel converte
            automaticamente para a prévia de 30s no iTunes ou Deezer — e se não
            houver prévia lá, ativa o player compacto oficial do Spotify.
          </p>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              inputMode="url"
              value={spotifyInput}
              aria-label="Link do Spotify para prévia musical"
              onChange={(e) => setSpotifyInput(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData('text').trim();
                if (isCompleteSpotifyUrl(pasted)) {
                  e.preventDefault();
                  void handleResolveSpotify(pasted);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleResolveSpotify();
                }
              }}
              placeholder="https://open.spotify.com/track/..."
              className="min-h-[36px] flex-1 border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleResolveSpotify()}
              className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center justify-center gap-1.5 border border-[var(--page-ink)] bg-[var(--page-ink)] px-3 py-1 text-xs whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-55"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{loading ? 'Convertendo...' : 'Converter prévia'}</span>
            </button>
          </div>

          {/* Atalhos rápidos a partir dos links de Spotify já cadastrados nos discos ou no artista */}
          {(spotifyDiscShortcuts.length > 0 ||
            /open\.spotify\.com\//i.test(spotifyUrlHint)) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] text-[var(--page-ink-soft)]">
                Puxar de link já salvo:
              </span>
              {spotifyDiscShortcuts.slice(0, 3).map((disc, idx) => (
                <button
                  key={`${disc.title}-${idx}`}
                  type="button"
                  disabled={loading}
                  onClick={() => void handleResolveSpotify(disc.listenUrl)}
                  className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2 py-0.5 text-[11px] text-[var(--page-ink)] hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] disabled:opacity-50"
                >
                  <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="max-w-[150px] truncate">{disc.title}</span>
                </button>
              ))}
              {/open\.spotify\.com\//i.test(spotifyUrlHint) && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleResolveSpotify(spotifyUrlHint)}
                  className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2 py-0.5 text-[11px] text-[var(--page-ink)] hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] disabled:opacity-50"
                >
                  <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Spotify do artista</span>
                </button>
              )}
            </div>
          )}

          {/* Resultados da resolução do link do Spotify */}
          {spotifyResult && (
            <div className="flex flex-col gap-1.5 pt-1">
              {spotifyResult.candidates.length > 0 ? (
                <>
                  <p className="text-[11px] text-[var(--page-ink-soft)]">
                    {spotifyResult.matchedVia === 'odesli'
                      ? `Prévia de 30s selecionada automaticamente para "${spotifyResult.resolvedTitle}":`
                      : `Prévia encontrada para "${spotifyResult.resolvedTitle}" — confira ou escolha outra versão:`}
                  </p>
                  {spotifyResult.candidates
                    .slice(0, 4)
                    .map((track, idx) => renderCandidateRow(track, idx))}
                </>
              ) : (
                <p className="text-[11px] text-[var(--page-ink-soft)]">
                  Não encontramos prévia de 30s no iTunes/Deezer para{' '}
                  <strong className="font-medium text-[var(--page-ink)]">
                    {spotifyResult.resolvedTitle}
                  </strong>
                  . Ativamos automaticamente o player compacto oficial do
                  Spotify como alternativa segura.
                </p>
              )}

              {/* Sempre oferece alternar para o player oficial do Spotify */}
              <div className="flex flex-wrap items-center justify-between gap-2 border border-dashed border-[var(--page-ink)]/30 bg-[var(--page-surface)]/70 px-2.5 py-2 text-[11px]">
                <span className="text-[var(--page-ink-soft)]">
                  {isSelected(spotifyResult.spotifyFallback)
                    ? 'Usando o player compacto oficial do Spotify.'
                    : 'Prefere o player oficial do Spotify para este link?'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    stopPreviewAudio();
                    onChange(spotifyResult.spotifyFallback);
                  }}
                  className={`inline-flex min-h-[28px] cursor-pointer items-center gap-1 border px-2.5 py-0.5 text-[11px] whitespace-nowrap transition-colors ${
                    isSelected(spotifyResult.spotifyFallback)
                      ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                      : 'border-[var(--page-ink)]/45 bg-[var(--page-surface)] text-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]'
                  }`}
                >
                  {isSelected(spotifyResult.spotifyFallback)
                    ? 'Usando player Spotify'
                    : 'Usar player do Spotify'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODO 2: Busca direta por nome no iTunes / Deezer */}
      {mode === 'search' && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={searchInput}
              aria-label="Buscar prévia musical por nome da música ou artista"
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSearchByName();
                }
              }}
              placeholder={
                artistHint
                  ? `Ex.: ${artistHint} ou nome da música`
                  : 'Nome da música ou artista'
              }
              className="min-h-[36px] flex-1 border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleSearchByName()}
              className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center justify-center gap-1.5 border border-[var(--page-ink)] bg-[var(--page-ink)] px-3 py-1 text-xs whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-55"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{loading ? 'Buscando...' : 'Buscar'}</span>
            </button>
          </div>

          {searchResults.length > 0 && (
            <div className="flex max-h-[240px] flex-col gap-1.5 overflow-y-auto pr-1">
              {searchResults.map((track, idx) => renderCandidateRow(track, idx))}
            </div>
          )}

          {hasSearched && searchResults.length === 0 && (
            <p className="text-[11px] text-[var(--page-ink-soft)]">
              Nenhuma prévia de 30s encontrada com esse termo. Tente colar o link
              do Spotify ou do SoundCloud nas outras abas.
            </p>
          )}
        </div>
      )}

      {/* MODO 3: Link do SoundCloud (fallback para bandas independentes) */}
      {mode === 'soundcloud' && (
        <div className="flex flex-col gap-2">
          <p className="text-[11px] leading-relaxed text-[var(--page-ink-soft)]">
            Ideal para bandas independentes que publicam apenas no SoundCloud.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              inputMode="url"
              value={soundcloudInput}
              aria-label="Link do SoundCloud para prévia musical"
              onChange={(e) => setSoundcloudInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleResolveSoundCloud();
                }
              }}
              placeholder="https://soundcloud.com/artista/faixa"
              className="min-h-[36px] flex-1 border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleResolveSoundCloud()}
              className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center justify-center gap-1.5 border border-[var(--page-ink)] bg-[var(--page-ink)] px-3 py-1 text-xs whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-55"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Usar SoundCloud</span>
            </button>
          </div>
          {/soundcloud\.com\//i.test(soundcloudUrlHint) && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleResolveSoundCloud(soundcloudUrlHint)}
              className="inline-flex min-h-[28px] w-fit cursor-pointer items-center gap-1 border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2 py-0.5 text-[11px] text-[var(--page-ink)] hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] disabled:opacity-50"
            >
              <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Usar o link do SoundCloud do artista</span>
            </button>
          )}
        </div>
      )}

      {error && <p className="text-[11px] text-[var(--page-accent)]">{error}</p>}
    </div>
  );
}
