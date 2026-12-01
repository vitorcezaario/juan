import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Eye,
  EyeOff,
  Link2,
  LogOut,
  Pencil,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useFirebaseAuth } from '../contexts/FirebaseAuthContext';
import { FIREBASE_STORAGE_CONSOLE_URL } from '../lib/firebase';
import {
  createArtwork,
  createPhoto,
  createRecommendation,
  deleteArtwork,
  deletePhoto,
  deleteRecommendation,
  extractImageDimensionsFromFile,
  extractImageDimensionsFromUrl,
  FIELD_LIMITS,
  subscribeAllCollectionAdmin,
  swapItemsOrder,
  togglePublished,
  updateArtwork,
  updatePhoto,
  updateRecommendation,
  uploadOriginalImageToStorage,
  validateImageFile,
  validateImageUrl,
  validateOptionalListenUrl,
  type ArtworkRecord,
  type PhotoRecord,
  type PortfolioCollectionName,
  type RecommendationRecord,
} from '../lib/portfolioData';
import {
  SketchBox,
  SketchDivider,
  type SketchVariant,
} from '../components/SketchPrimitives';

interface AdminPageProps {
  onBackToSite: () => void;
}

type UploadSourceMode = 'file' | 'url';

const VARIANTS: SketchVariant[] = ['a', 'b', 'c', 'd'];

const SECTION_TABS: { id: PortfolioCollectionName; label: string }[] = [
  { id: 'artworks', label: 'artes' },
  { id: 'photos', label: 'fotos' },
  { id: 'recommendations', label: 'recomendações' },
];

