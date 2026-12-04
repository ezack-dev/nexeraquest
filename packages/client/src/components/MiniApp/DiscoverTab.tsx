import React, { useState, useEffect, useMemo } from 'react';
import { Campaign, TaskInstance } from '../../types.js';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.js';
import { QuestModal } from './QuestModal.js';
import { CampaignBanner } from '../common/CampaignBanner.js';
import { formatProofMethodList, parseCategories } from '../../utils/campaignMeta.js';
import {
  Search,
  CheckCircle2,
  Clock,
  ChevronRight,
  X,
  MessageSquare,
  Share2,
  UserPlus,
  FlaskConical,
  Palette,
  Coins,
  Sparkles,
} from 'lucide-react';

function getCategoryIcon(category: string) {
  const primary = parseCategories(category)[0];
  switch (primary) {
    case 'COMMUNITY':
      return MessageSquare;
    case 'SOCIAL':
      return Share2;
    case 'GROWTH':
      return UserPlus;
    case 'TESTING':
      return FlaskConical;
    case 'CREATIVE':
      return Palette;
    default:
      return MessageSquare;
  }
}

export const DiscoverTab: React.FC = () => {
  const { user } = useAuth();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [userTasks, setUserTasks] = useState<TaskInstance[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedProofType, setSelectedProofType] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'newest' | 'reward_desc' | 'spots_desc'>('newest');
  const [search, setSearch] = useState<string>('');
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);

  const categories = [
    { id: 'ALL', label: 'All Quests' },
    { id: 'COMMUNITY', label: 'Community' },
    { id: 'SOCIAL', label: 'Social' },
    { id: 'GROWTH', label: 'Growth' },
    { id: 'TESTING', label: 'Testing' },
    { id: 'CREATIVE', label: 'Creative' },
  ];

  const proofMethods = [
    { id: 'ALL', label: 'All Methods' },
    { id: 'AUTOMATIC_MEMBERSHIP', label: 'Telegram Auto' },
    { id: 'LINK_SUBMISSION', label: 'Link Proof' },
    { id: 'SCREENSHOT_UPLOAD', label: 'Screenshot' },
    { id: 'TEXT_RESPONSE', label: 'Feedback' },
  ];

  const fetchFeed = async () => {
    try {
      setLoading(true);
      const [campData, taskData] = await Promise.all([
        api.getCampaigns(selectedCategory, search, undefined, undefined, undefined, selectedProofType, sortBy),
        user?.id ? api.getUserTasks(user.id).catch(() => []) : Promise.resolve([]),
      ]);
      setCampaigns(campData);
      setUserTasks(taskData);
      setSelectedCampaign((prev) => {
        if (!prev) return null;
        return (
          campData.find((c: Campaign) => c.id === prev.id) ||
          (selectedCategory === 'ALL' && selectedProofType === 'ALL' && !search ? null : prev)
        );
      });
    } catch (err) {
      console.error('Failed to load campaigns:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchFeed();
    }, search ? 180 : 0);
    return () => window.clearTimeout(timer);
  }, [selectedCategory, selectedProofType, sortBy, search, user?.id]);

  const userTaskByCampaign = useMemo(() => {
    const map = new Map<string, TaskInstance>();
    for (const t of userTasks) {
      if (!map.has(t.campaignId)) {
        map.set(t.campaignId, t);
      }
    }
    return map;
  }, [userTasks]);

  const remainingPoolTotal = useMemo(() => {
    return campaigns.reduce((sum, camp) => {
      const used = Math.max(camp.completedSlots, camp.reservedSlots ?? camp.completedSlots);
      const left = Math.max(0, camp.targetSlots - used);
      return sum + left * camp.rewardPerAction;
    }, 0);
  }, [campaigns]);

  return (
    <div className="space-y-5">
      {/* Protocol Quest Board Web3 Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-[#38BDF8]/20 bg-gradient-to-br from-[#0A162E] via-[#0B172F] to-[#060A13] p-4 sm:p-5 shadow-[0_20px_50px_-24px_rgba(45,140,255,0.4)]">
        <div
          className="pointer-events-none absolute inset-0 opacity-35"
          style={{
            backgroundImage: 'radial-gradient(rgba(125,211,252,0.16) 1px, transparent 1px)',
            backgroundSize: '18px 18px',
          }}
        />
        <div className="pointer-events-none absolute -top-14 -right-10 w-48 h-48 rounded-full bg-[#2D8CFF]/22 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-10 w-44 h-44 rounded-full bg-[#20E3B2]/18 blur-3xl" />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#20E3B2]/12 border border-[#20E3B2]/25 text-[10px] font-semibold tracking-wider text-[#5EEAD4] uppercase">
              <Sparkles className="w-3 h-3 text-[#20E3B2]" />
              <span>Escrow-Backed Web3 Bounties</span>
            </span>
            <h1 className="text-xl sm:text-2xl font-display font-bold text-white tracking-[-0.03em]">
              Quest Board
            </h1>
            <p className="text-[13px] text-slate-300/85">
              Complete verified protocol tasks to earn instant escrow-backed USDT
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#060A14]/75 backdrop-blur-md border border-white/[0.1] text-xs font-medium text-slate-200 tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-[#20E3B2]" />
              <span className="font-mono">{campaigns.length}</span>
              <span className="text-slate-400">Live</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl nq-reward-pill text-xs font-mono font-semibold tabular-nums">
              <Coins className="w-3.5 h-3.5 text-[#20E3B2]" />
              <span>${remainingPoolTotal.toFixed(0)} Pool</span>
            </span>
          </div>
        </div>
      </div>

      {/* Search & Category Controls */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5 items-center">
          <div className="relative">
            <label htmlFor="quest-search" className="sr-only">
              Search campaigns by project or task
            </label>
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="quest-search"
              name="questSearch"
              type="text"
              placeholder="Search protocols, sponsors, or tasks..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-[42px] pl-10 pr-9 nq-inset rounded-xl text-[13px] text-slate-100 placeholder-slate-500 focus:outline-none focus:border-[#38BDF8] transition"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white rounded-md"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div>
            <label htmlFor="quest-sort" className="sr-only">
              Sort quests
            </label>
            <select
              id="quest-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'reward_desc' | 'spots_desc')}
              className="w-full sm:w-auto h-[42px] nq-inset rounded-xl px-3.5 text-[13px] text-slate-200 focus:outline-none focus:border-[#38BDF8] transition"
            >
              <option value="newest">Newest First</option>
              <option value="reward_desc">Highest Reward</option>
              <option value="spots_desc">Most Spots Left</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5" role="group" aria-label="Campaign categories">
          {categories.map((c) => {
            const active = selectedCategory === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCategory(c.id)}
                className={`h-8 px-3 rounded-xl text-xs font-medium transition-all border shrink-0 inline-flex items-center ${active
                    ? 'bg-[#2D8CFF]/15 text-white border-[#2D8CFF]/40 shadow-[inset_0_1px_0_rgba(125,194,255,0.2)] font-semibold'
                    : 'bg-[#0E1118]/90 text-slate-400 border-white/[0.07] hover:text-slate-200 hover:border-white/[0.15]'
                  }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5" role="group" aria-label="Verification methods">
          {proofMethods.map((m) => {
            const active = selectedProofType === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedProofType(m.id)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-medium transition-all border shrink-0 inline-flex items-center ${active
                    ? 'bg-[#20E3B2]/15 text-[#34F5BE] border-[#20E3B2]/35'
                    : 'bg-transparent text-slate-500 border-white/[0.06] hover:text-slate-300'
                  }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Quest Grid */}
      {loading ? (
        <div className="py-16 text-center text-[13px] text-slate-500">Loading active quests...</div>
      ) : campaigns.length === 0 ? (
        <div className="py-14 px-6 text-center nq-card rounded-2xl space-y-2.5">
          <p className="text-sm font-display font-semibold text-slate-200">No active quests found</p>
          <p className="text-xs text-slate-400">
            Try resetting your category, verification method, or search filters.
          </p>
          {(selectedCategory !== 'ALL' || selectedProofType !== 'ALL' || search) && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('ALL');
                setSelectedProofType('ALL');
                setSortBy('newest');
                setSearch('');
              }}
              className="nq-btn-secondary px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {campaigns.map((camp) => {
            const usedSlots = Math.max(camp.completedSlots, camp.reservedSlots ?? camp.completedSlots);
            const fillPct = Math.min(100, (usedSlots / camp.targetSlots) * 100);
            const slotsLeft = Math.max(0, camp.targetSlots - usedSlots);
            const CategoryIcon = getCategoryIcon(camp.category);
            const existingTask = userTaskByCampaign.get(camp.id);

            return (
              <button
                type="button"
                key={camp.id}
                onClick={() => setSelectedCampaign(camp)}
                className="w-full h-full text-left group overflow-hidden nq-card-interactive rounded-2xl cursor-pointer flex flex-col"
              >
                <CampaignBanner
                  bannerUrl={camp.bannerUrl}
                  category={camp.category}
                  sponsorName={camp.project?.name || 'Verified Sponsor'}
                  title={camp.title}
                  heightClass="h-28"
                  roundedClass="rounded-none"
                  className="w-full border-x-0 border-t-0 border-b border-white/[0.08] shrink-0"
                  topRight={
                    <span className="px-2.5 py-1 rounded-xl nq-reward-pill font-mono font-semibold text-xs tabular-nums whitespace-nowrap">
                      +{camp.rewardPerAction.toFixed(2)} USDT
                    </span>
                  }
                  bottomLeft={
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-200/95">
                      <CategoryIcon className="w-3 h-3 text-[#38BDF8] shrink-0" />
                      <span className="truncate">{formatProofMethodList(camp.proofType)}</span>
                    </span>
                  }
                />

                <div className="p-4 sm:p-5 w-full flex-1 flex flex-col justify-between">
                  <div>
                    {/* Title & Description */}
                    <h2 className="font-display text-[15px] font-semibold text-white tracking-[-0.02em] leading-snug break-words">
                      {camp.title}
                    </h2>
                    <p className="text-[13px] text-slate-400 mt-1.5 line-clamp-2 leading-relaxed">
                      {camp.description}
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/[0.06] space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        {existingTask?.status === 'APPROVED' ? (
                          <span className="inline-flex items-center gap-1.5 text-[#34F5BE] font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Completed</span>
                          </span>
                        ) : existingTask?.status === 'SUBMITTED' ? (
                          <span className="inline-flex items-center gap-1.5 text-[#38BDF8] font-medium">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>Pending Review</span>
                          </span>
                        ) : existingTask?.status === 'STARTED' ? (
                          <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>In Progress</span>
                          </span>
                        ) : slotsLeft === 0 && (camp.pendingReviewSlots || 0) > 0 ? (
                          <span className="text-slate-400 font-mono text-[11px] tabular-nums">
                            0 / {camp.targetSlots} left · {camp.pendingReviewSlots} in review
                          </span>
                        ) : (
                          <span className="text-slate-400 font-mono text-[11px] tabular-nums">
                            {slotsLeft} / {camp.targetSlots} spots left
                          </span>
                        )}
                      </div>

                      <span className="inline-flex items-center gap-0.5 text-slate-400 group-hover:text-[#38BDF8] font-medium shrink-0 transition">
                        <span>{existingTask?.status === 'APPROVED' ? 'Receipt' : 'Open'}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </div>

                    {/* Subtle Azure-Mint Completion Track */}
                    <div className="w-full bg-white/[0.05] h-1 rounded-full overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-[#2D8CFF] to-[#20E3B2] h-full rounded-full transition-all"
                        style={{ width: `${fillPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Quest Modal */}
      {selectedCampaign && (
        <QuestModal
          campaign={selectedCampaign}
          existingTask={userTaskByCampaign.get(selectedCampaign.id)}
          onClose={() => setSelectedCampaign(null)}
          onComplete={() => {
            fetchFeed();
          }}
        />
      )}
    </div>
  );
};
