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
  ArrowRight,
  ArrowUp,
  Eye,
  EyeOff,
  LogOut,
  Pencil,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useFirebaseAuth } from '../contexts/FirebaseAuthContext';
import { useResolvedMediaUrl } from '../lib/mediaStore';
import {
  collectRecommendationStoragePaths,
  createArtwork,
  createPhoto,
  createRecommendation,
  deleteArtwork,
  deletePhoto,
  deleteRecommendation,
  extractImageDimensionsFromFile,
  FIELD_LIMITS,
  subscribeAllCollectionAdmin,
  swapItemsOrder,
  syncRecommendationBandPhotos,
  syncRecommendationDiscography,
  togglePublished,
  updateArtwork,
  updatePhoto,
  updateRecommendation,
  uploadPortfolioImage,
  validateImageFile,
  validateOptionalHttpsUrl,
  type ArtworkRecord,
  type DiscographyItem,
  type ExternalLinkItem,
  type MediaPhotoItem,
  type PhotoRecord,
  type PortfolioCollectionName,
  type RecommendationCategory,
  type RecommendationRecord,
} from '../lib/portfolioData';
import type { PageRoute } from '../components/SiteNav';
import {
  SketchBox,
  SketchDivider,
  type SketchVariant,
} from '../components/SketchPrimitives';
import {
  DiscographyEditor,
  LinksListEditor,
  MediaPhotosEditor,
} from '../components/AdminMusicEditors';
import { ListeningSettingsPanel } from '../components/ListeningSettingsPanel';

interface AdminPageProps {
  onBackToSite: () => void;
  onNavigate?: (route: PageRoute) => void;
}

type AdminRecord = ArtworkRecord | PhotoRecord | RecommendationRecord;

const VARIANTS: SketchVariant[] = ['a', 'b', 'c', 'd'];

const SECTION_TABS: {
  id: PortfolioCollectionName;
  label: string;
  route: PageRoute;
  viewLabel: string;
  newTitle: string;
}[] = [
  {
    id: 'artworks',
    label: 'artes',
    route: '/',
    viewLabel: 'Ver no mural',
    newTitle: 'nova arte',
  },
  {
    id: 'photos',
    label: 'fotos',
    route: '/fotos',
    viewLabel: 'Ver nas fotos',
    newTitle: 'nova foto',
  },
  {
    id: 'recommendations',
    label: 'recomendações',
    route: '/recomendacoes',
    viewLabel: 'Ver recomendações',
    newTitle: 'nova recomendação',
  },
];

function ResolvedAdminImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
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
      className={className}
    />
  );
}

