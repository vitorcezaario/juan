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
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ADMIN_EMAILS,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';

interface FirebaseAuthContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  signingIn: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(
  null,
);

export function FirebaseAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);

      if (!nextUser) {
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      const rawEmail =
        nextUser.email ||
        nextUser.providerData.find((provider) => provider.email)?.email ||
        '';
      const normalizedEmail = rawEmail.trim().toLowerCase();
      const canonicalEmail = normalizedEmail.endsWith('@gmail.com')
        ? `${normalizedEmail.split('@')[0].replace(/\./g, '')}@gmail.com`
        : normalizedEmail;
      const isBootstrappedOwner =
        Boolean(nextUser.emailVerified) &&
        ADMIN_EMAILS.some((email) => {
          const lower = email.toLowerCase();
          const canonicalAdmin = lower.endsWith('@gmail.com')
            ? `${lower.split('@')[0].replace(/\./g, '')}@gmail.com`
            : lower;
          return lower === normalizedEmail || canonicalAdmin === canonicalEmail;
        });

      let hasAdminRole = isBootstrappedOwner;

      // Sincroniza perfil do usuário na coleção /users/{uid} respeitando PII e RBAC
      const userPath = `users/${nextUser.uid}`;
      try {
        const userRef = doc(db, 'users', nextUser.uid);
        const snap = await getDoc(userRef);

        if (snap.exists()) {
          const data = snap.data();
          if (data.role === 'admin' && nextUser.emailVerified) {
            hasAdminRole = true;
          }
          const nextDisplayName = (nextUser.displayName ?? '').trim().slice(0, 100);
          const needsRoleUpgrade = isBootstrappedOwner && data.role !== 'admin';
          const needsNameUpdate =
            Boolean(nextDisplayName) && data.displayName !== nextDisplayName;
          if (needsRoleUpgrade || needsNameUpdate) {
            const patch: Record<string, unknown> = {
              updatedAt: serverTimestamp(),
            };
            if (needsNameUpdate) patch.displayName = nextDisplayName;
            if (needsRoleUpgrade) patch.role = 'admin';
            await updateDoc(userRef, patch);
          }
        } else if (rawEmail && nextUser.emailVerified) {
          await setDoc(userRef, {
            uid: nextUser.uid,
            email: rawEmail.slice(0, 254),
            displayName: (nextUser.displayName ?? '').trim().slice(0, 100),
            role: isBootstrappedOwner ? 'admin' : 'viewer',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.WRITE, userPath);
        } catch {
          // Mantém o estado de admin bootstrapped se houver erro transitório no perfil
        }
      }

      setIsAdmin(hasAdminRole);
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Login cancelado.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'O navegador bloqueou o popup de login. Permita popups para este site e tente novamente.',
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host =
          typeof window !== 'undefined' ? window.location.hostname : 'este domínio';
        setAuthError(
          `Domínio "${host}" ainda não está autorizado no Firebase. Adicione-o em Firebase Console > Authentication > Settings > Authorized domains.`,
        );
      } else {
        setAuthError(
          code
            ? `Não foi possível entrar com o Google (${code}). Tente novamente.`
            : 'Não foi possível entrar com o Google agora. Tente novamente.',
        );
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const value = useMemo(
    () => ({
      user,
      authReady,
      isAdmin,
      signingIn,
      authError,
      signInWithGoogle,
      signOutUser,
    }),
    [
      user,
      authReady,
      isAdmin,
      signingIn,
      authError,
      signInWithGoogle,
      signOutUser,
    ],
  );

  return (
    <FirebaseAuthContext.Provider value={value}>
      {children}
    </FirebaseAuthContext.Provider>
  );
}

export function useFirebaseAuth(): FirebaseAuthContextValue {
  const ctx = useContext(FirebaseAuthContext);
  if (!ctx) {
    throw new Error(
      'useFirebaseAuth deve ser usado dentro de FirebaseAuthProvider.',
    );
  }
  return ctx;
}
