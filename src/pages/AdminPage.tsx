import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Download,
  Eye,
  EyeOff,
  LogOut,
  Music2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAdminAuth } from '../contexts/AdminAuthContext';
import { deleteMediaAsset, useResolvedMediaUrl } from '../lib/mediaStore';
import {
  collectRecommendationStoragePaths,
  createArtwork,
  createPhoto,
  createRecommendation,
  deleteAdminComment,
  deleteArtwork,
  deleteGuestbookEntry,
  deletePhoto,
  deleteRecommendation,
  exportPortfolioBackupJson,
  extractImageDimensionsFromFile,
  fetchAdminCommunitySettings,
  FIELD_LIMITS,
  saveAdminCommunitySettings,
  subscribeAdminBlogPosts,
  subscribeAdminComments,
  subscribeAdminGuestbook,
  subscribeAllCollectionAdmin,
  swapItemsOrder,
  toggleAdminCommentPublished,
  toggleArtworkFeatured,
  toggleGuestbookEntryPublished,
  togglePublished,
  toggleRecommendationFeatured,
  updateArtwork,
  updatePhoto,
  updateRecommendation,
  uploadPortfolioImage,
  validateImageFile,
  validateOptionalHttpsUrl,
  type AdminCommentRecord,
  type ArtworkRecord,
  type BlogPostRecord,
  type ExternalLinkItem,
  type GuestbookEntryRecord,
  type MediaPhotoItem,
  type PhotoRecord,
  type PortfolioCollectionName,
  type PreviewTrack,
  type RecommendationCategory,
  type RecommendationRecord,
} from '../lib/portfolioData';
import { AdminPreviewTrackEditor } from '../components/AdminPreviewTrackEditor';
import { SignatureSvg } from '../components/SignaturePad';
import { useBodyScrollLock } from '../lib/useBodyScrollLock';
import type { PageRoute } from '../components/SiteNav';
import {
  SketchBox,
  SketchDivider,
  type SketchVariant,
} from '../components/SketchPrimitives';
import { LinksListEditor, MediaPhotosEditor } from '../components/AdminMusicEditors';
import { ListeningSettingsPanel } from '../components/ListeningSettingsPanel';
import { AdminSecurityPanel } from '../components/AdminSecurityPanel';
import { AdminAboutEditor } from '../components/AdminAboutEditor';
import { AdminBlogManager } from '../components/AdminBlogManager';
import {
  AdminArtistWizard,
  ARTIST_WIZARD_STEPS,
  createArtistDraftFromRecord,
  createEmptyArtistDraft,
  isArtistDraftDirty,
  type ArtistDraftState,
} from '../components/AdminArtistWizard';

interface AdminPageProps {
  onBackToSite: () => void;
  onNavigate?: (route: PageRoute) => void;
}

type AdminTab = PortfolioCollectionName | 'blog' | 'guestbook' | 'about';
type AdminRecord = ArtworkRecord | PhotoRecord | RecommendationRecord;

const VARIANTS: SketchVariant[] = ['a', 'b', 'c', 'd'];
const ADMIN_RECOMMENDATIONS_PER_PAGE = 10;

function normalizeAdminSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function buildAdminPageNumbers(
  current: number,
  total: number,
): Array<number | 'ellipsis'> {
  if (total <= 6) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

const SECTION_TABS: {
  id: AdminTab;
  label: string;
  route: PageRoute;
  viewLabel: string;
}[] = [
  { id: 'artworks', label: 'artes', route: '/', viewLabel: 'Ver no mural' },
  { id: 'photos', label: 'fotos', route: '/fotos', viewLabel: 'Ver nas fotos' },
  {
    id: 'recommendations',
    label: 'recomendações',
    route: '/recomendacoes',
    viewLabel: 'Ver recomendações',
  },
  {
    id: 'blog',
    label: 'diário',
    route: '/diario',
    viewLabel: 'Ver diário',
  },
  {
    id: 'guestbook',
    label: 'recados',
    route: '/recados',
    viewLabel: 'Ver recados',
  },
  {
    id: 'about',
    label: 'sobre',
    route: '/sobre',
    viewLabel: 'Ver página Sobre',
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
  const prefersReducedMotion = useReducedMotion();
  const simpleFileInputId = useId();
  const {
    authReady,
    configured,
    authMode,
    username,
    isAdmin,
    mfaRequired,
    recoveryNotice,
    signingIn,
    authError,
    clearAuthError,
    refreshAuthStatus,
    setupInitialAdmin,
    signIn,
    verifyTwoFactor,
    cancelMfaChallenge,
    dismissRecoveryNotice,
    signOutUser,
    forceLocalSignOut,
  } = useAdminAuth();

  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [useRecoveryMode, setUseRecoveryMode] = useState(false);
  const [localAuthError, setLocalAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('artworks');
  const [recSubTab, setRecSubTab] =
    useState<RecommendationCategory>('artist');
  const [adminRecSearch, setAdminRecSearch] = useState('');
  const [adminRecPage, setAdminRecPage] = useState(1);
  const adminListTopRef = useRef<HTMLDivElement | null>(null);
  const [showListeningConfig, setShowListeningConfig] = useState(false);
  const [showSecurityPanel, setShowSecurityPanel] = useState(false);

  const [artworks, setArtworks] = useState<ArtworkRecord[]>([]);
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [recommendations, setRecommendations] = useState<
    RecommendationRecord[]
  >([]);
  const [guestbookEntries, setGuestbookEntries] = useState<
    GuestbookEntryRecord[]
  >([]);
  const [blogPosts, setBlogPosts] = useState<BlogPostRecord[]>([]);
  const [blogNewSignal, setBlogNewSignal] = useState(0);
  const [adminComments, setAdminComments] = useState<AdminCommentRecord[]>([]);
  const [guestbookSubTab, setGuestbookSubTab] = useState<
    'guestbook' | 'comments'
  >('guestbook');
  const [commentFilter, setCommentFilter] = useState<
    'all' | 'artwork' | 'recommendation' | 'blog' | 'hidden'
  >('all');
  const [commentSearch, setCommentSearch] = useState('');
  const [authorHandleInput, setAuthorHandleInput] = useState('');
  const [savingAuthorHandle, setSavingAuthorHandle] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportingBackup, setExportingBackup] = useState(false);

  // =========================================================================
  // Estado exclusivo do fluxo por etapas da aba ARTISTAS (com rascunho Manter/Descartar)
  // =========================================================================
  const [artistWizardOpen, setArtistWizardOpen] = useState(false);
  const [artistDraft, setArtistDraft] = useState<ArtistDraftState | null>(null);
  const [artistBaseline, setArtistBaseline] =
    useState<ArtistDraftState | null>(null);
  const [pendingArtistAction, setPendingArtistAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    run: () => void | Promise<void>;
  } | null>(null);
  const [discardingDraft, setDiscardingDraft] = useState(false);

  const hasUnsavedArtistDraft = useMemo(() => {
    if (!artistDraft) return false;
    return isArtistDraftDirty(artistDraft, artistBaseline);
  }, [artistDraft, artistBaseline]);

  // Recarrega status de autenticação ao abrir /admin caso tenha ocorrido erro transitório na inicialização
  useEffect(() => {
    if (!isAdmin && !mfaRequired) {
      void refreshAuthStatus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Proteção ao fechar a aba do navegador quando há rascunho de Artista não salvo
  useEffect(() => {
    if (!hasUnsavedArtistDraft) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedArtistDraft]);

  // Libera objectURL do rascunho ao desmontar
  const artistDraftRef = useRef<ArtistDraftState | null>(null);
  artistDraftRef.current = artistDraft;
  useEffect(() => {
    return () => {
      if (artistDraftRef.current?.filePreviewUrl) {
        URL.revokeObjectURL(artistDraftRef.current.filePreviewUrl);
      }
    };
  }, []);

  const clearArtistDraft = useCallback(
    async (cleanupStagedMedia = false) => {
      const current = artistDraftRef.current;
      if (current?.filePreviewUrl) {
        URL.revokeObjectURL(current.filePreviewUrl);
      }
      setArtistDraft(null);
      setArtistBaseline(null);
      setArtistWizardOpen(false);
      if (cleanupStagedMedia && current?.stagedMediaPaths.length) {
        const toDelete = current.stagedMediaPaths.filter(
          (p) => p && !current.editingPrevStoragePaths.includes(p),
        );
        if (toDelete.length > 0) {
          await Promise.allSettled(
            toDelete.map((path) => deleteMediaAsset(path)),
          );
        }
      }
    },
    [],
  );

  // =========================================================================
  // Estado do editor simples (1 etapa) para ARTES, FOTOS e ÁLBUNS
  // =========================================================================
  const [simpleModalOpen, setSimpleModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingStoragePath, setEditingStoragePath] = useState('');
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

  const [title, setTitle] = useState('');
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('');
  const [date, setDate] = useState('');

  // Campos exclusivos de Álbuns no editor simples
  const [albumName, setAlbumName] = useState('');
  const [albumArtist, setAlbumArtist] = useState('');
  const [albumYear, setAlbumYear] = useState('');
  const [albumRating, setAlbumRating] = useState(5);
  const [albumNote, setAlbumNote] = useState('');
  const [albumSpotifyUrl, setAlbumSpotifyUrl] = useState('');
  const [albumSoundcloudUrl, setAlbumSoundcloudUrl] = useState('');
  const [albumInstagramUrl, setAlbumInstagramUrl] = useState('');
  const [albumListenUrl, setAlbumListenUrl] = useState('');
  const [albumLinks, setAlbumLinks] = useState<ExternalLinkItem[]>([]);
  const [albumPhotos, setAlbumPhotos] = useState<MediaPhotoItem[]>([]);
  const [albumPreviewTrack, setAlbumPreviewTrack] =
    useState<PreviewTrack | null>(null);
  const [albumStagedMediaPaths, setAlbumStagedMediaPaths] = useState<string[]>(
    [],
  );
  const [albumMediaSyncHint, setAlbumMediaSyncHint] = useState<string | null>(
    null,
  );

  const [variant, setVariant] = useState<SketchVariant>('a');
  const [published, setPublished] = useState(true);
  const [featured, setFeatured] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [simpleSubUploading, setSimpleSubUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(
    isAdmin && (simpleModalOpen || Boolean(pendingArtistAction)),
  );

  // Limpa modais abertos se a sessão expirar ou o usuário sair do painel
  useEffect(() => {
    if (isAdmin) return;
    setSimpleModalOpen(false);
    setPendingArtistAction(null);
    setArtistWizardOpen(false);
    setShowSecurityPanel(false);
    setConfirmDeleteId(null);
  }, [isAdmin]);

  useEffect(() => {
    if (!authReady || !isAdmin) return;

    setLoadError(null);
    const unsubArtworks = subscribeAllCollectionAdmin<ArtworkRecord>(
      'artworks',
      setArtworks,
      () => setLoadError('Erro ao carregar artes do banco de dados.'),
    );
    const unsubPhotos = subscribeAllCollectionAdmin<PhotoRecord>(
      'photos',
      setPhotos,
      () => setLoadError('Erro ao carregar fotos do banco de dados.'),
    );
    const unsubRecs = subscribeAllCollectionAdmin<RecommendationRecord>(
      'recommendations',
      setRecommendations,
      () => setLoadError('Erro ao carregar recomendações do banco de dados.'),
    );
    const unsubGuestbook = subscribeAdminGuestbook(
      setGuestbookEntries,
      () => setLoadError('Erro ao carregar recados do banco de dados.'),
    );
    const unsubComments = subscribeAdminComments(
      setAdminComments,
      () => setLoadError('Erro ao carregar comentários do banco de dados.'),
    );
    const unsubBlog = subscribeAdminBlogPosts(
      setBlogPosts,
      () => setLoadError('Erro ao carregar entradas do diário.'),
    );

    let settingsActive = true;
    void fetchAdminCommunitySettings()
      .then((res) => {
        if (settingsActive) {
          setAuthorHandleInput(res.authorUsername ?? '');
        }
      })
      .catch(() => {
        // Ignora caso ainda não configurado
      });

    return () => {
      settingsActive = false;
      unsubArtworks();
      unsubPhotos();
      unsubRecs();
      unsubGuestbook();
      unsubComments();
      unsubBlog();
    };
  }, [authReady, isAdmin]);

  useEffect(() => {
    return () => {
      if (filePreviewUrl) {
        URL.revokeObjectURL(filePreviewUrl);
      }
    };
  }, [filePreviewUrl]);

  const resetSimpleForm = useCallback(() => {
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
    setAlbumName('');
    setAlbumArtist('');
    setAlbumYear('');
    setAlbumRating(5);
    setAlbumNote('');
    setAlbumSpotifyUrl('');
    setAlbumSoundcloudUrl('');
    setAlbumInstagramUrl('');
    setAlbumListenUrl('');
    setAlbumLinks([]);
    setAlbumPhotos([]);
    setAlbumPreviewTrack(null);
    setAlbumStagedMediaPaths([]);
    setAlbumMediaSyncHint(null);
    setVariant('a');
    setPublished(true);
    setFeatured(false);
    setSimpleSubUploading(false);
    setFormError(null);
    setUploadProgress(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const closeAndDiscardSimpleModal = useCallback(() => {
    if (submitting || simpleSubUploading) return;
    if (albumStagedMediaPaths.length > 0) {
      const toDelete = albumStagedMediaPaths.filter(
        (p) => p && !editingPrevStoragePaths.includes(p),
      );
      if (toDelete.length > 0) {
        void Promise.allSettled(toDelete.map((path) => deleteMediaAsset(path)));
      }
    }
    resetSimpleForm();
    setSimpleModalOpen(false);
  }, [
    albumStagedMediaPaths,
    editingPrevStoragePaths,
    resetSimpleForm,
    simpleSubUploading,
    submitting,
  ]);

  // Fecha o modal simples com ESC
  useEffect(() => {
    if (!simpleModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeAndDiscardSimpleModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeAndDiscardSimpleModal, simpleModalOpen]);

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

  const currentCollectionItems = useMemo<AdminRecord[]>(() => {
    if (activeTab === 'artworks') return artworks;
    if (activeTab === 'photos') return photos;
    return recommendations;
  }, [activeTab, artworks, photos, recommendations]);

  const displayedItems = useMemo<AdminRecord[]>(() => {
    if (activeTab !== 'recommendations') return currentCollectionItems;
    return recommendations.filter((item) => {
      const cat: RecommendationCategory =
        item.category === 'album' ? 'album' : 'artist';
      return cat === recSubTab;
    });
  }, [activeTab, currentCollectionItems, recSubTab, recommendations]);

  const supportsAdminListTools =
    activeTab === 'recommendations' || activeTab === 'artworks';

  const normalizedAdminRecSearch = useMemo(
    () => normalizeAdminSearch(adminRecSearch),
    [adminRecSearch],
  );

  const isFilteringAdminRecs =
    supportsAdminListTools && Boolean(normalizedAdminRecSearch);

  const filteredDisplayedItems = useMemo<AdminRecord[]>(() => {
    if (!isFilteringAdminRecs) return displayedItems;

    if (activeTab === 'artworks') {
      const numericQuery = normalizedAdminRecSearch.replace(/^#/, '');
      return displayedItems.filter((entry, idx) => {
        const art = entry as ArtworkRecord;
        const num = String(idx + 1);
        const padded = num.padStart(2, '0');
        if (
          /^\d+$/.test(numericQuery) &&
          (num === numericQuery ||
            padded === numericQuery ||
            padded.includes(numericQuery))
        ) {
          return true;
        }
        const fields = [art.title, art.alt, `#${padded}`, `#${num}`];
        return fields.some(
          (field) =>
            field &&
            normalizeAdminSearch(field).includes(normalizedAdminRecSearch),
        );
      });
    }

    return displayedItems.filter((entry) => {
      const rec = entry as RecommendationRecord;
      const fields = [
        rec.artist,
        rec.album,
        rec.city,
        rec.year,
        rec.members,
        rec.note,
        ...(rec.discography ?? []).map((d) => d.title),
      ];
      return fields.some(
        (field) =>
          field &&
          normalizeAdminSearch(field).includes(normalizedAdminRecSearch),
      );
    });
  }, [activeTab, displayedItems, isFilteringAdminRecs, normalizedAdminRecSearch]);

  const adminRecTotalPages = supportsAdminListTools
    ? Math.max(
        1,
        Math.ceil(
          filteredDisplayedItems.length / ADMIN_RECOMMENDATIONS_PER_PAGE,
        ),
      )
    : 1;

  const safeAdminRecPage = supportsAdminListTools
    ? Math.min(adminRecPage, adminRecTotalPages)
    : 1;

  const adminRecPageStart = supportsAdminListTools
    ? (safeAdminRecPage - 1) * ADMIN_RECOMMENDATIONS_PER_PAGE
    : 0;

  const visibleListItems = useMemo<AdminRecord[]>(() => {
    if (!supportsAdminListTools) return displayedItems;
    return filteredDisplayedItems.slice(
      adminRecPageStart,
      adminRecPageStart + ADMIN_RECOMMENDATIONS_PER_PAGE,
    );
  }, [
    supportsAdminListTools,
    adminRecPageStart,
    displayedItems,
    filteredDisplayedItems,
  ]);

  const adminRecPageNumbers = useMemo(
    () => buildAdminPageNumbers(safeAdminRecPage, adminRecTotalPages),
    [safeAdminRecPage, adminRecTotalPages],
  );

  const handleAdminRecPageChange = useCallback(
    (nextPage: number) => {
      const clamped = Math.max(1, Math.min(adminRecTotalPages, nextPage));
      if (clamped === safeAdminRecPage) return;
      setAdminRecPage(clamped);
      setConfirmDeleteId(null);
      if (adminListTopRef.current) {
        const rect = adminListTopRef.current.getBoundingClientRect();
        if (rect.top < 24) {
          adminListTopRef.current.scrollIntoView({
            behavior: prefersReducedMotion ? 'auto' : 'smooth',
            block: 'start',
          });
        }
      }
    },
    [adminRecTotalPages, prefersReducedMotion, safeAdminRecPage],
  );

  const nextSortOrder = useMemo(() => {
    if (currentCollectionItems.length === 0) return 10;
    const maxOrder = currentCollectionItems.reduce(
      (max, item) => Math.max(max, item.sortOrder || 0),
      0,
    );
    return maxOrder + 10;
  }, [currentCollectionItems]);

  const openNewArtistWizard = () => {
    setStatusMessage(null);
    // Se já há um rascunho de novo artista guardado, retoma direto
    if (artistDraft && !artistDraft.editingId) {
      setArtistWizardOpen(true);
      return;
    }
    if (hasUnsavedArtistDraft) {
      setPendingArtistAction({
        title: 'descartar rascunho anterior?',
        description:
          'Você já tem um rascunho de artista guardado. Deseja manter o rascunho anterior ou descartá-lo para criar um novo artista?',
        confirmLabel: 'descartar',
        run: async () => {
          await clearArtistDraft(true);
          const fresh = createEmptyArtistDraft(nextSortOrder);
          setArtistDraft(fresh);
          setArtistBaseline(null);
          setArtistWizardOpen(true);
        },
      });
      return;
    }
    const fresh = createEmptyArtistDraft(nextSortOrder);
    setArtistDraft(fresh);
    setArtistBaseline(null);
    setArtistWizardOpen(true);
  };

  const openEditArtistWizard = (item: RecommendationRecord) => {
    setStatusMessage(null);
    if (artistDraft && artistDraft.editingId === item.id) {
      setArtistWizardOpen(true);
      return;
    }
    const launch = async () => {
      await clearArtistDraft(true);
      const loaded = createArtistDraftFromRecord(item);
      setArtistDraft(loaded);
      setArtistBaseline(loaded);
      setArtistWizardOpen(true);
    };
    if (hasUnsavedArtistDraft) {
      setPendingArtistAction({
        title: 'descartar rascunho anterior?',
        description:
          'Você já tem um rascunho de artista guardado. Deseja manter o rascunho anterior ou descartá-lo para abrir este outro artista?',
        confirmLabel: 'descartar',
        run: launch,
      });
      return;
    }
    void launch();
  };

  const openNewSimpleModal = () => {
    setStatusMessage(null);
    resetSimpleForm();
    setSimpleModalOpen(true);
  };

  const startEditingArtwork = (item: ArtworkRecord) => {
    resetSimpleForm();
    setEditingId(item.id);
    setEditingStoragePath(item.storagePath ?? '');
    setImageUrl(item.imageUrl);
    setDimensions({ width: item.width, height: item.height });
    setTitle(item.title ?? '');
    setAlt(item.alt ?? '');
    setVariant(item.variant);
    setPublished(item.published);
    setFeatured(Boolean(item.featured));
    setSimpleModalOpen(true);
  };

  const startEditingPhoto = (item: PhotoRecord) => {
    resetSimpleForm();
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
    setSimpleModalOpen(true);
  };

  const startEditingAlbum = (item: RecommendationRecord) => {
    resetSimpleForm();
    setEditingId(item.id);
    setEditingStoragePath(item.storagePath ?? '');
    setEditingPrevStoragePaths(collectRecommendationStoragePaths(item));
    setImageUrl(item.coverUrl);
    setDimensions({ width: item.width, height: item.height });
    setAlbumName(item.album);
    setAlbumArtist(item.artist);
    setAlbumYear(item.year ?? '');
    setAlbumRating(item.rating);
    setAlbumNote(item.note ?? '');
    setAlbumSpotifyUrl(item.spotifyUrl ?? '');
    setAlbumSoundcloudUrl(item.soundcloudUrl ?? '');
    setAlbumInstagramUrl(item.instagramUrl ?? '');
    setAlbumListenUrl(item.listenUrl ?? '');
    setAlbumLinks(item.bandLinks ?? []);
    setAlbumPhotos(item.bandPhotos ?? []);
    setAlbumPreviewTrack(item.previewTrack ?? null);
    setVariant(item.variant);
    setPublished(item.published);
    setFeatured(Boolean(item.featured));
    setSimpleModalOpen(true);
  };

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
    (event: DragEvent<HTMLLabelElement>) => {
      event.preventDefault();
      setIsDragging(false);
      const dropped = event.dataTransfer.files?.[0];
      if (dropped) void handlePickFile(dropped);
    },
    [handlePickFile],
  );

  const handleAlbumPhotosChange = useCallback(
    (nextPhotos: MediaPhotoItem[], removedStoragePath?: string) => {
      const shouldDeleteStaged = Boolean(
        removedStoragePath &&
          albumStagedMediaPaths.includes(removedStoragePath) &&
          !editingPrevStoragePaths.includes(removedStoragePath),
      );
      if (shouldDeleteStaged && removedStoragePath) {
        void deleteMediaAsset(removedStoragePath);
        setAlbumStagedMediaPaths((prev) =>
          prev.filter((p) => p !== removedStoragePath),
        );
      }

      setAlbumPhotos(nextPhotos);
      if (nextPhotos.length > 0) {
        setAlbumMediaSyncHint(
          `${nextPhotos.length} ${nextPhotos.length === 1 ? 'mídia pronta' : 'mídias prontas'} para ${editingId ? 'salvar' : 'publicar'}`,
        );
      } else {
        setAlbumMediaSyncHint(null);
      }
    },
    [albumStagedMediaPaths, editingId, editingPrevStoragePaths],
  );

  const handleSimpleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || simpleSubUploading) return;
    setFormError(null);

    const isAlbumMode =
      activeTab === 'recommendations' && recSubTab === 'album';

    if (isAlbumMode) {
      if (!albumName.trim()) {
        setFormError('Informe o nome do álbum.');
        return;
      }
      if (!albumArtist.trim()) {
        setFormError('Informe o nome do artista ou banda.');
        return;
      }
      const checks: Array<[string, string]> = [
        [albumListenUrl, 'O link para ouvir'],
        [albumSpotifyUrl, 'O link do Spotify'],
        [albumSoundcloudUrl, 'O link do SoundCloud'],
        [albumInstagramUrl, 'O link do Instagram'],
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
    let newlyUploadedMainPath = '';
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
        newlyUploadedMainPath = uploaded.storagePath;
        finalUrl = uploaded.url;
        finalStoragePath = uploaded.storagePath;
        finalWidth = uploaded.width;
        finalHeight = uploaded.height;
      }

      const existingItem = editingId
        ? currentCollectionItems.find((item) => item.id === editingId)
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
          featured,
        };
        if (editingId) {
          await updateArtwork(editingId, payload, previousStoragePath);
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
          await updatePhoto(editingId, payload, previousStoragePath);
          setStatusMessage('Foto atualizada.');
        } else {
          await createPhoto(payload);
          setStatusMessage('Foto adicionada à galeria.');
        }
      } else {
        const payload = {
          category: 'album' as const,
          album: albumName,
          artist: albumArtist,
          year: albumYear,
          city: '',
          members: '',
          coverUrl: finalUrl,
          storagePath: finalStoragePath,
          rating: albumRating,
          note: albumNote,
          listenUrl: albumListenUrl,
          spotifyUrl: albumSpotifyUrl,
          soundcloudUrl: albumSoundcloudUrl,
          instagramUrl: albumInstagramUrl,
          bandLinks: albumLinks,
          bandPhotos: albumPhotos,
          discography: [],
          previewTrack: albumPreviewTrack,
          width: finalWidth,
          height: finalHeight,
          variant,
          sortOrder,
          published,
          featured,
        };
        const savedPaths = new Set(collectRecommendationStoragePaths(payload));
        const unusedStaged = albumStagedMediaPaths.filter(
          (p) => p && !savedPaths.has(p),
        );
        if (editingId) {
          await updateRecommendation(
            editingId,
            payload,
            editingPrevStoragePaths,
          );
          if (unusedStaged.length > 0) {
            void Promise.allSettled(
              unusedStaged.map((path) => deleteMediaAsset(path)),
            );
          }
          setStatusMessage('Álbum atualizado em Recomendações.');
        } else {
          await createRecommendation(payload);
          if (unusedStaged.length > 0) {
            void Promise.allSettled(
              unusedStaged.map((path) => deleteMediaAsset(path)),
            );
          }
          setStatusMessage('Álbum publicado em Recomendações.');
        }
      }

      newlyUploadedMainPath = '';
      resetSimpleForm();
      setSimpleModalOpen(false);
    } catch (error) {
      if (newlyUploadedMainPath) {
        void deleteMediaAsset(newlyUploadedMainPath);
      }
      setFormError(
        error instanceof Error
          ? error.message
          : 'Não foi possível salvar no banco de dados.',
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleDelete = async (item: AdminRecord) => {
    try {
      if (activeTab === 'artworks') {
        await deleteArtwork(item as ArtworkRecord);
      } else if (activeTab === 'photos') {
        await deletePhoto(item as PhotoRecord);
      } else {
        await deleteRecommendation(item as RecommendationRecord);
      }
      if (artistDraft?.editingId === item.id) {
        clearArtistDraft(true);
      }
      setConfirmDeleteId(null);
      setStatusMessage('Item removido.');
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Erro ao excluir item.',
      );
    }
  };

  const handleReorder = async (visibleIndex: number, delta: -1 | 1) => {
    if (activeTab === 'guestbook' || activeTab === 'about' || activeTab === 'blog') return;
    const itemA = displayedItems[visibleIndex];
    const itemB = displayedItems[visibleIndex + delta];
    if (!itemA || !itemB) return;

    const indexA = currentCollectionItems.findIndex((x) => x.id === itemA.id);
    const indexB = currentCollectionItems.findIndex((x) => x.id === itemB.id);
    if (indexA < 0 || indexB < 0) return;

    try {
      await swapItemsOrder(activeTab, currentCollectionItems, indexA, indexB);
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Erro ao reordenar itens.',
      );
    }
  };

  const handleTogglePublished = async (
    item: AdminRecord,
    nextPublished: boolean,
  ) => {
    if (activeTab === 'guestbook' || activeTab === 'about' || activeTab === 'blog') return;
    try {
      const storagePaths =
        activeTab === 'recommendations'
          ? collectRecommendationStoragePaths(item as RecommendationRecord)
          : item.storagePath;
      await togglePublished(activeTab, item.id, nextPublished, storagePaths);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Erro ao alterar visibilidade.',
      );
    }
  };

  const handleToggleArtworkFeatured = async (
    item: ArtworkRecord,
    nextFeatured: boolean,
  ) => {
    try {
      await toggleArtworkFeatured(item.id, nextFeatured);
      if (nextFeatured) {
        setStatusMessage(
          item.published
            ? 'Arte marcada como destaque na página inicial.'
            : 'Arte marcada como destaque (publique para aparecer na página inicial).',
        );
      } else {
        setStatusMessage('Arte removida dos destaques da página inicial.');
      }
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Erro ao alterar destaque da arte.',
      );
    }
  };

  const handleToggleFeatured = async (
    item: RecommendationRecord,
    nextFeatured: boolean,
  ) => {
    try {
      await toggleRecommendationFeatured(item.id, nextFeatured);
      const isAlbum = item.category === 'album';
      setStatusMessage(
        nextFeatured
          ? isAlbum
            ? 'Álbum marcado como destaque no topo.'
            : 'Artista marcado como destaque no topo.'
          : 'Destaque removido.',
      );
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Erro ao alterar destaque.',
      );
    }
  };

  const handleToggleGuestbookPublished = async (
    entry: GuestbookEntryRecord,
    nextPublished: boolean,
  ) => {
    try {
      await toggleGuestbookEntryPublished(entry.id, nextPublished);
      setStatusMessage(
        nextPublished
          ? 'Recado aprovado e publicado no caderno.'
          : 'Recado ocultado do caderno.',
      );
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Erro ao alterar visibilidade do recado.',
      );
    }
  };

  const handleDeleteGuestbook = async (entry: GuestbookEntryRecord) => {
    try {
      await deleteGuestbookEntry(entry.id);
      setConfirmDeleteId(null);
      setStatusMessage('Recado excluído do caderno.');
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Erro ao excluir recado.',
      );
    }
  };

  const handleToggleCommentPublished = async (
    comment: AdminCommentRecord,
    published: boolean,
  ) => {
    setLoadError(null);
    try {
      await toggleAdminCommentPublished(comment.id, published, {
        targetType: comment.targetType,
        targetId: comment.targetId,
      });
      setStatusMessage(
        published
          ? 'Comentário exibido novamente no site.'
          : 'Comentário ocultado do site.',
      );
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Erro ao atualizar visibilidade do comentário.',
      );
    }
  };

  const handleDeleteAdminComment = async (comment: AdminCommentRecord) => {
    setLoadError(null);
    try {
      await deleteAdminComment(comment.id, comment.published, {
        targetType: comment.targetType,
        targetId: comment.targetId,
      });
      setConfirmDeleteId(null);
      setStatusMessage('Comentário excluído.');
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Erro ao excluir comentário.',
      );
    }
  };

  const handleSaveAuthorHandle = async (event: FormEvent) => {
    event.preventDefault();
    if (savingAuthorHandle) return;
    setSavingAuthorHandle(true);
    setLoadError(null);
    setStatusMessage(null);
    try {
      const res = await saveAdminCommunitySettings(authorHandleInput);
      setAuthorHandleInput(res.authorUsername);
      setStatusMessage(
        res.authorUsername
          ? `Conta @${res.authorUsername} marcada como autor nos comentários e perfil.`
          : 'Marca de autor removida.',
      );
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Não foi possível salvar o @ do autor.',
      );
    } finally {
      setSavingAuthorHandle(false);
    }
  };

  const filteredAdminComments = useMemo(() => {
    const q = commentSearch.trim().toLowerCase();
    return adminComments.filter((item) => {
      if (commentFilter === 'artwork' && item.targetType !== 'artwork') {
        return false;
      }
      if (
        commentFilter === 'recommendation' &&
        item.targetType !== 'recommendation'
      ) {
        return false;
      }
      if (commentFilter === 'blog' && item.targetType !== 'blog') {
        return false;
      }
      if (commentFilter === 'hidden' && item.published) {
        return false;
      }
      if (!q) return true;
      const haystack =
        `${item.username} ${item.displayName} ${item.body} ${item.targetLabel}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [adminComments, commentFilter, commentSearch]);

  const previewUrl = filePreviewUrl || (editingId ? imageUrl : null);
  const activeSectionMeta =
    SECTION_TABS.find((tab) => tab.id === activeTab) ?? SECTION_TABS[0];

  // 1) Verificando acesso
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

  // 2) Visitante não autenticado — Setup inicial único, Login ou Etapa 2 (2FA)
  if (!isAdmin) {
    const isFirstRunSetup = !configured && authMode === 'setup';
    const combinedAuthError = localAuthError || authError;

    const handleMfaFormSubmit = async (event: FormEvent) => {
      event.preventDefault();
      setLocalAuthError(null);
      const trimmedCode = mfaCode.trim();
      if (!trimmedCode) {
        setLocalAuthError(
          useRecoveryMode
            ? 'Informe um dos seus códigos de recuperação.'
            : 'Digite os 6 dígitos do aplicativo autenticador.',
        );
        return;
      }
      await verifyTwoFactor(trimmedCode);
      setMfaCode('');
    };

    const handleAuthFormSubmit = async (event: FormEvent) => {
      event.preventDefault();
      setLocalAuthError(null);
      const trimmedUser = loginUsername.trim();
      if (!trimmedUser) {
        setLocalAuthError('Informe seu usuário ou e-mail de administrador.');
        return;
      }
      if (!loginPassword) {
        setLocalAuthError('Informe sua senha de administrador.');
        return;
      }
      if (isFirstRunSetup) {
        if (loginPassword.length < 8) {
          setLocalAuthError('A senha precisa ter pelo menos 8 caracteres.');
          return;
        }
        if (loginPassword !== confirmPassword) {
          setLocalAuthError('As duas senhas não coincidem.');
          return;
        }
        await setupInitialAdmin(trimmedUser, loginPassword);
      } else {
        await signIn(trimmedUser, loginPassword);
      }
      setLoginPassword('');
      setConfirmPassword('');
    };

    return (
      <section
        aria-label={
          mfaRequired
            ? 'Verificação em dois fatores'
            : isFirstRunSetup
              ? 'Configuração inicial do administrador'
              : 'Login do administrador'
        }
        className="flex min-h-[64dvh] w-full items-center justify-center px-2"
      >
        <div className="w-full max-w-[430px] pr-2 pb-2">
          <SketchBox
            variant="a"
            doubleFrame
            cornerTicks
            crosshatchShadow
            contentClassName="flex flex-col items-center gap-5 p-7 text-center sm:p-9"
          >
            <div className="flex flex-col gap-1.5">
              <h1 className="font-sketch text-2xl text-[var(--page-ink)]">
                {mfaRequired
                  ? 'verificação em 2 etapas'
                  : isFirstRunSetup
                    ? 'criar acesso do estúdio'
                    : 'estúdio / admin'}
              </h1>
              {(mfaRequired || isFirstRunSetup) && (
                <p className="text-sm leading-relaxed text-[var(--page-ink-soft)]">
                  {mfaRequired
                    ? useRecoveryMode
                      ? 'Digite um dos seus códigos de recuperação de uso único (formato XXXX-XXXX).'
                      : 'Abra seu aplicativo autenticador e digite o código atual de 6 dígitos.'
                    : 'Primeiro acesso: defina um usuário e uma senha forte para proteger o painel do portfólio.'}
                </p>
              )}
            </div>

            <SketchDivider orientation="horizontal" variant="b" dashed />

            {mfaRequired ? (
              <form
                onSubmit={handleMfaFormSubmit}
                className="flex w-full flex-col gap-3.5 text-left"
              >
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                    {useRecoveryMode ? 'Código de recuperação' : 'Código de 6 dígitos'}
                  </span>
                  <input
                    type="text"
                    inputMode={useRecoveryMode ? 'text' : 'numeric'}
                    autoComplete="one-time-code"
                    autoFocus
                    value={mfaCode}
                    onChange={(e) =>
                      setMfaCode(
                        useRecoveryMode
                          ? e.target.value.toUpperCase().slice(0, 12)
                          : e.target.value.replace(/[^\d\s]/g, '').slice(0, 7),
                      )
                    }
                    placeholder={useRecoveryMode ? 'XXXX-XXXX' : '000 000'}
                    required
                    className="min-h-[46px] w-full border border-[var(--page-ink)]/45 bg-[var(--page-surface)] px-3 py-2 text-center font-mono text-lg tracking-widest text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                  />
                </label>

                {combinedAuthError && (
                  <p role="alert" className="text-xs text-[var(--page-accent)]">
                    {combinedAuthError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={signingIn}
                  className="font-sketch mt-1 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 border-2 border-[var(--page-ink)] bg-[var(--page-surface-inner)]/70 px-5 py-2.5 text-lg text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                >
                  {signingIn ? 'validando...' : 'confirmar e entrar'}
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setUseRecoveryMode((prev) => !prev);
                      setMfaCode('');
                      setLocalAuthError(null);
                      clearAuthError();
                    }}
                    className="cursor-pointer text-[var(--page-ink-soft)] underline-offset-4 hover:text-[var(--page-ink)] hover:underline"
                  >
                    {useRecoveryMode
                      ? 'Usar código do aplicativo'
                      : 'Usar código de recuperação'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMfaCode('');
                      setUseRecoveryMode(false);
                      setLocalAuthError(null);
                      cancelMfaChallenge();
                    }}
                    className="cursor-pointer text-[var(--page-ink-soft)] underline-offset-4 hover:text-[var(--page-ink)] hover:underline"
                  >
                    Voltar ao login
                  </button>
                </div>
              </form>
            ) : (
              <form
                onSubmit={handleAuthFormSubmit}
                className="flex w-full flex-col gap-3.5 text-left"
              >
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                    Usuário ou e-mail
                  </span>
                  <input
                    type="text"
                    autoComplete="username"
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    maxLength={64}
                    placeholder="seu@email.com"
                    required
                    className="min-h-[42px] w-full border border-[var(--page-ink)]/40 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                    {isFirstRunSetup ? 'Senha (mín. 8 caracteres)' : 'Senha'}
                  </span>
                  <input
                    type="password"
                    autoComplete={
                      isFirstRunSetup ? 'new-password' : 'current-password'
                    }
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    maxLength={128}
                    required
                    className="min-h-[42px] w-full border border-[var(--page-ink)]/40 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                  />
                </label>

                {isFirstRunSetup && (
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-[var(--page-ink-soft)]">
                      Confirmar senha
                    </span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      maxLength={128}
                      required
                      className="min-h-[42px] w-full border border-[var(--page-ink)]/40 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                    />
                  </label>
                )}

                {combinedAuthError && (
                  <p role="alert" className="text-xs text-[var(--page-accent)]">
                    {combinedAuthError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={signingIn}
                  className="font-sketch mt-1 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 border-2 border-[var(--page-ink)] bg-[var(--page-surface-inner)]/70 px-5 py-2.5 text-lg text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--page-ink)]"
                >
                  {signingIn
                    ? 'verificando...'
                    : isFirstRunSetup
                      ? 'definir senha e entrar'
                      : 'entrar no estúdio'}
                </button>
              </form>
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

  // 4) Estúdio remodelado: centralizado, limpo e dinâmico
  const counts: Record<AdminTab, number | null> = {
    artworks: artworks.length,
    photos: photos.length,
    recommendations: recommendations.length,
    blog: blogPosts.length,
    guestbook: guestbookEntries.length,
    about: null,
  };

  const addButtonLabel =
    activeTab === 'artworks'
      ? 'nova arte'
      : activeTab === 'photos'
        ? 'nova foto'
        : activeTab === 'blog'
          ? 'nova entrada'
          : recSubTab === 'artist'
            ? 'novo artista'
            : 'novo álbum';

  const handlePrimaryAddClick = () => {
    if (activeTab === 'guestbook' || activeTab === 'about') return;
    if (activeTab === 'blog') {
      setBlogNewSignal((prev) => prev + 1);
      return;
    }
    if (activeTab === 'recommendations' && recSubTab === 'artist') {
      openNewArtistWizard();
    } else {
      openNewSimpleModal();
    }
  };

  return (
    <section
      aria-label="Painel de curadoria do portfólio"
      className="mx-auto flex w-full max-w-[780px] flex-col gap-5 pb-14"
    >
      {/* Cabeçalho centralizado e enxuto */}
      <header className="flex flex-col items-center gap-3 border-b border-[var(--page-ink)]/18 pb-4 text-center sm:flex-row sm:justify-between sm:text-left">
        <div className="flex flex-col gap-0.5">
          <h1 className="font-sketch text-2xl text-[var(--page-ink)] sm:text-[26px]">
            estúdio / admin
          </h1>
          <p className="text-xs text-[var(--page-ink-soft)]">
            {username ?? 'admin'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-end">
          <button
            type="button"
            onClick={() => setShowSecurityPanel((prev) => !prev)}
            aria-expanded={showSecurityPanel}
            className={`inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              showSecurityPanel
                ? 'border-[var(--page-ink)] bg-[var(--page-hover-tint)] text-[var(--page-ink)]'
                : 'border-[var(--page-ink)]/35 text-[var(--page-ink)] hover:bg-[var(--page-hover-tint)]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Segurança</span>
          </button>
          <button
            type="button"
            disabled={exportingBackup}
            onClick={async () => {
              if (exportingBackup) return;
              setExportingBackup(true);
              setLoadError(null);
              setStatusMessage(null);
              try {
                const { counts: exportedCounts } =
                  await exportPortfolioBackupJson();
                setStatusMessage(
                  `Backup JSON exportado (${exportedCounts.artworks} artes, ${exportedCounts.photos} fotos, ${exportedCounts.recommendations} recomendações${typeof exportedCounts.guestbook === 'number' ? `, ${exportedCounts.guestbook} recados` : ''}).`,
                );
              } catch (err) {
                setLoadError(
                  err instanceof Error
                    ? err.message
                    : 'Não foi possível exportar o backup JSON.',
                );
              } finally {
                setExportingBackup(false);
              }
            }}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/35 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:cursor-wait disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{exportingBackup ? 'Exportando...' : 'Backup JSON'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const leave = () =>
                onNavigate
                  ? onNavigate(activeSectionMeta.route)
                  : onBackToSite();
              if (hasUnsavedArtistDraft) {
                setPendingArtistAction({
                  title: 'sair e descartar rascunho?',
                  description:
                    'Você tem um rascunho de artista não salvo. Se voltar para o site agora, as alterações e fotos enviadas desse rascunho serão descartadas.',
                  confirmLabel: 'descartar e sair',
                  run: async () => {
                    await clearArtistDraft(true);
                    leave();
                  },
                });
                return;
              }
              leave();
            }}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/35 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{activeSectionMeta.viewLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (hasUnsavedArtistDraft) {
                setPendingArtistAction({
                  title: 'encerrar sessão e descartar rascunho?',
                  description:
                    'Você tem um rascunho de artista não salvo. Se sair do painel agora, as alterações e fotos enviadas desse rascunho serão descartadas.',
                  confirmLabel: 'descartar e sair',
                  run: async () => {
                    await clearArtistDraft(true);
                    await signOutUser();
                  },
                });
                return;
              }
              void signOutUser();
            }}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)]/35 px-3.5 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      {/* Aviso discreto caso o acesso tenha sido feito via código de recuperação 2FA */}
      {recoveryNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 border border-[var(--page-accent)]/45 bg-[var(--page-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--page-ink)]"
        >
          <span>{recoveryNotice}</span>
          <button
            type="button"
            onClick={dismissRecoveryNotice}
            aria-label="Dispensar aviso"
            className="shrink-0 cursor-pointer text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Seção discreta de Segurança (2FA, Sessões Ativas e Histórico) */}
      <AnimatePresence>
        {showSecurityPanel && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
          >
            <AdminSecurityPanel
              onClose={() => setShowSecurityPanel(false)}
              onAllSessionsRevoked={() => {
                setShowSecurityPanel(false);
                forceLocalSignOut(
                  'Todas as sessões foram encerradas. Faça login novamente.',
                );
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3 Abas Principais centralizadas */}
      <div
        role="tablist"
        aria-label="Seções do portfólio"
        className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2"
      >
        {SECTION_TABS.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setActiveTab(tab.id);
                setAdminRecPage(1);
                setAdminRecSearch('');
                setConfirmDeleteId(null);
                setStatusMessage(null);
              }}
              className={`font-sketch relative inline-flex min-h-[42px] cursor-pointer items-baseline gap-2 px-2 py-1 text-xl whitespace-nowrap transition-colors ${
                isActive
                  ? 'text-[var(--page-ink)]'
                  : 'text-[var(--page-ink-soft)] opacity-60 hover:opacity-100'
              }`}
            >
              <span>{tab.label}</span>
              {counts[tab.id] !== null && (
                <span className="font-sans text-xs tabular-nums opacity-70">
                  {counts[tab.id]}
                </span>
              )}
              {tab.id === 'guestbook' &&
                guestbookEntries.some((entry) => !entry.published) && (
                  <span
                    className="font-sans text-[11px] font-medium tabular-nums text-[var(--page-accent)]"
                    title="Recados aguardando aprovação"
                  >
                    ·{' '}
                    {guestbookEntries.filter((entry) => !entry.published).length}{' '}
                    pendente
                    {guestbookEntries.filter((entry) => !entry.published)
                      .length === 1
                      ? ''
                      : 's'}
                  </span>
                )}
              {isActive && (
                <motion.span
                  layoutId="admin-main-tab-bar"
                  aria-hidden="true"
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.18, ease: [0.16, 1, 0.3, 1] }
                  }
                  className="absolute right-0 bottom-0 left-0 h-[2.5px] bg-[var(--page-accent)]"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Barra dinâmica da seção atual: sub-abas (em recomendações) + botão principal */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--page-ink)]/15 py-3">
        {activeTab === 'recommendations' ? (
          <div
            role="tablist"
            aria-label="Subseções de recomendações"
            className="flex items-center gap-2"
          >
            {(
              [
                {
                  id: 'artist',
                  label: 'Artistas',
                  count: recCounts.artistCount,
                },
                { id: 'album', label: 'Álbuns', count: recCounts.albumCount },
              ] as const
            ).map((sub) => {
              const isSelected = recSubTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setRecSubTab(sub.id);
                    setAdminRecPage(1);
                    setAdminRecSearch('');
                    setConfirmDeleteId(null);
                    setStatusMessage(null);
                  }}
                  className={`font-sketch inline-flex min-h-[40px] cursor-pointer items-baseline gap-1.5 border px-4 py-1 text-lg whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                      : 'border-[var(--page-ink)]/30 text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                  }`}
                >
                  <span>{sub.label}</span>
                  <span className="font-sans text-xs tabular-nums opacity-75">
                    {sub.count}
                  </span>
                </button>
              );
            })}
          </div>
        ) : activeTab === 'guestbook' ? (
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="Moderação de recados e comentários"
              className="flex flex-wrap items-center gap-2"
            >
              {(
                [
                  {
                    id: 'guestbook',
                    label: 'recados',
                    count: guestbookEntries.length,
                  },
                  {
                    id: 'comments',
                    label: 'comentários',
                    count: adminComments.length,
                  },
                ] as const
              ).map((sub) => {
                const selected = guestbookSubTab === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setGuestbookSubTab(sub.id);
                      setConfirmDeleteId(null);
                    }}
                    className={`font-sketch inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 border px-3.5 py-1 text-base whitespace-nowrap transition-colors ${
                      selected
                        ? 'border-[var(--page-ink)] bg-[var(--page-ink)] text-[var(--page-bg)]'
                        : 'border-[var(--page-ink)]/30 text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                    }`}
                  >
                    <span>{sub.label}</span>
                    <span className="font-sans text-xs tabular-nums opacity-75">
                      {sub.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {guestbookSubTab === 'guestbook' &&
              (() => {
                const pendingCount = guestbookEntries.filter(
                  (entry) => !entry.published,
                ).length;
                if (pendingCount === 0) return null;
                return (
                  <span className="text-xs font-medium tabular-nums text-[var(--page-accent)]">
                    · {pendingCount} aguardando aprovação
                  </span>
                );
              })()}
          </div>
        ) : activeTab === 'blog' ? (
          <span className="text-xs tabular-nums text-[var(--page-ink-soft)]">
            {blogPosts.length}{' '}
            {blogPosts.length === 1 ? 'entrada no diário' : 'entradas no diário'}
            {blogPosts.some((p) => !p.published) && (
              <span className="text-[var(--page-accent)]">
                {' · '}
                {blogPosts.filter((p) => !p.published).length}{' '}
                {blogPosts.filter((p) => !p.published).length === 1
                  ? 'rascunho'
                  : 'rascunhos'}
              </span>
            )}
          </span>
        ) : activeTab === 'about' ? (
          <span className="text-xs text-[var(--page-ink-soft)]">
            Perfil público do artista exibido na aba Sobre
          </span>
        ) : (
          <span className="text-xs tabular-nums text-[var(--page-ink-soft)]">
            {displayedItems.length}{' '}
            {displayedItems.length === 1 ? 'item cadastrado' : 'itens cadastrados'}
          </span>
        )}

        <div className="flex items-center gap-2">
          {activeTab === 'recommendations' && (
            <button
              type="button"
              onClick={() => setShowListeningConfig((prev) => !prev)}
              aria-expanded={showListeningConfig}
              className={`inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 border px-3 py-1.5 text-xs whitespace-nowrap transition-colors ${
                showListeningConfig
                  ? 'border-[var(--page-ink)] bg-[var(--page-hover-tint)] text-[var(--page-ink)]'
                  : 'border-[var(--page-ink)]/30 text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
              }`}
            >
              <Music2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ouvindo agora</span>
            </button>
          )}

          {activeTab !== 'guestbook' && activeTab !== 'about' && (
            <button
              type="button"
              onClick={handlePrimaryAddClick}
              className="font-sketch inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1 text-base whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{addButtonLabel}</span>
            </button>
          )}
        </div>
      </div>

      {/* Bloco opcional do ListenBrainz — só aparece quando o admin abre */}
      <AnimatePresence>
        {activeTab === 'recommendations' && showListeningConfig && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
          >
            <ListeningSettingsPanel />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Banner de rascunho guardado (somente na aba de Artistas, quando o usuário escolheu "Manter") */}
      {activeTab === 'recommendations' &&
        recSubTab === 'artist' &&
        hasUnsavedArtistDraft &&
        artistDraft &&
        !artistWizardOpen && (
          <div className="pr-1.5 pb-1.5">
            <SketchBox
              variant="c"
              crosshatchShadow={false}
              contentClassName="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-[var(--page-ink)]">
                  Rascunho em andamento:{' '}
                  {artistDraft.artist.trim() || 'artista sem nome'}
                </p>
                <p className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                  Etapa {artistDraft.step + 1} de {ARTIST_WIZARD_STEPS.length} ·{' '}
                  {ARTIST_WIZARD_STEPS[artistDraft.step]?.shortLabel}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setArtistWizardOpen(true)}
                  className="font-sketch inline-flex min-h-[36px] cursor-pointer items-center border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-3.5 py-1 text-sm text-[var(--page-bg)] transition-opacity hover:opacity-90"
                >
                  continuar
                </button>
                <button
                  type="button"
                  onClick={() => clearArtistDraft(true)}
                  className="inline-flex min-h-[36px] cursor-pointer items-center px-2.5 py-1 text-xs text-[var(--page-ink-soft)] hover:text-[var(--page-accent)]"
                >
                  Descartar
                </button>
              </div>
            </SketchBox>
          </div>
        )}

      {/* Avisos globais limpos */}
      {loadError && (
        <p
          role="alert"
          className="border border-[var(--page-accent)]/45 bg-[var(--page-accent-soft)] px-3.5 py-2.5 text-xs text-[var(--page-ink)]"
        >
          {loadError}
        </p>
      )}

      {statusMessage && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/50 px-3.5 py-2.5 text-xs text-[var(--page-ink)]"
        >
          <span className="font-medium">{statusMessage}</span>
          <button
            type="button"
            onClick={() =>
              onNavigate ? onNavigate(activeSectionMeta.route) : onBackToSite()
            }
            className="inline-flex cursor-pointer items-center gap-1 font-medium underline underline-offset-4 transition-colors hover:text-[var(--page-accent)]"
          >
            <span>{activeSectionMeta.viewLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Lista centralizada e limpa */}
      {activeTab === 'about' ? (
        <AdminAboutEditor onSaved={(msg) => setStatusMessage(msg)} />
      ) : activeTab === 'blog' ? (
        <AdminBlogManager
          posts={blogPosts}
          openNewSignal={blogNewSignal}
          onStatus={(msg) => {
            setLoadError(null);
            setStatusMessage(msg);
          }}
          onError={(msg) => {
            setStatusMessage(null);
            setLoadError(msg);
          }}
        />
      ) : activeTab === 'guestbook' ? (
        guestbookSubTab === 'comments' ? (
          <div className="flex flex-col gap-3">
            {/* Conta oficial do autor para destacar respostas com "· autor" */}
            <form
              onSubmit={(e) => void handleSaveAuthorHandle(e)}
              className="flex flex-wrap items-center justify-between gap-2.5 border border-dashed border-[var(--page-ink)]/25 bg-[var(--page-surface-inner)]/45 px-3.5 py-2.5"
            >
              <div className="min-w-0 flex-1">
                <p className="font-sketch text-[14.5px] text-[var(--page-ink)]">
                  conta oficial do autor nos comentários
                </p>
                <p className="text-[11px] text-[var(--page-ink-soft)]">
                  Informe seu @ de visitante para exibir a marca discreta “· autor” quando você responder comentários.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={authorHandleInput}
                  onChange={(e) => setAuthorHandleInput(e.target.value)}
                  maxLength={FIELD_LIMITS.userUsernameMax}
                  placeholder="@seu_usuario"
                  aria-label="Usuário oficial do autor"
                  className="min-h-[34px] w-40 border border-[var(--page-ink)]/30 bg-[var(--page-surface)] px-2.5 py-1 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingAuthorHandle}
                  className="min-h-[34px] cursor-pointer border border-[var(--page-ink)] bg-[var(--page-ink)] px-3 py-1 text-xs font-medium text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:opacity-55"
                >
                  {savingAuthorHandle ? 'salvando...' : 'salvar'}
                </button>
              </div>
            </form>

            {/* Filtro rápido e busca de comentários */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--page-ink)]/15 pb-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'artwork', label: 'Artes' },
                    { id: 'recommendation', label: 'Recomendações' },
                    { id: 'blog', label: 'Diário' },
                    { id: 'hidden', label: 'Ocultos' },
                  ] as const
                ).map((filterOpt) => (
                  <button
                    key={filterOpt.id}
                    type="button"
                    onClick={() => setCommentFilter(filterOpt.id)}
                    className={`min-h-[34px] cursor-pointer border px-3 py-1 text-xs whitespace-nowrap transition-colors ${
                      commentFilter === filterOpt.id
                        ? 'border-[var(--page-ink)] bg-[var(--page-hover-tint)] font-medium text-[var(--page-ink)]'
                        : 'border-[var(--page-ink)]/25 text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                    }`}
                  >
                    {filterOpt.label}
                  </button>
                ))}
              </div>

              <div className="relative flex w-full items-center sm:w-64">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--page-ink-soft)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={commentSearch}
                  onChange={(e) => setCommentSearch(e.target.value)}
                  placeholder="Buscar @usuário, texto ou item..."
                  aria-label="Buscar comentários"
                  className="min-h-[36px] w-full border border-[var(--page-ink)]/30 bg-[var(--page-surface)] py-1 pr-7 pl-8 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                />
                {commentSearch && (
                  <button
                    type="button"
                    onClick={() => setCommentSearch('')}
                    aria-label="Limpar busca de comentários"
                    className="absolute right-2 inline-flex h-5 w-5 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {filteredAdminComments.length === 0 ? (
              <div className="pr-2 pb-2">
                <SketchBox
                  variant="c"
                  crosshatchShadow={false}
                  contentClassName="flex min-h-[200px] flex-col items-center justify-center gap-2 p-8 text-center"
                >
                  <p className="font-sketch text-xl text-[var(--page-ink)]">
                    {adminComments.length === 0
                      ? 'nenhum comentário ainda'
                      : 'nenhum comentário nesse filtro'}
                  </p>
                  <p className="max-w-[360px] text-xs leading-relaxed text-[var(--page-ink-soft)]">
                    {adminComments.length === 0
                      ? 'Quando usuários comentarem nas artes ou recomendações, os comentários aparecerão aqui para moderação.'
                      : 'Limpe a busca ou troque o filtro acima para ver outros comentários.'}
                  </p>
                </SketchBox>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {filteredAdminComments.map((comment) => {
                  const isDeleting = confirmDeleteId === comment.id;
                  const dateLabel = comment.createdAt
                    ? new Intl.DateTimeFormat('pt-BR', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      }).format(new Date(comment.createdAt))
                    : '';

                  return (
                    <div key={comment.id} className="pr-1.5 pb-1.5">
                      <SketchBox
                        variant={
                          comment.targetType === 'artwork'
                            ? 'a'
                            : comment.targetType === 'blog'
                              ? 'c'
                              : 'b'
                        }
                        crosshatchShadow={false}
                        contentClassName="flex flex-wrap items-start justify-between gap-3.5 p-3.5 sm:flex-nowrap"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <p className="font-sketch text-base text-[var(--page-ink)]">
                              {comment.displayName}
                            </p>
                            <span className="text-[11px] text-[var(--page-ink-soft)]">
                              @{comment.username}
                            </span>
                            {comment.isSiteAuthor && (
                              <span className="text-[11px] font-medium text-[var(--page-accent)]">
                                · autor
                              </span>
                            )}
                            <span className="text-[11px] text-[var(--page-ink-soft)]">
                              ·{' '}
                              {comment.targetType === 'artwork'
                                ? 'arte'
                                : comment.targetType === 'blog'
                                  ? 'diário'
                                  : 'recomendação'}
                              : {comment.targetLabel}
                            </span>
                            {comment.parentId && (
                              <span className="text-[11px] text-[var(--page-ink-soft)]">
                                · resposta
                              </span>
                            )}
                            {dateLabel && (
                              <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                                · {dateLabel}
                              </span>
                            )}
                            {!comment.published && (
                              <span className="text-[11px] font-medium text-[var(--page-accent)]">
                                · oculto
                              </span>
                            )}
                          </div>
                          <p className="whitespace-pre-line break-words text-xs leading-relaxed text-[var(--page-ink)]">
                            {comment.body}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void handleToggleCommentPublished(
                                comment,
                                !comment.published,
                              )
                            }
                            aria-label={
                              comment.published
                                ? 'Ocultar comentário do site'
                                : 'Reexibir comentário no site'
                            }
                            title={
                              comment.published
                                ? 'Ocultar comentário'
                                : 'Exibir novamente'
                            }
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
                          >
                            {comment.published ? (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <EyeOff
                                className="h-4 w-4 text-[var(--page-accent)]"
                                aria-hidden="true"
                              />
                            )}
                          </button>

                          {isDeleting ? (
                            <div className="flex items-center gap-1 pl-1">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDeleteAdminComment(comment)
                                }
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
                              onClick={() => setConfirmDeleteId(comment.id)}
                              aria-label="Excluir comentário"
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
        ) : guestbookEntries.length === 0 ? (
          <div className="pr-2 pb-2">
            <SketchBox
              variant="c"
              crosshatchShadow={false}
              contentClassName="flex min-h-[220px] flex-col items-center justify-center gap-2 p-8 text-center"
            >
              <p className="font-sketch text-xl text-[var(--page-ink)]">
                nenhum recado ainda
              </p>
              <p className="max-w-[340px] text-xs leading-relaxed text-[var(--page-ink-soft)]">
                Quando visitantes assinarem o caderno na aba Recados, os
                bilhetes e rabiscos aparecerão aqui para moderação.
              </p>
            </SketchBox>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {guestbookEntries.map((entry) => {
              const isDeleting = confirmDeleteId === entry.id;
              const dateLabel = entry.createdAt
                ? new Intl.DateTimeFormat('pt-BR', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  }).format(new Date(entry.createdAt))
                : '';
              const meta = [
                entry.location || null,
                dateLabel || null,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <div key={entry.id} className="pr-1.5 pb-1.5">
                  <SketchBox
                    variant={entry.variant}
                    crosshatchShadow={false}
                    contentClassName="flex flex-wrap items-start justify-between gap-3.5 p-3.5 sm:flex-nowrap"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <p className="font-sketch text-base text-[var(--page-ink)]">
                          {entry.author}
                        </p>
                        {entry.username && (
                          <span className="text-[11px] text-[var(--page-ink-soft)]">
                            @{entry.username}
                          </span>
                        )}
                        {meta && (
                          <span className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                            {meta}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-medium ${
                            entry.published
                              ? 'text-[var(--page-ink-soft)]'
                              : 'text-[var(--page-accent)]'
                          }`}
                        >
                          · {entry.published ? 'aprovado' : 'aguardando aprovação'}
                        </span>
                      </div>
                      <p className="whitespace-pre-line text-xs leading-relaxed text-[var(--page-ink)]">
                        {entry.message}
                      </p>
                      {entry.signatureStrokes.length > 0 && (
                        <div className="pt-1">
                          <SignatureSvg
                            strokes={entry.signatureStrokes}
                            label={`Assinatura de ${entry.author}`}
                            className="h-10 w-full max-w-[180px]"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {!entry.published ? (
                        <button
                          type="button"
                          onClick={() =>
                            void handleToggleGuestbookPublished(entry, true)
                          }
                          aria-label={`Aprovar recado de ${entry.author}`}
                          className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 border border-[var(--page-ink)] bg-[var(--page-ink)] px-3 py-1.5 text-xs font-medium whitespace-nowrap text-[var(--page-bg)] transition-opacity hover:opacity-90"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Aprovar</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            void handleToggleGuestbookPublished(entry, false)
                          }
                          aria-label="Ocultar recado do caderno"
                          title="Ocultar do caderno"
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]"
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}

                      {isDeleting ? (
                        <div className="flex items-center gap-1 pl-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteGuestbook(entry)}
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
                          onClick={() => setConfirmDeleteId(entry.id)}
                          aria-label="Excluir recado"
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
        )
      ) : displayedItems.length === 0 ? (
        <div className="pr-2 pb-2">
          <SketchBox
            variant="b"
            crosshatchShadow={false}
            contentClassName="flex min-h-[240px] flex-col items-center justify-center gap-3 p-8 text-center"
          >
            <p className="font-sketch text-xl text-[var(--page-ink)]">
              {activeTab === 'recommendations'
                ? recSubTab === 'artist'
                  ? 'nenhum artista ainda'
                  : 'nenhum álbum ainda'
                : 'nenhum item ainda'}
            </p>
            <p className="max-w-[340px] text-xs leading-relaxed text-[var(--page-ink-soft)]">
              {activeTab === 'recommendations' && recSubTab === 'artist'
                ? 'Cadastre seu primeiro artista passo a passo com capa, links, discos e mídias.'
                : 'Clique no botão abaixo para publicar o primeiro item nesta seção.'}
            </p>
            <button
              type="button"
              onClick={handlePrimaryAddClick}
              className="font-sketch mt-1 inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-5 py-1.5 text-base text-[var(--page-bg)] transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{addButtonLabel}</span>
            </button>
          </SketchBox>
        </div>
      ) : (
        <div ref={adminListTopRef} className="flex scroll-mt-6 flex-col gap-3">
          {activeTab === 'artworks' && (() => {
            const featuredPublishedCount = artworks.filter(
              (a) => a.published && a.featured,
            ).length;
            const activeHomeCount = Math.min(3, featuredPublishedCount);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--page-ink)]/15 pb-2.5 text-xs text-[var(--page-ink-soft)]">
                <span className="inline-flex items-center gap-1.5 text-[var(--page-ink)]">
                  <Star
                    className={`h-3.5 w-3.5 shrink-0 ${
                      activeHomeCount > 0
                        ? 'fill-[var(--page-accent)] text-[var(--page-accent)]'
                        : 'text-[var(--page-ink-soft)]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="tabular-nums">
                    Destaques na página inicial: {activeHomeCount}/3
                  </span>
                </span>
                <span>
                  {featuredPublishedCount > 3
                    ? `${featuredPublishedCount} marcadas · as 3 primeiras publicadas na ordem do mural aparecem na home.`
                    : 'Use a estrela para escolher — as 3 primeiras marcadas na ordem do mural aparecem na home.'}
                </span>
              </div>
            );
          })()}

          {supportsAdminListTools && displayedItems.length > 3 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex min-w-[210px] flex-1 items-center sm:max-w-[320px]">
                <Search
                  className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--page-ink-soft)]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  inputMode="search"
                  autoComplete="off"
                  spellCheck={false}
                  value={adminRecSearch}
                  onChange={(e) => {
                    setAdminRecSearch(e.target.value);
                    setAdminRecPage(1);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && adminRecSearch) {
                      e.preventDefault();
                      setAdminRecSearch('');
                      setAdminRecPage(1);
                    }
                  }}
                  placeholder={
                    activeTab === 'artworks'
                      ? 'Buscar arte por título, descrição ou #número...'
                      : recSubTab === 'artist'
                        ? 'Filtrar artista por nome ou cidade...'
                        : 'Filtrar álbum ou artista...'
                  }
                  aria-label={
                    activeTab === 'artworks'
                      ? 'Filtrar artes cadastradas'
                      : recSubTab === 'artist'
                        ? 'Filtrar artistas cadastrados'
                        : 'Filtrar álbuns cadastrados'
                  }
                  className="w-full appearance-none border border-[var(--page-ink)]/30 bg-[var(--page-surface)] py-1.5 pr-8 pl-8 text-xs text-[var(--page-ink)] placeholder:text-[var(--page-ink-soft)]/60 focus:border-[var(--page-ink)] focus:outline-none"
                />
                {adminRecSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setAdminRecSearch('');
                      setAdminRecPage(1);
                    }}
                    aria-label="Limpar filtro"
                    className="absolute right-1.5 inline-flex h-6 w-6 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <p className="text-xs tabular-nums text-[var(--page-ink-soft)]">
                {filteredDisplayedItems.length === 0
                  ? 'Nenhum resultado encontrado'
                  : adminRecTotalPages > 1
                    ? `Mostrando ${adminRecPageStart + 1}–${Math.min(
                        adminRecPageStart + ADMIN_RECOMMENDATIONS_PER_PAGE,
                        filteredDisplayedItems.length,
                      )} de ${filteredDisplayedItems.length}`
                    : `${filteredDisplayedItems.length} ${
                        filteredDisplayedItems.length === 1
                          ? activeTab === 'artworks'
                            ? 'arte'
                            : recSubTab === 'artist'
                              ? 'artista'
                              : 'álbum'
                          : activeTab === 'artworks'
                            ? 'artes'
                            : recSubTab === 'artist'
                              ? 'artistas'
                              : 'álbuns'
                      }`}
              </p>
            </div>
          )}

          {supportsAdminListTools &&
          visibleListItems.length === 0 &&
          isFilteringAdminRecs ? (
            <div className="pr-1.5 pb-1.5">
              <SketchBox
                variant="c"
                crosshatchShadow={false}
                contentClassName="flex flex-col items-center justify-center gap-2.5 p-7 text-center"
              >
                <p className="font-sketch text-lg text-[var(--page-ink)]">
                  nenhum cadastro encontrado para &ldquo;{adminRecSearch.trim()}&rdquo;
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setAdminRecSearch('');
                    setAdminRecPage(1);
                  }}
                  className="cursor-pointer border border-[var(--page-ink)]/35 px-3 py-1 text-xs text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)]"
                >
                  Limpar filtro
                </button>
              </SketchBox>
            </div>
          ) : null}

          {visibleListItems.map((item, localIndex) => {
            const index = isFilteringAdminRecs
              ? displayedItems.findIndex((entry) => entry.id === item.id)
              : adminRecPageStart + localIndex;
            const displayNumber = index >= 0 ? index + 1 : localIndex + 1;
            let thumbUrl = '';
            let primaryLabel = '';
            const secondaryParts: string[] = [
              String(displayNumber).padStart(2, '0'),
            ];

            if (activeTab === 'artworks') {
              const art = item as ArtworkRecord;
              thumbUrl = art.imageUrl;
              primaryLabel = art.title || art.alt || `Arte ${displayNumber}`;
              secondaryParts.push(`${art.width}×${art.height}`);
              if (art.featured) {
                const activeFeaturedIds = artworks
                  .filter((a) => a.published && a.featured)
                  .slice(0, 3)
                  .map((a) => a.id);
                if (!art.published) {
                  secondaryParts.push('★ destaque (rascunho)');
                } else if (activeFeaturedIds.includes(art.id)) {
                  secondaryParts.push('★ destaque na home');
                } else {
                  secondaryParts.push('★ destaque (após as 3 primeiras)');
                }
              }
            } else if (activeTab === 'photos') {
              const ph = item as PhotoRecord;
              thumbUrl = ph.imageUrl;
              primaryLabel = ph.caption || ph.alt || `Foto ${displayNumber}`;
              if (ph.location) secondaryParts.push(ph.location);
              if (ph.date) secondaryParts.push(ph.date);
            } else {
              const rec = item as RecommendationRecord;
              const isAlbum = rec.category === 'album';
              thumbUrl = rec.coverUrl;
              primaryLabel = isAlbum
                ? `${rec.album} — ${rec.artist}`
                : rec.artist;
              if (isAlbum) {
                if (rec.year) secondaryParts.push(rec.year);
              } else {
                if (rec.city) secondaryParts.push(rec.city);
                const discCount = rec.discography?.length ?? 0;
                if (discCount > 0) {
                  secondaryParts.push(
                    `${discCount} ${discCount === 1 ? 'disco' : 'discos'}`,
                  );
                }
              }
              const mediaCount = rec.bandPhotos?.length ?? 0;
              if (mediaCount > 0) {
                secondaryParts.push(
                  `${mediaCount} ${mediaCount === 1 ? 'mídia' : 'mídias'}`,
                );
              }
              if (rec.previewTrack) {
                secondaryParts.push(
                  rec.previewTrack.provider === 'itunes' ||
                    rec.previewTrack.provider === 'deezer'
                    ? 'prévia 30s'
                    : rec.previewTrack.provider === 'spotify'
                      ? 'player spotify'
                      : 'player soundcloud',
                );
              }
              if (rec.featured) {
                secondaryParts.push('★ destaque');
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
                      disabled={isFilteringAdminRecs || index <= 0}
                      title={
                        isFilteringAdminRecs
                          ? 'Limpe o filtro para reordenar'
                          : 'Mover para cima'
                      }
                      aria-label="Mover para cima"
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReorder(index, 1)}
                      disabled={
                        isFilteringAdminRecs ||
                        index < 0 ||
                        index >= displayedItems.length - 1
                      }
                      title={
                        isFilteringAdminRecs
                          ? 'Limpe o filtro para reordenar'
                          : 'Mover para baixo'
                      }
                      aria-label="Mover para baixo"
                      className="inline-flex h-9 w-9 cursor-pointer items-center justify-center text-[var(--page-ink-soft)] transition-colors hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)] disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {activeTab === 'artworks' && (
                      <button
                        type="button"
                        onClick={() => {
                          const art = item as ArtworkRecord;
                          void handleToggleArtworkFeatured(art, !art.featured);
                        }}
                        aria-pressed={Boolean((item as ArtworkRecord).featured)}
                        aria-label={
                          (item as ArtworkRecord).featured
                            ? 'Remover dos destaques da home'
                            : 'Marcar como destaque na home'
                        }
                        title={
                          (item as ArtworkRecord).featured
                            ? 'Remover dos destaques da home'
                            : 'Marcar como destaque na home'
                        }
                        className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center transition-colors hover:bg-[var(--page-hover-tint)] ${
                          (item as ArtworkRecord).featured
                            ? 'text-[var(--page-accent)]'
                            : 'text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                        }`}
                      >
                        <Star
                          className={`h-4 w-4 ${
                            (item as ArtworkRecord).featured
                              ? 'fill-[var(--page-accent)]'
                              : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    )}
                    {activeTab === 'recommendations' && (
                      <button
                        type="button"
                        onClick={() => {
                          const rec = item as RecommendationRecord;
                          void handleToggleFeatured(rec, !rec.featured);
                        }}
                        aria-pressed={Boolean((item as RecommendationRecord).featured)}
                        aria-label={
                          (item as RecommendationRecord).featured
                            ? 'Remover destaque'
                            : 'Destacar no topo'
                        }
                        title={
                          (item as RecommendationRecord).featured
                            ? 'Remover destaque'
                            : 'Destacar no topo'
                        }
                        className={`inline-flex h-9 w-9 cursor-pointer items-center justify-center transition-colors hover:bg-[var(--page-hover-tint)] ${
                          (item as RecommendationRecord).featured
                            ? 'text-[var(--page-accent)]'
                            : 'text-[var(--page-ink-soft)] hover:text-[var(--page-ink)]'
                        }`}
                      >
                        <Star
                          className={`h-4 w-4 ${
                            (item as RecommendationRecord).featured
                              ? 'fill-[var(--page-accent)]'
                              : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    )}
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
                          const rec = item as RecommendationRecord;
                          if (rec.category === 'album') {
                            startEditingAlbum(rec);
                          } else {
                            openEditArtistWizard(rec);
                          }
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

          {/* Paginação automática no painel admin quando ultrapassa 10 itens */}
          {supportsAdminListTools && adminRecTotalPages > 1 && (
            <nav
              aria-label="Páginas de cadastros"
              className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--page-ink)]/15 pt-3.5"
            >
              <p className="text-xs tabular-nums text-[var(--page-ink-soft)]">
                Página {safeAdminRecPage} de {adminRecTotalPages}
              </p>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleAdminRecPageChange(safeAdminRecPage - 1)}
                  disabled={safeAdminRecPage <= 1}
                  aria-label="Página anterior"
                  className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 border border-[var(--page-ink)]/30 px-2.5 py-1 text-xs text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Anterior</span>
                </button>

                {adminRecPageNumbers.map((entry, pageIdx) =>
                  entry === 'ellipsis' ? (
                    <span
                      key={`admin-ellipsis-${pageIdx}`}
                      aria-hidden="true"
                      className="px-1.5 text-xs text-[var(--page-ink-soft)]"
                    >
                      ...
                    </span>
                  ) : (
                    <button
                      key={entry}
                      type="button"
                      onClick={() => handleAdminRecPageChange(entry)}
                      aria-current={entry === safeAdminRecPage ? 'page' : undefined}
                      aria-label={`Ir para página ${entry}`}
                      className={`inline-flex h-[34px] min-w-[34px] cursor-pointer items-center justify-center border px-2 text-xs tabular-nums transition-colors ${
                        entry === safeAdminRecPage
                          ? 'border-[var(--page-ink)] bg-[var(--page-ink)] font-medium text-[var(--page-bg)]'
                          : 'border-[var(--page-ink)]/25 text-[var(--page-ink-soft)] hover:bg-[var(--page-hover-tint)] hover:text-[var(--page-ink)]'
                      }`}
                    >
                      {entry}
                    </button>
                  ),
                )}

                <button
                  type="button"
                  onClick={() => handleAdminRecPageChange(safeAdminRecPage + 1)}
                  disabled={safeAdminRecPage >= adminRecTotalPages}
                  aria-label="Próxima página"
                  className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 border border-[var(--page-ink)]/30 px-2.5 py-1 text-xs text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <span className="hidden sm:inline">Próxima</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </nav>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 1: Wizard por etapas exclusivo da aba ARTISTAS                */}
      {/* =================================================================== */}
      <AnimatePresence>
        {artistWizardOpen && artistDraft && (
          <AdminArtistWizard
            draft={artistDraft}
            baseline={artistBaseline}
            onChangeDraft={(updater) =>
              setArtistDraft((prev) => (prev ? updater(prev) : prev))
            }
            onKeepAndClose={() => {
              setArtistWizardOpen(false);
            }}
            onDiscardAndClose={() => {
              clearArtistDraft(true);
            }}
            onSaved={(msg) => {
              clearArtistDraft(false);
              setStatusMessage(msg);
            }}
          />
        )}
      </AnimatePresence>

      {/* Aviso se tentar abrir outro artista enquanto já existe um rascunho guardado */}
      <AnimatePresence>
        {pendingArtistAction && (
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="replace-draft-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              if (!discardingDraft) setPendingArtistAction(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--page-scrim)] p-4 backdrop-blur-[2px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[390px] pr-1.5 pb-1.5"
            >
              <SketchBox
                variant="c"
                doubleFrame
                crosshatchShadow
                className="paper-sheet-grain w-full"
                contentClassName="flex flex-col gap-4 p-6 text-center"
              >
                <h2
                  id="replace-draft-title"
                  className="font-sketch text-xl text-[var(--page-ink)]"
                >
                  {pendingArtistAction.title}
                </h2>
                <p className="text-xs leading-relaxed text-[var(--page-ink-soft)]">
                  {pendingArtistAction.description}
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={discardingDraft}
                    onClick={async () => {
                      if (discardingDraft) return;
                      const action = pendingArtistAction;
                      setDiscardingDraft(true);
                      try {
                        await action.run();
                        setPendingArtistAction(null);
                      } finally {
                        setDiscardingDraft(false);
                      }
                    }}
                    className="font-sketch min-h-[42px] cursor-pointer border border-[var(--page-accent)] bg-[var(--page-accent-soft)] px-4 py-1.5 text-base text-[var(--page-ink)] transition-colors hover:bg-[var(--page-accent)] hover:text-white disabled:cursor-wait disabled:opacity-60"
                  >
                    {discardingDraft
                      ? 'limpando...'
                      : pendingArtistAction.confirmLabel}
                  </button>
                  <button
                    type="button"
                    disabled={discardingDraft}
                    onClick={() => {
                      setPendingArtistAction(null);
                      setArtistWizardOpen(true);
                    }}
                    className="font-sketch min-h-[42px] cursor-pointer border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-4 py-1.5 text-base text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:opacity-60"
                  >
                    manter
                  </button>
                </div>
              </SketchBox>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =================================================================== */}
      {/* MODAL 2: Editor focado (1 etapa) para ARTES, FOTOS e ÁLBUNS         */}
      {/* =================================================================== */}
      <AnimatePresence>
        {simpleModalOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? 'Editar item' : `Adicionar ${addButtonLabel}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={closeAndDiscardSimpleModal}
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
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[540px] pr-2 pb-2"
            >
              <SketchBox
                variant="a"
                doubleFrame
                cornerTicks
                crosshatchShadow
                className="paper-sheet-grain w-full"
                contentClassName="relative flex max-h-[86dvh] flex-col overflow-hidden p-5 sm:p-7"
              >
                <div className="mb-4 flex shrink-0 items-center justify-between gap-3">
                  <h2 className="font-sketch text-xl text-[var(--page-ink)] sm:text-2xl">
                    {editingId ? 'editar item' : addButtonLabel}
                  </h2>
                  <button
                    type="button"
                    onClick={closeAndDiscardSimpleModal}
                    disabled={submitting || simpleSubUploading}
                    aria-label="Fechar formulário"
                    className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--page-ink)] transition-colors hover:bg-[var(--page-hover-tint)] disabled:opacity-50"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>

                <form
                  onSubmit={handleSimpleSubmit}
                  className="flex flex-1 flex-col gap-3.5 overflow-y-auto pr-1"
                >
                  <label
                    htmlFor={simpleFileInputId}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`flex cursor-pointer flex-col items-center justify-center gap-2 border border-dashed px-4 py-5 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--page-ink)] ${
                      isDragging
                        ? 'border-[var(--page-accent)] bg-[var(--page-accent-soft)]'
                        : 'border-[var(--page-ink)]/40 bg-[var(--page-surface-inner)]/40 hover:bg-[var(--page-hover-tint)]'
                    }`}
                  >
                    <input
                      id={simpleFileInputId}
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
                      <ResolvedAdminImage
                        src={previewUrl}
                        alt="Prévia da imagem"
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
                          ? 'Clique ou arraste para trocar a imagem'
                          : activeTab === 'recommendations'
                            ? 'Capa do álbum (subir do computador)'
                            : 'Clique ou arraste a imagem do computador'}
                    </p>
                    <p className="text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                      {selectedFile
                        ? `${dimensions.width} × ${dimensions.height} px · ${(selectedFile.size / 1024 / 1024).toFixed(2)} MB`
                        : 'PNG, JPG, WebP, GIF ou AVIF · até 25 MB'}
                    </p>
                  </label>

                  {/* ARTES */}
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

                  {/* FOTOS */}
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

                  {/* ÁLBUNS */}
                  {activeTab === 'recommendations' && recSubTab === 'album' && (
                    <>
                      <div className="grid grid-cols-[1fr_84px] gap-3">
                        <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                          <span>Nome do álbum *</span>
                          <input
                            type="text"
                            required
                            value={albumName}
                            onChange={(e) => setAlbumName(e.target.value)}
                            maxLength={FIELD_LIMITS.album}
                            placeholder="Ex: Clube da Esquina"
                            className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                          <span>Ano</span>
                          <input
                            type="text"
                            value={albumYear}
                            onChange={(e) => setAlbumYear(e.target.value)}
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
                          value={albumArtist}
                          onChange={(e) => setAlbumArtist(e.target.value)}
                          maxLength={FIELD_LIMITS.artist}
                          placeholder="Nome do artista ou banda"
                          className="min-h-[40px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-[var(--page-ink-soft)]">
                          Nota ({albumRating}/5)
                        </span>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => setAlbumRating(star)}
                              aria-label={`Nota ${star} de 5`}
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-[var(--page-ink)] transition-transform hover:scale-110"
                            >
                              <Star
                                className="h-4.5 w-4.5"
                                fill={star <= albumRating ? 'currentColor' : 'none'}
                                aria-hidden="true"
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                        <span>Comentário sobre o álbum</span>
                        <textarea
                          rows={3}
                          value={albumNote}
                          onChange={(e) => setAlbumNote(e.target.value)}
                          maxLength={FIELD_LIMITS.note}
                          className="w-full resize-y border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-3 py-2 text-sm text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                        />
                      </label>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                          <span>Link Spotify</span>
                          <input
                            type="text"
                            inputMode="url"
                            value={albumSpotifyUrl}
                            onChange={(e) => setAlbumSpotifyUrl(e.target.value)}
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
                            value={albumSoundcloudUrl}
                            onChange={(e) =>
                              setAlbumSoundcloudUrl(e.target.value)
                            }
                            maxLength={FIELD_LIMITS.listenUrl}
                            placeholder="https://soundcloud.com/..."
                            className="min-h-[38px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                          <span>Instagram (opcional)</span>
                          <input
                            type="text"
                            value={albumInstagramUrl}
                            onChange={(e) =>
                              setAlbumInstagramUrl(e.target.value)
                            }
                            maxLength={FIELD_LIMITS.listenUrl}
                            placeholder="@artista ou link"
                            className="min-h-[38px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs text-[var(--page-ink-soft)]">
                          <span>Outro link p/ ouvir</span>
                          <input
                            type="text"
                            inputMode="url"
                            value={albumListenUrl}
                            onChange={(e) => setAlbumListenUrl(e.target.value)}
                            maxLength={FIELD_LIMITS.listenUrl}
                            placeholder="Bandcamp, YouTube..."
                            className="min-h-[38px] w-full border border-[var(--page-ink)]/35 bg-[var(--page-surface)] px-2.5 py-1.5 text-xs text-[var(--page-ink)] focus:border-[var(--page-ink)] focus:outline-none"
                          />
                        </label>
                      </div>

                      <AdminPreviewTrackEditor
                        value={albumPreviewTrack}
                        artistHint={albumArtist}
                        spotifyUrlHint={albumSpotifyUrl}
                        soundcloudUrlHint={albumSoundcloudUrl}
                        onChange={setAlbumPreviewTrack}
                      />

                      <LinksListEditor
                        title="Links extras"
                        items={albumLinks}
                        maxItems={FIELD_LIMITS.maxBandLinks}
                        onChange={setAlbumLinks}
                      />

                      <MediaPhotosEditor
                        title="Mídias do álbum (encarte, fotos extras)"
                        items={albumPhotos}
                        maxItems={FIELD_LIMITS.maxBandPhotos}
                        published={published}
                        syncHint={albumMediaSyncHint}
                        onUploadingChange={setSimpleSubUploading}
                        onAssetUploaded={(storagePath) =>
                          setAlbumStagedMediaPaths((prev) =>
                            prev.includes(storagePath)
                              ? prev
                              : [...prev, storagePath],
                          )
                        }
                        onChange={handleAlbumPhotosChange}
                      />
                    </>
                  )}

                  {/* Moldura + visibilidade */}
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

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--page-ink)]">
                        <input
                          type="checkbox"
                          checked={published}
                          onChange={(e) => setPublished(e.target.checked)}
                          className="h-4 w-4 accent-[var(--page-ink)]"
                        />
                        <span>Publicado no site</span>
                      </label>

                      {(activeTab === 'artworks' ||
                        (activeTab === 'recommendations' &&
                          recSubTab === 'album')) && (
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--page-ink)]">
                          <input
                            type="checkbox"
                            checked={featured}
                            onChange={(e) => setFeatured(e.target.checked)}
                            className="h-4 w-4 accent-[var(--page-accent)]"
                          />
                          <span className="inline-flex items-center gap-1">
                            <Star
                              className={`h-3.5 w-3.5 ${
                                featured
                                  ? 'fill-[var(--page-accent)] text-[var(--page-accent)]'
                                  : 'text-[var(--page-ink-soft)]'
                              }`}
                              aria-hidden="true"
                            />
                            <span>
                              {activeTab === 'artworks'
                                ? 'Destaque na home'
                                : 'Destacar no topo'}
                            </span>
                          </span>
                        </label>
                      )}
                    </div>
                  </div>

                  {uploadProgress !== null && (
                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between text-[11px] tabular-nums text-[var(--page-ink-soft)]">
                        <span>Enviando arquivo...</span>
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
                      className="border border-[var(--page-accent)]/45 bg-[var(--page-accent-soft)] p-3 text-xs text-[var(--page-ink)]"
                    >
                      {formError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || simpleSubUploading}
                    className="font-sketch mt-1 inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center border-2 border-[var(--page-ink)] bg-[var(--page-ink)] px-5 py-2 text-base text-[var(--page-bg)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
                  >
                    {submitting
                      ? 'salvando...'
                      : simpleSubUploading
                        ? 'enviando mídia...'
                        : editingId
                          ? 'salvar alterações'
                          : 'publicar'}
                  </button>
                </form>
              </SketchBox>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
