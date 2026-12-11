import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Star,
  Upload,
  X,
} from 'lucide-react';
import { deleteMediaAsset, useResolvedMediaUrl } from '../lib/mediaStore';
import {
  collectRecommendationStoragePaths,
  createRecommendation,
  extractImageDimensionsFromFile,
  FIELD_LIMITS,
  normalizeInstagramUrl,
  updateRecommendation,
  uploadPortfolioImage,
  validateImageFile,
  validateOptionalHttpsUrl,
  type DiscographyItem,
  type ExternalLinkItem,
  type MediaPhotoItem,
  type PreviewTrack,
  type RecommendationRecord,
} from '../lib/portfolioData';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import {
  SketchBox,
  SketchDivider,
  type SketchVariant,
} from './SketchPrimitives';
import {
  DiscographyEditor,
  LinksListEditor,
  MediaPhotosEditor,
} from './AdminMusicEditors';
import { AdminPreviewTrackEditor } from './AdminPreviewTrackEditor';

const VARIANTS: SketchVariant[] = ['a', 'b', 'c', 'd'];

export const ARTIST_WIZARD_STEPS = [
  { id: 'identity', shortLabel: 'Capa e dados', title: 'identidade e capa' },
  { id: 'about', shortLabel: 'Sobre e links', title: 'sobre e links' },
  { id: 'discography', shortLabel: 'Discos', title: 'álbuns e singles' },
  { id: 'media', shortLabel: 'Mídias', title: 'fotos, shows e publicar' },
] as const;

export interface ArtistDraftState {
  editingId: string | null;
  editingStoragePath: string;
  editingPrevStoragePaths: string[];
  stagedMediaPaths: string[];
  step: number;
  selectedFile: File | null;
  filePreviewUrl: string | null;
  imageUrl: string;
  dimensions: { width: number; height: number };
  artist: string;
  city: string;
  album: string;
  year: string;
  members: string;
  rating: number;
  note: string;
  spotifyUrl: string;
  soundcloudUrl: string;
  instagramUrl: string;
  listenUrl: string;
  bandLinks: ExternalLinkItem[];
  discography: DiscographyItem[];
  bandPhotos: MediaPhotoItem[];
  previewTrack: PreviewTrack | null;
  variant: SketchVariant;
  published: boolean;
  featured: boolean;
  sortOrder: number;
}

export function createEmptyArtistDraft(sortOrder: number): ArtistDraftState {
  return {
    editingId: null,
    editingStoragePath: '',
    editingPrevStoragePaths: [],
    stagedMediaPaths: [],
    step: 0,
    selectedFile: null,
    filePreviewUrl: null,
    imageUrl: '',
    dimensions: { width: 1200, height: 1200 },
    artist: '',
    city: '',
    album: '',
    year: '',
    members: '',
    rating: 5,
    note: '',
    spotifyUrl: '',
    soundcloudUrl: '',
    instagramUrl: '',
    listenUrl: '',
    bandLinks: [],
    discography: [],
    bandPhotos: [],
    previewTrack: null,
    variant: 'a',
    published: true,
    featured: false,
    sortOrder,
  };
}

export function createArtistDraftFromRecord(
  item: RecommendationRecord,
): ArtistDraftState {
  return {
    editingId: item.id,
    editingStoragePath: item.storagePath ?? '',
    editingPrevStoragePaths: collectRecommendationStoragePaths(item),
    stagedMediaPaths: [],
    step: 0,
    selectedFile: null,
    filePreviewUrl: null,
    imageUrl: item.coverUrl,
    dimensions: { width: item.width, height: item.height },
    artist: item.artist,
    city: item.city ?? '',
    album: item.album === item.artist ? '' : item.album,
    year: item.year ?? '',
    members: item.members ?? '',
    rating: item.rating,
    note: item.note ?? '',
    spotifyUrl: item.spotifyUrl ?? '',
    soundcloudUrl: item.soundcloudUrl ?? '',
    instagramUrl: item.instagramUrl ?? '',
    listenUrl: item.listenUrl ?? '',
    bandLinks: item.bandLinks ?? [],
    discography: item.discography ?? [],
    bandPhotos: item.bandPhotos ?? [],
    previewTrack: item.previewTrack ?? null,
    variant: item.variant,
    published: item.published,
    featured: Boolean(item.featured),
    sortOrder: item.sortOrder,
  };
}

