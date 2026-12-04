import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.js';
import { TelegramLoginModal } from './TelegramLoginModal.js';
import { UserAvatar } from './UserAvatar.js';
import {
  Shield,
  Compass,
  Building2,
  ShieldAlert,
  Wallet,
  ChevronDown,
  Check,
  LogIn,
  LogOut,
  KeyRound,
} from 'lucide-react';

interface NavbarProps {
  currentSurface: 'miniapp' | 'portal' | 'admin';
  setSurface: (surface: 'miniapp' | 'portal' | 'admin') => void;
  onOpenWallet?: () => void;
  onOpenBrand?: () => void;
}

const NexeraLogo: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-[19px] h-[19px]" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="nqHexGrad" x1="4" y1="2.5" x2="20" y2="21.5" gradientUnits="userSpaceOnUse">
        <stop stopColor="#38BDF8" />
        <stop offset="1" stopColor="#2D8CFF" />
      </linearGradient>
    </defs>
    <path
      d="M12 2.5L20 7.1V16.9L12 21.5L4 16.9V7.1L12 2.5Z"
      stroke="url(#nqHexGrad)"
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
    <path
      d="M8.75 14.75V9.25L15.25 14.75V9.25"
      stroke="#F8FAFC"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const Navbar: React.FC<NavbarProps> = ({
  currentSurface,
  setSurface,
  onOpenWallet,
  onOpenBrand,
}) => {
  const {
    user,
    balance,
    switchUser,
    logoutToDemo,
    logout,
    authMode,
    authConfig,
    showLoginModal,
    setShowLoginModal,
    loginModalDefaultPasscode,
    openLoginModal,
  } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, []);

  const isAdmin = Boolean(user?.isAdmin);

  const surfaceTabs = [
    { id: 'miniapp' as const, label: 'Quests', fullLabel: 'Quest App', icon: Compass },
    { id: 'portal' as const, label: 'Sponsors', fullLabel: 'Campaigns', icon: Building2 },
    { id: 'admin' as const, label: 'Admin', fullLabel: 'Admin Ops', icon: ShieldAlert },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 bg-[#06070B]/88 backdrop-blur-2xl border-b border-white/[0.08]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          {/* Primary Bar */}
          <div className="flex items-center justify-between h-14 sm:h-[60px] gap-2.5">
            {/* Brand */}
            <button
              type="button"
              onClick={() => (onOpenBrand ? onOpenBrand() : setSurface('miniapp'))}
              className="flex items-center gap-2 text-left focus:outline-none shrink-0 group min-w-0"
            >
              <div className="w-8 h-8 rounded-xl nq-card flex items-center justify-center group-hover:border-[#38BDF8]/40 transition shrink-0">
                <NexeraLogo />
              </div>
              <div className="leading-tight">
                <span className="font-display font-bold text-[14px] sm:text-[15px] tracking-[-0.03em] text-white block">
                  Nexera<span className="text-[#38BDF8]">Quest</span>
                </span>
              </div>
            </button>

            {/* Desktop Admin Workspace Switcher */}
            {isAdmin && (
              <nav
                aria-label="Workspace surface"
                className="hidden md:flex items-center p-1 nq-inset rounded-xl gap-1"
              >
                {surfaceTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = currentSurface === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSurface(tab.id)}
                      className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[13px] font-medium transition-all ${
                        active
                          ? 'bg-[#2D8CFF]/18 text-white border border-[#2D8CFF]/35 shadow-[inset_0_1px_0_rgba(125,194,255,0.2)] font-semibold'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#38BDF8]' : ''}`} />
                      <span>{tab.fullLabel}</span>
                    </button>
                  );
                })}
              </nav>
            )}

            {/* Account & Balance Summary */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
              {user && (
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => onOpenWallet?.()}
                    title="Open Treasury Wallet"
                    aria-label="Open Treasury Wallet"
                    className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 nq-reward-pill rounded-xl font-mono font-semibold tabular-nums h-9 hover:brightness-110 transition cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5 text-[#20E3B2] shrink-0" />
                    <span className="text-[12px]">${balance?.available?.toFixed(2) ?? '0.00'}</span>
                    <span className="hidden sm:inline text-[#34F5BE]/75 text-[10px]">USDT</span>
                  </button>

                  <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 nq-card rounded-xl text-slate-200 text-xs tabular-nums h-9">
                    <Shield className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                    <span className="font-mono text-[12px]">{user.trustScore}/100</span>
                  </div>
                </div>
              )}

              {!user ? (
                <button
                  type="button"
                  onClick={() => setShowLoginModal(true)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 nq-btn-primary rounded-xl text-xs font-semibold h-9"
                >
                  <LogIn className="w-3.5 h-3.5 shrink-0" />
                  <span>Sign in</span>
                </button>
              ) : (
                <div className="relative" ref={menuRef}>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((prev) => !prev)}
                    aria-expanded={menuOpen}
                    aria-haspopup="menu"
                    className="flex items-center gap-1.5 pl-1.5 pr-2 sm:pr-2.5 py-1 nq-card hover:border-white/[0.16] rounded-xl text-xs text-slate-200 transition h-9"
                  >
                    <UserAvatar
                      user={user}
                      sizeClass="w-6 h-6"
                      roundedClass="rounded-lg"
                      textClass="text-[10px]"
                    />
                    <span className="font-medium max-w-[92px] sm:max-w-[140px] truncate">
                      @{user.username || 'user'}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-slate-500 transition-transform shrink-0 ${menuOpen ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {menuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 mt-2 w-64 bg-[#0E121B]/95 backdrop-blur-2xl border border-white/[0.12] rounded-2xl shadow-[0_24px_48px_-12px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.08)] p-1.5 z-50"
                    >
                      <div className="px-2.5 py-2 mb-1.5 flex items-center gap-2.5 nq-inset rounded-xl">
                        <UserAvatar
                          user={user}
                          sizeClass="w-8 h-8"
                          roundedClass="rounded-lg"
                          textClass="text-xs"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-display font-semibold text-white truncate">
                            {[user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || 'Contributor'}
                          </p>
                          <p className="text-[11px] text-slate-400 font-mono truncate">
                            @{user.username || 'user'}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                            authMode === 'demo'
                              ? 'bg-white/[0.06] text-slate-400'
                              : 'bg-[#2D8CFF]/15 text-[#38BDF8] border border-[#2D8CFF]/25'
                          }`}
                        >
                          {authMode === 'telegram_miniapp'
                            ? 'Mini App'
                            : authMode === 'telegram_widget'
                            ? 'Verified'
                            : authMode === 'admin_passcode'
                            ? 'Admin'
                            : isAdmin
                            ? 'Admin Demo'
                            : 'Sandbox'}
                        </span>
                      </div>

                      {authMode === 'demo' && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            setShowLoginModal(true);
                          }}
                          className="w-full text-left px-2.5 py-2 mb-1 rounded-xl text-xs nq-btn-primary font-semibold flex items-center justify-center gap-2"
                        >
                          <LogIn className="w-3.5 h-3.5 shrink-0" />
                          <span>Sign in with Telegram</span>
                        </button>
                      )}

                      {!isAdmin && authConfig.adminPasscodeEnabled && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            openLoginModal({ focusPasscode: true });
                          }}
                          className="w-full text-left px-2.5 py-2 mb-1 rounded-xl text-xs hover:bg-white/[0.06] text-slate-200 font-medium flex items-center gap-2"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                          <span>Admin Passcode Sign-In</span>
                        </button>
                      )}

                      {(authMode === 'telegram_widget' || authMode === 'admin_passcode') && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            if (authConfig.demoModeEnabled) {
                              logoutToDemo();
                            } else {
                              logout();
                            }
                            setMenuOpen(false);
                          }}
                          className="w-full text-left px-2.5 py-2 mb-1 rounded-xl text-xs hover:bg-white/[0.06] text-slate-300 font-medium flex items-center gap-2"
                        >
                          <LogOut className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {authConfig.demoModeEnabled ? 'Return to Preview Account' : 'Sign out'}
                          </span>
                        </button>
                      )}

                      {authConfig.demoModeEnabled && (
                        <>
                          <div className="my-1 border-t border-white/[0.07]" />
                          <p className="text-[11px] font-medium text-slate-500 px-2.5 py-1">
                            Switch Preview Account
                          </p>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              switchUser({ telegramId: '987654321', username: 'alex_web3', firstName: 'Alex' });
                              setMenuOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-xl text-xs hover:bg-white/[0.06] text-slate-200 flex items-center justify-between"
                          >
                            <span className="flex items-center gap-1.5">
                              {authMode === 'demo' && user?.username === 'alex_web3' && (
                                <Check className="w-3.5 h-3.5 text-[#38BDF8]" />
                              )}
                              <span>@alex_web3</span>
                            </span>
                            <span className="text-[11px] text-slate-400 font-mono tabular-nums">Pioneer</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              switchUser({ telegramId: '123456789', username: 'cryptosam', firstName: 'Sam' });
                              setMenuOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-xl text-xs hover:bg-white/[0.06] text-slate-200 flex items-center justify-between"
                          >
                            <span className="flex items-center gap-1.5">
                              {authMode === 'demo' && user?.username === 'cryptosam' && (
                                <Check className="w-3.5 h-3.5 text-[#38BDF8]" />
                              )}
                              <span>@cryptosam</span>
                            </span>
                            <span className="text-[11px] text-slate-400 font-mono tabular-nums">Member</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              switchUser({ telegramId: 'demo_admin', username: 'admin_preview', firstName: 'Admin' });
                              setMenuOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-xl text-xs hover:bg-white/[0.06] text-slate-200 flex items-center justify-between"
                          >
                            <span className="flex items-center gap-1.5">
                              {authMode === 'demo' && user?.telegramId === 'demo_admin' && (
                                <Check className="w-3.5 h-3.5 text-[#38BDF8]" />
                              )}
                              <span>@admin_preview</span>
                            </span>
                            <span className="text-[11px] text-[#38BDF8] font-mono tabular-nums">Admin</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              switchUser({
                                telegramId: `user_${Date.now()}`,
                                username: `contributor_${Math.floor(Math.random() * 900 + 100)}`,
                                firstName: 'New',
                              });
                              setMenuOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-xl text-xs hover:bg-white/[0.06] text-[#38BDF8] font-medium"
                          >
                            + New Contributor Account
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Mobile Segmented Admin Dock */}
          {isAdmin && (
            <div className="md:hidden pb-2.5">
              <nav
                aria-label="Mobile workspace surface"
                className="grid grid-cols-3 gap-1 p-1 nq-inset rounded-xl"
              >
                {surfaceTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = currentSurface === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSurface(tab.id)}
                      className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition-all min-h-[34px] ${
                        active
                          ? 'bg-[#2D8CFF]/18 text-white border border-[#2D8CFF]/35 shadow-[inset_0_1px_0_rgba(125,194,255,0.2)] font-semibold'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#38BDF8]' : ''}`} />
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          )}
        </div>
      </header>

      {showLoginModal && (
        <TelegramLoginModal
          defaultShowPasscode={loginModalDefaultPasscode}
          onClose={() => setShowLoginModal(false)}
        />
      )}
    </>
  );
};
