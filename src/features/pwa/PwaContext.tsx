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
import { useIsMutating } from '@tanstack/react-query';
import {
  doc,
  onSnapshot,
  onSnapshotsInSync,
  waitForPendingWrites,
} from 'firebase/firestore';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useAuth } from '@/features/auth/AuthContext';
import { getFirebaseDb } from '@/lib/firebase';
import { firestorePaths } from '@/lib/firestore-paths';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export type SyncStatus = 'synced' | 'syncing' | 'offline';

interface PwaContextValue {
  isOnline: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  needRefresh: boolean;
  offlineReady: boolean;
  isUpdating: boolean;
  applyUpdate: () => Promise<void>;
  dismissUpdate: () => void;
  dismissOfflineReady: () => void;
  checkForUpdates: () => Promise<'checked' | 'unsupported'>;
  isStandalone: boolean;
  isIos: boolean;
  canPromptInstall: boolean;
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

const PwaContext = createContext<PwaContextValue | null>(null);

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    nav.standalone === true
  );
}

function detectIos(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  return (
    /iphone|ipad|ipod/i.test(ua) ||
    (window.navigator.platform === 'MacIntel' &&
      window.navigator.maxTouchPoints > 1)
  );
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const mutatingCount = useIsMutating();

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [isFlushingOffline, setIsFlushingOffline] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const [isUpdating, setIsUpdating] = useState(false);
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const isIos = useMemo(() => detectIos(), []);

  // 1. Service Worker 註冊與版本更新控制（registerType: 'prompt'）
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        swRegRef.current = registration;
      }
    },
    onRegisterError(error) {
      console.warn('Service Worker 註冊失敗:', error);
    },
  });

  // 定期檢查與回前景時自動檢查 Service Worker 更新
  useEffect(() => {
    const check = () => {
      if (navigator.onLine) {
        void swRegRef.current?.update().catch(() => {});
      }
    };
    const intervalId = window.setInterval(check, 60 * 60_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        check();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // 2. 網路連線事件 ＋ 恢復連線時追蹤 Firestore 離線寫入佇列同步完成
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (user) {
        setIsFlushingOffline(true);
        const db = getFirebaseDb();
        void waitForPendingWrites(db)
          .then(() => {
            setLastSyncedAt(Date.now());
          })
          .catch(() => {})
          .finally(() => {
            setIsFlushingOffline(false);
          });
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [user]);

  // 3. 監聽 Firestore 快照同步與待寫入狀態
  useEffect(() => {
    if (!user) {
      setHasPendingWrites(false);
      return;
    }

    const db = getFirebaseDb();
    const unsubDoc = onSnapshot(
      doc(db, firestorePaths.userDoc(user.uid)),
      { includeMetadataChanges: true },
      (snap) => {
        setHasPendingWrites(snap.metadata.hasPendingWrites);
        if (!snap.metadata.hasPendingWrites && !snap.metadata.fromCache) {
          setLastSyncedAt(Date.now());
        }
      },
      () => {
        // 離線或權限尚未就緒時不中斷 UI
      },
    );

    const unsubSync = onSnapshotsInSync(db, () => {
      if (navigator.onLine) {
        setLastSyncedAt(Date.now());
      }
    });

    return () => {
      unsubDoc();
      unsubSync();
    };
  }, [user]);

  // 4. 監聽 Chrome / Edge beforeinstallprompt 與安裝完成事件
  useEffect(() => {
    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayMode = () => setIsStandalone(detectStandalone());

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    standaloneQuery.addEventListener('change', handleDisplayMode);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      standaloneQuery.removeEventListener('change', handleDisplayMode);
    };
  }, []);

  const applyUpdate = useCallback(async () => {
    setIsUpdating(true);
    try {
      await updateServiceWorker(true);
    } finally {
      setIsUpdating(false);
    }
  }, [updateServiceWorker]);

  const dismissUpdate = useCallback(() => {
    setNeedRefresh(false);
  }, [setNeedRefresh]);

  const dismissOfflineReady = useCallback(() => {
    setOfflineReady(false);
  }, [setOfflineReady]);

  const checkForUpdates = useCallback(async (): Promise<
    'checked' | 'unsupported'
  > => {
    const reg = swRegRef.current;
    if (!reg) return 'unsupported';
    await reg.update();
    return 'checked';
  }, []);

  const promptInstall = useCallback(async (): Promise<
    'accepted' | 'dismissed' | 'unavailable'
  > => {
    if (!deferredPrompt) return 'unavailable';
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
    return outcome;
  }, [deferredPrompt]);

  const syncStatus: SyncStatus = !isOnline
    ? 'offline'
    : mutatingCount > 0 || hasPendingWrites || isFlushingOffline
      ? 'syncing'
      : 'synced';

  const value = useMemo<PwaContextValue>(
    () => ({
      isOnline,
      syncStatus,
      lastSyncedAt,
      needRefresh,
      offlineReady,
      isUpdating,
      applyUpdate,
      dismissUpdate,
      dismissOfflineReady,
      checkForUpdates,
      isStandalone,
      isIos,
      canPromptInstall: Boolean(deferredPrompt) && !isStandalone,
      promptInstall,
    }),
    [
      applyUpdate,
      checkForUpdates,
      deferredPrompt,
      dismissOfflineReady,
      dismissUpdate,
      isIos,
      isOnline,
      isStandalone,
      isUpdating,
      lastSyncedAt,
      needRefresh,
      offlineReady,
      promptInstall,
      syncStatus,
    ],
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) {
    throw new Error('usePwa 必須在 PwaProvider 內部使用');
  }
  return ctx;
}