export function isArtistDraftDirty(
  draft: ArtistDraftState,
  baseline: ArtistDraftState | null,
): boolean {
  if (!baseline) {
    return Boolean(
      draft.selectedFile ||
        draft.artist.trim() ||
        draft.city.trim() ||
        draft.album.trim() ||
        draft.year.trim() ||
        draft.members.trim() ||
        draft.note.trim() ||
        draft.spotifyUrl.trim() ||
        draft.soundcloudUrl.trim() ||
        draft.instagramUrl.trim() ||
        draft.listenUrl.trim() ||
        draft.bandLinks.length > 0 ||
        draft.discography.length > 0 ||
        draft.bandPhotos.length > 0 ||
        Boolean(draft.previewTrack) ||
        draft.rating !== 5 ||
        draft.variant !== 'a' ||
        draft.published !== true ||
        draft.featured !== false,
    );
  }

  return (
    Boolean(draft.selectedFile) ||
    draft.imageUrl !== baseline.imageUrl ||
    draft.artist !== baseline.artist ||
    draft.city !== baseline.city ||
    draft.album !== baseline.album ||
    draft.year !== baseline.year ||
    draft.members !== baseline.members ||
    draft.rating !== baseline.rating ||
    draft.note !== baseline.note ||
    draft.spotifyUrl !== baseline.spotifyUrl ||
    draft.soundcloudUrl !== baseline.soundcloudUrl ||
    draft.instagramUrl !== baseline.instagramUrl ||
    draft.listenUrl !== baseline.listenUrl ||
    draft.variant !== baseline.variant ||
    draft.published !== baseline.published ||
    draft.featured !== baseline.featured ||
    JSON.stringify(draft.bandLinks) !== JSON.stringify(baseline.bandLinks) ||
    JSON.stringify(draft.discography) !==
      JSON.stringify(baseline.discography) ||
    JSON.stringify(draft.bandPhotos) !== JSON.stringify(baseline.bandPhotos) ||
    JSON.stringify(draft.previewTrack) !== JSON.stringify(baseline.previewTrack)
  );
}

function WizardCoverPreview({ src, alt }: { src: string; alt: string }) {
  const { resolvedUrl } = useResolvedMediaUrl(src);
  if (!resolvedUrl) {
    return (
      <div
        aria-hidden="true"
        className="h-36 w-36 animate-pulse bg-[var(--page-surface-inner)]/70"
      />
    );
  }
  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      decoding="async"
      className="max-h-44 max-w-full object-contain"
    />
  );
}

interface AdminArtistWizardProps {
  draft: ArtistDraftState;
  baseline: ArtistDraftState | null;
  onChangeDraft: (updater: (prev: ArtistDraftState) => ArtistDraftState) => void;
  onKeepAndClose: () => void;
  onDiscardAndClose: () => void;
  onSaved: (message: string) => void;
}

function formatArtistSaveError(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : 'Não foi possível salvar o artista.';
  let detail = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: string; path?: string };
    if (typeof parsed?.error === 'string' && parsed.error.trim()) {
      detail = parsed.error;
    }
  } catch {
    // Mensagem simples, não é JSON
  }

  if (/Missing or insufficient permissions/i.test(detail)) {
    return 'Permissão negada ao salvar no banco. Verifique se sua conta de administrador está ativa e tente novamente.';
  }
  if (/Quota exceeded/i.test(detail)) {
    return 'Limite diário do banco atingido. Tente novamente amanhã.';
  }
  if (/offline|unavailable|network/i.test(detail)) {
    return 'Sem conexão com o servidor agora. Verifique a internet e tente novamente.';
  }
  return detail;
}

