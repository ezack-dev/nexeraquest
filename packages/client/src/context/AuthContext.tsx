import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, setApiSessionToken } from '../api.js';
import { User, BalanceAccount } from '../types.js';

export type AuthMode = 'telegram_miniapp' | 'telegram_widget' | 'admin_passcode' | 'demo';

export interface AuthConfig {
  botUsername: string | null;
  telegramAuthConfigured: boolean;
  demoModeEnabled: boolean;
  adminPasscodeEnabled?: boolean;
  referralBonusEnabled?: boolean;
  referralBonusAmount?: number;
}

interface AuthContextType {
  user: User | null;
  balance: BalanceAccount | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  refreshAuthConfig: () => Promise<void>;
  switchUser: (mockData: { telegramId: string; username: string; firstName: string }) => Promise<void>;
  loginWithTelegramWidget: (widgetData: any) => Promise<void>;
  loginWithAdminPasscode: (passcode: string) => Promise<void>;
  logoutToDemo: () => Promise<void>;
  logout: () => Promise<void>;
  showLoginModal: boolean;
  setShowLoginModal: (open: boolean) => void;
  loginModalDefaultPasscode: boolean;
  openLoginModal: (options?: { focusPasscode?: boolean }) => void;
  isTelegram: boolean;
  authMode: AuthMode;
  authConfig: AuthConfig;
}

const SESSION_KEY = 'nexera_tg_session';

const AuthContext = createContext<AuthContextType>({
  user: null,
  balance: null,
  loading: true,
  refreshUser: async () => {},
  refreshAuthConfig: async () => {},
  switchUser: async () => {},
  loginWithTelegramWidget: async () => {},
  loginWithAdminPasscode: async () => {},
  logoutToDemo: async () => {},
  logout: async () => {},
  showLoginModal: false,
  setShowLoginModal: () => {},
  loginModalDefaultPasscode: false,
  openLoginModal: () => {},
  isTelegram: false,
  authMode: 'demo',
  authConfig: {
    botUsername: null,
    telegramAuthConfigured: false,
    demoModeEnabled: true,
    adminPasscodeEnabled: false,
  },
});

