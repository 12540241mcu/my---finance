import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

interface FirebaseEnvConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

/**
 * Firebase Web App 公開客戶端識別設定（非機密金鑰；實際資料安全由 Firestore Security Rules 與 Google Auth 保護）。
 * 優先讀取 Vite 環境變數（.env.local / GitHub Actions Variables），未設定時自動回退至本專案預設設定，避免 GitHub Pages 空白頁。
 */
const DEFAULT_PUBLIC_FIREBASE_CONFIG: FirebaseEnvConfig = {
  apiKey: 'AIzaSyCzZtzFJ79c1076hN-vjzLSY72X4b2c7Js',
  authDomain: 'my-finance-3f91b.firebaseapp.com',
  projectId: 'my-finance-3f91b',
  storageBucket: 'my-finance-3f91b.firebasestorage.app',
  messagingSenderId: '642540245814',
  appId: '1:642540245814:web:402b0c35f346216beb9997',
};

function readFirebaseConfig(): FirebaseEnvConfig {
  return {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || DEFAULT_PUBLIC_FIREBASE_CONFIG.apiKey,
    authDomain:
      import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
      DEFAULT_PUBLIC_FIREBASE_CONFIG.authDomain,
    projectId:
      import.meta.env.VITE_FIREBASE_PROJECT_ID ||
      DEFAULT_PUBLIC_FIREBASE_CONFIG.projectId,
    storageBucket:
      import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
      DEFAULT_PUBLIC_FIREBASE_CONFIG.storageBucket,
    messagingSenderId:
      import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
      DEFAULT_PUBLIC_FIREBASE_CONFIG.messagingSenderId,
    appId: import.meta.env.VITE_FIREBASE_APP_ID || DEFAULT_PUBLIC_FIREBASE_CONFIG.appId,
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let appCheckInitialized = false;

export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;

  const isExisting = getApps().length > 0;
  cachedApp = isExisting ? getApp() : initializeApp(readFirebaseConfig());

  const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
  if (!appCheckInitialized && recaptchaSiteKey && typeof window !== 'undefined') {
    initializeAppCheck(cachedApp, {
      provider: new ReCaptchaV3Provider(recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
    appCheckInitialized = true;
  }

  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getFirebaseApp());
  }
  return cachedAuth;
}

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

/**
 * 取得已啟用 IndexedDB 離線快取與多分頁同步的 Firestore 實例。
 * 斷網時仍可離線記帳，恢復連線後自動同步且不重複寫入。
 */
export function getFirebaseDb(): Firestore {
  if (cachedDb) return cachedDb;

  const app = getFirebaseApp();
  try {
    cachedDb = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    // 若於 HMR 或重複初始化階段已建立實例，安全回退至既有 Firestore 實例
    cachedDb = getFirestore(app);
  }

  return cachedDb;
}
