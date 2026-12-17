import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { apiFetch, notifyTopicChanged } from '../lib/apiClient';
import { prepareVisitorAvatarPayload } from '../lib/mediaStore';
import {
  clearCachedBookmarks,
  invalidateArtworksLikeState,
  refreshMyBookmarks,
  type SignatureStroke,
  type VisitorAccentInk,
} from '../lib/portfolioData';

export type VisitorSocialPlatform =
  | 'instagram'
  | 'x'
  | 'tiktok'
  | 'youtube'
  | 'spotify'
  | 'letterboxd'
  | 'github'
  | 'website';

export interface VisitorSocialLink {
  platform: VisitorSocialPlatform;
  label: string;
  url: string;
}

export interface VisitorAccount {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  pronouns: string;
  statusNote: string;
  accentInk: VisitorAccentInk;
  doodleStrokes: SignatureStroke[];
  avatarUrl: string;
  socialLinks: VisitorSocialLink[];
  createdAt: number;
  isSiteAuthor: boolean;
}

export interface PublicVisitorProfile {
  username: string;
  displayName: string;
  bio: string;
  location: string;
  pronouns: string;
  statusNote: string;
  accentInk: VisitorAccentInk;
  doodleStrokes: SignatureStroke[];
  avatarUrl: string;
  socialLinks: VisitorSocialLink[];
  createdAt: number;
  isSiteAuthor: boolean;
}

export type VisitorAuthModalMode = 'login' | 'register' | 'profile';

export const APP_NAVIGATE_EVENT = 'fr0ggy:navigate';

export function dispatchAppNavigate(path: string): void {
  window.dispatchEvent(
    new CustomEvent<{ path: string }>(APP_NAVIGATE_EVENT, {
      detail: { path },
    }),
  );
}

interface VisitorMeResponse {
  authenticated: boolean;
  user: VisitorAccount | null;
}

interface VisitorAuthResponse {
  user: VisitorAccount;
}

interface VisitorProfileResponse {
  user: VisitorAccount;
  passwordChanged?: boolean;
}

function normalizeAccentInk(raw: unknown): VisitorAccentInk {
  if (
    raw === 'crimson' ||
    raw === 'cobalt' ||
    raw === 'ochre' ||
    raw === 'graphite'
  ) {
    return raw;
  }
  return 'crimson';
}

function normalizeVisitorAccount(
  raw: Partial<VisitorAccount> | null | undefined,
): VisitorAccount | null {
  if (!raw || !raw.id || !raw.username) return null;
  return {
    id: String(raw.id),
    username: String(raw.username),
    displayName: String(raw.displayName || raw.username),
    bio: typeof raw.bio === 'string' ? raw.bio : '',
    location: typeof raw.location === 'string' ? raw.location : '',
    pronouns: typeof raw.pronouns === 'string' ? raw.pronouns : '',
    statusNote: typeof raw.statusNote === 'string' ? raw.statusNote : '',
    accentInk: normalizeAccentInk(raw.accentInk),
    doodleStrokes: Array.isArray(raw.doodleStrokes) ? raw.doodleStrokes : [],
    avatarUrl: typeof raw.avatarUrl === 'string' ? raw.avatarUrl : '',
    socialLinks: Array.isArray(raw.socialLinks) ? raw.socialLinks : [],
    createdAt: Number(raw.createdAt ?? 0),
    isSiteAuthor: Boolean(raw.isSiteAuthor),
  };
}

