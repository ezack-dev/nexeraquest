import React, { useState, useEffect } from 'react';
import { Campaign, Project } from '../../types.js';
import { api } from '../../api.js';
import { CreateCampaignModal } from './CreateCampaignModal.js';
import { ExportModal } from './ExportModal.js';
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
} from 'lucide-react';

export const ProjectPortalView: React.FC = () => {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PAUSED' | 'CLOSED'>('ALL');
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [showSponsorModal, setShowSponsorModal] = useState<boolean>(false);
  const [sponsorName, setSponsorName] = useState<string>('');
  const [sponsorTelegram, setSponsorTelegram] = useState<string>('');
  const [sponsorWebsite, setSponsorWebsite] = useState<string>('');
  const [creatingSponsor, setCreatingSponsor] = useState<boolean>(false);
  const [exportCampaign, setExportCampaign] = useState<Campaign | null>(null);
  const [confirmCloseTarget, setConfirmCloseTarget] = useState<Campaign | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [topUpTarget, setTopUpTarget] = useState<Campaign | null>(null);
  const [topUpSlotsInput, setTopUpSlotsInput] = useState<string>('25');
  const [toppingUp, setToppingUp] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [selectedProject, setSelectedProject] = useState<{ id: string; name: string }>({
    id: '',
    name: 'All Projects',
  });

  const fetchCampaigns = async () => {
    try {
      setLoading(true);
      const [data, projList] = await Promise.all([
        api.getCampaigns('ALL', undefined, undefined, 'ALL'),
        api.getProjects(),
      ]);
      setCampaigns(data);
      setProjects(projList);

      if (projList.length > 0 && !selectedProject.id) {
        setSelectedProject({
          id: projList[0].id,
          name: projList[0].name,
        });
      }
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

  const handleCreateSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sponsorName.trim()) return;
    try {
      setCreatingSponsor(true);
      const created = await api.createProject({
        name: sponsorName.trim(),
        telegramChannel: sponsorTelegram.trim() || undefined,
        website: sponsorWebsite.trim() || undefined,
      });
      setSelectedProject({ id: created.id, name: created.name });
      setSponsorName('');
      setSponsorTelegram('');
      setSponsorWebsite('');
      setShowSponsorModal(false);
      setBanner({ type: 'success', text: `Sponsor "${created.name}" created. You can now launch campaigns.` });
      await fetchCampaigns();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to create sponsor' });
    } finally {
      setCreatingSponsor(false);
    }
  };

  const projectCampaigns = campaigns.filter(
    (c) => !selectedProject.id || c.projectId === selectedProject.id
  );

  const visibleCampaigns = projectCampaigns.filter((c) => {
    if (statusFilter === 'ALL') return true;
    return c.status === statusFilter;
  });

  const totalCompletedActions = projectCampaigns.reduce((sum, c) => sum + c.completedSlots, 0);
  const totalTargetSlots = projectCampaigns.reduce((sum, c) => sum + c.targetSlots, 0);
  const totalBudgetSpent = projectCampaigns.reduce(
    (sum, c) => sum + c.completedSlots * c.rewardPerAction,
    0
  );
  const activeEscrowLocked = projectCampaigns
    .filter((c) => c.status !== 'CLOSED' && c.status !== 'REJECTED')
    .reduce((sum, c) => sum + Math.max(0, (c.targetSlots - c.completedSlots) * c.rewardPerAction), 0);

  const sponsorInitials = (selectedProject.name || 'SP')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="nq-card flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-5 sm:p-6">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#2D8CFF]/20 to-[#20E3B2]/15 text-[#38BDF8] border border-[#38BDF8]/30 flex items-center justify-center font-display font-bold text-sm shrink-0 shadow-[0_0_20px_-6px_rgba(56,189,248,0.45)]">
            {sponsorInitials}
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-white tracking-[-0.02em]">
              Sponsor Dashboard
            </h1>
            <p className="text-[13px] text-slate-400 mt-0.5">
              Launch pre-funded campaigns, monitor completion, and export participants.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          {projects.length > 0 && (
            <div>
              <label htmlFor="project-selector" className="sr-only">
                Select Project Sponsor
              </label>
              <select
                id="project-selector"
                name="selectedProject"
                value={selectedProject.id}
                onChange={(e) => {
                  const chosen = projects.find((p) => p.id === e.target.value);
                  if (chosen) setSelectedProject({ id: chosen.id, name: chosen.name });
                }}
                className="w-full sm:w-auto bg-[#07090F] border border-white/[0.1] rounded-xl px-3.5 py-2.5 text-[13px] font-medium text-slate-100 focus:outline-none focus:border-[#38BDF8] min-h-[42px] transition-colors"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowSponsorModal(true)}
            className="nq-btn-secondary py-2.5 px-3.5 font-medium rounded-xl text-[13px] transition flex items-center justify-center gap-1.5 shrink-0 min-h-[42px]"
          >
            <Plus className="w-4 h-4 text-[#38BDF8]" />
            <span>Add Sponsor</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (projects.length === 0) {
                setShowSponsorModal(true);
              } else {
                setShowCreateModal(true);
              }
            }}
            className="nq-btn-primary py-2.5 px-4 font-semibold rounded-xl text-[13px] transition flex items-center justify-center gap-1.5 shrink-0 min-h-[42px]"
          >
            <Plus className="w-4 h-4" />
            <span>New Campaign</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-[13px] ${
            banner.type === 'success'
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
        <div className="nq-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Verified Actions</span>
            <Users className="w-4 h-4 text-[#38BDF8] shrink-0" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline gap-1.5">
            <span className="font-display text-xl sm:text-2xl font-bold text-white font-mono tabular-nums">
              {totalCompletedActions}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">/ {totalTargetSlots}</span>
          </div>
        </div>

        <div className="nq-vault-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Active Escrow</span>
            <ShieldCheck className="w-4 h-4 text-[#34F5BE] shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-display text-xl sm:text-2xl font-bold text-[#34F5BE] font-mono tabular-nums">
              ${activeEscrowLocked.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 font-mono">USDT</span>
          </div>
        </div>

        <div className="nq-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Paid Out</span>
            <DollarSign className="w-4 h-4 text-amber-400 shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-display text-xl sm:text-2xl font-bold text-slate-100 font-mono tabular-nums">
              ${totalBudgetSpent.toFixed(2)}
            </span>
            <span className="text-xs text-slate-500 font-mono">USDT</span>
          </div>
        </div>

        <div className="nq-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Live Campaigns</span>
            <Activity className="w-4 h-4 text-[#38BDF8] shrink-0" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-display text-xl sm:text-2xl font-bold text-white font-mono tabular-nums">
              {projectCampaigns.filter((c) => c.status === 'ACTIVE').length}
            </span>
            <span className="text-xs text-slate-500">active</span>
          </div>
        </div>
      </div>

      {/* Campaigns List */}
      <div className="nq-card overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-sm sm:text-base font-bold text-white">Campaigns</h2>
          <div className="flex items-center gap-1 p-1 nq-inset rounded-xl">
            {(['ALL', 'ACTIVE', 'PAUSED', 'CLOSED'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                  statusFilter === status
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

        {loading ? (
          <div className="p-12 text-center text-[13px] text-slate-500">Loading campaigns...</div>
        ) : projects.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-[13px] text-slate-400">
              No sponsor profiles registered yet. Add your first sponsor or partner project to publish quests.
            </p>
            <button
              type="button"
              onClick={() => setShowSponsorModal(true)}
              className="nq-btn-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add First Sponsor</span>
            </button>
          </div>
        ) : visibleCampaigns.length === 0 ? (
          <div className="p-12 text-center text-[13px] text-slate-400">
            No campaigns found in this view.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-white/[0.06]">
              {visibleCampaigns.map((camp) => {
                const fillPct = Math.min(100, (camp.completedSlots / camp.targetSlots) * 100);
                return (
                  <div key={camp.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="text-[11px] text-slate-400 capitalize">
                            {camp.category.toLowerCase()}
                          </span>
                          <span className="text-slate-600">·</span>
                          <span
                            className={`text-[11px] font-medium ${
                              camp.status === 'ACTIVE'
                                ? 'text-[#34F5BE]'
                                : camp.status === 'CLOSED'
                                ? 'text-slate-500'
                                : 'text-amber-400'
                            }`}
                          >
                            {camp.status}
                          </span>
                        </div>
                        <h3 className="font-display text-sm font-semibold text-white break-words">{camp.title}</h3>
                      </div>
                      <span className="nq-reward-pill text-xs font-mono font-semibold tabular-nums shrink-0 px-2.5 py-0.5 rounded-full">
                        ${camp.rewardPerAction.toFixed(2)}
                      </span>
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
                        className="nq-btn-secondary flex-1 py-2 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                      >
                        <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
                        <span>Export</span>
                      </button>
                      {(camp.status === 'ACTIVE' || camp.status === 'PAUSED') && (
                        <button
                          type="button"
                          disabled={togglingId === camp.id}
                          onClick={() => handleTogglePause(camp)}
                          className="nq-btn-secondary flex-1 py-2 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 min-h-[38px] disabled:opacity-50"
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
                          className="nq-btn-secondary flex-1 py-2 px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 min-h-[38px]"
                        >
                          <PlusCircle className="w-3.5 h-3.5 text-[#34F5BE]" />
                          <span>Top Up</span>
                        </button>
                      )}
                      {(camp.status === 'ACTIVE' || camp.status === 'PAUSED') && (
                        <button
                          type="button"
                          onClick={() => setConfirmCloseTarget(camp)}
                          className="flex-1 py-2 px-3 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-xl text-xs font-medium min-h-[38px] transition-colors"
                        >
                          Close & Refund
                        </button>
                      )}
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
                        <td className="p-4 font-display font-medium text-white max-w-xs truncate">{camp.title}</td>
                        <td className="p-4 text-xs text-slate-400 capitalize">
                          {camp.category.toLowerCase()}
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
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                              camp.status === 'ACTIVE'
                                ? 'bg-[#34F5BE]/10 text-[#34F5BE] border-[#34F5BE]/20'
                                : camp.status === 'CLOSED'
                                ? 'bg-white/[0.04] text-slate-400 border-white/[0.08]'
                                : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                            }`}
                          >
                            {camp.status}
                          </span>
                        </td>
                        <td className="p-4 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExportCampaign(camp)}
                            className="nq-btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
                            <span>Export</span>
                          </button>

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
                              className="px-2.5 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-lg text-xs font-medium transition inline-flex items-center"
                            >
                              <span>Close & Refund</span>
                            </button>
                          )}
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
          <div className="nq-card w-full max-w-md rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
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
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold min-h-[42px] transition-colors"
              >
                {closingId === confirmCloseTarget.id ? 'Closing...' : 'Confirm Close & Refund'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreateModal && selectedProject.id && (
        <CreateCampaignModal
          projectId={selectedProject.id}
          projectName={selectedProject.name}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => fetchCampaigns()}
        />
      )}

      {showSponsorModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06070B]/80 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSponsorModal(false);
          }}
        >
          <form
            onSubmit={handleCreateSponsor}
            className="nq-card w-full max-w-md rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          >
            <div>
              <h3 className="font-display text-base font-bold text-white">Add Sponsor / Project</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Register a brand or partner project so admins can publish quests under it.
              </p>
            </div>
            <div>
              <label htmlFor="sponsor-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                Sponsor Name
              </label>
              <input
                id="sponsor-name"
                type="text"
                required
                placeholder="e.g. NexeraQuest or Partner DEX"
                value={sponsorName}
                onChange={(e) => setSponsorName(e.target.value)}
                className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
              />
            </div>
            <div>
              <label htmlFor="sponsor-telegram" className="block text-xs font-medium text-slate-300 mb-1.5">
                Telegram Channel (Optional)
              </label>
              <input
                id="sponsor-telegram"
                type="text"
                placeholder="https://t.me/your_channel"
                value={sponsorTelegram}
                onChange={(e) => setSponsorTelegram(e.target.value)}
                className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
              />
            </div>
            <div>
              <label htmlFor="sponsor-website" className="block text-xs font-medium text-slate-300 mb-1.5">
                Website (Optional)
              </label>
              <input
                id="sponsor-website"
                type="url"
                placeholder="https://example.com"
                value={sponsorWebsite}
                onChange={(e) => setSponsorWebsite(e.target.value)}
                className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
              />
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowSponsorModal(false)}
                className="nq-btn-secondary flex-1 py-2.5 rounded-xl text-xs font-medium min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingSponsor}
                className="nq-btn-primary flex-1 py-2.5 disabled:opacity-50 rounded-xl text-xs font-semibold min-h-[42px]"
              >
                {creatingSponsor ? 'Saving...' : 'Create Sponsor'}
              </button>
            </div>
          </form>
        </div>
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
            className="nq-card w-full max-w-md rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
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