export function AdminPage({ onBackToSite, onNavigate }: AdminPageProps) {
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
  const [editingPrevStoragePaths, setEditingPrevStoragePaths] = useState<
    string[]
  >([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  }>({ width: 1200, height: 1200 });
  const [isDragging, setIsDragging] = useState(false);

  // Campos de Artes e Fotos
  const [title, setTitle] = useState('');
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [date, setDate] = useState('');

  // Campos de Artistas e Álbuns (Recomendações)
  const [recCategory, setRecCategory] =
    useState<RecommendationCategory>('artist');
  const [recListFilter, setRecListFilter] = useState<
    'all' | RecommendationCategory
  >('all');
  const [album, setAlbum] = useState('');
  const [artist, setArtist] = useState('');
  const [year, setYear] = useState('');
  const [city, setCity] = useState('');
  const [members, setMembers] = useState('');
  const [rating, setRating] = useState(5);
  const [note, setNote] = useState('');
  const [listenUrl, setListenUrl] = useState('');
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [soundcloudUrl, setSoundcloudUrl] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [bandLinks, setBandLinks] = useState<ExternalLinkItem[]>([]);
  const [bandPhotos, setBandPhotos] = useState<MediaPhotoItem[]>([]);
  const [discography, setDiscography] = useState<DiscographyItem[]>([]);
  const [mediaSyncHint, setMediaSyncHint] = useState<string | null>(null);
  const [discSyncHint, setDiscSyncHint] = useState<string | null>(null);
  const discographyFlushRef = useRef<(() => DiscographyItem | null) | null>(
    null,
  );

  // Compartilhados
  const [variant, setVariant] = useState<SketchVariant>('a');
  const [published, setPublished] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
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
    setEditingPrevStoragePaths([]);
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

    setRecCategory('artist');
    setAlbum('');
    setArtist('');
    setYear('');
    setCity('');
    setMembers('');
    setRating(5);
    setNote('');
    setListenUrl('');
    setSpotifyUrl('');
    setSoundcloudUrl('');
    setInstagramUrl('');
    setBandLinks([]);
    setBandPhotos([]);
    setDiscography([]);
    setMediaSyncHint(null);
    setDiscSyncHint(null);

    setVariant('a');
    setPublished(true);
    setFormError(null);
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
    setSelectedFile(file);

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

  const handleBandPhotosChange = useCallback(
    (nextPhotos: MediaPhotoItem[], removedStoragePath?: string) => {
      setBandPhotos(nextPhotos);
      if (editingId && activeTab === 'recommendations') {
        setMediaSyncHint('Salvando mídias na banda...');
        void syncRecommendationBandPhotos(
          editingId,
          nextPhotos,
          published,
          removedStoragePath ? [removedStoragePath] : [],
        )
          .then((saved) => {
            setEditingPrevStoragePaths((prev) => {
              const set = new Set(
                prev.filter((p) => p && p !== removedStoragePath),
              );
              for (const photo of saved) {
                if (photo.storagePath) set.add(photo.storagePath);
              }
              return Array.from(set);
            });
            setMediaSyncHint(
              `${saved.length} ${saved.length === 1 ? 'mídia salva' : 'mídias salvas'} na banda`,
            );
          })
          .catch((err) => {
            setMediaSyncHint(null);
            setFormError(
              err instanceof Error
                ? err.message
                : 'Erro ao salvar mídias da banda.',
            );
          });
      } else if (nextPhotos.length > 0) {
        setMediaSyncHint(
          `${nextPhotos.length} ${nextPhotos.length === 1 ? 'mídia pronta' : 'mídias prontas'} · clique em publicar abaixo para salvar`,
        );
      } else {
        setMediaSyncHint(null);
      }
    },
    [activeTab, editingId, published],
  );

  const handleDiscographyChange = useCallback(
    (nextDiscs: DiscographyItem[], removedStoragePath?: string) => {
      setDiscography(nextDiscs);
      if (editingId && activeTab === 'recommendations') {
        setDiscSyncHint('Salvando discografia na banda...');
        void syncRecommendationDiscography(
          editingId,
          nextDiscs,
          published,
          removedStoragePath ? [removedStoragePath] : [],
        )
          .then((saved) => {
            setEditingPrevStoragePaths((prev) => {
              const set = new Set(
                prev.filter((p) => p && p !== removedStoragePath),
              );
              for (const disc of saved) {
                if (disc.storagePath) set.add(disc.storagePath);
              }
              return Array.from(set);
            });
            setDiscSyncHint(
              `${saved.length} ${saved.length === 1 ? 'disco salvo' : 'discos salvos'} na banda`,
            );
          })
          .catch((err) => {
            setDiscSyncHint(null);
            setFormError(
              err instanceof Error
                ? err.message
                : 'Erro ao salvar discografia.',
            );
          });
      } else if (nextDiscs.length > 0) {
        setDiscSyncHint(
          `${nextDiscs.length} ${nextDiscs.length === 1 ? 'disco pronto' : 'discos prontos'} · clique em publicar abaixo para salvar`,
        );
      } else {
        setDiscSyncHint(null);
      }
    },
    [activeTab, editingId, published],
  );

  const currentItems = useMemo<AdminRecord[]>(() => {
    if (activeTab === 'artworks') return artworks;
    if (activeTab === 'photos') return photos;
    return recommendations;
  }, [activeTab, artworks, photos, recommendations]);

  const displayedItems = useMemo<AdminRecord[]>(() => {
    if (activeTab !== 'recommendations' || recListFilter === 'all') {
      return currentItems;
    }
    return recommendations.filter((item) => {
      const cat: RecommendationCategory =
        item.category === 'album' ? 'album' : 'artist';
      return cat === recListFilter;
    });
  }, [activeTab, currentItems, recListFilter, recommendations]);

  const recCounts = useMemo(() => {
    let artistCount = 0;
    let albumCount = 0;
    for (const item of recommendations) {
      if (item.category === 'album') {
        albumCount += 1;
      } else {
        artistCount += 1;
      }
    }
    return { total: recommendations.length, artistCount, albumCount };
  }, [recommendations]);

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
    setEditingPrevStoragePaths(collectRecommendationStoragePaths(item));
    setImageUrl(item.coverUrl);
    setDimensions({ width: item.width, height: item.height });
    setRecCategory(item.category === 'album' ? 'album' : 'artist');
    setAlbum(item.album);
    setArtist(item.artist);
    setYear(item.year ?? '');
    setCity(item.city ?? '');
    setMembers(item.members ?? '');
    setRating(item.rating);
    setNote(item.note ?? '');
    setListenUrl(item.listenUrl ?? '');
    setSpotifyUrl(item.spotifyUrl ?? '');
    setSoundcloudUrl(item.soundcloudUrl ?? '');
    setInstagramUrl(item.instagramUrl ?? '');
    setBandLinks(item.bandLinks ?? []);
    setBandPhotos(item.bandPhotos ?? []);
    setDiscography(item.discography ?? []);
    setVariant(item.variant);
    setPublished(item.published);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setStatusMessage(null);

    if (activeTab === 'recommendations') {
      if (recCategory === 'album' && !album.trim()) {
        setFormError('Informe o nome do álbum.');
        return;
      }
      if (!artist.trim()) {
        setFormError('Informe o nome da banda ou artista.');
        return;
      }
      const checks: Array<[string, string]> = [
        [listenUrl, 'O link para ouvir'],
        [spotifyUrl, 'O link do Spotify'],
        [soundcloudUrl, 'O link do SoundCloud'],
      ];
      for (const [urlVal, label] of checks) {
        const err = validateOptionalHttpsUrl(urlVal, label);
        if (err) {
          setFormError(err);
          return;
        }
      }
    }

    if (!selectedFile && !editingId) {
      setFormError('Selecione uma imagem do computador para continuar.');
      return;
    }

    setSubmitting(true);
    try {
      const previousStoragePath = editingStoragePath;
      let finalUrl = imageUrl.trim();
      let finalStoragePath = editingStoragePath;
      let finalWidth = dimensions.width;
      let finalHeight = dimensions.height;

      if (selectedFile) {
        setUploadProgress(5);
        const uploaded = await uploadPortfolioImage(
          selectedFile,
          published,
          (pct) => setUploadProgress(pct),
        );
        finalUrl = uploaded.url;
        finalStoragePath = uploaded.storagePath;
        finalWidth = uploaded.width;
        finalHeight = uploaded.height;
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
          await updateArtwork(editingId, payload, previousStoragePath);
          setStatusMessage('Arte atualizada no mural.');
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
          await updatePhoto(editingId, payload, previousStoragePath);
          setStatusMessage('Foto atualizada.');
        } else {
          await createPhoto(payload);
          setStatusMessage('Foto adicionada à galeria.');
        }
      } else {
        const pendingDisc = discographyFlushRef.current?.();
        const finalDiscography =
          pendingDisc && discography.length < FIELD_LIMITS.maxDiscography
            ? [...discography, pendingDisc]
            : discography;

        const payload = {
          category: recCategory,
          album: album.trim() || artist.trim(),
          artist,
          year,
          city,
          members,
          coverUrl: finalUrl,
          storagePath: finalStoragePath,
          rating,
          note,
          listenUrl,
          spotifyUrl,
          soundcloudUrl,
          instagramUrl,
          bandLinks,
          bandPhotos,
          discography: finalDiscography,
          width: finalWidth,
          height: finalHeight,
          variant,
          sortOrder,
          published,
        };
        if (editingId) {
          await updateRecommendation(
            editingId,
            payload,
            editingPrevStoragePaths,
          );
          setStatusMessage(
            recCategory === 'album'
              ? 'Álbum atualizado em recomendações.'
              : 'Ficha do artista atualizada em recomendações.',
          );
        } else {
          await createRecommendation(payload);
          setStatusMessage(
            recCategory === 'album'
              ? 'Álbum adicionado às recomendações.'
              : 'Artista adicionado às recomendações.',
          );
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

  const handleDelete = async (item: AdminRecord) => {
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

  const handleReorder = async (visibleIndex: number, delta: -1 | 1) => {
    const itemA = displayedItems[visibleIndex];
    const itemB = displayedItems[visibleIndex + delta];
    if (!itemA || !itemB) return;

    const indexA = currentItems.findIndex((x) => x.id === itemA.id);
    const indexB = currentItems.findIndex((x) => x.id === itemB.id);
    if (indexA < 0 || indexB < 0) return;

    try {
      await swapItemsOrder(activeTab, currentItems, indexA, indexB);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Erro ao reordenar itens.',
      );
    }
  };

  const handleTogglePublished = async (
    item: AdminRecord,
    nextPublished: boolean,
  ) => {
    try {
      const storagePaths =
        activeTab === 'recommendations'
          ? collectRecommendationStoragePaths(item as RecommendationRecord)
          : item.storagePath;
      await togglePublished(activeTab, item.id, nextPublished, storagePaths);
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'Erro ao alterar visibilidade.',
      );
    }
  };

  const previewUrl = filePreviewUrl || (editingId ? imageUrl : null);

  const activeSectionMeta =
    SECTION_TABS.find((tab) => tab.id === activeTab) ?? SECTION_TABS[0];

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
                e bandas recomendadas.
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
      className="flex w-full max-w-[1080px] flex-col gap-5 pb-12"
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
            onClick={() =>
              onNavigate ? onNavigate(activeSectionMeta.route) : onBackToSite()
            }
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/40 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{activeSectionMeta.viewLabel}</span>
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

      {/* 3 Abas Principais — espelho exato do site */}
      <div
        role="tablist"
        aria-label="Seções do portfólio"
        className="flex flex-wrap items-center gap-x-7 gap-y-2"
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

      {activeTab === 'recommendations' && <ListeningSettingsPanel />}

      {/* Layout em duas colunas: formulário à esquerda + lista ordenada à direita */}
      <div className="grid grid-cols-1 items-start gap-7 lg:grid-cols-[440px_1fr]">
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
                {editingId ? 'editar item' : activeSectionMeta.newTitle}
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

            <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
              {activeTab === 'recommendations' && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-[var(--page-ink-soft)]">
                    Exibir em Recomendações na aba:
                  </span>
                  <div
                    role="group"
                    aria-label="Categoria da recomendação"
                    className="grid grid-cols-2 gap-2"
                  >
                    {(
                      [
                        { id: 'artist', label: 'Artistas' },
                        { id: 'album', label: 'Álbuns' },
                      ] as const
                    ).map((opt) => {
                      const isSelected = recCategory === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setRecCategory(opt.id)}
                          aria-pressed={isSelected}
                          className={`font-sketch min-h-[40px] cursor-pointer border px-3 py-1.5 text-base whitespace-nowrap transition-colors ${
                            isSelected
                              ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                              : 'border-[var(--page-ink)]/35 bg-[var(--page-surface)] text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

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
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handlePickFile(file);
                  }}
                />
                {previewUrl ? (
                  <ResolvedAdminImage
                    src={previewUrl}
                    alt="Prévia da imagem selecionada"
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
                    : editingId
                      ? 'Clique ou arraste do computador para trocar a imagem'
                      : activeTab === 'recommendations'
                        ? recCategory === 'album'
                          ? 'Capa do álbum (subir do computador)'
                          : 'Foto ou capa do artista / banda (subir do computador)'
                        : 'Clique ou arraste a imagem do computador'}
                </p>
                <p className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                  {selectedFile
                    ? `${dimensions.width} × ${dimensions.height} px · ${(selectedFile.size / 1024 / 1024).toFixed(2)} MB`
                    : 'PNG, JPG, WebP, GIF ou AVIF · até 25 MB'}
                </p>
              </div>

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

              {/* Campos específicos: RECOMENDAÇÕES (ARTISTAS OU ÁLBUNS) */}
              {activeTab === 'recommendations' && (
                <>
                  {recCategory === 'album' ? (
                    <>
                      <div className="grid grid-cols-[1fr_84px] gap-3">
                        <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                          <span>Nome do álbum *</span>
                          <input
                            type="text"
                            required
                            value={album}
                            onChange={(e) => setAlbum(e.target.value)}
                            maxLength={FIELD_LIMITS.album}
                            placeholder="Ex: Clube da Esquina"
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
                            placeholder="1972"
                            className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                          />
                        </label>
                      </div>

                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Artista / Banda *</span>
                        <input
                          type="text"
                          required
                          value={artist}
                          onChange={(e) => setArtist(e.target.value)}
                          maxLength={FIELD_LIMITS.artist}
                          placeholder="Nome do artista ou banda"
                          className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
                        <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                          <span>Banda / Artista *</span>
                          <input
                            type="text"
                            required
                            value={artist}
                            onChange={(e) => setArtist(e.target.value)}
                            maxLength={FIELD_LIMITS.artist}
                            placeholder="Nome da banda"
                            className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                          <span>Cidade</span>
                          <input
                            type="text"
                            value={city}
                            onChange={(e) => setCity(e.target.value)}
                            maxLength={FIELD_LIMITS.city}
                            placeholder="Ex: São Paulo - SP"
                            className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-[1fr_84px] gap-3">
                        <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                          <span>Disco / Lançamento em destaque (opcional)</span>
                          <input
                            type="text"
                            value={album}
                            onChange={(e) => setAlbum(e.target.value)}
                            maxLength={FIELD_LIMITS.album}
                            placeholder="Se vazio, usa o nome da banda"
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
                            placeholder="2025"
                            className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                          />
                        </label>
                      </div>

                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Integrantes</span>
                        <input
                          type="text"
                          value={members}
                          onChange={(e) => setMembers(e.target.value)}
                          maxLength={FIELD_LIMITS.members}
                          placeholder="Ex: Ana (voz), Pedro (guitarra), Lucas (bateria)"
                          className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>
                    </>
                  )}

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
                    <span>
                      {recCategory === 'album'
                        ? 'Anotação / Comentário sobre o álbum'
                        : 'Anotação / Comentário sobre a banda'}
                    </span>
                    <textarea
                      rows={3}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      maxLength={FIELD_LIMITS.note}
                      className="w-full resize-y border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>

                  {/* Links principais */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>Link Spotify</span>
                      <input
                        type="text"
                        inputMode="url"
                        value={spotifyUrl}
                        onChange={(e) => setSpotifyUrl(e.target.value)}
                        maxLength={FIELD_LIMITS.listenUrl}
                        placeholder="https://open.spotify.com/..."
                        className="min-h-[38px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>Link SoundCloud</span>
                      <input
                        type="text"
                        inputMode="url"
                        value={soundcloudUrl}
                        onChange={(e) => setSoundcloudUrl(e.target.value)}
                        maxLength={FIELD_LIMITS.listenUrl}
                        placeholder="https://soundcloud.com/..."
                        className="min-h-[38px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>
                        {recCategory === 'album'
                          ? 'Insta do artista (opcional)'
                          : 'Insta da banda (@ ou link)'}
                      </span>
                      <input
                        type="text"
                        value={instagramUrl}
                        onChange={(e) => setInstagramUrl(e.target.value)}
                        maxLength={FIELD_LIMITS.listenUrl}
                        placeholder="@banda ou https://instagram.com/..."
                        className="min-h-[38px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                      <span>Outro link p/ ouvir (opcional)</span>
                      <input
                        type="text"
                        inputMode="url"
                        value={listenUrl}
                        onChange={(e) => setListenUrl(e.target.value)}
                        maxLength={FIELD_LIMITS.listenUrl}
                        placeholder="Bandcamp, YouTube..."
                        className="min-h-[38px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                      />
                    </label>
                  </div>

                  <LinksListEditor
                    title={
                      recCategory === 'album'
                        ? 'Links extras do álbum'
                        : 'Links extras da banda'
                    }
                    items={bandLinks}
                    maxItems={FIELD_LIMITS.maxBandLinks}
                    onChange={setBandLinks}
                  />

                  {recCategory === 'artist' && (
                    <DiscographyEditor
                      items={discography}
                      published={published}
                      syncHint={discSyncHint}
                      pendingFlushRef={discographyFlushRef}
                      onChange={handleDiscographyChange}
                    />
                  )}

                  <MediaPhotosEditor
                    title={
                      recCategory === 'album'
                        ? 'Mídias do álbum (encarte, fotos extras)'
                        : 'Mídias da banda (fotos e posters de shows)'
                    }
                    items={bandPhotos}
                    maxItems={FIELD_LIMITS.maxBandPhotos}
                    published={published}
                    syncHint={mediaSyncHint}
                    onChange={handleBandPhotosChange}
                  />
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
                  className="border border-[var(--page-accent)]/45 bg-[var(--page-accent-soft)] p-3 text-xs text-[var(--page-ink)]"
                >
                  <p>{formError}</p>
                </div>
              )}

              {statusMessage && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-2 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/50 px-3 py-2 text-xs text-[var(--page-ink)]"
                >
                  <span className="font-medium">{statusMessage}</span>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate
                        ? onNavigate(activeSectionMeta.route)
                        : onBackToSite()
                    }
                    className="inline-flex cursor-pointer items-center gap-1 font-medium underline underline-offset-4 transition-colors hover:text-[var(--page-accent)]"
                  >
                    <span>{activeSectionMeta.viewLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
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
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--page-ink-soft)]">
            <span>
              Ordem de exibição na aba{' '}
              <strong className="font-medium text-[var(--page-ink)]">
                {activeSectionMeta.label}
              </strong>
            </span>
            <span className="tabular-nums">
              {displayedItems.length}{' '}
              {displayedItems.length === 1 ? 'item' : 'itens'}
            </span>
          </div>

          {activeTab === 'recommendations' && (
            <div
              role="group"
              aria-label="Filtrar recomendações por tipo"
              className="flex flex-wrap items-center gap-2 border-b border-[var(--page-ink)]/15 pb-2.5"
            >
              {(
                [
                  { id: 'all', label: 'Todos', count: recCounts.total },
                  {
                    id: 'artist',
                    label: 'Artistas',
                    count: recCounts.artistCount,
                  },
                  { id: 'album', label: 'Álbuns', count: recCounts.albumCount },
                ] as const
              ).map((flt) => {
                const isSelected = recListFilter === flt.id;
                return (
                  <button
                    key={flt.id}
                    type="button"
                    onClick={() => setRecListFilter(flt.id)}
                    className={`inline-flex min-h-[34px] cursor-pointer items-baseline gap-1.5 border px-3 py-1 text-xs whitespace-nowrap transition-colors ${
                      isSelected
                        ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                        : 'border-[var(--page-ink)]/30 text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                    }`}
                  >
                    <span>{flt.label}</span>
                    <span className="tabular-nums opacity-75">{flt.count}</span>
                  </button>
                );
              })}
            </div>
          )}

          {displayedItems.length === 0 ? (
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
                  Use o formulário ao lado para adicionar o primeiro item desta
                  seção.
                </p>
              </SketchBox>
            </div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {displayedItems.map((item, index) => {
                let thumbUrl = '';
                let primaryLabel = '';
                const secondaryParts: string[] = [
                  String(index + 1).padStart(2, '0'),
                ];

                if (activeTab === 'artworks') {
                  const art = item as ArtworkRecord;
                  thumbUrl = art.imageUrl;
                  primaryLabel = art.title || art.alt || `Arte ${index + 1}`;
                  secondaryParts.push(`${art.width}×${art.height}`);
                } else if (activeTab === 'photos') {
                  const ph = item as PhotoRecord;
                  thumbUrl = ph.imageUrl;
                  primaryLabel = ph.caption || ph.alt || `Foto ${index + 1}`;
                  secondaryParts.push(`${ph.width}×${ph.height}`);
                } else {
                  const band = item as RecommendationRecord;
                  const isAlbum = band.category === 'album';
                  thumbUrl = band.coverUrl;
                  primaryLabel = isAlbum
                    ? `${band.album} — ${band.artist}`
                    : band.album && band.album !== band.artist
                      ? `${band.artist} — ${band.album}`
                      : band.artist;
                  secondaryParts.push(isAlbum ? 'álbum' : 'artista');
                  if (isAlbum && band.year) {
                    secondaryParts.push(band.year);
                  } else if (band.city) {
                    secondaryParts.push(band.city);
                  }
                  const discCount = band.discography?.length ?? 0;
                  if (!isAlbum && discCount > 0) {
                    secondaryParts.push(
                      `${discCount} ${discCount === 1 ? 'disco' : 'discos'}`,
                    );
                  }
                  const mediaCount = band.bandPhotos?.length ?? 0;
                  if (mediaCount > 0) {
                    secondaryParts.push(
                      `${mediaCount} ${mediaCount === 1 ? 'mídia' : 'mídias'}`,
                    );
                  }
                }

                secondaryParts.push(item.published ? 'publicado' : 'rascunho');

                const isDeleting = confirmDeleteId === item.id;

                return (
                  <div key={item.id} className="pr-1.5 pb-1.5">
                    <SketchBox
                      variant={item.variant}
                      crosshatchShadow={false}
                      contentClassName="flex flex-wrap items-center gap-3.5 p-3 sm:flex-nowrap"
                    >
                      <div className="h-16 w-16 shrink-0 overflow-hidden bg-[var(--page-surface-inner)]/60">
                        <ResolvedAdminImage
                          src={thumbUrl}
                          alt={primaryLabel}
                          className="h-full w-full object-cover"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[var(--page-ink)]">
                          {primaryLabel}
                        </p>
                        <p className="mt-0.5 truncate text-xs tabular-nums text-[var(--page-ink-soft)]">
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
                          disabled={index === displayedItems.length - 1}
                          aria-label="Mover para baixo"
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleTogglePublished(item, !item.published)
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
