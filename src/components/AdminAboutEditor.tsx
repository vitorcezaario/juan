import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Trash2, Upload } from 'lucide-react';
import { deleteMediaAsset, useResolvedMediaUrl } from '../lib/mediaStore';
import {
  extractImageDimensionsFromFile,
  FIELD_LIMITS,
  getCachedArtistProfile,
  hasCachedArtistProfile,
  normalizeInstagramUrl,
  saveArtistProfile,
  subscribeArtistProfile,
  uploadPortfolioImage,
  validateImageFile,
  validateOptionalContactEmail,
  validateOptionalHttpsUrl,
  type ArtistProfileRecord,
  type ExternalLinkItem,
} from '../lib/portfolioData';
import { LinksListEditor } from './AdminMusicEditors';
import { SketchBox, SketchDivider } from './SketchPrimitives';

interface AdminAboutEditorProps {
  onSaved: (message: string) => void;
}

function AvatarPreview({
  localPreviewUrl,
  storedUrl,
}: {
  localPreviewUrl: string | null;
  storedUrl: string;
}) {
  const { resolvedUrl } = useResolvedMediaUrl(localPreviewUrl ? '' : storedUrl);
  const src = localPreviewUrl || resolvedUrl;

  if (!src) {
    return (
      <div
        aria-hidden="true"
        className="h-full w-full animate-pulse bg-[var(--page-surface-inner)]/70"
      />
    );
  }

  return (
    <img
      src={src}
      alt="Prévia do retrato do artista"
      referrerPolicy="no-referrer"
      decoding="async"
      className="h-full w-full object-cover"
    />
  );
}