export function AdminPage({ onBackToSite }: AdminPageProps) {
  const {
    user,
    authReady,
    isAdmin,
    signingIn,
    authError,
    signInWithGoogle,
    signOutUser,
  } = useFirebaseAuth();

  const [activeTab, setActiveTab] =
    useState<PortfolioCollectionName>('artworks');
  const [artworks, setArtworks] = useState<ArtworkRecord[]>([]);
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [recommendations, setRecommendations] = useState<
    RecommendationRecord[]
  >([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Estado do formulário unificado
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingStoragePath, setEditingStoragePath] = useState<string>('');
  const [sourceMode, setSourceMode] = useState<UploadSourceMode>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  }>({ width: 1200, height: 1200 });
  const [isDragging, setIsDragging] = useState(false);

  // Campos compartilhados / específicos por seção
  const [title, setTitle] = useState('');
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [date, setDate] = useState('');
  const [album, setAlbum] = useState('');
  const [artist, setArtist] = useState('');
  const [year, setYear] = useState('');
  const [rating, setRating] = useState(5);
  const [note, setNote] = useState('');
  const [listenUrl, setListenUrl] = useState('');
  const [variant, setVariant] = useState<SketchVariant>('a');
  const [published, setPublished] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [storageNeedsSetup, setStorageNeedsSetup] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Assina todas as 3 coleções apenas quando autenticado como admin
  useEffect(() => {
    if (!authReady || !user || !isAdmin) return;

    setLoadError(null);
    const unsubArtworks = subscribeAllCollectionAdmin<ArtworkRecord>(
      'artworks',
      setArtworks,
      () => setLoadError('Erro ao carregar artes do Firestore.'),
    );
    const unsubPhotos = subscribeAllCollectionAdmin<PhotoRecord>(
      'photos',
      setPhotos,
      () => setLoadError('Erro ao carregar fotos do Firestore.'),
    );
    const unsubRecs = subscribeAllCollectionAdmin<RecommendationRecord>(
      'recommendations',
      setRecommendations,
      () => setLoadError('Erro ao carregar recomendações do Firestore.'),
    );

    return () => {
      unsubArtworks();
      unsubPhotos();
      unsubRecs();
    };
  }, [authReady, isAdmin, user]);

  // Limpa ObjectURL ao trocar ou desmontar arquivo
  useEffect(() => {
    return () => {
      if (filePreviewUrl) {
        URL.revokeObjectURL(filePreviewUrl);
      }
    };
  }, [filePreviewUrl]);

  const resetForm = useCallback(() => {
    setEditingId(null);
    setEditingStoragePath('');
    setSelectedFile(null);
    setFilePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setImageUrl('');
    setDimensions({ width: 1200, height: 1200 });
    setTitle('');
    setAlt('');
    setCaption('');
    setLocation('');
    setDate('');
    setAlbum('');
    setArtist('');
    setYear('');
    setRating(5);
    setNote('');
    setListenUrl('');
    setVariant('a');
    setPublished(true);
    setFormError(null);
    setStorageNeedsSetup(false);
    setUploadProgress(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const handleSwitchTab = useCallback(
    (tab: PortfolioCollectionName) => {
      if (tab === activeTab) return;
      setActiveTab(tab);
      setConfirmDeleteId(null);
      setStatusMessage(null);
      resetForm();
    },
    [activeTab, resetForm],
  );

  const handlePickFile = useCallback(async (file: File) => {
    const err = validateImageFile(file);
    if (err) {
      setFormError(err);
      return;
    }
    setFormError(null);
    setStorageNeedsSetup(false);
    setSelectedFile(file);
    setSourceMode('file');

    const objectUrl = URL.createObjectURL(file);
    setFilePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return objectUrl;
    });

    const dims = await extractImageDimensionsFromFile(file);
    setDimensions(dims);
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDragging(false);
      const dropped = event.dataTransfer.files?.[0];
      if (dropped) {
        void handlePickFile(dropped);
      }
    },
    [handlePickFile],
  );

  const handleUrlBlur = useCallback(async () => {
    const trimmed = imageUrl.trim();
    if (!trimmed || validateImageUrl(trimmed)) return;
    const dims = await extractImageDimensionsFromUrl(trimmed);
    setDimensions(dims);
  }, [imageUrl]);

  const currentItems = useMemo(() => {
    if (activeTab === 'artworks') return artworks;
    if (activeTab === 'photos') return photos;
    return recommendations;
  }, [activeTab, artworks, photos, recommendations]);

  const nextSortOrder = useMemo(() => {
    if (currentItems.length === 0) return 10;
    const maxOrder = currentItems.reduce(
      (max, item) => Math.max(max, item.sortOrder || 0),
      0,
    );
    return maxOrder + 10;
  }, [currentItems]);

  const startEditingArtwork = (item: ArtworkRecord) => {
    resetForm();
    setActiveTab('artworks');
    setEditingId(item.id);
    setEditingStoragePath(item.storagePath ?? '');
    setSourceMode('url');
    setImageUrl(item.imageUrl);
    setDimensions({ width: item.width, height: item.height });
    setTitle(item.title ?? '');
    setAlt(item.alt ?? '');
    setVariant(item.variant);
    setPublished(item.published);
  };

  const startEditingPhoto = (item: PhotoRecord) => {
    resetForm();
    setActiveTab('photos');
    setEditingId(item.id);
    setEditingStoragePath(item.storagePath ?? '');
    setSourceMode('url');
    setImageUrl(item.imageUrl);
    setDimensions({ width: item.width, height: item.height });
    setCaption(item.caption ?? '');
    setLocation(item.location ?? '');
    setDate(item.date ?? '');
    setAlt(item.alt ?? '');
    setVariant(item.variant);
    setPublished(item.published);
  };

  const startEditingRecommendation = (item: RecommendationRecord) => {
    resetForm();
    setActiveTab('recommendations');
    setEditingId(item.id);
    setEditingStoragePath(item.storagePath ?? '');
    setSourceMode('url');
    setImageUrl(item.coverUrl);
    setDimensions({ width: item.width, height: item.height });
    setAlbum(item.album);
    setArtist(item.artist);
    setYear(item.year ?? '');
    setRating(item.rating);
    setNote(item.note ?? '');
    setListenUrl(item.listenUrl ?? '');
    setVariant(item.variant);
    setPublished(item.published);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setStorageNeedsSetup(false);
    setStatusMessage(null);

    if (activeTab === 'recommendations') {
      if (!album.trim()) {
        setFormError('Informe o nome do álbum.');
        return;
      }
      if (!artist.trim()) {
        setFormError('Informe o nome do artista.');
        return;
      }
      const listenErr = validateOptionalListenUrl(listenUrl);
      if (listenErr) {
        setFormError(listenErr);
        return;
      }
    }

    if (sourceMode === 'file' && !selectedFile && !editingId) {
      setFormError('Selecione uma imagem original ou troque para URL direta.');
      return;
    }

    if (sourceMode === 'url') {
      const urlErr = validateImageUrl(imageUrl);
      if (urlErr) {
        setFormError(urlErr);
        return;
      }
    }

    setSubmitting(true);
    try {
      let finalUrl = imageUrl.trim();
      let finalStoragePath = editingStoragePath;
      let finalWidth = dimensions.width;
      let finalHeight = dimensions.height;

      if (selectedFile) {
        setUploadProgress(5);
        const folder =
          activeTab === 'artworks'
            ? 'artworks'
            : activeTab === 'photos'
              ? 'photos'
              : 'covers';
        try {
          const uploaded = await uploadOriginalImageToStorage(
            selectedFile,
            folder,
            (pct) => setUploadProgress(pct),
          );
          finalUrl = uploaded.url;
          finalStoragePath = uploaded.storagePath;
          finalWidth = uploaded.width;
          finalHeight = uploaded.height;
        } catch (storageError) {
          const msg =
            storageError instanceof Error
              ? storageError.message
              : String(storageError);
          setStorageNeedsSetup(true);
          setFormError(
            msg.includes('unauthorized') ||
              msg.includes('retry-limit') ||
              msg.includes('storage')
              ? 'O Firebase Storage ainda precisa ser ativado (ou liberado nas regras de Storage) no Console do Firebase para receber uploads diretos de arquivos.'
              : `Falha no envio do arquivo: ${msg}`,
          );
          return;
        }
      } else if (finalUrl) {
        const detected = await extractImageDimensionsFromUrl(finalUrl);
        finalWidth = detected.width;
        finalHeight = detected.height;
      }

      const existingItem = editingId
        ? currentItems.find((item) => item.id === editingId)
        : null;
      const sortOrder = existingItem ? existingItem.sortOrder : nextSortOrder;

      if (activeTab === 'artworks') {
        const payload = {
          title,
          alt: alt || title || 'Arte original',
          imageUrl: finalUrl,
          storagePath: finalStoragePath,
          width: finalWidth,
          height: finalHeight,
          variant,
          sortOrder,
          published,
        };
        if (editingId) {
          await updateArtwork(editingId, payload);
          setStatusMessage('Arte atualizada.');
        } else {
          await createArtwork(payload);
          setStatusMessage('Arte publicada no mural.');
        }
      } else if (activeTab === 'photos') {
        const payload = {
          caption,
          location,
          date,
          alt: alt || caption || 'Fotografia',
          imageUrl: finalUrl,
          storagePath: finalStoragePath,
          width: finalWidth,
          height: finalHeight,
          variant,
          sortOrder,
          published,
        };
        if (editingId) {
          await updatePhoto(editingId, payload);
          setStatusMessage('Foto atualizada.');
        } else {
          await createPhoto(payload);
          setStatusMessage('Foto adicionada à galeria.');
        }
      } else {
        const payload = {
          album,
          artist,
          year,
          coverUrl: finalUrl,
          storagePath: finalStoragePath,
          rating,
          note,
          listenUrl,
          width: finalWidth,
          height: finalHeight,
          variant,
          sortOrder,
          published,
        };
        if (editingId) {
          await updateRecommendation(editingId, payload);
          setStatusMessage('Recomendação atualizada.');
        } else {
          await createRecommendation(payload);
          setStatusMessage('Disco adicionado às recomendações.');
        }
      }

      resetForm();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'Não foi possível salvar no Firestore.',
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleDelete = async (
    item: ArtworkRecord | PhotoRecord | RecommendationRecord,
  ) => {
    setFormError(null);
    try {
      if (activeTab === 'artworks') {
        await deleteArtwork(item as ArtworkRecord);
      } else if (activeTab === 'photos') {
        await deletePhoto(item as PhotoRecord);
      } else {
        await deleteRecommendation(item as RecommendationRecord);
      }
      if (editingId === item.id) {
        resetForm();
      }
      setConfirmDeleteId(null);
      setStatusMessage('Item removido.');
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Erro ao excluir item.',
      );
    }
  };

  const handleReorder = async (index: number, delta: -1 | 1) => {
    try {
      await swapItemsOrder(activeTab, currentItems, index, index + delta);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Erro ao reordenar itens.',
      );
    }
  };

  const handleTogglePublished = async (id: string, nextPublished: boolean) => {
    try {
      await togglePublished(activeTab, id, nextPublished);
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'Erro ao alterar visibilidade.',
      );
    }
  };

  const previewUrl =
    sourceMode === 'file'
      ? filePreviewUrl || (editingId ? imageUrl : null)
      : imageUrl.trim() || null;

  // 1) Carregando estado de autenticação
  if (!authReady) {
    return (
      <section
        aria-label="Área administrativa"
        className="flex min-h-[60dvh] w-full items-center justify-center"
      >
        <p className="font-sketch text-lg text-[var(--page-ink-soft)]">
          verificando acesso...
        </p>
      </section>
    );
  }

  // 2) Visitante não logado
  if (!user) {
    return (
      <section
        aria-label="Login do administrador"
        className="flex min-h-[64dvh] w-full items-center justify-center px-2"
      >
        <div className="w-full max-w-[420px] pr-2 pb-2">
          <SketchBox
            variant="a"
            doubleFrame
            cornerTicks
            crosshatchShadow
            contentClassName="flex flex-col items-center gap-5 p-7 text-center sm:p-9"
          >
            <div className="flex flex-col gap-1.5">
              <h1 className="font-sketch text-2xl text-[var(--page-ink)]">
                estúdio / admin
              </h1>
              <p className="text-sm leading-relaxed text-[var(--page-ink-soft)]">
                Acesso exclusivo do artista para subir e organizar artes, fotos
                e recomendações de discos.
              </p>
            </div>

            <SketchDivider orientation="horizontal" variant="b" dashed />

            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={signingIn}
              className="font-sketch inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2.5 border-2 border-[var(--page-ink)] bg-[var(--page-surface-inner)]/70 px-5 py-2.5 text-lg text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
            >
              {signingIn ? 'entrando...' : 'entrar com Google'}
            </button>

            {authError && (
              <p role="alert" className="text-xs text-[var(--page-accent)]">
                {authError}
              </p>
            )}

            <button
              type="button"
              onClick={onBackToSite}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 text-xs text-[var(--page-ink-soft)] underline-offset-4 hover:text-[var(--page-ink)] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Voltar para o site</span>
            </button>
          </SketchBox>
        </div>
      </section>
    );
  }

  // 3) Usuário logado sem permissão de admin
  if (!isAdmin) {
    return (
      <section
        aria-label="Acesso restrito"
        className="flex min-h-[64dvh] w-full items-center justify-center px-2"
      >
        <div className="w-full max-w-[440px] pr-2 pb-2">
          <SketchBox
            variant="c"
            doubleFrame
            crosshatchShadow
            contentClassName="flex flex-col items-center gap-4 p-7 text-center sm:p-9"
          >
            <h1 className="font-sketch text-2xl text-[var(--page-ink)]">
              acesso restrito
            </h1>
            <p className="text-sm leading-relaxed text-[var(--page-ink-soft)]">
              A conta <span className="text-[var(--page-ink)]">{user.email}</span>{' '}
              não tem permissão de administrador neste portfólio.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={signOutUser}
                className="font-sketch inline-flex min-h-[42px] cursor-pointer items-center gap-2 border-2 border-[var(--page-ink)] px-4 py-1.5 text-base text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)]"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>trocar conta</span>
              </button>
              <button
                type="button"
                onClick={onBackToSite}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 px-3 py-1.5 text-sm text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Voltar ao site</span>
              </button>
            </div>
          </SketchBox>
        </div>
      </section>
    );
  }

  // 4) Painel completo do administrador
  const counts: Record<PortfolioCollectionName, number> = {
    artworks: artworks.length,
    photos: photos.length,
    recommendations: recommendations.length,
  };

  return (
    <section
      aria-label="Painel de curadoria do portfólio"
      className="flex w-full max-w-[1040px] flex-col gap-5 pb-12"
    >
      {/* Cabeçalho do estúdio */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--page-ink)]/20 pb-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="font-sketch text-2xl text-[var(--page-ink)] sm:text-[26px]">
            estúdio / admin
          </h1>
          <p className="text-xs text-[var(--page-ink-soft)]">
            {user.email} · alterações refletem em tempo real no site
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToSite}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/40 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ver site</span>
          </button>
          <button
            type="button"
            onClick={signOutUser}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/40 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sair</span>
          </button>
        </div>
      </div>

      {/* Abas das 3 coleções gerenciáveis */}
      <div
        role="tablist"
        aria-label="Seções do portfólio"
        className="flex flex-wrap items-center gap-6"
      >
        {SECTION_TABS.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleSwitchTab(tab.id)}
              className={`font-sketch relative inline-flex min-h-[42px] cursor-pointer items-baseline gap-2 px-1 py-1 text-xl whitespace-nowrap transition-colors ${
                isActive
                  ? 'text-[var(--page-ink)]'
                  : 'text-[var(--page-ink-soft)] opacity-60 hover:opacity-100'
              }`}
            >
              <span>{tab.label}</span>
              <span className="font-sans text-xs tabular-nums opacity-70">
                {counts[tab.id]}
              </span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute right-0 bottom-0 left-0 h-[2.5px] bg-[var(--page-accent)]"
                />
              )}
            </button>
          );
        })}
      </div>

      {loadError && (
        <p role="alert" className="text-sm text-[var(--page-accent)]">
          {loadError}
        </p>
      )}

      {/* Layout em duas colunas: formulário de upload/edição à esquerda + lista ordenada à direita */}
      <div className="grid grid-cols-1 items-start gap-7 lg:grid-cols-[400px_1fr]">
        {/* Coluna 1: Formulário */}
        <div className="pr-2 pb-2">
          <SketchBox
            variant="a"
            doubleFrame
            crosshatchShadow
            contentClassName="flex flex-col gap-4 p-5 sm:p-6"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-sketch text-lg text-[var(--page-ink)]">
                {editingId
                  ? 'editar item'
                  : activeTab === 'artworks'
                    ? 'nova arte'
                    : activeTab === 'photos'
                      ? 'nova foto'
                      : 'novo disco'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="cursor-pointer text-xs text-[var(--page-ink-soft)] underline underline-offset-4 hover:text-[var(--page-ink)]"
                >
                  Cancelar edição
                </button>
              )}
            </div>

            {/* Alternador de origem da imagem */}
            <div className="grid grid-cols-2 gap-1 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/50 p-1">
              <button
                type="button"
                onClick={() => setSourceMode('file')}
                className={`inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 text-xs font-medium transition-colors ${
                  sourceMode === 'file'
                    ? 'bg-[var(--page-surface)] text-[var(--page-ink)] shadow-xs'
                    : 'text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                }`}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Subir arquivo</span>
              </button>
              <button
                type="button"
                onClick={() => setSourceMode('url')}
                className={`inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 text-xs font-medium transition-colors ${
                  sourceMode === 'url'
                    ? 'bg-[var(--page-surface)] text-[var(--page-ink)] shadow-xs'
                    : 'text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>URL direta</span>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
              {sourceMode === 'file' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`flex cursor-pointer flex-col items-center justify-center gap-2 border border-dashed px-4 py-5 text-center transition-colors ${
                    isDragging
                      ? 'border-[var(--page-accent)] bg-[var(--page-accent-soft)]'
                      : 'border-[var(--page-ink)]/40 bg-[var(--page-surface-inner)]/40 hover:bg-[var(--page-hover-tint)]'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handlePickFile(file);
                    }}
                  />
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="Prévia da imagem selecionada"
                      referrerPolicy="no-referrer"
                      className="max-h-44 max-w-full object-contain"
                    />
                  ) : (
                    <Upload
                      className="h-6 w-6 text-[var(--page-ink-soft)]"
                      aria-hidden="true"
                    />
                  )}
                  <p className="text-xs text-[var(--page-ink)]">
                    {selectedFile
                      ? selectedFile.name
                      : 'Clique ou arraste a imagem original (PNG, JPG ou WebP)'}
                  </p>
                  <p className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                    {selectedFile
                      ? `${dimensions.width} × ${dimensions.height} px · ${(selectedFile.size / 1024 / 1024).toFixed(2)} MB`
                      : 'Enviada sem perda de resolução (até 25 MB)'}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>URL da imagem (https://...)</span>
                    <input
                      type="url"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      onBlur={() => void handleUrlBlur()}
                      maxLength={FIELD_LIMITS.imageUrl}
                      placeholder="https://..."
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                  {previewUrl && (
                    <div className="flex items-center justify-center bg-[var(--page-surface-inner)]/50 p-2">
                      <img
                        src={previewUrl}
                        alt="Prévia da imagem"
                        referrerPolicy="no-referrer"
                        className="max-h-36 max-w-full object-contain"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Campos específicos: ARTES */}
              {activeTab === 'artworks' && (
                <>
                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>Título (opcional)</span>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      maxLength={FIELD_LIMITS.title}
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>Descrição acessível (alt)</span>
                    <input
                      type="text"
                      value={alt}
                      onChange={(e) => setAlt(e.target.value)}
                      maxLength={FIELD_LIMITS.alt}
                      placeholder="Descreva brevemente a arte"
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                </>
              )}

              {/* Campos específicos: FOTOS */}
              {activeTab === 'photos' && (
                <>
                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>Legenda (opcional)</span>
                    <input
                      type="text"
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      maxLength={FIELD_LIMITS.caption}
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>Local (opcional)</span>
                      <input
                        type="text"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        maxLength={FIELD_LIMITS.location}
                        className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>Data / Ano (opcional)</span>
                      <input
                        type="text"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        maxLength={FIELD_LIMITS.date}
                        className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>Descrição acessível (alt)</span>
                    <input
                      type="text"
                      value={alt}
                      onChange={(e) => setAlt(e.target.value)}
                      maxLength={FIELD_LIMITS.alt}
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                </>
              )}

              {/* Campos específicos: RECOMENDAÇÕES */}
              {activeTab === 'recommendations' && (
                <>
                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>Álbum *</span>
                    <input
                      type="text"
                      required
                      value={album}
                      onChange={(e) => setAlbum(e.target.value)}
                      maxLength={FIELD_LIMITS.album}
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-[1fr_92px] gap-3">
                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>Artista *</span>
                      <input
                        type="text"
                        required
                        value={artist}
                        onChange={(e) => setArtist(e.target.value)}
                        maxLength={FIELD_LIMITS.artist}
                        className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>Ano</span>
                      <input
                        type="text"
                        value={year}
                        onChange={(e) => setYear(e.target.value)}
                        maxLength={FIELD_LIMITS.year}
                        className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>
                  </div>

                  {/* Nota em estrelas */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--page-ink-soft)]">
                      Nota ({rating}/5)
                    </span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRating(star)}
                          aria-label={`Nota ${star} de 5`}
                          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-[var(--page-ink)] transition-transform hover:scale-110"
                        >
                          <Star
                            className="h-4.5 w-4.5"
                            fill={star <= rating ? 'currentColor' : 'none'}
                            aria-hidden="true"
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>Comentário sobre o disco (opcional)</span>
                    <textarea
                      rows={3}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      maxLength={FIELD_LIMITS.note}
                      className="w-full resize-y border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                    <span>Link para ouvir (opcional, https://...)</span>
                    <input
                      type="url"
                      value={listenUrl}
                      onChange={(e) => setListenUrl(e.target.value)}
                      maxLength={FIELD_LIMITS.listenUrl}
                      placeholder="https://open.spotify.com/..."
                      className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                </>
              )}

              {/* Variante da moldura + visibilidade */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[var(--page-ink-soft)]">
                    Moldura:
                  </span>
                  {VARIANTS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setVariant(v)}
                      className={`h-7 w-7 cursor-pointer border text-xs uppercase transition-colors ${
                        variant === v
                          ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                          : 'border-[var(--page-ink)]/30 text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--page-ink)]">
                  <input
                    type="checkbox"
                    checked={published}
                    onChange={(e) => setPublished(e.target.checked)}
                    className="h-4 w-4 accent-[var(--page-ink)]"
                  />
                  <span>Publicado no site</span>
                </label>
              </div>

              {/* Barra de progresso do upload */}
              {uploadProgress !== null && (
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                    <span>Enviando arquivo original...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <progress
                    value={uploadProgress}
                    max={100}
                    aria-label="Progresso do envio do arquivo"
                    className="h-1.5 w-full appearance-none overflow-hidden bg-[var(--page-surface-inner)] [&::-moz-progress-bar]:bg-[var(--page-ink)] [&::-webkit-progress-bar]:bg-[var(--page-surface-inner)] [&::-webkit-progress-value]:bg-[var(--page-ink)]"
                  />
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="flex flex-col gap-2 border border-[var(--page-accent)]/45 bg-[var(--page-accent-soft)] p-3 text-xs text-[var(--page-ink)]"
                >
                  <p>{formError}</p>
                  {storageNeedsSetup && (
                    <div className="flex flex-wrap items-center gap-3 pt-0.5">
                      <a
                        href={FIREBASE_STORAGE_CONSOLE_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium underline underline-offset-4"
                      >
                        Abrir Firebase Storage
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setSourceMode('url');
                          setSelectedFile(null);
                          setFormError(null);
                          setStorageNeedsSetup(false);
                        }}
                        className="cursor-pointer underline underline-offset-4"
                      >
                        Usar URL direta agora
                      </button>
                    </div>
                  )}
                </div>
              )}

              {statusMessage && (
                <p
                  role="status"
                  className="text-xs font-medium text-[var(--page-ink)]"
                >
                  {statusMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="font-sketch mt-1 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-5 py-2 text-base text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
              >
                {submitting
                  ? 'salvando...'
                  : editingId
                    ? 'salvar alterações'
                    : 'publicar'}
              </button>
            </form>
          </SketchBox>
        </div>

        {/* Coluna 2: Lista de itens cadastrados */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs text-[var(--page-ink-soft)]">
            <span>
              Ordem de exibição na aba{' '}
              <strong className="font-medium text-[var(--page-ink)]">
                {activeTab === 'artworks'
                  ? 'artes'
                  : activeTab === 'photos'
                    ? 'fotos'
                    : 'recomendações'}
              </strong>
            </span>
            <span className="tabular-nums">
              {currentItems.length}{' '}
              {currentItems.length === 1 ? 'item' : 'itens'}
            </span>
          </div>

          {currentItems.length === 0 ? (
            <div className="pr-2 pb-2">
              <SketchBox
                variant="b"
                crosshatchShadow={false}
                contentClassName="flex min-h-[200px] flex-col items-center justify-center gap-1.5 p-6 text-center"
              >
                <p className="font-sketch text-lg text-[var(--page-ink)]">
                  nenhum item ainda
                </p>
                <p className="text-xs text-[var(--page-ink-soft)]">
                  Use o formulário ao lado para subir o primeiro arquivo desta
                  seção.
                </p>
              </SketchBox>
            </div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {currentItems.map((item, index) => {
                const thumbUrl =
                  'coverUrl' in item ? item.coverUrl : item.imageUrl;
                const primaryLabel =
                  'album' in item
                    ? `${item.album} — ${item.artist}`
                    : 'caption' in item
                      ? item.caption || item.alt || `Foto ${index + 1}`
                      : ('title' in item ? item.title : '') ||
                        item.alt ||
                        `Arte ${index + 1}`;
                const secondaryParts = [
                  String(index + 1).padStart(2, '0'),
                  `${item.width}×${item.height}`,
                  item.published ? 'publicado' : 'rascunho',
                ];

                const isDeleting = confirmDeleteId === item.id;

                return (
                  <div key={item.id} className="pr-1.5 pb-1.5">
                    <SketchBox
                      variant={item.variant}
                      crosshatchShadow={false}
                      contentClassName="flex flex-wrap items-center gap-3.5 p-3 sm:flex-nowrap"
                    >
                      <div className="h-16 w-16 shrink-0 overflow-hidden bg-[var(--page-surface-inner)]/60">
                        <img
                          src={thumbUrl}
                          alt={primaryLabel}
                          referrerPolicy="no-referrer"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[var(--page-ink)]">
                          {primaryLabel}
                        </p>
                        <p className="mt-0.5 text-xs tabular-nums text-[var(--page-ink-soft)]">
                          {secondaryParts.join(' · ')}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleReorder(index, -1)}
                          disabled={index === 0}
                          aria-label="Mover para cima"
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ArrowUp className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleReorder(index, 1)}
                          disabled={index === currentItems.length - 1}
                          aria-label="Mover para baixo"
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleTogglePublished(item.id, !item.published)
                          }
                          aria-label={
                            item.published ? 'Ocultar do site' : 'Publicar no site'
                          }
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
                        >
                          {item.published ? (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (activeTab === 'artworks') {
                              startEditingArtwork(item as ArtworkRecord);
                            } else if (activeTab === 'photos') {
                              startEditingPhoto(item as PhotoRecord);
                            } else {
                              startEditingRecommendation(
                                item as RecommendationRecord,
                              );
                            }
                          }}
                          aria-label="Editar item"
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>

                        {isDeleting ? (
                          <div className="flex items-center gap-1 pl-1">
                            <button
                              type="button"
                              onClick={() => void handleDelete(item)}
                              className="cursor-pointer bg-[var(--page-accent)] px-2.5 py-1 text-xs font-medium text-white"
                            >
                              confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="cursor-pointer px-2 py-1 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                            >
                              não
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            aria-label="Excluir item"
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-accent)]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </SketchBox>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