function getReferralParam(): string | undefined {
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const urlRef = searchParams.get('ref');
    if (urlRef) return urlRef.replace(/^ref_/, '');

    const tgStartParam = (window as any).Telegram?.WebApp?.initDataUnsafe?.start_param;
    if (tgStartParam) return String(tgStartParam).replace(/^ref_/, '');
  } catch {
    return undefined;
  }
  return undefined;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [balance, setBalance] = useState<BalanceAccount | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isTelegram, setIsTelegram] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<AuthMode>('demo');
  const [showLoginModal, setShowLoginModalState] = useState<boolean>(false);
  const [loginModalDefaultPasscode, setLoginModalDefaultPasscode] = useState<boolean>(false);

  const openLoginModal = (options?: { focusPasscode?: boolean }) => {
    setLoginModalDefaultPasscode(Boolean(options?.focusPasscode));
    setShowLoginModalState(true);
  };

  const setShowLoginModal = (open: boolean) => {
    if (!open) setLoginModalDefaultPasscode(false);
    setShowLoginModalState(open);
  };
  const [authConfig, setAuthConfig] = useState<AuthConfig>({
    botUsername: null,
    telegramAuthConfigured: false,
    demoModeEnabled: true,
    adminPasscodeEnabled: false,
  });

  const loadUserBalance = async (userId: string) => {
    const balRes = await api.getUserBalance(userId);
    setBalance(balRes);
  };

  const persistSession = (token?: string) => {
    if (token) {
      setApiSessionToken(token);
      localStorage.setItem(SESSION_KEY, token);
    } else {
      setApiSessionToken(null);
      localStorage.removeItem(SESSION_KEY);
    }
  };

  const initAuth = async (mock?: { telegramId: string; username: string; firstName: string }) => {
    try {
      setLoading(true);

      let config: AuthConfig = {
        botUsername: null,
        telegramAuthConfigured: false,
        demoModeEnabled: true,
        adminPasscodeEnabled: false,
      };
      try {
        config = await api.getAuthConfig();
        setAuthConfig(config);
      } catch {
        // Fallback to defaults if config fetch fails
      }

      const referralCode = getReferralParam();
      const tg = (window as any).Telegram?.WebApp;
      let initData = '';

      if (tg && tg.initData && tg.initData.length > 0) {
        setIsTelegram(true);
        initData = tg.initData;
        tg.ready();
        tg.expand();
      }

      // 1. Real Telegram Mini App session takes priority
      if (initData) {
        const res = await api.authTelegram({ initData, referralCode });
        persistSession(res.sessionToken);
        setUser(res.user);
        setAuthMode('telegram_miniapp');
        if (res.user?.id) await loadUserBalance(res.user.id);
        return;
      }

      // 2. Explicit demo switch (local dev / testing only)
      if (mock && config.demoModeEnabled) {
        const res = await api.authTelegram({ mockUser: mock, referralCode });
        persistSession(res.sessionToken);
        setUser(res.user);
        setAuthMode('demo');
        if (res.user?.id) await loadUserBalance(res.user.id);
        return;
      }

      // 3. Restore real Telegram Widget / Admin session token
      const savedToken = localStorage.getItem(SESSION_KEY);
      if (savedToken) {
        try {
          setApiSessionToken(savedToken);
          const sessRes = await api.authSession(savedToken);
          setUser(sessRes.user);
          setAuthMode((sessRes.authMode as AuthMode) || 'telegram_widget');
          if (sessRes.user?.id) await loadUserBalance(sessRes.user.id);
          return;
        } catch {
          persistSession(undefined);
        }
      }

      // 4. Local dev sandbox fallback (disabled when ENABLE_DEMO_AUTH="false" on Render)
      if (config.demoModeEnabled) {
        const res = await api.authTelegram({
          mockUser: { telegramId: '987654321', username: 'alex_web3', firstName: 'Alex' },
          referralCode,
        });
        persistSession(res.sessionToken);
        setUser(res.user);
        setAuthMode('demo');
        if (res.user?.id) await loadUserBalance(res.user.id);
      } else {
        persistSession(undefined);
        setUser(null);
        setBalance(null);
      }
    } catch (err) {
      console.error('Failed to initialize user session:', err);
    } finally {
      setLoading(false);
    }
  };

  const loginWithTelegramWidget = async (widgetData: any) => {
    setLoading(true);
    try {
      const referralCode = getReferralParam();
      const res = await api.authTelegramWidget({ widgetData, referralCode });
      persistSession(res.sessionToken);
      setUser(res.user);
      setAuthMode('telegram_widget');
      if (res.user?.id) await loadUserBalance(res.user.id);
    } finally {
      setLoading(false);
    }
  };

  const loginWithAdminPasscode = async (passcode: string) => {
    setLoading(true);
    try {
      const res = await api.adminLogin(passcode);
      persistSession(res.sessionToken);
      setUser(res.user);
      setAuthMode('admin_passcode');
      if (res.user?.id) await loadUserBalance(res.user.id);
    } finally {
      setLoading(false);
    }
  };

  const logoutToDemo = async () => {
    persistSession(undefined);
    await initAuth({ telegramId: '987654321', username: 'alex_web3', firstName: 'Alex' });
  };

  const logout = async () => {
    persistSession(undefined);
    if (authConfig.demoModeEnabled) {
      await initAuth({ telegramId: '987654321', username: 'alex_web3', firstName: 'Alex' });
    } else {
      setUser(null);
      setBalance(null);
      setAuthMode('telegram_widget');
    }
  };

  const refreshAuthConfig = async () => {
    try {
      const cfg = await api.getAuthConfig();
      setAuthConfig(cfg);
    } catch {
      // Ignore config refresh failure
    }
  };

  const refreshUser = async () => {
    if (!user?.id) return;
    try {
      const prof = await api.getUserProfile(user.id);
      setUser(prof.user);
      await loadUserBalance(user.id);
    } catch (err) {
      console.error('Failed to refresh user:', err);
    }
  };

  const switchUser = async (mockData: { telegramId: string; username: string; firstName: string }) => {
    await initAuth(mockData);
  };

  useEffect(() => {
    initAuth();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        balance,
        loading,
        refreshUser,
        refreshAuthConfig,
        switchUser,
        loginWithTelegramWidget,
        loginWithAdminPasscode,
        logoutToDemo,
        logout,
        showLoginModal,
        setShowLoginModal,
        loginModalDefaultPasscode,
        openLoginModal,
        isTelegram,
        authMode,
        authConfig,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