export function AdminAboutEditor({ onSaved }: AdminAboutEditorProps) {
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hydratedRef = useRef(false);

  const initialProfile = getCachedArtistProfile();
  const [loading, setLoading] = useState(() => !hasCachedArtistProfile());
  const [displayName, setDisplayName] = useState(initialProfile.displayName);
  const [role, setRole] = useState(initialProfile.role);
  const [city, setCity] = useState(initialProfile.city);
  const [bio, setBio] = useState(initialProfile.bio);
  const [contactEmail, setContactEmail] = useState(initialProfile.contactEmail);
  const [instagramUrl, setInstagramUrl] = useState(initialProfile.instagramUrl);
  const [links, setLinks] = useState<ExternalLinkItem[]>(initialProfile.links);

  const [avatarUrl, setAvatarUrl] = useState(initialProfile.avatarUrl);
  const [avatarStoragePath, setAvatarStoragePath] = useState(
    initialProfile.avatarStoragePath,
  );
  const [savedAvatarStoragePath, setSavedAvatarStoragePath] = useState(
    initialProfile.avatarStoragePath,
  );
  const [avatarDims, setAvatarDims] = useState<{
    width: number;
    height: number;
  }>({
    width: initialProfile.avatarWidth || 800,
    height: initialProfile.avatarHeight || 1000,
  });

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applyProfileToForm = useCallback((profile: ArtistProfileRecord) => {
    setDisplayName(profile.displayName);
    setRole(profile.role);
    setCity(profile.city);
    setBio(profile.bio);
    setContactEmail(profile.contactEmail);
    setInstagramUrl(profile.instagramUrl);
    setLinks(profile.links);
    setAvatarUrl(profile.avatarUrl);
    setAvatarStoragePath(profile.avatarStoragePath);
    setSavedAvatarStoragePath(profile.avatarStoragePath);
    setAvatarDims({
      width: profile.avatarWidth || 800,
      height: profile.avatarHeight || 1000,
    });
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeArtistProfile(
      (profile) => {
        if (!hydratedRef.current) {
          hydratedRef.current = true;
          applyProfileToForm(profile);
        }
        setLoading(false);
      },
      (err) => {
        setError(err.message || 'Erro ao carregar dados do perfil Sobre.');
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [applyProfileToForm]);

  useEffect(() => {
    return () => {
      if (filePreviewUrl) {
        URL.revokeObjectURL(filePreviewUrl);
      }
    };
  }, [filePreviewUrl]);

  const handlePickFile = useCallback(async (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    setSelectedFile(file);
    const objectUrl = URL.createObjectURL(file);
    setFilePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return objectUrl;
    });
    const dims = await extractImageDimensionsFromFile(file);
    setAvatarDims(dims);
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLLabelElement>) => {
      event.preventDefault();
      setIsDragging(false);
      const dropped = event.dataTransfer.files?.[0];
      if (dropped) void handlePickFile(dropped);
    },
    [handlePickFile],
  );

  const handleRemoveAvatar = () => {
    setSelectedFile(null);
    setFilePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setAvatarUrl('');
    setAvatarStoragePath('');
    setAvatarDims({ width: 0, height: 0 });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setError(null);

    const emailErr = validateOptionalContactEmail(contactEmail);
    if (emailErr) {
      setError(emailErr);
      return;
    }

    const normalizedIg = normalizeInstagramUrl(instagramUrl);
    const igErr = validateOptionalHttpsUrl(
      normalizedIg,
      'O link do Instagram',
    );
    if (igErr) {
      setError(igErr);
      return;
    }

    setSaving(true);
    let newlyUploadedPath = '';
    try {
      let nextAvatarUrl = avatarUrl.trim();
      let nextStoragePath = avatarStoragePath;
      let nextWidth = avatarDims.width;
      let nextHeight = avatarDims.height;

      if (selectedFile) {
        setUploadProgress(5);
        const uploaded = await uploadPortfolioImage(
          selectedFile,
          true,
          (pct) => setUploadProgress(pct),
        );
        newlyUploadedPath = uploaded.storagePath;
        nextAvatarUrl = uploaded.url;
        nextStoragePath = uploaded.storagePath;
        nextWidth = uploaded.width;
        nextHeight = uploaded.height;
      }

      const saved = await saveArtistProfile(
        {
          displayName,
          role,
          city,
          bio,
          avatarUrl: nextAvatarUrl,
          avatarStoragePath: nextStoragePath,
          avatarWidth: nextWidth,
          avatarHeight: nextHeight,
          contactEmail,
          instagramUrl: normalizedIg,
          links,
        },
        savedAvatarStoragePath,
      );

      newlyUploadedPath = '';
      setSelectedFile(null);
      setFilePreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      applyProfileToForm(saved);
      onSaved('Página Sobre atualizada.');
    } catch (err) {
      if (newlyUploadedPath) {
        void deleteMediaAsset(newlyUploadedPath);
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a página Sobre.',
      );
    } finally {
      setSaving(false);
      setUploadProgress(null);
    }
  };

  if (loading) {
    return (
      <div className="pr-1.5 pb-1.5">
        <SketchBox
          variant="b"
          crosshatchShadow={false}
          contentClassName="flex min-h-[220px] items-center justify-center p-8"
        >
          <p className="font-sketch text-lg text-[var(--page-ink-soft)]">
            carregando informações do artista...
          </p>
        </SketchBox>
      </div>
    );
  }

  const hasPreview = Boolean(filePreviewUrl || avatarUrl);

  return (
    <div className="pr-1.5 pb-1.5">
      <SketchBox
        variant="b"
        crosshatchShadow={false}
        contentClassName="p-5 sm:p-7"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          {/* Retrato + identidade básica */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-[170px_1fr]">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                Foto ou retrato (opcional)
              </span>

              <label
                htmlFor={fileInputId}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`relative flex aspect-[4/5] w-full max-w-[170px] cursor-pointer flex-col items-center justify-center overflow-hidden border border-dashed transition-colors ${
                  isDragging
                    ? 'border-[var(--page-ink)] bg-[var(--page-hover-tint)]'
                    : 'border-[var(--page-ink)]/35 bg-[var(--page-surface-inner)]/35 hover:border-[var(--page-ink)]'
                }`}
              >
                {hasPreview ? (
                  <AvatarPreview
                    localPreviewUrl={filePreviewUrl}
                    storedUrl={avatarUrl}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 px-3 text-center text-[var(--page-ink-soft)]">
                    <Upload className="h-5 w-5 opacity-75" aria-hidden="true" />
                    <span className="text-xs font-medium text-[var(--page-ink)]">
                      Enviar foto
                    </span>
                    <span className="text-[11px] opacity-75">
                      PNG, JPG ou WebP
                    </span>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  id={fileInputId}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handlePickFile(file);
                  }}
                  className="sr-only"
                />
              </label>

              {hasPreview && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer text-[11px] font-medium text-[var(--page-ink-soft)] underline-offset-4 hover:text-[var(--page-ink)] hover:underline"
                  >
                    Trocar foto
                  </button>
                  <span
                    aria-hidden="true"
                    className="text-[11px] text-[var(--page-ink-soft)] opacity-45"
                  >
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={handleRemoveAvatar}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[var(--page-ink-soft)] hover:text-[var(--page-accent)]"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>Remover</span>
                  </button>
                </div>
              )}

              {uploadProgress !== null && (
                <p className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                  Enviando foto... {uploadProgress}%
                </p>
              )}
            </div>

            <div className="flex flex-col gap-3.5">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                  Nome do artista
                </span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={FIELD_LIMITS.aboutDisplayName}
                  placeholder="ex: fr0ggy"
                  className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                  Subtítulo / atuação
                </span>
                <input
                  type="text"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  maxLength={FIELD_LIMITS.aboutRole}
                  placeholder="ex: ilustrador · fotografia analógica · zines"
                  className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                  Cidade / base
                </span>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  maxLength={FIELD_LIMITS.city}
                  placeholder="ex: São Paulo, SP"
                  className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Biografia / texto principal */}
          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs text-[var(--page-ink-soft)]">
              <span className="font-medium">Sobre / biografia</span>
              <span className="tabular-nums">
                {bio.length}/{FIELD_LIMITS.aboutBio}
              </span>
            </div>
            <textarea
              rows={6}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={FIELD_LIMITS.aboutBio}
              placeholder="Conte sobre seu trabalho, referências, técnicas, projetos ou o que quiser compartilhar com quem visita o site..."
              className="w-full resize-y border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2.5 text-sm leading-relaxed text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
            />
          </label>

          <SketchDivider orientation="horizontal" variant="a" dashed />

          {/* Contato e redes sociais do artista */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                Instagram do artista
              </span>
              <input
                type="text"
                value={instagramUrl}
                onChange={(e) => setInstagramUrl(e.target.value)}
                maxLength={FIELD_LIMITS.listenUrl}
                placeholder="@usuario ou https://instagram.com/..."
                className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                E-mail para contato / comissões
              </span>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                maxLength={FIELD_LIMITS.aboutEmail}
                placeholder="contato@exemplo.com"
                className="min-h-[42px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
              />
            </label>
          </div>

          <LinksListEditor
            title="Outros links do artista (portfólio, loja, Behance, etc.)"
            items={links}
            maxItems={FIELD_LIMITS.maxAboutLinks}
            onChange={setLinks}
          />

          {error && (
            <p
              role="alert"
              className="border border-[var(--page-accent)]/45 bg-[var(--page-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--page-ink)]"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="font-sketch inline-flex min-h-[44px] cursor-pointer items-center justify-center border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-6 py-2 text-lg text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
            >
              {saving ? 'salvando...' : 'salvar página sobre'}
            </button>
          </div>
        </form>
      </SketchBox>
    </div>
  );
}
