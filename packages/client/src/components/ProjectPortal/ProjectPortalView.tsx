import React, { useState, useEffect } from 'react';
import { Campaign, Project } from '../../types.js';
import { api } from '../../api.js';
import { CreateCampaignModal } from './CreateCampaignModal.js';
import { ExportModal } from './ExportModal.js';
import { CampaignBanner } from '../common/CampaignBanner.js';
import { formatCategoryList } from '../../utils/campaignMeta.js';
import {
  Plus,
  PlusCircle,
  Users,
  ShieldCheck,
  Download,
  CheckCircle2,
  DollarSign,
  Activity,
  AlertCircle,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Pencil,
} from 'lucide-react';

export const ProjectPortalView: React.FC = () => {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PAUSED' | 'CLOSED'>('ALL');
  const [sponsorFilter, setSponsorFilter] = useState<string>('ALL');
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [editTarget, setEditTarget] = useState<Campaign | null>(null);
  const [exportCampaign, setExportCampaign] = useState<Campaign | null>(null);
  const [confirmCloseTarget, setConfirmCloseTarget] = useState<Campaign | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<Campaign | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [topUpTarget, setTopUpTarget] = useState<Campaign | null>(null);
  const [topUpSlotsInput, setTopUpSlotsInput] = useState<string>('25');
  const [toppingUp, setToppingUp] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchCampaigns = async () => {
    try {
      setLoading(true);
      const [data, projList] = await Promise.all([
        api.getCampaigns('ALL', undefined, undefined, 'ALL'),
        api.getProjects(),
      ]);
      setCampaigns(data);
      setProjects(projList);
      setSponsorFilter((prev) =>
        prev !== 'ALL' && !data.some((c: Campaign) => c.projectId === prev) ? 'ALL' : prev
      );
    } catch (err) {
      console.error('Failed to load project campaigns:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCampaigns();
  }, []);

  const executeCloseCampaign = async (camp: Campaign) => {
    try {
      setClosingId(camp.id);
      const res = await api.closeCampaign(camp.id);
      setBanner({ type: 'success', text: res.message });
      setConfirmCloseTarget(null);
      await fetchCampaigns();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to close campaign' });
    } finally {
      setClosingId(null);
    }
  };

  const executeDeleteCampaign = async (camp: Campaign) => {
    try {
      setDeletingId(camp.id);
      const res = await api.deleteCampaign(camp.id);
      setBanner({ type: 'success', text: res.message });
      setConfirmDeleteTarget(null);
      await fetchCampaigns();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to delete campaign' });
    } finally {
      setDeletingId(null);
    }
  };

  const handleTogglePause = async (camp: Campaign) => {
    try {
      setTogglingId(camp.id);
      const res =
        camp.status === 'ACTIVE'
          ? await api.pauseCampaign(camp.id)
          : await api.resumeCampaign(camp.id);
      setBanner({ type: 'success', text: res.message });
      await fetchCampaigns();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to update campaign status' });
    } finally {
      setTogglingId(null);
    }
  };

  const handleTopUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topUpTarget) return;
    const slots = parseInt(topUpSlotsInput, 10);
    if (!Number.isFinite(slots) || slots < 1) {
      setBanner({ type: 'error', text: 'Enter at least 1 additional slot.' });
      return;
    }
    try {
      setToppingUp(true);
      const res = await api.topUpCampaign(topUpTarget.id, slots);
      setBanner({ type: 'success', text: res.message });
      setTopUpTarget(null);
      await fetchCampaigns();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to top up campaign' });
    } finally {
      setToppingUp(false);
    }
  };

  const scopedCampaigns = campaigns.filter(
    (c) => sponsorFilter === 'ALL' || c.projectId === sponsorFilter
  );

  const visibleCampaigns = scopedCampaigns.filter((c) => {
    if (statusFilter === 'ALL') return true;
    return c.status === statusFilter;
  });

  const totalCompletedActions = scopedCampaigns.reduce((sum, c) => sum + c.completedSlots, 0);
  const totalTargetSlots = scopedCampaigns.reduce((sum, c) => sum + c.targetSlots, 0);
  const totalBudgetSpent = scopedCampaigns.reduce(
    (sum, c) => sum + c.completedSlots * c.rewardPerAction,
    0
  );
  const activeEscrowLocked = scopedCampaigns
    .filter((c) => c.status !== 'CLOSED' && c.status !== 'REJECTED')
    .reduce((sum, c) => sum + Math.max(0, (c.targetSlots - c.completedSlots) * c.rewardPerAction), 0);

  const activeSponsorProjects = projects.filter((p) =>
    campaigns.some((c) => c.projectId === p.id)
  );

  const selectedSponsorName =
    sponsorFilter === 'ALL'
      ? ''
      : activeSponsorProjects.find((p) => p.id === sponsorFilter)?.name || '';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-12 space-y-5">
      {/* Web3 Sponsor Studio Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-[#38BDF8]/20 bg-gradient-to-br from-[#0A152C] via-[#0B172F] to-[#070B14] p-5 sm:p-6 shadow-[0_20px_50px_-24px_rgba(45,140,255,0.45)]">
        <div
          className="pointer-events-none absolute inset-0 opacity-35"
          style={{
            backgroundImage: 'radial-gradient(rgba(125,211,252,0.16) 1px, transparent 1px)',
            backgroundSize: '18px 18px',
          }}
        />
        <div className="pointer-events-none absolute -top-16 -right-12 w-56 h-56 rounded-full bg-[#2D8CFF]/22 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 -left-12 w-52 h-52 rounded-full bg-[#20E3B2]/16 blur-3xl" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#38BDF8]/12 border border-[#38BDF8]/30 text-[11px] font-semibold tracking-wide text-[#7DD3FC] uppercase">
                <Sparkles className="w-3 h-3 text-[#38BDF8]" />
                <span>Sponsor Studio · Escrow Live</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.1] text-[11px] font-mono text-slate-300 tabular-nums">
                <span>{activeSponsorProjects.length} Sponsors</span>
                <span className="text-slate-500">·</span>
                <span>{campaigns.length} Campaigns</span>
              </span>
            </div>

            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-[-0.02em]">
                Sponsor Dashboard
              </h1>
              <p className="text-[13px] text-slate-300/85 mt-1 max-w-xl leading-relaxed">
                Post custom quests with rich Web3 banners, fund verified reward pools in USDT, and export participant proofs.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="nq-btn-primary py-2.5 px-5 font-semibold rounded-xl text-[13px] transition flex items-center justify-center gap-1.5 shrink-0 min-h-[44px] shadow-[0_0_24px_-6px_rgba(45,140,255,0.65)]"
          >
            <Plus className="w-4 h-4" />
            <span>New Campaign</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-[13px] ${banner.type === 'success'
              ? 'bg-[#34F5BE]/10 border-[#34F5BE]/25 text-[#34F5BE]'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
            }`}
        >
          <span className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-[#34F5BE] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span className="break-words">{banner.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs text-slate-400 hover:text-white font-medium shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Telemetry KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="nq-card p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Verified Actions</span>
            <Users className="w-4 h-4 text-[#38BDF8] shrink-0" />
          </div>
          <div className="mt-2.5 flex flex-wrap items-baseline gap-1.5">
            <span className="font-display text-xl sm:text-2xl font-bold text-white font-mono tabular-nums">
              {totalCompletedActions}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">/ {totalTargetSlots}</span>
          </div>
        </div>

        <div className="nq-vault-card p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Active Escrow</span>
            <ShieldCheck className="w-4 h-4 text-[#34F5BE] shrink-0" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="font-display text-xl sm:text-2xl font-bold text-[#34F5BE] font-mono tabular-nums">
              ${activeEscrowLocked.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 font-mono">USDT</span>
          </div>
        </div>

        <div className="nq-card p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Paid Out</span>
            <DollarSign className="w-4 h-4 text-amber-400 shrink-0" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="font-display text-xl sm:text-2xl font-bold text-slate-100 font-mono tabular-nums">
              ${totalBudgetSpent.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 font-mono">USDT</span>
          </div>
        </div>

        <div className="nq-card p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Live Campaigns</span>
            <Activity className="w-4 h-4 text-[#38BDF8] shrink-0" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-1.5">
            <span className="font-display text-xl sm:text-2xl font-bold text-white font-mono tabular-nums">
              {scopedCampaigns.filter((c) => c.status === 'ACTIVE').length}
            </span>
            <span className="text-xs text-slate-500">active</span>
          </div>
        </div>
      </div>

      {/* Campaigns List */}
      <div className="nq-card overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.07] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-sm sm:text-base font-bold text-white">Campaigns</h2>
            <div className="flex items-center gap-1 p-1 nq-inset rounded-xl">
              {(['ALL', 'ACTIVE', 'PAUSED', 'CLOSED'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition ${statusFilter === status
                      ? 'bg-gradient-to-r from-[#2D8CFF] to-[#38BDF8] text-[#05070C] font-semibold shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                    }`}
                >
                  {status === 'ALL'
                    ? 'All'
                    : status === 'ACTIVE'
                      ? 'Active'
                      : status === 'PAUSED'
                        ? 'Paused'
                        : 'Closed'}
                </button>
              ))}
            </div>
          </div>

          {activeSponsorProjects.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setSponsorFilter('ALL')}
                className={`px-3 py-1 rounded-full text-[11px] font-medium border transition shrink-0 ${sponsorFilter === 'ALL'
                    ? 'bg-white/[0.1] border-[#38BDF8]/40 text-white'
                    : 'bg-white/[0.03] border-white/[0.07] text-slate-400 hover:text-slate-200'
                  }`}
              >
                All Sponsors
              </button>
              {activeSponsorProjects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSponsorFilter(p.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-medium border transition shrink-0 ${sponsorFilter === p.id
                      ? 'bg-white/[0.1] border-[#38BDF8]/40 text-white'
                      : 'bg-white/[0.03] border-white/[0.07] text-slate-400 hover:text-slate-200'
                    }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-12 text-center text-[13px] text-slate-500">Loading campaigns...</div>
        ) : visibleCampaigns.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-[13px] text-slate-400">
              {campaigns.length === 0
                ? 'No campaigns launched yet. Enter any sponsor brand and publish your first Web3 quest.'
                : 'No campaigns match this filter.'}
            </p>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="nq-btn-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Launch New Campaign</span>
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-white/[0.06]">
              {visibleCampaigns.map((camp) => {
                const fillPct = Math.min(100, (camp.completedSlots / camp.targetSlots) * 100);
                return (
                  <div key={camp.id} className="p-4 space-y-3">
                    <CampaignBanner
                      bannerUrl={camp.bannerUrl}
                      category={camp.category}
                      sponsorName={camp.project?.name || 'Sponsor'}
                      title={camp.title}
                      heightClass="h-24"
                      topRight={
                        <span className="nq-reward-pill text-[11px] font-mono font-semibold tabular-nums px-2.5 py-0.5 rounded-full">
                          ${camp.rewardPerAction.toFixed(2)}
                        </span>
                      }
                      bottomRight={
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold backdrop-blur-md border ${camp.status === 'ACTIVE'
                              ? 'bg-[#34F5BE]/15 text-[#34F5BE] border-[#34F5BE]/30'
                              : camp.status === 'CLOSED'
                                ? 'bg-black/50 text-slate-300 border-white/[0.12]'
                                : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                            }`}
                        >
                          {camp.status}
                        </span>
                      }
                    />

                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-semibold text-white break-words">{camp.title}</h3>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs font-mono text-slate-400 tabular-nums">
                        <span>
                          {camp.completedSlots} / {camp.targetSlots} completed
                        </span>
                        <span>${camp.rewardPool.toFixed(2)} pool</span>
                      </div>
                      <div className="w-full bg-white/[0.06] h-1.5 rounded-full overflow-hidden">
                        <div
                          className="bg-gradient-to-r from-[#2D8CFF] to-[#20E3B2] h-full rounded-full transition-all duration-300"
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setExportCampaign(camp)}
                        className="nq-btn-secondary flex-1 min-w-[calc(50%-0.25rem)] py-2 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                      >
                        <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
                        <span>Export</span>
                      </button>
                      {!['CLOSED', 'REJECTED'].includes(camp.status) && (
                        <button
                          type="button"
                          onClick={() => setEditTarget(camp)}
                          className="nq-btn-secondary flex-1 min-w-[calc(50%-0.25rem)] py-2 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                        >
                          <Pencil className="w-3.5 h-3.5 text-[#38BDF8]" />
                          <span>Edit</span>
                        </button>
                      )}
                      {(camp.status === 'ACTIVE' || camp.status === 'PAUSED') && (
                        <button
                          type="button"
                          disabled={togglingId === camp.id}
                          onClick={() => handleTogglePause(camp)}
                          className="nq-btn-secondary flex-1 min-w-[calc(50%-0.25rem)] py-2 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 min-h-[38px] disabled:opacity-50"
                        >
                          {camp.status === 'ACTIVE' ? (
                            <>
                              <Pause className="w-3.5 h-3.5 text-amber-400" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5 text-[#34F5BE]" />
                              <span>Resume</span>
                            </>
                          )}
                        </button>
                      )}
                      {['ACTIVE', 'PAUSED', 'COMPLETED'].includes(camp.status) && (
                        <button
                          type="button"
                          onClick={() => {
                            setTopUpSlotsInput('25');
                            setTopUpTarget(camp);
                          }}
                          className="nq-btn-secondary flex-1 min-w-[calc(50%-0.25rem)] py-2 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                        >
                          <PlusCircle className="w-3.5 h-3.5 text-[#34F5BE]" />
                          <span>Top Up</span>
                        </button>
                      )}
                      {(camp.status === 'ACTIVE' || camp.status === 'PAUSED') && (
                        <button
                          type="button"
                          onClick={() => setConfirmCloseTarget(camp)}
                          className="flex-1 min-w-[calc(50%-0.25rem)] py-2 px-3 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 rounded-xl text-xs font-medium min-h-[38px] transition-colors"
                        >
                          Close & Refund
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTarget(camp)}
                        className="flex-1 min-w-[calc(50%-0.25rem)] py-2 px-3 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-xl text-xs font-medium min-h-[38px] inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[#07090F] text-slate-400 text-xs border-b border-white/[0.07]">
                  <tr>
                    <th className="p-4 font-medium">Campaign</th>
                    <th className="p-4 font-medium">Category</th>
                    <th className="p-4 font-medium">Reward</th>
                    <th className="p-4 font-medium">Progress</th>
                    <th className="p-4 font-medium">Pool</th>
                    <th className="p-4 font-medium">Status</th>
                    <th className="p-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-slate-300">
                  {visibleCampaigns.map((camp) => {
                    const fillPct = Math.min(100, (camp.completedSlots / camp.targetSlots) * 100);

                    return (
                      <tr key={camp.id} className="hover:bg-white/[0.025] transition-colors">
                        <td className="p-4 max-w-xs">
                          <div className="flex items-center gap-3 min-w-0">
                            <CampaignBanner
                              bannerUrl={camp.bannerUrl}
                              category={camp.category}
                              title={camp.title}
                              showSponsorBadge={false}
                              heightClass="h-10 w-16 shrink-0"
                              roundedClass="rounded-lg"
                              className="opacity-95"
                            />
                            <div className="min-w-0">
                              <div className="font-display font-medium text-white truncate">{camp.title}</div>
                              <div className="text-[11px] text-slate-400 truncate mt-0.5">
                                {camp.project?.name || 'Sponsor'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="p-4 text-xs text-slate-400">
                          {formatCategoryList(camp.category)}
                        </td>
                        <td className="p-4 font-mono font-semibold text-[#34F5BE] tabular-nums">
                          {camp.rewardPerAction.toFixed(2)} USDT
                        </td>
                        <td className="p-4">
                          <div className="space-y-1.5 w-32">
                            <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                              <span>{camp.completedSlots}</span>
                              <span>{camp.targetSlots}</span>
                            </div>
                            <div className="w-full bg-white/[0.06] h-1.5 rounded-full overflow-hidden">
                              <div
                                className="bg-gradient-to-r from-[#2D8CFF] to-[#20E3B2] h-full rounded-full transition-all duration-300"
                                style={{ width: `${fillPct}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="p-4 font-mono text-slate-200 tabular-nums">
                          ${camp.rewardPool.toFixed(2)}
                        </td>
                        <td className="p-4">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${camp.status === 'ACTIVE'
                                ? 'bg-[#34F5BE]/10 text-[#34F5BE] border-[#34F5BE]/20'
                                : camp.status === 'CLOSED'
                                  ? 'bg-white/[0.04] text-slate-400 border-white/[0.08]'
                                  : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                              }`}
                          >
                            {camp.status}
                          </span>
                        </td>
                        <td className="p-4 text-right align-middle">
                          <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => setExportCampaign(camp)}
                              className="nq-btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5"
                            >
                              <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
                              <span>Export</span>
                            </button>

                            {!['CLOSED', 'REJECTED'].includes(camp.status) && (
                              <button
                                type="button"
                                onClick={() => setEditTarget(camp)}
                                className="nq-btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5"
                              >
                                <Pencil className="w-3.5 h-3.5 text-[#38BDF8]" />
                                <span>Edit</span>
                              </button>
                            )}

                            {(camp.status === 'ACTIVE' || camp.status === 'PAUSED') && (
                              <button
                                type="button"
                                disabled={togglingId === camp.id}
                                onClick={() => handleTogglePause(camp)}
                                className="nq-btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5 disabled:opacity-50"
                              >
                                {camp.status === 'ACTIVE' ? (
                                  <>
                                    <Pause className="w-3.5 h-3.5 text-amber-400" />
                                    <span>Pause</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="w-3.5 h-3.5 text-[#34F5BE]" />
                                    <span>Resume</span>
                                  </>
                                )}
                              </button>
                            )}

                            {['ACTIVE', 'PAUSED', 'COMPLETED'].includes(camp.status) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTopUpSlotsInput('25');
                                  setTopUpTarget(camp);
                                }}
                                className="nq-btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5"
                              >
                                <PlusCircle className="w-3.5 h-3.5 text-[#34F5BE]" />
                                <span>Top Up</span>
                              </button>
                            )}

                            {(camp.status === 'ACTIVE' || camp.status === 'PAUSED') && (
                              <button
                                type="button"
                                onClick={() => setConfirmCloseTarget(camp)}
                                className="px-2.5 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 rounded-lg text-xs font-medium transition inline-flex items-center"
                              >
                                <span>Close & Refund</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTarget(camp)}
                              className="px-2.5 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-lg text-xs font-medium transition inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Inline Close Confirmation */}
      {confirmCloseTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06070B]/80 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmCloseTarget(null);
          }}
        >
          <div className="nq-card w-full max-w-md rounded-t-2xl rounded-b-none sm:rounded-2xl p-5 sm:p-6 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <h3 className="font-display text-base font-bold text-white">Close Campaign & Refund</h3>
            <p className="text-[13px] text-slate-400 leading-relaxed">
              Closing <strong className="text-slate-200">{confirmCloseTarget.title}</strong> stops new claims and refunds{' '}
              <strong className="text-[#34F5BE] font-mono tabular-nums">
                $
                {(
                  Math.max(0, confirmCloseTarget.targetSlots - confirmCloseTarget.completedSlots) *
                  confirmCloseTarget.rewardPerAction
                ).toFixed(2)}{' '}
                USDT
              </strong>{' '}
              for the {Math.max(0, confirmCloseTarget.targetSlots - confirmCloseTarget.completedSlots)} remaining spots.
            </p>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmCloseTarget(null)}
                className="nq-btn-secondary flex-1 py-2.5 rounded-xl text-xs font-medium min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={closingId === confirmCloseTarget.id}
                onClick={() => executeCloseCampaign(confirmCloseTarget)}
                className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold min-h-[42px] transition-colors"
              >
                {closingId === confirmCloseTarget.id ? 'Closing...' : 'Confirm Close & Refund'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Permanent Delete Confirmation */}
      {confirmDeleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06070B]/80 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmDeleteTarget(null);
          }}
        >
          <div className="nq-card w-full max-w-md rounded-t-2xl rounded-b-none sm:rounded-2xl p-5 sm:p-6 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <h3 className="font-display text-base font-bold text-white">Delete Campaign Permanently</h3>
            <p className="text-[13px] text-slate-400 leading-relaxed">
              Removing <strong className="text-slate-200">{confirmDeleteTarget.title}</strong> deletes it completely
              from Sponsor Dashboard, Quest Board, Admin Proof Queue, and My Quests.
              {!['CLOSED', 'PENDING_REVIEW', 'REJECTED'].includes(confirmDeleteTarget.status) ? (
                <>
                  {' '}
                  Any remaining unspent escrow (
                  <strong className="text-[#34F5BE] font-mono tabular-nums">
                    $
                    {(
                      Math.max(0, confirmDeleteTarget.targetSlots - confirmDeleteTarget.completedSlots) *
                      confirmDeleteTarget.rewardPerAction
                    ).toFixed(2)}{' '}
                    USDT
                  </strong>
                  ) will be refunded automatically while settled contributor wallet balances remain safe.
                </>
              ) : (
                ' Already-settled contributor wallet balances remain intact.'
              )}
            </p>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteTarget(null)}
                className="nq-btn-secondary flex-1 py-2.5 rounded-xl text-xs font-medium min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingId === confirmDeleteTarget.id}
                onClick={() => executeDeleteCampaign(confirmDeleteTarget)}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold min-h-[42px] transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingId === confirmDeleteTarget.id ? 'Deleting...' : 'Confirm Delete'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {(showCreateModal || editTarget) && (
        <CreateCampaignModal
          defaultSponsorName={selectedSponsorName}
          campaign={editTarget || undefined}
          onClose={() => {
            setShowCreateModal(false);
            setEditTarget(null);
          }}
          onCreated={() => fetchCampaigns()}
        />
      )}

      {topUpTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06070B]/80 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTopUpTarget(null);
          }}
        >
          <form
            onSubmit={handleTopUpSubmit}
            className="nq-card w-full max-w-md rounded-t-2xl rounded-b-none sm:rounded-2xl p-5 sm:p-6 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          >
            <div>
              <h3 className="font-display text-base font-bold text-white">Top Up Campaign Slots</h3>
              <p className="text-xs text-slate-400 mt-0.5 truncate">{topUpTarget.title}</p>
            </div>
            <div>
              <label htmlFor="topup-slots-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                Additional Reward Spots
              </label>
              <input
                id="topup-slots-input"
                type="number"
                min={1}
                max={100000}
                required
                value={topUpSlotsInput}
                onChange={(e) => setTopUpSlotsInput(e.target.value)}
                className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-sm font-mono text-white tabular-nums focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
            {(() => {
              const addSlots = Math.max(0, parseInt(topUpSlotsInput, 10) || 0);
              const addPool = Number((addSlots * topUpTarget.rewardPerAction).toFixed(2));
              const addFee = Number((addPool * 0.2).toFixed(2));
              const addTotal = Number((addPool + addFee).toFixed(2));
              return (
                <div className="nq-inset p-3.5 space-y-1.5 text-xs font-mono tabular-nums">
                  <div className="flex justify-between text-slate-400">
                    <span>Reward Pool (+{addSlots} spots)</span>
                    <span className="text-slate-200">${addPool.toFixed(2)} USDT</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Platform Fee (20%)</span>
                    <span className="text-slate-200">${addFee.toFixed(2)} USDT</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-white/[0.07] font-semibold text-[#34F5BE]">
                    <span>Total Escrow Top-Up</span>
                    <span>${addTotal.toFixed(2)} USDT</span>
                  </div>
                </div>
              );
            })()}
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setTopUpTarget(null)}
                className="nq-btn-secondary flex-1 py-2.5 rounded-xl text-xs font-medium min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={toppingUp}
                className="nq-btn-mint flex-1 py-2.5 disabled:opacity-50 rounded-xl text-xs font-semibold min-h-[42px]"
              >
                {toppingUp ? 'Funding...' : 'Confirm Top-Up'}
              </button>
            </div>
          </form>
        </div>
      )}

      {exportCampaign && (
        <ExportModal
          campaignId={exportCampaign.id}
          campaignTitle={exportCampaign.title}
          onClose={() => setExportCampaign(null)}
        />
      )}
    </div>
  );
};
