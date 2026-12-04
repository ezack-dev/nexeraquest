import React, { useState } from 'react';
import { DiscoverTab } from './DiscoverTab.js';
import { MyTasksTab } from './MyTasksTab.js';
import { WalletTab } from './WalletTab.js';
import { ProfileTab } from './ProfileTab.js';
import { Compass, CheckCircle2, Wallet, User } from 'lucide-react';

type MiniAppTabId = 'discover' | 'tasks' | 'wallet' | 'profile';

interface MiniAppViewProps {
  activeTab?: MiniAppTabId;
  onTabChange?: (tab: MiniAppTabId) => void;
}

export const MiniAppView: React.FC<MiniAppViewProps> = ({
  activeTab: controlledTab,
  onTabChange,
}) => {
  const [internalTab, setInternalTab] = useState<MiniAppTabId>('discover');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (next: MiniAppTabId) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const navItems = [
    { id: 'discover' as const, label: 'Discover', icon: Compass },
    { id: 'tasks' as const, label: 'My Quests', icon: CheckCircle2 },
    { id: 'wallet' as const, label: 'Wallet', icon: Wallet },
    { id: 'profile' as const, label: 'Profile', icon: User },
  ];

  return (
    <div className="max-w-6xl mx-auto min-h-[calc(100vh-5rem)] flex flex-col px-4 sm:px-6 pt-4 sm:pt-6 pb-28">
      <div className="flex-1">
        {activeTab === 'discover' && <DiscoverTab />}
        {activeTab === 'tasks' && <MyTasksTab />}
        {activeTab === 'wallet' && <WalletTab />}
        {activeTab === 'profile' && <ProfileTab />}
      </div>

      {/* Floating Glass Protocol Dock */}
      <nav
        aria-label="Contributor navigation"
        className="fixed bottom-3 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-md z-30 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 gap-1 p-1.5 rounded-2xl bg-[#0D1119]/90 backdrop-blur-2xl border border-white/[0.1] shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)]">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 py-2 rounded-xl transition-all min-h-[48px] ${
                  active
                    ? 'bg-[#2D8CFF]/14 text-white border border-[#2D8CFF]/30 shadow-[inset_0_1px_0_rgba(125,194,255,0.18)]'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Icon className={`w-[18px] h-[18px] ${active ? 'text-[#38BDF8]' : ''}`} />
                <span className="text-[11px] font-medium tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
