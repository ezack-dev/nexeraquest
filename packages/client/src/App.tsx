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

  return (
    <div className="min-h-screen bg-[#0A0B0E] text-zinc-100 flex flex-col font-sans">
      <Navbar currentSurface={standaloneMonitor ? 'admin' : surface} setSurface={handleSetSurface} />
      <main className="flex-1">
        {standaloneMonitor ? (
          <MonitorView onBackToApp={() => handleSetSurface('miniapp')} />
        ) : (adminRouteActive || surface === 'admin') && !user?.isAdmin ? (
          <div className="max-w-md mx-auto px-4 py-12">
            <div className="p-6 bg-[#13151B] border border-white/[0.08] rounded-2xl space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#3390EC]/15 border border-[#3390EC]/25 text-[#3390EC] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-base font-semibold text-white">Admin Access</h1>
                  <p className="text-xs text-zinc-400">
                    Sign in with an authorized Telegram Admin account or enter your Admin Passcode.
                  </p>
                </div>
              </div>

              {loading ? (
                <p className="text-xs text-zinc-500">Checking session...</p>
              ) : (
                <>
                  {authConfig.adminPasscodeEnabled ? (
                    <AdminPasscodeForm />
                  ) : (
                    <div className="p-3 bg-[#0E1015] border border-white/[0.07] rounded-xl text-xs text-zinc-400 leading-relaxed">
                      <span className="font-mono text-zinc-300">ADMIN_PASSCODE</span> is not currently enabled on this server. Sign in using one of your authorized Telegram Admin accounts.
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowLoginModal(true)}
                      className="flex-1 py-2.5 px-3 bg-[#3390EC] hover:bg-[#2481CC] text-white rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Sign in with Telegram</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetSurface('miniapp')}
                      className="py-2.5 px-3 bg-[#191C24] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-200 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 min-h-[40px]"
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
            {surface === 'miniapp' && <MiniAppView />}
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
