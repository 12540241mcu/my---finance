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
import { getFirebaseAuth, googleAuthProvider } from '@/lib/firebase';
import {
  DEFAULT_USER_SETTINGS,
  ensureUserProfile,
  updateUserSettings,
} from '@/services/user.service';
import type { UserProfile, UserSettings } from '@/types/finance';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  settings: UserSettings;
  loading: boolean;
  error: string | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  patchSettings: (partial: Partial<UserSettings>) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setError(null);

      if (!firebaseUser) {
        setProfile(null);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const loadedProfile = await ensureUserProfile(firebaseUser);
        setProfile(loadedProfile);
      } catch (err) {
        console.error('初始化使用者資料失敗:', err);
        setError(err instanceof Error ? err.message : '初始化使用者資料失敗，請檢查 Firestore 權限設定');
      } finally {
        setLoading(false);
      }
    });

    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    try {
      const auth = getFirebaseAuth();
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Google 登入失敗，請稍後再試';
      setError(message);
    }
  }, []);

  const logout = useCallback(async () => {
    setError(null);
    const auth = getFirebaseAuth();
    await signOut(auth);
  }, []);

  const settings = profile?.settings ?? DEFAULT_USER_SETTINGS;

  const patchSettings = useCallback(
    async (partial: Partial<UserSettings>) => {
      if (!user || !profile) return;
      const merged: UserSettings = { ...profile.settings, ...partial };
      setProfile({ ...profile, settings: merged, updatedAt: Date.now() });
      await updateUserSettings(user.uid, merged);
    },
    [profile, user],
  );

  // 套用深淺色主題與台股紅漲綠跌 CSS 變數
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-stock-color', settings.stockColorScheme);

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      const isDark =
        settings.theme === 'dark' ||
        (settings.theme === 'system' && mediaQuery.matches);
      root.classList.toggle('dark', isDark);

      // 同步更新 PWA 狀態列 theme-color（淺色 #fafafa / 深色 #0a0a0a）
      const themeMeta = document.getElementById('wn-theme-color');
      if (themeMeta) {
        themeMeta.setAttribute('content', isDark ? '#0a0a0a' : '#fafafa');
      }
    };

    applyTheme();
    mediaQuery.addEventListener('change', applyTheme);
    return () => mediaQuery.removeEventListener('change', applyTheme);
  }, [settings.stockColorScheme, settings.theme]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      settings,
      loading,
      error,
      signInWithGoogle,
      logout,
      patchSettings,
    }),
    [error, loading, logout, patchSettings, profile, settings, signInWithGoogle, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth 必須在 AuthProvider 內部使用');
  }
  return ctx;
}
