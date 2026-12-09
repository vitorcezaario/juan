import {
  useId,
  useRef,
  useState,
  type DragEvent,
  type MutableRefObject,
} from 'react';
import { Check, Plus, Trash2, Upload } from 'lucide-react';
import { deleteMediaAsset, useResolvedMediaUrl } from '../lib/mediaStore';
import {
  FIELD_LIMITS,
  normalizeHttpsUrl,
  uploadPortfolioImage,
  validateImageFile,
  validateOptionalHttpsUrl,
  type DiscographyItem,
  type DiscographyReleaseType,
  type ExternalLinkItem,
  type MediaPhotoItem,
} from '../lib/portfolioData';

function MiniMediaPreview({ src, alt }: { src: string; alt: string }) {
  const { resolvedUrl } = useResolvedMediaUrl(src);
  if (!resolvedUrl) {
    return (
      <div
        aria-hidden="true"
        className="h-full w-full animate-pulse bg-[var(--page-surface-inner)]/70"
      />
    );
  }
  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      decoding="async"
      className="h-full w-full object-cover"
    />
  );
}

// ============================================================================
// Editor de Links Extras da Banda
// ============================================================================
export function LinksListEditor({
  title,
  items,
  maxItems,
  onChange,
}: {
  title: string;
  items: ExternalLinkItem[];
  maxItems: number;
  onChange: (next: ExternalLinkItem[]) => void;
}) {
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleAdd = () => {
    setError(null);
    const normalizedUrl = normalizeHttpsUrl(url);
    if (!normalizedUrl) {
      setError('Informe o endereço do link.');
      return;
    }
    const err = validateOptionalHttpsUrl(normalizedUrl, 'O link');
    if (err) {
      setError(err);
      return;
    }
    if (items.length >= maxItems) {
      setError(`Limite de ${maxItems} links atingido.`);
      return;
    }
    const cleanLabel =
      label.trim().slice(0, FIELD_LIMITS.linkLabel) ||
      normalizedUrl.replace(/^https:\/\/(www\.)?/i, '').split('/')[0] ||
      'Link';

    onChange([...items, { label: cleanLabel, url: normalizedUrl }]);
    setLabel('');
    setUrl('');
  };

  return (
    <div className="flex flex-col gap-2 border border-[var(--page-ink)]/20 bg-[var(--page-surface-inner)]/25 p-3">
      <div className="flex items-center justify-between text-xs text-[var(--page-ink-soft)]">
        <span className="font-medium text-[var(--page-ink)]">{title}</span>
        <span className="tabular-nums">
          {items.length}/{maxItems}
        </span>
      </div>

      {items.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {items.map((item, idx) => (
            <div
              key={`${item.url}-${idx}`}
              className="flex items-center justify-between gap-2 border border-[var(--page-ink)]/20 bg-[var(--page-surface)] px-2.5 py-1.5 text-xs"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-[var(--page-ink)]">
                  {item.label}
                </p>
                <p className="truncate text-[11px] text-[var(--page-ink-soft)]">
                  {item.url}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChange(items.filter((_, i) => i !== idx))}
                aria-label="Remover link"
                className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] hover:text-[var(--page-accent)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      {items.length < maxItems && (
        <div className="flex flex-col gap-2 pt-1">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_1fr]">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={FIELD_LIMITS.linkLabel}
              placeholder="Nome (ex: Bandcamp)"
              className="min-h-[36px] w-full border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
            />
            <input
              type="text"
              inputMode="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              maxLength={FIELD_LIMITS.listenUrl}
              placeholder="https://..."
              className="min-h-[36px] w-full border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleAdd}
            className="inline-flex min-h-[34px] w-fit cursor-pointer items-center gap-1 border border-[var(--page-ink)]/40 bg-[var(--page-surface)] px-3 py-1 text-xs text-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Adicionar link</span>
          </button>
        </div>
      )}

      {error && <p className="text-[11px] text-[var(--page-accent)]">{error}</p>}
    </div>
  );
}

// ============================================================================
// Editor de Mídias da Banda (fotos e posters de shows) — upload direto do PC
// ============================================================================
export function MediaPhotosEditor({
  title,
  items,
  maxItems,
  published,
  syncHint,
  onUploadingChange,
  onAssetUploaded,
  onChange,
}: {
  title: string;
  items: MediaPhotoItem[];
  maxItems: number;
  published: boolean;
  syncHint?: string | null;
  onUploadingChange?: (uploading: boolean) => void;
  onAssetUploaded?: (storagePath: string) => void;
  onChange: (next: MediaPhotoItem[], removedStoragePath?: string) => void;
}) {
  const inputId = useId();
  const [caption, setCaption] = useState('');
  const [uploadingCount, setUploadingCount] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const handleFilesUpload = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setError(null);
    const remainingSlots = maxItems - itemsRef.current.length;
    if (remainingSlots <= 0) {
      setError(`Limite de ${maxItems} mídias atingido.`);
      return;
    }

    const batch = files.slice(0, remainingSlots);
    const skippedForLimit = files.length - batch.length;
    const baseCaption = caption.trim().slice(0, FIELD_LIMITS.caption);
    const uploadedItems: MediaPhotoItem[] = [];
    const errors: string[] = [];
    onUploadingChange?.(true);

    try {
      for (let idx = 0; idx < batch.length; idx++) {
        const file = batch[idx];
        setUploadingCount({ current: idx + 1, total: batch.length });

        const validationErr = validateImageFile(file);
        if (validationErr) {
          errors.push(`${file.name}: ${validationErr}`);
          continue;
        }

        try {
          const uploaded = await uploadPortfolioImage(file, published);
          if (uploaded.storagePath) {
            onAssetUploaded?.(uploaded.storagePath);
          }
          uploadedItems.push({
            imageUrl: uploaded.url,
            storagePath: uploaded.storagePath,
            caption: batch.length === 1 ? baseCaption : '',
          });
        } catch (err) {
          errors.push(
            `${file.name}: ${err instanceof Error ? err.message : 'Erro ao enviar imagem.'}`,
          );
        }
      }

      if (uploadedItems.length > 0) {
        onChange([...itemsRef.current, ...uploadedItems].slice(0, maxItems));
      }

      if (batch.length === 1 && errors.length === 0) {
        setCaption('');
      }
      if (skippedForLimit > 0) {
        errors.push(
          `${skippedForLimit} arquivo(s) ignorado(s) pelo limite máximo de ${maxItems} mídias.`,
        );
      }
      if (errors.length > 0) {
        setError(errors.join(' '));
      }
    } finally {
      setUploadingCount(null);
      onUploadingChange?.(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (!uploading && event.dataTransfer.files?.length) {
      void handleFilesUpload(event.dataTransfer.files);
    }
  };

  const uploading = uploadingCount !== null;

  return (
    <div className="flex flex-col gap-2.5 border border-[var(--page-ink)]/20 bg-[var(--page-surface-inner)]/25 p-3">
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--page-ink-soft)]">
        <span className="font-medium text-[var(--page-ink)]">{title}</span>
        <span className="shrink-0 tabular-nums">
          {items.length}/{maxItems}
        </span>
      </div>

      {items.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {items.map((photo, idx) => (
            <div
              key={`${photo.imageUrl}-${idx}`}
              className="relative flex flex-col gap-1 border border-[var(--page-ink)]/20 bg-[var(--page-surface)] p-1"
            >
              <div className="aspect-square w-full overflow-hidden bg-[var(--page-surface-inner)]/60">
                <MiniMediaPreview
                  src={photo.imageUrl}
                  alt={photo.caption || `Mídia ${idx + 1}`}
                />
              </div>
              {photo.caption && (
                <p className="truncate text-[10px] text-[var(--page-ink-soft)]">
                  {photo.caption}
                </p>
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => {
                  if (uploading) return;
                  const removed = items[idx];
                  onChange(
                    items.filter((_, i) => i !== idx),
                    removed?.storagePath || removed?.imageUrl,
                  );
                }}
                aria-label="Remover foto"
                className="absolute top-1.5 right-1.5 inline-flex h-6 w-6 cursor-pointer items-center justify-center bg-[var(--page-surface)]/90 text-[var(--page-ink)] hover:text-[var(--page-accent)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      {items.length < maxItems && (
        <div className="flex flex-col gap-2 pt-0.5">
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            maxLength={FIELD_LIMITS.caption}
            placeholder="Legenda opcional (para foto individual)"
            className="min-h-[34px] w-full border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
          />

          <label
            htmlFor={inputId}
            onDragOver={(e) => {
              e.preventDefault();
              if (!uploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center gap-1 border border-dashed px-3 py-3 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--page-ink)] ${
              isDragging
                ? 'border-[var(--page-accent)] bg-[var(--page-accent-soft)]'
                : 'border-[var(--page-ink)]/40 bg-[var(--page-surface)] hover:bg-[var(--page-hover-tint)]'
            } ${uploading ? 'pointer-events-none opacity-60' : ''}`}
          >
            <input
              id={inputId}
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              disabled={uploading}
              className="sr-only"
              onChange={(e) => {
                const picked = e.target.files ? Array.from(e.target.files) : [];
                e.currentTarget.value = '';
                if (picked.length > 0) {
                  void handleFilesUpload(picked);
                }
              }}
            />
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--page-ink)]">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {uploadingCount
                  ? `Enviando ${uploadingCount.current} de ${uploadingCount.total}...`
                  : 'Subir fotos ou pôsteres do computador'}
              </span>
            </div>
            <span className="text-[11px] text-[var(--page-ink-soft)]">
              Clique ou arraste (pode selecionar várias de uma vez)
            </span>
          </label>
        </div>
      )}

      {syncHint && (
        <p className="inline-flex items-center gap-1 text-[11px] text-[var(--page-ink-soft)]">
          <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{syncHint}</span>
        </p>
      )}

      {error && <p className="text-[11px] text-[var(--page-accent)]">{error}</p>}
    </div>
  );
}

// ============================================================================
// Editor de Capas de Álbuns e Músicas da Banda
// ============================================================================
export function DiscographyEditor({
  items,
  published,
  syncHint,
  pendingFlushRef,
  onUploadingChange,
  onAssetUploaded,
  onChange,
}: {
  items: DiscographyItem[];
  published: boolean;
  syncHint?: string | null;
  pendingFlushRef?: MutableRefObject<(() => DiscographyItem | null) | null>;
  onUploadingChange?: (uploading: boolean) => void;
  onAssetUploaded?: (storagePath: string) => void;
  onChange: (next: DiscographyItem[], removedStoragePath?: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [releaseType, setReleaseType] =
    useState<DiscographyReleaseType>('album');
  const [year, setYear] = useState('');
  const [listenUrl, setListenUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [storagePath, setStoragePath] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (pendingFlushRef) {
    pendingFlushRef.current = () => {
      const cleanTitle = title.trim().slice(0, FIELD_LIMITS.album);
      if (!cleanTitle && !coverUrl) return null;
      const normalizedListen = normalizeHttpsUrl(listenUrl);
      const listenErr = normalizedListen
        ? validateOptionalHttpsUrl(normalizedListen, 'O link do álbum/música')
        : null;
      const flushed: DiscographyItem = {
        title: cleanTitle || 'Lançamento',
        releaseType,
        year: year.trim().slice(0, FIELD_LIMITS.year),
        coverUrl: coverUrl.trim(),
        storagePath,
        listenUrl: listenErr ? '' : normalizedListen,
      };
      setTitle('');
      setReleaseType('album');
      setYear('');
      setListenUrl('');
      setCoverUrl('');
      setStoragePath('');
      setError(null);
      return flushed;
    };
  }

  const handleCoverUpload = async (file: File) => {
    setError(null);
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      return;
    }
    setUploading(true);
    onUploadingChange?.(true);
    try {
      const previousPendingPath = storagePath;
      const uploaded = await uploadPortfolioImage(file, published);
      if (
        previousPendingPath &&
        previousPendingPath !== uploaded.storagePath
      ) {
        void deleteMediaAsset(previousPendingPath);
      }
      if (uploaded.storagePath) {
        onAssetUploaded?.(uploaded.storagePath);
      }
      setCoverUrl(uploaded.url);
      setStoragePath(uploaded.storagePath);
      if (!title.trim()) {
        const suggested = file.name
          .replace(/\.[^.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .trim()
          .slice(0, FIELD_LIMITS.album);
        if (suggested) setTitle(suggested);
      }
      if (fileRef.current) fileRef.current.value = '';
    } catch (uploadErr) {
      setError(
        uploadErr instanceof Error
          ? uploadErr.message
          : 'Erro ao subir capa.',
      );
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
    }
  };

  const handleAdd = () => {
    if (uploading) return;
    setError(null);
    const cleanTitle = title.trim().slice(0, FIELD_LIMITS.album);
    if (!cleanTitle) {
      setError('Informe o nome do álbum ou música.');
      return;
    }
    if (items.length >= FIELD_LIMITS.maxDiscography) {
      setError(`Limite de ${FIELD_LIMITS.maxDiscography} itens atingido.`);
      return;
    }
    const normalizedListen = normalizeHttpsUrl(listenUrl);
    if (normalizedListen) {
      const listenErr = validateOptionalHttpsUrl(
        normalizedListen,
        'O link do álbum/música',
      );
      if (listenErr) {
        setError(listenErr);
        return;
      }
    }

    onChange([
      ...items,
      {
        title: cleanTitle,
        releaseType,
        year: year.trim().slice(0, FIELD_LIMITS.year),
        coverUrl: coverUrl.trim(),
        storagePath,
        listenUrl: normalizedListen,
      },
    ]);
    setTitle('');
    setReleaseType('album');
    setYear('');
    setListenUrl('');
    setCoverUrl('');
    setStoragePath('');
  };

  const handleToggleItemReleaseType = (index: number) => {
    const next = items.map((item, i) => {
      if (i !== index) return item;
      const nextType: DiscographyReleaseType =
        item.releaseType === 'single' ? 'album' : 'single';
      return { ...item, releaseType: nextType };
    });
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-2.5 border border-[var(--page-ink)]/20 bg-[var(--page-surface-inner)]/25 p-3">
      <div className="flex items-center justify-between text-xs text-[var(--page-ink-soft)]">
        <span className="font-medium text-[var(--page-ink)]">
          Capas dos álbuns e singles
        </span>
        <span className="tabular-nums">
          {items.length}/{FIELD_LIMITS.maxDiscography}
        </span>
      </div>

      {items.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {items.map((disc, idx) => {
            const isSingle = disc.releaseType === 'single';
            return (
              <div
                key={`${disc.title}-${idx}`}
                className="flex items-center gap-2.5 border border-[var(--page-ink)]/20 bg-[var(--page-surface)] p-1.5 text-xs"
              >
                <div className="h-10 w-10 shrink-0 overflow-hidden bg-[var(--page-surface-inner)]/60">
                  {disc.coverUrl ? (
                    <MiniMediaPreview src={disc.coverUrl} alt={disc.title} />
                  ) : null}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-[var(--page-ink)]">
                    {disc.title}
                  </p>
                  <p className="truncate text-[11px] text-[var(--page-ink-soft)]">
                    {[
                      isSingle ? 'Single' : 'Álbum',
                      disc.year,
                      disc.listenUrl ? 'com link' : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleItemReleaseType(idx)}
                  title="Alternar entre Álbum e Single"
                  className="shrink-0 cursor-pointer border border-[var(--page-ink)]/30 bg-[var(--page-surface-inner)]/50 px-2 py-1 text-[11px] text-[var(--page-ink)] transition-colors hover:border-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]"
                >
                  {isSingle ? 'Single' : 'Álbum'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const removed = items[idx];
                    onChange(
                      items.filter((_, i) => i !== idx),
                      removed?.storagePath || removed?.coverUrl,
                    );
                  }}
                  aria-label="Remover álbum ou single"
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] hover:text-[var(--page-accent)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {items.length < FIELD_LIMITS.maxDiscography && (
        <div className="flex flex-col gap-2 pt-0.5">
          <div className="grid grid-cols-[1fr_76px] gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={FIELD_LIMITS.album}
              placeholder={
                releaseType === 'single'
                  ? 'Nome do single'
                  : 'Nome do álbum'
              }
              className="min-h-[34px] w-full border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
            />
            <input
              type="text"
              value={year}
              onChange={(e) => setYear(e.target.value)}
              maxLength={FIELD_LIMITS.year}
              placeholder="Ano"
              className="min-h-[34px] w-full border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
            />
          </div>

          <div
            role="radiogroup"
            aria-label="Tipo de lançamento"
            className="flex items-center gap-2"
          >
            <span className="text-[11px] text-[var(--page-ink-soft)]">
              Tipo:
            </span>
            {(
              [
                { value: 'album', label: 'Álbum' },
                { value: 'single', label: 'Single' },
              ] as const
            ).map((opt) => {
              const selected = releaseType === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setReleaseType(opt.value)}
                  className={`min-h-[30px] cursor-pointer border px-2.5 py-0.5 text-xs transition-colors ${
                    selected
                      ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                      : 'border-[var(--page-ink)]/30 bg-[var(--page-surface)] text-[var(--page-ink-soft)] hover:border-[var(--page-ink)] hover:text-[var(--page-ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <input
            type="text"
            inputMode="url"
            value={listenUrl}
            onChange={(e) => setListenUrl(e.target.value)}
            maxLength={FIELD_LIMITS.listenUrl}
            placeholder="Link para ouvir (opcional, Spotify/YouTube...)"
            className="min-h-[34px] w-full border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.currentTarget.value = '';
                if (file) void handleCoverUpload(file);
              }}
            />
            {coverUrl && (
              <div className="h-9 w-9 shrink-0 overflow-hidden border border-[var(--page-ink)]/30 bg-[var(--page-surface)]">
                <MiniMediaPreview src={coverUrl} alt="Prévia da capa" />
              </div>
            )}
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/45 bg-[var(--page-surface)] px-3 py-1 text-xs text-[var(--page-ink)] hover:bg-[var(--page-hover-tint)] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {uploading
                  ? 'Enviando...'
                  : coverUrl
                    ? 'Trocar capa'
                    : 'Subir capa'}
              </span>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={handleAdd}
              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 border border-[var(--page-ink)] bg-[var(--page-ink)] px-3 py-1 text-xs text-[var(--page-bg)] hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Adicionar</span>
            </button>
          </div>
        </div>
      )}

      {syncHint && (
        <p className="inline-flex items-center gap-1 text-[11px] text-[var(--page-ink-soft)]">
          <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{syncHint}</span>
        </p>
      )}

      {error && <p className="text-[11px] text-[var(--page-accent)]">{error}</p>}
    </div>
  );
}
