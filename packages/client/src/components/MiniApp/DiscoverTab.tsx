import React, { useState, useEffect, useMemo } from 'react';
import { Campaign, TaskInstance } from '../../types.js';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.js';
import { QuestModal } from './QuestModal.js';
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
} from 'lucide-react';

function getSponsorStyle(name?: string) {
  const label = name || 'Sponsor';
  const initials = label
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const styles = [
    'bg-sky-500/15 text-sky-300 border-sky-400/25',
    'bg-teal-500/15 text-teal-300 border-teal-400/25',
    'bg-indigo-500/15 text-indigo-300 border-indigo-400/25',
    'bg-amber-500/15 text-amber-300 border-amber-400/25',
  ];
  let hash = 0;
  for (let i = 0; i < label.length; i++) hash = (hash + label.charCodeAt(i)) % styles.length;
  return { initials: initials || 'NQ', badgeClass: styles[hash] };
}

function getCategoryIcon(category: string) {
  switch (category) {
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

function getProofBadgeLabel(proofType: string): string {
  switch (proofType) {
    case 'AUTOMATIC_MEMBERSHIP':
      return 'Telegram Verify';
    case 'LINK_SUBMISSION':
      return 'Link Proof';
    case 'SCREENSHOT_UPLOAD':
      return 'Screenshot';
    case 'TEXT_RESPONSE':
      return 'Feedback';
    default:
      return 'Proof';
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
        return campData.find((c: Campaign) => c.id === prev.id) || prev;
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
      {/* Protocol Quest Board Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-white tracking-[-0.03em]">
            Quest Board
          </h1>
          <p className="text-[13px] text-slate-400 mt-0.5">
            Complete verified protocol tasks to earn escrow-backed USDT
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl nq-card text-xs font-medium text-slate-200 tabular-nums">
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

      {/* Search & Category Controls */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1">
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
              className="w-full pl-10 pr-9 py-2.5 nq-inset rounded-xl text-[13px] text-slate-100 placeholder-slate-500 focus:outline-none focus:border-[#38BDF8] transition"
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

          <div className="shrink-0">
            <label htmlFor="quest-sort" className="sr-only">
              Sort quests
            </label>
            <select
              id="quest-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'reward_desc' | 'spots_desc')}
              className="w-full sm:w-auto nq-inset rounded-xl px-3.5 py-2.5 text-[13px] text-slate-200 focus:outline-none focus:border-[#38BDF8] transition"
            >
              <option value="newest">Newest First</option>
              <option value="reward_desc">Highest Reward</option>
              <option value="spots_desc">Most Spots Left</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Campaign categories">
          {categories.map((c) => {
            const active = selectedCategory === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCategory(c.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all border ${
                  active
                    ? 'bg-[#2D8CFF]/15 text-white border-[#2D8CFF]/40 shadow-[inset_0_1px_0_rgba(125,194,255,0.2)] font-semibold'
                    : 'bg-[#0E1118]/90 text-slate-400 border-white/[0.07] hover:text-slate-200 hover:border-white/[0.15]'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Verification methods">
          {proofMethods.map((m) => {
            const active = selectedProofType === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedProofType(m.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all border ${
                  active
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {campaigns.map((camp) => {
            const usedSlots = Math.max(camp.completedSlots, camp.reservedSlots ?? camp.completedSlots);
            const fillPct = Math.min(100, (usedSlots / camp.targetSlots) * 100);
            const slotsLeft = Math.max(0, camp.targetSlots - usedSlots);
            const sponsor = getSponsorStyle(camp.project?.name);
            const CategoryIcon = getCategoryIcon(camp.category);
            const existingTask = userTaskByCampaign.get(camp.id);

            return (
              <button
                type="button"
                key={camp.id}
                onClick={() => setSelectedCampaign(camp)}
                className="w-full text-left group p-4 sm:p-5 nq-card-interactive rounded-2xl cursor-pointer flex flex-col justify-between"
              >
                <div>
                  {/* Top Meta Row + Reward Pill */}
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-lg border text-[10px] font-display font-bold flex items-center justify-center shrink-0 ${sponsor.badgeClass}`}
                      >
                        {sponsor.initials}
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs font-medium text-slate-200 truncate block">
                          {camp.project?.name || 'Verified Sponsor'}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                          <CategoryIcon className="w-3 h-3 text-[#38BDF8]" />
                          <span className="capitalize">{camp.category.toLowerCase()}</span>
                          <span className="text-slate-600">·</span>
                          <span>{getProofBadgeLabel(camp.proofType)}</span>
                        </span>
                      </div>
                    </div>

                    <span className="px-2.5 py-1 rounded-xl nq-reward-pill font-mono font-semibold text-xs tabular-nums whitespace-nowrap shrink-0">
                      +{camp.rewardPerAction.toFixed(2)} USDT
                    </span>
                  </div>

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