export function AdminArtistWizard({
  draft,
  baseline,
  onChangeDraft,
  onKeepAndClose,
  onDiscardAndClose,
  onSaved,
}: AdminArtistWizardProps) {
  useBodyScrollLock(true);
  const prefersReducedMotion = useReducedMotion();
  const coverInputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [stepDirection, setStepDirection] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [subUploading, setSubUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [mediaSyncHint, setMediaSyncHint] = useState<string | null>(null);
  const [discSyncHint, setDiscSyncHint] = useState<string | null>(null);
  const [showExitPrompt, setShowExitPrompt] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadedCoverCacheRef = useRef<{
    file: File;
    url: string;
    storagePath: string;
    width: number;
    height: number;
  } | null>(null);
  const discographyFlushRef = useRef<(() => DiscographyItem | null) | null>(
    null,
  );

  const isDirty = useMemo(
    () => isArtistDraftDirty(draft, baseline),
    [draft, baseline],
  );

  const previewUrl =
    draft.filePreviewUrl || (draft.editingId ? draft.imageUrl : null);

  const flushPendingDiscIfAny = useCallback((): DiscographyItem[] => {
    const pendingDisc = discographyFlushRef.current?.();
    if (
      pendingDisc &&
      draft.discography.length < FIELD_LIMITS.maxDiscography
    ) {
      const next = [...draft.discography, pendingDisc];
      onChangeDraft((prev) => ({ ...prev, discography: next }));
      return next;
    }
    return draft.discography;
  }, [draft.discography, onChangeDraft]);

  const requestClose = useCallback(() => {
    if (submitting || subUploading) return;
    const beforeLen = draft.discography.length;
    const afterDiscs = flushPendingDiscIfAny();
    if (isDirty || afterDiscs.length > beforeLen) {
      setShowExitPrompt(true);
    } else {
      onDiscardAndClose();
    }
  }, [
    draft.discography.length,
    flushPendingDiscIfAny,
    isDirty,
    onDiscardAndClose,
    subUploading,
    submitting,
  ]);

  // ESC abre o aviso de descartar/manter (ou fecha direto se nada foi alterado)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (showExitPrompt) {
        setShowExitPrompt(false);
      } else {
        requestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [requestClose, showExitPrompt]);

  const handlePickFile = useCallback(
    async (file: File) => {
      const err = validateImageFile(file);
      if (err) {
        setFormError(err);
        return;
      }
      setFormError(null);
      const objectUrl = URL.createObjectURL(file);
      const dims = await extractImageDimensionsFromFile(file);
      onChangeDraft((prev) => {
        if (prev.filePreviewUrl) {
          URL.revokeObjectURL(prev.filePreviewUrl);
        }
        return {
          ...prev,
          selectedFile: file,
          filePreviewUrl: objectUrl,
          dimensions: dims,
        };
      });
    },
    [onChangeDraft],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLLabelElement>) => {
      event.preventDefault();
      setIsDragging(false);
      const dropped = event.dataTransfer.files?.[0];
      if (dropped) {
        void handlePickFile(dropped);
      }
    },
    [handlePickFile],
  );

  const registerStagedMedia = useCallback(
    (storagePath: string) => {
      if (!storagePath) return;
      onChangeDraft((prev) =>
        prev.stagedMediaPaths.includes(storagePath)
          ? prev
          : {
              ...prev,
              stagedMediaPaths: [...prev.stagedMediaPaths, storagePath],
            },
      );
    },
    [onChangeDraft],
  );

  const handleDiscographyChange = useCallback(
    (nextDiscs: DiscographyItem[], removedStoragePath?: string) => {
      const shouldDeleteStaged = Boolean(
        removedStoragePath &&
          draft.stagedMediaPaths.includes(removedStoragePath) &&
          !draft.editingPrevStoragePaths.includes(removedStoragePath),
      );
      if (shouldDeleteStaged && removedStoragePath) {
        void deleteMediaAsset(removedStoragePath);
      }

      onChangeDraft((prev) => ({
        ...prev,
        discography: nextDiscs,
        stagedMediaPaths: shouldDeleteStaged
          ? prev.stagedMediaPaths.filter((p) => p !== removedStoragePath)
          : prev.stagedMediaPaths,
      }));

      if (nextDiscs.length > 0) {
        setDiscSyncHint(
          `${nextDiscs.length} ${nextDiscs.length === 1 ? 'disco pronto' : 'discos prontos'} para ${draft.editingId ? 'salvar' : 'publicar'}`,
        );
      } else {
        setDiscSyncHint(null);
      }
    },
    [
      draft.editingId,
      draft.editingPrevStoragePaths,
      draft.stagedMediaPaths,
      onChangeDraft,
    ],
  );

  const handleBandPhotosChange = useCallback(
    (nextPhotos: MediaPhotoItem[], removedStoragePath?: string) => {
      const shouldDeleteStaged = Boolean(
        removedStoragePath &&
          draft.stagedMediaPaths.includes(removedStoragePath) &&
          !draft.editingPrevStoragePaths.includes(removedStoragePath),
      );
      if (shouldDeleteStaged && removedStoragePath) {
        void deleteMediaAsset(removedStoragePath);
      }

      onChangeDraft((prev) => ({
        ...prev,
        bandPhotos: nextPhotos,
        stagedMediaPaths: shouldDeleteStaged
          ? prev.stagedMediaPaths.filter((p) => p !== removedStoragePath)
          : prev.stagedMediaPaths,
      }));

      if (nextPhotos.length > 0) {
        setMediaSyncHint(
          `${nextPhotos.length} ${nextPhotos.length === 1 ? 'mídia pronta' : 'mídias prontas'} para ${draft.editingId ? 'salvar' : 'publicar'}`,
        );
      } else {
        setMediaSyncHint(null);
      }
    },
    [
      draft.editingId,
      draft.editingPrevStoragePaths,
      draft.stagedMediaPaths,
      onChangeDraft,
    ],
  );

  const validateStep = useCallback(
    (stepIndex: number): string | null => {
      if (stepIndex === 0) {
        if (!draft.selectedFile && !draft.editingId && !draft.imageUrl) {
          return 'Suba a foto ou capa principal do artista antes de avançar.';
        }
        if (!draft.artist.trim()) {
          return 'Informe o nome da banda ou artista antes de avançar.';
        }
      }
      if (stepIndex === 1) {
        const checks: Array<[string, string]> = [
          [draft.spotifyUrl, 'O link do Spotify'],
          [draft.soundcloudUrl, 'O link do SoundCloud'],
          [normalizeInstagramUrl(draft.instagramUrl), 'O Instagram da banda'],
          [draft.listenUrl, 'O link para ouvir'],
        ];
        for (const [val, label] of checks) {
          const err = validateOptionalHttpsUrl(val, label);
          if (err) return err;
        }
      }
      return null;
    },
    [draft],
  );

  const goToStep = (targetStep: number) => {
    if (targetStep === draft.step) return;
    setFormError(null);

    if (draft.step === 2) {
      flushPendingDiscIfAny();
    }

    if (targetStep > draft.step) {
      for (let i = draft.step; i < targetStep; i += 1) {
        const err = validateStep(i);
        if (err) {
          setFormError(err);
          return;
        }
      }
    }

    setStepDirection(targetStep > draft.step ? 1 : -1);
    onChangeDraft((prev) => ({ ...prev, step: targetStep }));
  };

  const handlePublish = async () => {
    if (submitting || subUploading) return;
    setFormError(null);
    const step0Err = validateStep(0);
    if (step0Err) {
      setFormError(step0Err);
      onChangeDraft((prev) => ({ ...prev, step: 0 }));
      return;
    }
    const step1Err = validateStep(1);
    if (step1Err) {
      setFormError(step1Err);
      onChangeDraft((prev) => ({ ...prev, step: 1 }));
      return;
    }

    const finalDiscography =
      draft.step === 2 ? flushPendingDiscIfAny() : draft.discography;

    setSubmitting(true);
    try {
      let finalUrl = draft.imageUrl.trim();
      let finalStoragePath = draft.editingStoragePath;
      let finalWidth = draft.dimensions.width;
      let finalHeight = draft.dimensions.height;

      if (draft.selectedFile) {
        const cached = uploadedCoverCacheRef.current;
        if (cached && cached.file === draft.selectedFile) {
          finalUrl = cached.url;
          finalStoragePath = cached.storagePath;
          finalWidth = cached.width;
          finalHeight = cached.height;
        } else {
          setUploadProgress(5);
          const uploaded = await uploadPortfolioImage(
            draft.selectedFile,
            draft.published,
            (pct) => setUploadProgress(pct),
          );
          uploadedCoverCacheRef.current = {
            file: draft.selectedFile,
            url: uploaded.url,
            storagePath: uploaded.storagePath,
            width: uploaded.width,
            height: uploaded.height,
          };
          registerStagedMedia(uploaded.storagePath);
          finalUrl = uploaded.url;
          finalStoragePath = uploaded.storagePath;
          finalWidth = uploaded.width;
          finalHeight = uploaded.height;
        }
      }

      const payload = {
        category: 'artist' as const,
        album: draft.album.trim() || draft.artist.trim(),
        artist: draft.artist,
        year: draft.year,
        city: draft.city,
        members: draft.members,
        coverUrl: finalUrl,
        storagePath: finalStoragePath,
        rating: draft.rating,
        note: draft.note,
        listenUrl: draft.listenUrl,
        spotifyUrl: draft.spotifyUrl,
        soundcloudUrl: draft.soundcloudUrl,
        instagramUrl: draft.instagramUrl,
        bandLinks: draft.bandLinks,
        bandPhotos: draft.bandPhotos,
        discography: finalDiscography,
        previewTrack: draft.previewTrack,
        width: finalWidth,
        height: finalHeight,
        variant: draft.variant,
        sortOrder: draft.sortOrder,
        published: draft.published,
        featured: draft.featured,
      };

      const savedPaths = new Set(collectRecommendationStoragePaths(payload));
      const unusedStaged = draft.stagedMediaPaths.filter(
        (p) => p && !savedPaths.has(p),
      );

      if (draft.editingId) {
        await updateRecommendation(
          draft.editingId,
          payload,
          draft.editingPrevStoragePaths,
        );
        if (unusedStaged.length > 0) {
          void Promise.allSettled(
            unusedStaged.map((path) => deleteMediaAsset(path)),
          );
        }
        uploadedCoverCacheRef.current = null;
        onSaved('Ficha do artista atualizada.');
      } else {
        await createRecommendation(payload);
        if (unusedStaged.length > 0) {
          void Promise.allSettled(
            unusedStaged.map((path) => deleteMediaAsset(path)),
          );
        }
        uploadedCoverCacheRef.current = null;
        onSaved('Artista publicado em Recomendações.');
      }
    } catch (error) {
      setFormError(formatArtistSaveError(error));
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const currentStepMeta = ARTIST_WIZARD_STEPS[draft.step] ?? ARTIST_WIZARD_STEPS[0];
  const isLastStep = draft.step === ARTIST_WIZARD_STEPS.length - 1;
  const linksCount =
    [
      draft.spotifyUrl,
      draft.soundcloudUrl,
      draft.instagramUrl,
      draft.listenUrl,
    ].filter((u) => u.trim().length > 0).length + draft.bandLinks.length;

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={draft.editingId ? 'Editar artista' : 'Novo artista por etapas'}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={requestClose}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[var(--page-scrim)] px-3 py-4 backdrop-blur-[2px] sm:px-5 sm:py-6"
    >
      <motion.div
        initial={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 12, scale: 0.98 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={
          prefersReducedMotion
            ? { opacity: 0 }
            : { opacity: 0, y: 8, scale: 0.98 }
        }
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[640px] pr-2 pb-2"
      >
        <SketchBox
          variant="a"
          doubleFrame
          cornerTicks
          crosshatchShadow
          className="paper-sheet-grain w-full"
          contentClassName="relative flex max-h-[88dvh] flex-col overflow-hidden p-5 sm:p-7"
        >
          {/* Cabeçalho compacto */}
          <div className="flex shrink-0 items-center justify-between gap-3">
            <div className="flex flex-col">
              <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                {draft.editingId ? 'Editando artista' : 'Novo artista'} · Etapa{' '}
                {draft.step + 1} de {ARTIST_WIZARD_STEPS.length}
              </span>
              <h2 className="font-sketch text-xl text-[var(--page-ink)] sm:text-2xl">
                {currentStepMeta.title}
              </h2>
            </div>

            <button
              type="button"
              onClick={requestClose}
              aria-label="Fechar cadastro do artista"
              className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {/* Barra de etapas clicável */}
          <nav
            aria-label="Etapas do cadastro de artista"
            className="mt-3 mb-4 grid shrink-0 grid-cols-4 gap-1.5 border-y border-[var(--page-ink)]/15 py-2.5"
          >
            {ARTIST_WIZARD_STEPS.map((st, idx) => {
              const isCurrent = idx === draft.step;
              const isPast = idx < draft.step;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => goToStep(idx)}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 border px-2 py-1 text-xs whitespace-nowrap transition-colors ${
                    isCurrent
                      ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                      : isPast
                        ? 'border-[var(--page-ink)]/40 bg-[var(--page-surface-inner)]/50 text-[var(--page-ink)] hover:border-[var(--page-ink)]'
                        : 'border-[var(--page-ink)]/20 text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                  }`}
                >
                  <span className="tabular-nums opacity-80">
                    {isPast ? (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      `${idx + 1}.`
                    )}
                  </span>
                  <span className="truncate">{st.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          {/* Corpo rolável da etapa atual */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={draft.step}
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: stepDirection * 14 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: stepDirection * -14 }
                }
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col gap-4 pb-2"
              >
                {/* ETAPA 1: Identidade e Capa */}
                {draft.step === 0 && (
                  <>
                    <label
                      htmlFor={coverInputId}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDrop}
                      className={`flex cursor-pointer flex-col items-center justify-center gap-2 border border-dashed px-4 py-6 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--page-ink)] ${
                        isDragging
                          ? 'border-[var(--page-accent)] bg-[var(--page-accent-soft)]'
                          : 'border-[var(--page-ink)]/40 bg-[var(--page-surface-inner)]/40 hover:bg-[var(--page-hover-tint)]'
                      }`}
                    >
                      <input
                        id={coverInputId}
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.currentTarget.value = '';
                          if (file) void handlePickFile(file);
                        }}
                      />
                      {previewUrl ? (
                        <WizardCoverPreview
                          src={previewUrl}
                          alt="Prévia da capa do artista"
                        />
                      ) : (
                        <Upload
                          className="h-6 w-6 text-[var(--page-ink-soft)]"
                          aria-hidden="true"
                        />
                      )}
                      <p className="text-xs text-[var(--page-ink)]">
                        {draft.selectedFile
                          ? draft.selectedFile.name
                          : draft.editingId
                            ? 'Clique ou arraste do computador para trocar a capa'
                            : 'Foto ou capa principal do artista (subir do computador)'}
                      </p>
                      <p className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                        {draft.selectedFile
                          ? `${draft.dimensions.width} × ${draft.dimensions.height} px · ${(draft.selectedFile.size / 1024 / 1024).toFixed(2)} MB`
                          : 'PNG, JPG, WebP, GIF ou AVIF · até 25 MB'}
                      </p>
                    </label>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_170px]">
                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Nome da banda / artista *</span>
                        <input
                          type="text"
                          value={draft.artist}
                          onChange={(e) =>
                            onChangeDraft((prev) => ({
                              ...prev,
                              artist: e.target.value,
                            }))
                          }
                          maxLength={FIELD_LIMITS.artist}
                          placeholder="Ex: Terno Rei"
                          className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Cidade</span>
                        <input
                          type="text"
                          value={draft.city}
                          onChange={(e) =>
                            onChangeDraft((prev) => ({
                              ...prev,
                              city: e.target.value,
                            }))
                          }
                          maxLength={FIELD_LIMITS.city}
                          placeholder="São Paulo - SP"
                          className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-[1fr_92px] gap-3">
                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Disco ou frase em destaque (opcional)</span>
                        <input
                          type="text"
                          value={draft.album}
                          onChange={(e) =>
                            onChangeDraft((prev) => ({
                              ...prev,
                              album: e.target.value,
                            }))
                          }
                          maxLength={FIELD_LIMITS.album}
                          placeholder="Opcional"
                          className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Ano</span>
                        <input
                          type="text"
                          value={draft.year}
                          onChange={(e) =>
                            onChangeDraft((prev) => ({
                              ...prev,
                              year: e.target.value,
                            }))
                          }
                          maxLength={FIELD_LIMITS.year}
                          placeholder="2025"
                          className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                    </div>

                    <AdminPreviewTrackEditor
                      value={draft.previewTrack}
                      artistHint={draft.artist}
                      spotifyUrlHint={draft.spotifyUrl}
                      soundcloudUrlHint={draft.soundcloudUrl}
                      discography={draft.discography}
                      onChange={(next) =>
                        onChangeDraft((prev) => ({
                          ...prev,
                          previewTrack: next,
                        }))
                      }
                    />

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-[var(--page-ink-soft)]">
                          Moldura:
                        </span>
                        {VARIANTS.map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() =>
                              onChangeDraft((prev) => ({ ...prev, variant: v }))
                            }
                            className={`h-8 w-8 cursor-pointer border text-xs uppercase transition-colors ${
                              draft.variant === v
                                ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                                : 'border-[var(--page-ink)]/30 text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                            }`}
                          >
                            {v}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--page-ink)]">
                          <input
                            type="checkbox"
                            checked={draft.published}
                            onChange={(e) =>
                              onChangeDraft((prev) => ({
                                ...prev,
                                published: e.target.checked,
                              }))
                            }
                            className="h-4 w-4 accent-[var(--page-ink)]"
                          />
                          <span>Publicado no site</span>
                        </label>

                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--page-ink)]">
                          <input
                            type="checkbox"
                            checked={draft.featured}
                            onChange={(e) =>
                              onChangeDraft((prev) => ({
                                ...prev,
                                featured: e.target.checked,
                              }))
                            }
                            className="h-4 w-4 accent-[var(--page-accent)]"
                          />
                          <span className="inline-flex items-center gap-1">
                            <Star
                              className={`h-3.5 w-3.5 ${
                                draft.featured
                                  ? 'fill-[var(--page-accent)] text-[var(--page-accent)]'
                                  : 'text-[var(--page-ink-soft)]'
                              }`}
                              aria-hidden="true"
                            />
                            <span>Destacar no topo</span>
                          </span>
                        </label>
                      </div>
                    </div>
                  </>
                )}

                {/* ETAPA 2: Sobre e Links */}
                {draft.step === 1 && (
                  <>
                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>Integrantes</span>
                      <input
                        type="text"
                        value={draft.members}
                        onChange={(e) =>
                          onChangeDraft((prev) => ({
                            ...prev,
                            members: e.target.value,
                          }))
                        }
                        maxLength={FIELD_LIMITS.members}
                        placeholder="Ex: Ana (voz), Pedro (guitarra), Lucas (bateria)"
                        className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[var(--page-ink-soft)]">
                        Nota ({draft.rating}/5)
                      </span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() =>
                              onChangeDraft((prev) => ({
                                ...prev,
                                rating: star,
                              }))
                            }
                            aria-label={`Nota ${star} de 5`}
                            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-[var(--page-ink)] transition-transform hover:scale-110"
                          >
                            <Star
                              className="h-4.5 w-4.5"
                              fill={star <= draft.rating ? 'currentColor' : 'none'}
                              aria-hidden="true"
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>Anotação / Comentário sobre o artista</span>
                      <textarea
                        rows={3}
                        value={draft.note}
                        onChange={(e) =>
                          onChangeDraft((prev) => ({
                            ...prev,
                            note: e.target.value,
                          }))
                        }
                        maxLength={FIELD_LIMITS.note}
                        placeholder="Por que você recomenda essa banda?"
                        className="w-full resize-y border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Link Spotify</span>
                        <input
                          type="text"
                          inputMode="url"
                          value={draft.spotifyUrl}
                          onChange={(e) =>
                            onChangeDraft((prev) => ({
                              ...prev,
                              spotifyUrl: e.target.value,
                            }))
                          }
                          maxLength={FIELD_LIMITS.listenUrl}
                          placeholder="https://open.spotify.com/..."
                          className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Link SoundCloud</span>
                        <input
                          type="text"
                          inputMode="url"
                          value={draft.soundcloudUrl}
                          onChange={(e) =>
                            onChangeDraft((prev) => ({
                              ...prev,
                              soundcloudUrl: e.target.value,
                            }))
                          }
                          maxLength={FIELD_LIMITS.listenUrl}
                          placeholder="https://soundcloud.com/..."
                          className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Instagram (@ ou link)</span>
                        <input
                          type="text"
                          value={draft.instagramUrl}
                          onChange={(e) =>
                            onChangeDraft((prev) => ({
                              ...prev,
                              instagramUrl: e.target.value,
                            }))
                          }
                          maxLength={FIELD_LIMITS.listenUrl}
                          placeholder="@banda ou https://instagram.com/..."
                          className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Outro link p/ ouvir</span>
                        <input
                          type="text"
                          inputMode="url"
                          value={draft.listenUrl}
                          onChange={(e) =>
                            onChangeDraft((prev) => ({
                              ...prev,
                              listenUrl: e.target.value,
                            }))
                          }
                          maxLength={FIELD_LIMITS.listenUrl}
                          placeholder="Bandcamp, YouTube..."
                          className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border border-[var(--page-ink)]/20 bg-[var(--page-surface-inner)]/25 px-3 py-2 text-xs">
                      <span className="text-[var(--page-ink-soft)]">
                        {draft.previewTrack
                          ? `Prévia configurada: ${draft.previewTrack.title}`
                          : 'Prévia musical ao clicar no artista: nenhuma selecionada ainda'}
                      </span>
                      <button
                        type="button"
                        onClick={() => goToStep(0)}
                        className="shrink-0 cursor-pointer text-[11px] font-medium text-[var(--page-ink)] underline underline-offset-2 hover:opacity-80"
                      >
                        {draft.previewTrack
                          ? 'Alterar prévia na etapa 1'
                          : 'Configurar na etapa 1'}
                      </button>
                    </div>

                    <LinksListEditor
                      title="Links extras da banda"
                      items={draft.bandLinks}
                      maxItems={FIELD_LIMITS.maxBandLinks}
                      onChange={(next) =>
                        onChangeDraft((prev) => ({ ...prev, bandLinks: next }))
                      }
                    />
                  </>
                )}

                {/* ETAPA 3: Capas dos álbuns e músicas */}
                {draft.step === 2 && (
                  <>
                    <p className="text-xs leading-relaxed text-[var(--page-ink-soft)]">
                      Adicione capas de álbuns, EPs ou singles marcantes do
                      artista. Esta etapa é opcional — você pode pular e voltar
                      depois.
                    </p>
                    <DiscographyEditor
                      items={draft.discography}
                      published={draft.published}
                      syncHint={discSyncHint}
                      pendingFlushRef={discographyFlushRef}
                      onUploadingChange={setSubUploading}
                      onAssetUploaded={registerStagedMedia}
                      onChange={handleDiscographyChange}
                    />
                  </>
                )}

                {/* ETAPA 4: Mídias da banda (fotos e posters) + Resumo */}
                {draft.step === 3 && (
                  <>
                    <p className="text-xs leading-relaxed text-[var(--page-ink-soft)]">
                      Suba fotos da banda e posters de shows juntos. Você pode
                      selecionar vários arquivos do computador de uma vez.
                    </p>
                    <MediaPhotosEditor
                      title="Mídias da banda (fotos e posters de shows)"
                      items={draft.bandPhotos}
                      maxItems={FIELD_LIMITS.maxBandPhotos}
                      published={draft.published}
                      syncHint={mediaSyncHint}
                      onUploadingChange={setSubUploading}
                      onAssetUploaded={registerStagedMedia}
                      onChange={handleBandPhotosChange}
                    />

                    <SketchDivider orientation="horizontal" variant="b" dashed />

                    <div className="flex flex-col gap-1 bg-[var(--page-surface-inner)]/45 px-3.5 py-3 text-xs">
                      <p className="font-medium text-[var(--page-ink)]">
                        Resumo antes de publicar: {draft.artist || 'Sem nome'}
                      </p>
                      <p className="tabular-nums text-[var(--page-ink-soft)]">
                        {[
                          draft.city || null,
                          `${linksCount} ${linksCount === 1 ? 'link' : 'links'}`,
                          `${draft.discography.length} ${draft.discography.length === 1 ? 'disco' : 'discos'}`,
                          `${draft.bandPhotos.length} ${draft.bandPhotos.length === 1 ? 'mídia' : 'mídias'}`,
                          draft.previewTrack
                            ? draft.previewTrack.provider === 'itunes' ||
                              draft.previewTrack.provider === 'deezer'
                              ? 'prévia 30s ativa'
                              : `player ${draft.previewTrack.provider === 'spotify' ? 'Spotify' : 'SoundCloud'}`
                            : 'sem prévia musical',
                          draft.published ? 'publicado' : 'rascunho oculto',
                          draft.featured ? 'em destaque' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Progresso e erros sempre visíveis fora da área rolável */}
          {uploadProgress !== null && (
            <div className="mt-3 flex shrink-0 flex-col gap-1">
              <div className="flex justify-between text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                <span>Enviando capa principal...</span>
                <span>{uploadProgress}%</span>
              </div>
              <progress
                value={uploadProgress}
                max={100}
                aria-label="Progresso do envio"
                className="h-1.5 w-full appearance-none overflow-hidden bg-[var(--page-surface-inner)] [&::-moz-progress-bar]:bg-[var(--page-ink)] [&::-webkit-progress-bar]:bg-[var(--page-surface-inner)] [&::-webkit-progress-value]:bg-[var(--page-ink)]"
              />
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="mt-3 shrink-0 border border-[var(--page-accent)]/45 bg-[var(--page-accent-soft)] p-3 text-xs text-[var(--page-ink)]"
            >
              {formError}
            </div>
          )}

          {/* Rodapé fixo com navegação por etapas */}
          <div className="mt-4 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--page-ink)]/15 pt-3.5">
            {draft.step > 0 ? (
              <button
                type="button"
                onClick={() => goToStep(draft.step - 1)}
                disabled={submitting || subUploading}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/35 px-4 py-2 text-xs font-medium whitespace-nowrap text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Etapa anterior</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={requestClose}
                disabled={submitting || subUploading}
                className="inline-flex min-h-[42px] cursor-pointer items-center px-3 py-2 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
              >
                Fechar
              </button>
            )}

            <div className="flex items-center gap-2">
              {draft.editingId && !isLastStep && (
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  disabled={submitting || subUploading}
                  className="inline-flex min-h-[42px] cursor-pointer items-center border border-[var(--page-ink)]/45 px-3.5 py-2 text-xs font-medium whitespace-nowrap text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:opacity-50"
                >
                  {submitting
                    ? 'Salvando...'
                    : subUploading
                      ? 'Enviando mídia...'
                      : 'Salvar agora'}
                </button>
              )}

              {!isLastStep ? (
                <button
                  type="button"
                  onClick={() => goToStep(draft.step + 1)}
                  disabled={submitting || subUploading}
                  className="font-sketch inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-5 py-1.5 text-base whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <span>Próxima etapa</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  disabled={submitting || subUploading}
                  className="font-sketch inline-flex min-h-[42px] cursor-pointer items-center justify-center border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-5 py-1.5 text-base whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
                >
                  {submitting
                    ? 'salvando...'
                    : subUploading
                      ? 'enviando mídia...'
                      : draft.editingId
                        ? 'salvar alterações'
                        : 'publicar artista'}
                </button>
              )}
            </div>
          </div>

          {/* Aviso de Descartar ou Manter ao fechar com alterações não salvas */}
          <AnimatePresence>
            {showExitPrompt && (
              <motion.div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="artist-exit-title"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
                className="absolute inset-0 z-30 flex items-center justify-center bg-[var(--page-scrim)] p-5 backdrop-blur-[2px]"
              >
                <div className="w-full max-w-[380px] pr-1.5 pb-1.5">
                  <SketchBox
                    variant="c"
                    doubleFrame
                    crosshatchShadow
                    className="paper-sheet-grain w-full"
                    contentClassName="flex flex-col gap-4 p-6 text-center"
                  >
                    <div className="flex flex-col gap-1.5">
                      <h3
                        id="artist-exit-title"
                        className="font-sketch text-xl text-[var(--page-ink)]"
                      >
                        manter ou descartar?
                      </h3>
                      <p className="text-xs leading-relaxed text-[var(--page-ink-soft)]">
                        Você tem dados preenchidos neste artista que ainda não
                        foram publicados. Pode manter o rascunho para continuar
                        depois ou descartar tudo.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setShowExitPrompt(false);
                          onDiscardAndClose();
                        }}
                        className="font-sketch min-h-[42px] cursor-pointer border border-[var(--page-accent)] bg-[var(--page-accent-soft)] px-4 py-1.5 text-base text-[var(--page-ink)] transition-colors hover:bg-[var(--page-accent)] hover:text-white"
                      >
                        descartar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowExitPrompt(false);
                          onKeepAndClose();
                        }}
                        className="font-sketch min-h-[42px] cursor-pointer border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1.5 text-base text-[var(--page-bg)] transition-opacity hover:opacity-90"
                      >
                        manter
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowExitPrompt(false)}
                      className="cursor-pointer text-xs text-[var(--page-ink-soft)] underline-offset-4 hover:text-[var(--page-ink)] hover:underline"
                    >
                      Voltar e continuar preenchendo agora
                    </button>
                  </SketchBox>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </SketchBox>
      </motion.div>
    </motion.div>
  );
}
