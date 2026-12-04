import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { Navbar } from './components/Navbar.js';
import { MiniAppView } from './components/MiniApp/MiniAppView.js';
import { ProjectPortalView } from './components/ProjectPortal/ProjectPortalView.js';
import { AdminConsoleView } from './components/AdminConsole/AdminConsoleView.js';
import { MonitorView } from './components/MonitorView.js';
import { AdminPasscodeForm } from './components/AdminPasscodeForm.js';
import { ArrowLeft, LogIn, ShieldAlert } from 'lucide-react';

const AppShell: React.FC = () => {
  const { user, loading, authConfig, setShowLoginModal } = useAuth();
  const [surface, setSurface] = useState<'miniapp' | 'portal' | 'admin'>(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/admin') {
      return 'admin';
    }
    return 'miniapp';
  });
  const [miniAppTab, setMiniAppTab] = useState<'discover' | 'tasks' | 'wallet' | 'profile'>('discover');
  const [standaloneMonitor, setStandaloneMonitor] = useState<boolean>(() => {
    return typeof window !== 'undefined' && window.location.pathname === '/monitor';
  });
  const [adminRouteActive, setAdminRouteActive] = useState<boolean>(() => {
    return typeof window !== 'undefined' && window.location.pathname === '/admin';
  });

  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      setStandaloneMonitor(path === '/monitor');
      const isAdminPath = path === '/admin';
      setAdminRouteActive(isAdminPath);
      if (isAdminPath) setSurface('admin');
      else if (path === '/') setSurface('miniapp');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!adminRouteActive && !user?.isAdmin && surface !== 'miniapp') {
      setSurface('miniapp');
    }
  }, [adminRouteActive, user?.isAdmin, surface]);

  const handleSetSurface = (next: 'miniapp' | 'portal' | 'admin') => {
    setStandaloneMonitor(false);
    setAdminRouteActive(false);
    setSurface(user?.isAdmin ? next : 'miniapp');
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
  };

  const handleOpenWallet = () => {
    setStandaloneMonitor(false);
    setAdminRouteActive(false);
    setSurface('miniapp');
    setMiniAppTab('wallet');
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
  };

  const handleOpenDiscover = () => {
    handleSetSurface('miniapp');
    setMiniAppTab('discover');
  };

  return (
    <div className="min-h-screen nq-canvas text-slate-100 flex flex-col font-sans">
      <Navbar
        currentSurface={standaloneMonitor ? 'admin' : surface}
        setSurface={handleSetSurface}
        onOpenWallet={handleOpenWallet}
        onOpenBrand={handleOpenDiscover}
      />
      <main className="flex-1">
        {standaloneMonitor ? (
          <MonitorView onBackToApp={() => handleSetSurface('miniapp')} />
        ) : (adminRouteActive || surface === 'admin') && !user?.isAdmin ? (
          <div className="max-w-md mx-auto px-4 py-12">
            <div className="p-6 nq-card rounded-2xl space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#2D8CFF]/15 border border-[#2D8CFF]/30 text-[#38BDF8] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-base font-display font-semibold text-white">Admin Access</h1>
                  <p className="text-xs text-slate-400">
                    Sign in with an authorized Telegram Admin account or enter your Admin Passcode.
                  </p>
                </div>
              </div>

              {loading ? (
                <p className="text-xs text-slate-500">Checking session...</p>
              ) : (
                <>
                  {authConfig.adminPasscodeEnabled ? (
                    <AdminPasscodeForm />
                  ) : (
                    <div className="p-3.5 nq-inset rounded-xl text-xs text-slate-400 leading-relaxed">
                      <span className="font-mono text-slate-200">ADMIN_PASSCODE</span> is not currently enabled on this server. Sign in using one of your authorized Telegram Admin accounts.
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowLoginModal(true)}
                      className="flex-1 py-2.5 px-3 nq-btn-primary rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Sign in with Telegram</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetSurface('miniapp')}
                      className="py-2.5 px-3 nq-btn-secondary rounded-xl text-xs font-medium inline-flex items-center gap-1.5 min-h-[40px]"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Quests</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          <>
            {surface === 'miniapp' && (
              <MiniAppView activeTab={miniAppTab} onTabChange={setMiniAppTab} />
            )}
            {surface === 'portal' && user?.isAdmin && <ProjectPortalView />}
            {surface === 'admin' && user?.isAdmin && <AdminConsoleView />}
          </>
        )}
      </main>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
};
