import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import defaultFirebaseConfig from '../../firebase-applet-config.json';

function readEnv(key: string): string | undefined {
  const env = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env;
  const value = env?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

const firebaseConfig = {
  apiKey: readEnv('VITE_FIREBASE_API_KEY') ?? defaultFirebaseConfig.apiKey,
  authDomain:
    readEnv('VITE_FIREBASE_AUTH_DOMAIN') ?? defaultFirebaseConfig.authDomain,
  projectId:
    readEnv('VITE_FIREBASE_PROJECT_ID') ?? defaultFirebaseConfig.projectId,
  storageBucket:
    readEnv('VITE_FIREBASE_STORAGE_BUCKET') ??
    defaultFirebaseConfig.storageBucket,
  messagingSenderId:
    readEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') ??
    defaultFirebaseConfig.messagingSenderId,
  appId: readEnv('VITE_FIREBASE_APP_ID') ?? defaultFirebaseConfig.appId,
  firestoreDatabaseId:
    readEnv('VITE_FIREBASE_DATABASE_ID') ??
    defaultFirebaseConfig.firestoreDatabaseId,
};

export const ADMIN_EMAIL = 'juan.texugo.roxo@gmail.com';
export const ADMIN_EMAILS = [
  'juan.texugo.roxo@gmail.com',
  'juantexugoroxo@gmail.com',
  'kikocezario@gmail.com',
] as const;
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const FIREBASE_STORAGE_CONSOLE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/storage`;

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