interface VisitorAuthContextValue {
  ready: boolean;
  user: VisitorAccount | null;
  isSignedIn: boolean;
  modalOpen: boolean;
  modalMode: VisitorAuthModalMode;
  modalReason: string | null;
  profileCardUsername: string | null;
  openAuthModal: (mode?: VisitorAuthModalMode, reason?: string) => void;
  closeAuthModal: () => void;
  setModalMode: (mode: VisitorAuthModalMode) => void;
  openProfileCard: (username: string) => void;
  closeProfileCard: () => void;
  refreshUser: () => Promise<void>;
  registerAccount: (input: {
    username: string;
    displayName?: string;
    password: string;
  }) => Promise<VisitorAccount>;
  loginAccount: (input: {
    username: string;
    password: string;
  }) => Promise<VisitorAccount>;
  updateProfile: (input: {
    displayName?: string;
    bio?: string;
    location?: string;
    pronouns?: string;
    statusNote?: string;
    accentInk?: VisitorAccentInk;
    doodleStrokes?: SignatureStroke[];
    socialLinks?: VisitorSocialLink[];
    currentPassword?: string;
    newPassword?: string;
  }) => Promise<{ user: VisitorAccount; passwordChanged: boolean }>;
  uploadAvatar: (file: File) => Promise<VisitorAccount>;
  removeAvatar: () => Promise<VisitorAccount>;
  logoutAccount: () => Promise<void>;
}

const VisitorAuthContext = createContext<VisitorAuthContextValue | null>(null);

