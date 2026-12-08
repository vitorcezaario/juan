import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  apiFetch,
  getAdminToken,
  onUnauthorizedSession,
  setAdminToken,
} from '../lib/apiClient';

export type AuthConfigMode = 'env' | 'database' | 'setup';

interface AuthStatusResponse {
  configured: boolean;
  mode: AuthConfigMode;
  usernameHint?: string;
  authenticated: boolean;
  username: string | null;
}

interface AuthSessionResponse {
  token: string;
  username: string;
  expiresAt: number;
}

interface AdminAuthContextValue {
  authReady: boolean;
  configured: boolean;
  authMode: AuthConfigMode;
  usernameHint: string;
  username: string | null;
  isAdmin: boolean;
  signingIn: boolean;
  authError: string | null;
  refreshAuthStatus: () => Promise<void>;
  setupInitialAdmin: (username: string, password: string) => Promise<void>;
  signIn: (username: string, password: string) => Promise<void>;
  signOutUser: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [authMode, setAuthMode] = useState<AuthConfigMode>('database');
  const [usernameHint, setUsernameHint] = useState('admin');
  const [username, setUsername] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await apiFetch<AuthStatusResponse>('/api/auth/status');
      setConfigured(status.configured);
      setAuthMode(status.mode);
      if (status.usernameHint) {
        setUsernameHint(status.usernameHint);
      }
      if (status.authenticated && status.username) {
        setUsername(status.username);
      } else {
        setUsername(null);
      }
    } catch (error) {
      setUsername(null);
      if (error instanceof Error && error.message && !error.message.includes('401')) {
        setAuthError(error.message);
      }
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void refreshAuthStatus();
    return onUnauthorizedSession(() => {
      setUsername(null);
      setAuthError('Sua sessão expirou. Faça login novamente.');
    });
  }, [refreshAuthStatus]);

  const setupInitialAdmin = useCallback(
    async (rawUsername: string, password: string) => {
      setSigningIn(true);
      setAuthError(null);
      try {
        const res = await apiFetch<AuthSessionResponse>('/api/auth/setup', {
          method: 'POST',
          body: { username: rawUsername, password },
        });
        setAdminToken(res.token);
        setUsername(res.username);
        setUsernameHint(res.username);
        setConfigured(true);
        setAuthMode('database');
      } catch (error) {
        setAuthError(
          error instanceof Error
            ? error.message
            : 'Não foi possível configurar a senha inicial.',
        );
      } finally {
        setSigningIn(false);
      }
    },
    [],
  );

  const signIn = useCallback(async (rawUsername: string, password: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await apiFetch<AuthSessionResponse>('/api/auth/login', {
        method: 'POST',
        body: { username: rawUsername, password },
      });
      setAdminToken(res.token);
      setUsername(res.username);
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Não foi possível entrar agora. Tente novamente.',
      );
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    const current = getAdminToken();
    try {
      if (current) {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // Ignora erro de rede ao encerrar sessão local
    } finally {
      setAdminToken(null);
      setUsername(null);
    }
  }, []);

  const value = useMemo<AdminAuthContextValue>(
    () => ({
      authReady,
      configured,
      authMode,
      usernameHint,
      username,
      isAdmin: Boolean(username),
      signingIn,
      authError,
      refreshAuthStatus,
      setupInitialAdmin,
      signIn,
      signOutUser,
    }),
    [
      authReady,
      configured,
      authMode,
      usernameHint,
      username,
      signingIn,
      authError,
      refreshAuthStatus,
      setupInitialAdmin,
      signIn,
      signOutUser,
    ],
  );

  return (
    <AdminAuthContext.Provider value={value}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) {
    throw new Error('useAdminAuth deve ser usado dentro de AdminAuthProvider.');
  }
  return ctx;
}
