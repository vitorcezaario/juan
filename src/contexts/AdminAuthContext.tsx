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
  ApiError,
  apiFetch,
  getAdminToken,
  onUnauthorizedSession,
  setAdminToken,
} from '../lib/apiClient';

export type AuthConfigMode = 'env' | 'database' | 'setup';

interface AuthStatusResponse {
  configured: boolean;
  mode: AuthConfigMode;
  authenticated: boolean;
  username: string | null;
}

interface AuthSessionResponse {
  mfaRequired?: false;
  token: string;
  username: string;
  expiresAt: number;
  usedRecoveryCode?: boolean;
  recoveryCodesRemaining?: number;
}

interface AuthMfaChallengeResponse {
  mfaRequired: true;
  challengeToken: string;
  expiresAt: number;
}

type LoginResponse = AuthSessionResponse | AuthMfaChallengeResponse;

interface AdminAuthContextValue {
  authReady: boolean;
  configured: boolean;
  authMode: AuthConfigMode;
  username: string | null;
  isAdmin: boolean;
  mfaRequired: boolean;
  recoveryNotice: string | null;
  signingIn: boolean;
  authError: string | null;
  clearAuthError: () => void;
  refreshAuthStatus: () => Promise<void>;
  setupInitialAdmin: (username: string, password: string) => Promise<void>;
  signIn: (username: string, password: string) => Promise<void>;
  verifyTwoFactor: (code: string) => Promise<void>;
  cancelMfaChallenge: () => void;
  dismissRecoveryNotice: () => void;
  signOutUser: () => Promise<void>;
  forceLocalSignOut: (message?: string) => void;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [authMode, setAuthMode] = useState<AuthConfigMode>('database');
  const [username, setUsername] = useState<string | null>(null);
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await apiFetch<AuthStatusResponse>('/api/auth/status');
      setConfigured(status.configured);
      setAuthMode(status.mode);
      setAuthError(null);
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
      setMfaChallengeToken(null);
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
    setRecoveryNotice(null);
    try {
      const res = await apiFetch<LoginResponse>('/api/auth/login', {
        method: 'POST',
        body: { username: rawUsername, password },
      });
      if ('mfaRequired' in res && res.mfaRequired) {
        setMfaChallengeToken(res.challengeToken);
      } else {
        setMfaChallengeToken(null);
        setAdminToken(res.token);
        setUsername(res.username);
      }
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

  const verifyTwoFactor = useCallback(
    async (code: string) => {
      if (!mfaChallengeToken) {
        setAuthError('Sessão de verificação expirada. Entre com sua senha novamente.');
        return;
      }
      setSigningIn(true);
      setAuthError(null);
      try {
        const res = await apiFetch<AuthSessionResponse>('/api/auth/verify-2fa', {
          method: 'POST',
          body: { challengeToken: mfaChallengeToken, code },
        });
        setMfaChallengeToken(null);
        setAdminToken(res.token);
        setUsername(res.username);
        if (res.usedRecoveryCode) {
          const left = res.recoveryCodesRemaining ?? 0;
          setRecoveryNotice(
            left > 0
              ? `Você entrou usando um código de recuperação. Restam ${left} códigos de uso único.`
              : 'Você usou seu último código de recuperação. Reconfigure o 2FA na aba segurança assim que puder.',
          );
        }
      } catch (error) {
        const expired =
          error instanceof ApiError &&
          error.data &&
          typeof error.data === 'object' &&
          Boolean((error.data as { expired?: unknown }).expired);
        if (expired) {
          setMfaChallengeToken(null);
        }
        setAuthError(
          error instanceof Error
            ? error.message
            : 'Não foi possível validar o código agora.',
        );
      } finally {
        setSigningIn(false);
      }
    },
    [mfaChallengeToken],
  );

  const cancelMfaChallenge = useCallback(() => {
    setMfaChallengeToken(null);
    setAuthError(null);
  }, []);

  const dismissRecoveryNotice = useCallback(() => {
    setRecoveryNotice(null);
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    setRecoveryNotice(null);
    setMfaChallengeToken(null);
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

  const forceLocalSignOut = useCallback((message?: string) => {
    setAdminToken(null);
    setUsername(null);
    setMfaChallengeToken(null);
    setRecoveryNotice(null);
    setAuthError(message ?? null);
  }, []);

  const value = useMemo<AdminAuthContextValue>(
    () => ({
      authReady,
      configured,
      authMode,
      username,
      isAdmin: Boolean(username),
      mfaRequired: Boolean(mfaChallengeToken),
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
    }),
    [
      authReady,
      configured,
      authMode,
      username,
      mfaChallengeToken,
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