export function VisitorAuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<VisitorAccount | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<VisitorAuthModalMode>('login');
  const [modalReason, setModalReason] = useState<string | null>(null);
  const [profileCardUsername, setProfileCardUsername] = useState<string | null>(
    null,
  );

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiFetch<VisitorMeResponse>('/api/user/me', {
        cache: 'no-store',
      });
      setUser(res.authenticated ? normalizeVisitorAccount(res.user) : null);
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const lastVisitorIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!ready) return;
    const currentId = user?.id ?? null;
    if (user) {
      void refreshMyBookmarks().catch(() => {});
    } else {
      clearCachedBookmarks();
    }
    if (
      lastVisitorIdRef.current !== undefined &&
      lastVisitorIdRef.current !== currentId
    ) {
      invalidateArtworksLikeState();
    }
    lastVisitorIdRef.current = currentId;
  }, [ready, user]);

  const openAuthModal = useCallback(
    (mode?: VisitorAuthModalMode, reason?: string) => {
      setProfileCardUsername(null);
      if (user && (!mode || mode === 'login' || mode === 'register')) {
        setModalMode('profile');
      } else {
        setModalMode(mode ?? 'login');
      }
      setModalReason(reason ?? null);
      setModalOpen(true);
    },
    [user],
  );

  const closeAuthModal = useCallback(() => {
    setModalOpen(false);
    setModalReason(null);
  }, []);

  const openProfileCard = useCallback((username: string) => {
    const clean = username.trim().replace(/^@+/, '').toLowerCase();
    if (!clean) return;
    setModalOpen(false);
    setProfileCardUsername(null);
    dispatchAppNavigate(`/@${clean}`);
  }, []);

  const closeProfileCard = useCallback(() => {
    setProfileCardUsername(null);
  }, []);

  const registerAccount = useCallback(
    async (input: {
      username: string;
      displayName?: string;
      password: string;
    }) => {
      const res = await apiFetch<VisitorAuthResponse>('/api/user/register', {
        method: 'POST',
        cache: 'no-store',
        body: {
          username: input.username,
          displayName: input.displayName ?? '',
          password: input.password,
        },
      });
      const normalized = normalizeVisitorAccount(res.user);
      if (!normalized) {
        throw new Error('Resposta de cadastro inválida.');
      }
      setUser(normalized);
      setModalOpen(false);
      setModalReason(null);
      return normalized;
    },
    [],
  );

  const loginAccount = useCallback(
    async (input: { username: string; password: string }) => {
      const res = await apiFetch<VisitorAuthResponse>('/api/user/login', {
        method: 'POST',
        cache: 'no-store',
        body: {
          username: input.username,
          password: input.password,
        },
      });
      const normalized = normalizeVisitorAccount(res.user);
      if (!normalized) {
        throw new Error('Resposta de login inválida.');
      }
      setUser(normalized);
      setModalOpen(false);
      setModalReason(null);
      return normalized;
    },
    [],
  );

  const updateProfile = useCallback(
    async (input: {
      displayName?: string;
      bio?: string;
      location?: string;
      pronouns?: string;
      statusNote?: string;
      accentInk?: VisitorAccentInk;
      doodleStrokes?: SignatureStroke[];
      socialLinks?: VisitorSocialLink[];
      currentPassword?: string;
      newPassword?: string;
    }) => {
      const res = await apiFetch<VisitorProfileResponse>('/api/user/profile', {
        method: 'PATCH',
        cache: 'no-store',
        body: input,
      });
      const normalized = normalizeVisitorAccount(res.user);
      if (!normalized) {
        throw new Error('Resposta de perfil inválida.');
      }
      setUser(normalized);
      notifyTopicChanged('comments');
      notifyTopicChanged('guestbook');
      return {
        user: normalized,
        passwordChanged: Boolean(res.passwordChanged),
      };
    },
    [],
  );

  const uploadAvatar = useCallback(async (file: File) => {
    const prepared = await prepareVisitorAvatarPayload(file);
    const res = await apiFetch<VisitorAuthResponse>('/api/user/avatar', {
      method: 'POST',
      cache: 'no-store',
      body: {
        dataUrl: prepared.dataUrl,
        mimeType: prepared.mimeType,
        width: prepared.width,
        height: prepared.height,
      },
    });
    const normalized = normalizeVisitorAccount(res.user);
    if (!normalized) {
      throw new Error('Não foi possível confirmar o envio da foto.');
    }
    setUser(normalized);
    notifyTopicChanged('comments');
    notifyTopicChanged('guestbook');
    return normalized;
  }, []);

  const removeAvatar = useCallback(async () => {
    const res = await apiFetch<VisitorAuthResponse>('/api/user/avatar', {
      method: 'DELETE',
      cache: 'no-store',
    });
    const normalized = normalizeVisitorAccount(res.user);
    if (!normalized) {
      throw new Error('Não foi possível remover a foto de perfil.');
    }
    setUser(normalized);
    notifyTopicChanged('comments');
    notifyTopicChanged('guestbook');
    return normalized;
  }, []);

  const logoutAccount = useCallback(async () => {
    try {
      await apiFetch('/api/user/logout', {
        method: 'POST',
        cache: 'no-store',
      });
    } catch {
      // Ignora erro de rede ao limpar sessão local
    } finally {
      setUser(null);
      setModalOpen(false);
      setModalReason(null);
    }
  }, []);

  const value = useMemo<VisitorAuthContextValue>(
    () => ({
      ready,
      user,
      isSignedIn: Boolean(user),
      modalOpen,
      modalMode,
      modalReason,
      profileCardUsername,
      openAuthModal,
      closeAuthModal,
      setModalMode,
      openProfileCard,
      closeProfileCard,
      refreshUser,
      registerAccount,
      loginAccount,
      updateProfile,
      uploadAvatar,
      removeAvatar,
      logoutAccount,
    }),
    [
      ready,
      user,
      modalOpen,
      modalMode,
      modalReason,
      profileCardUsername,
      openAuthModal,
      closeAuthModal,
      openProfileCard,
      closeProfileCard,
      refreshUser,
      registerAccount,
      loginAccount,
      updateProfile,
      uploadAvatar,
      removeAvatar,
      logoutAccount,
    ],
  );

  return (
    <VisitorAuthContext.Provider value={value}>
      {children}
    </VisitorAuthContext.Provider>
  );
}

export function useVisitorAuth(): VisitorAuthContextValue {
  const ctx = useContext(VisitorAuthContext);
  if (!ctx) {
    throw new Error(
      'useVisitorAuth deve ser usado dentro de VisitorAuthProvider.',
    );
  }
  return ctx;
}
