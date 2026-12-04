import React, { useState, useEffect } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.js';
import {
  AuditSummary,
  FraudCase,
  Campaign,
  AdminUserRecord,
  AuditEventRecord,
  AdminLedgerEntryRecord,
} from '../../types.js';
import { MonitorView } from '../MonitorView.js';
import { ProofPayloadPreview } from '../ProofPayloadPreview.js';
import { UserAvatar } from '../UserAvatar.js';
import { extractXAuthorFromUrl, isXQuestCampaign } from '../../utils/xValidation.js';
import {
  buildTonkeeperTransferUrl,
  sendArbitrumUsdtViaBrowserWallet,
} from '../../utils/walletPayments.js';
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RefreshCw,
  ExternalLink,
  Wallet,
  Search,
  Download,
} from 'lucide-react';

export const AdminConsoleView: React.FC = () => {
  const { refreshAuthConfig } = useAuth();
  const [activeTab, setActiveTab] = useState<
    'proofs' | 'withdrawals' | 'fraud' | 'campaigns' | 'users' | 'events' | 'audit' | 'settings' | 'monitor'
  >('proofs');
  const [proofs, setProofs] = useState<any[]>([]);
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [fraudCases, setFraudCases] = useState<FraudCase[]>([]);
  const [pendingCampaigns, setPendingCampaigns] = useState<Campaign[]>([]);
  const [usersList, setUsersList] = useState<AdminUserRecord[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'ALL' | 'ACTIVE' | 'FROZEN' | 'SUSPENDED'>('ALL');
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEventRecord[]>([]);
  const [exportingLedger, setExportingLedger] = useState(false);
  const [audit, setAudit] = useState<AuditSummary | null>(null);
  const [referralEnabled, setReferralEnabled] = useState<boolean>(false);
  const [referralBonusInput, setReferralBonusInput] = useState<string>('1.00');
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [rejectPrompt, setRejectPrompt] = useState<{
    kind: 'proof' | 'withdrawal';
    id: string;
    title: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [authorizePrompt, setAuthorizePrompt] = useState<{
    id: string;
    amount: number;
    currency: string;
    network: string;
    destinationAddress: string;
    username?: string;
  } | null>(null);
  const [txHashInput, setTxHashInput] = useState('');
  const [authorizingPayout, setAuthorizingPayout] = useState(false);

  const loadData = async (qOverride?: string, statusOverride?: string) => {
    try {
      const q = qOverride !== undefined ? qOverride : userSearch;
      const st = statusOverride !== undefined ? statusOverride : userStatusFilter;
      const [pr, wd, fr, pc, ad, cfg, us, ev] = await Promise.all([
        api.getPendingProofs(),
        api.getPendingWithdrawals(),
        api.getFraudCases(),
        api.getPendingCampaigns(),
        api.getLedgerAudit(),
        api.getAdminSettings(),
        api.getAdminUsers(q, st).catch(() => []),
        api.getAdminAuditEvents(60).catch(() => []),
      ]);

      setProofs(pr);
      setWithdrawals(wd);
      setFraudCases(fr);
      setPendingCampaigns(pc);
      setAudit(ad);
      setUsersList(us);
      setAuditEvents(ev);
      setReferralEnabled(Boolean(cfg.referralBonusEnabled));
      setReferralBonusInput(Number(cfg.referralBonusAmount ?? 1.0).toFixed(2));
    } catch (err) {
      console.error('Failed to load admin data:', err);
    }
  };

  const handleUpdateUserStatus = async (
    targetUser: AdminUserRecord,
    nextStatus: 'ACTIVE' | 'FROZEN' | 'SUSPENDED'
  ) => {
    try {
      setUpdatingUserId(targetUser.id);
      await api.updateAdminUserStatus(targetUser.id, nextStatus, `Admin changed status to ${nextStatus}`);
      setBanner({
        type: 'success',
        text: `Updated @${targetUser.username || targetUser.telegramId} status to ${nextStatus}.`,
      });
      await loadData();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleDownloadLedgerCsv = async () => {
    try {
      setExportingLedger(true);
      const entries: AdminLedgerEntryRecord[] = await api.getAdminLedgerEntries(500);
      const headers = ['ID', 'Timestamp', 'Type', 'Direction', 'Amount', 'Currency', 'Campaign', 'User', 'Reference', 'Description'];
      const rows = entries.map((e) => [
        `"${e.id}"`,
        `"${e.timestamp}"`,
        `"${e.type}"`,
        `"${e.direction}"`,
        e.amount.toFixed(2),
        `"${e.currency}"`,
        `"${(e.campaign?.title || '').replace(/"/g, '""')}"`,
        `"${(e.account?.user?.username ? '@' + e.account.user.username : e.account?.user?.telegramId || '').replace(/"/g, '""')}"`,
        `"${(e.referenceId || '').replace(/"/g, '""')}"`,
        `"${(e.description || '').replace(/"/g, '""')}"`,
      ]);
      const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `nexeraquest_ledger_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setBanner({ type: 'success', text: `Exported ${entries.length} ledger records to CSV.` });
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Failed to export ledger CSV' });
    } finally {
      setExportingLedger(false);
    }
  };

  const handleSaveReferralSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingSettings(true);
      const res = await api.updateReferralSettings({
        enabled: referralEnabled,
        bonusAmount: parseFloat(referralBonusInput) || 0,
      });
      await refreshAuthConfig();
      setBanner({ type: 'success', text: res.message });
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setSavingSettings(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleProofDecision = async (proofId: string, decision: 'APPROVE' | 'REJECT', reason?: string) => {
    try {
      const res = await api.decisionProof(proofId, decision, reason);
      setBanner({ type: 'success', text: res.message });
      await loadData();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const submitAuthorizePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authorizePrompt || !txHashInput.trim()) return;
    try {
      setAuthorizingPayout(true);
      const res = await api.authorizeWithdrawal(authorizePrompt.id, txHashInput.trim());
      setBanner({ type: 'success', text: res.message });
      setAuthorizePrompt(null);
      setTxHashInput('');
      await loadData();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message });
    } finally {
      setAuthorizingPayout(false);
    }
  };

  const handleRejectWithdrawal = async (id: string, reason: string) => {
    try {
      const res = await api.rejectWithdrawal(id, reason);
      setBanner({ type: 'success', text: res.message });
      await loadData();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleCampaignReview = async (id: string, action: 'APPROVE' | 'REJECT') => {
    try {
      await api.reviewCampaign(id, action);
      setBanner({ type: 'success', text: `Campaign ${action.toLowerCase()}d.` });
      await loadData();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const handleFraudResolve = async (id: string, action: 'CLEARED' | 'BANNED') => {
    try {
      await api.resolveFraudCase(id, action);
      setBanner({ type: 'success', text: `Case resolved as ${action.toLowerCase()}.` });
      await loadData();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message });
    }
  };

  const submitRejectPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectPrompt || !rejectReason.trim()) return;
    if (rejectPrompt.kind === 'proof') {
      await handleProofDecision(rejectPrompt.id, 'REJECT', rejectReason.trim());
    } else {
      await handleRejectWithdrawal(rejectPrompt.id, rejectReason.trim());
    }
    setRejectPrompt(null);
    setRejectReason('');
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-12 space-y-5">
      {/* Header */}
      <div className="nq-card rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#2D8CFF]/20 to-[#34F5BE]/15 text-[#38BDF8] border border-[#38BDF8]/30 flex items-center justify-center shrink-0 shadow-[0_0_20px_-6px_rgba(56,189,248,0.45)]">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-white tracking-[-0.02em]">
              Operations Console
            </h1>
            <p className="text-[13px] text-slate-400 mt-0.5">
              Review submissions, authorize payouts, and monitor escrow solvency.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => loadData()}
          className="nq-btn-secondary px-3.5 py-2.5 rounded-xl text-xs font-medium transition inline-flex items-center justify-center gap-1.5 self-start sm:self-auto min-h-[40px]"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#38BDF8]" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Inline Feedback Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-[13px] ${banner.type === 'success'
              ? 'bg-[#34F5BE]/10 border-[#34F5BE]/25 text-[#34F5BE]'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
            }`}
        >
          <span className="flex items-center gap-2 min-w-0">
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

      {/* Operations KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="nq-vault-card p-4 sm:p-5 flex flex-col justify-between">
          <span className="text-xs text-slate-400 block">Escrow Status</span>
          <div className="mt-2 flex items-center gap-1.5">
            <ShieldCheck
              className={`w-4 h-4 shrink-0 ${audit?.isBalanced ? 'text-[#34F5BE]' : 'text-rose-400'}`}
            />
            <span
              className={`font-display text-sm sm:text-base font-bold ${audit?.isBalanced ? 'text-[#34F5BE]' : 'text-rose-400'
                }`}
            >
              {audit?.isBalanced ? 'Balanced' : 'Mismatch'}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 font-mono tabular-nums">
            {audit?.totalEntriesCount ?? 0} ledger records
          </p>
        </div>

        <div className="nq-card p-4 sm:p-5 flex flex-col justify-between">
          <span className="text-xs text-slate-400 block">Proof Reviews</span>
          <p className="font-display text-xl sm:text-2xl font-bold text-amber-400 font-mono tabular-nums mt-1.5">
            {proofs.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">Awaiting decision</p>
        </div>

        <div className="nq-card p-4 sm:p-5 flex flex-col justify-between">
          <span className="text-xs text-slate-400 block">Pending Payouts</span>
          <p className="font-display text-xl sm:text-2xl font-bold text-[#38BDF8] font-mono tabular-nums mt-1.5">
            {withdrawals.length}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">Ready for release</p>
        </div>

        <div className="nq-card p-4 sm:p-5 flex flex-col justify-between">
          <span className="text-xs text-slate-400 block">Risk Flags</span>
          <p className="font-display text-xl sm:text-2xl font-bold text-rose-400 font-mono tabular-nums mt-1.5">
            {fraudCases.filter((f) => f.status === 'OPEN').length}
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">Open investigations</p>
        </div>
      </div>

      {/* Queue Tabs */}
      <div className="nq-inset p-1.5 rounded-2xl flex items-center gap-1 overflow-x-auto no-scrollbar sm:flex-wrap">
        {[
          { id: 'proofs', label: `Proof Reviews (${proofs.length})` },
          { id: 'withdrawals', label: `Payouts (${withdrawals.length})` },
          { id: 'fraud', label: `Risk Queue (${fraudCases.length})` },
          { id: 'campaigns', label: `Campaigns (${pendingCampaigns.length})` },
          { id: 'users', label: `Users (${usersList.length})` },
          { id: 'events', label: `Audit Log (${auditEvents.length})` },
          { id: 'audit', label: 'Balance Sheet' },
          { id: 'settings', label: 'Settings' },
          { id: 'monitor', label: 'Monitor' },
        ].map((t) => (
          <button
            type="button"
            key={t.id}
            onClick={() => setActiveTab(t.id as any)}
            className={`h-8 px-3.5 rounded-xl text-xs transition whitespace-nowrap shrink-0 inline-flex items-center ${activeTab === t.id
                ? 'nq-btn-primary font-semibold'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.04] font-medium'
              }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Active Queue Panel */}
      <div className="nq-card p-4 sm:p-6">
        {activeTab === 'proofs' && (
          <div className="space-y-4">
            <h2 className="font-display text-sm font-bold text-white uppercase tracking-[0.06em]">Submitted Proofs</h2>

            {proofs.length === 0 ? (
              <div className="py-12 text-center text-[13px] text-slate-500">
                No pending proofs to review.
              </div>
            ) : (
              <div className="space-y-3">
                  {
                    proofs.map((p) => {
                      const isX = p.taskInstance?.campaign && isXQuestCampaign(p.taskInstance.campaign);
                      const proofXAuthor = isX ? extractXAuthorFromUrl(p.payload) : null;
                      const boundX = p.taskInstance?.user?.xHandle as string | null | undefined;
                      const handleMatches = Boolean(boundX && proofXAuthor && boundX === proofXAuthor);
                      const handleMismatch = Boolean(boundX && proofXAuthor && boundX !== proofXAuthor);

                      return (
                  <div
                    key={p.id}
                    className="nq-inset p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                  >
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-semibold text-white break-words">
                          {p.taskInstance?.campaign?.title}
                        </span>
                        <span className="nq-reward-pill text-xs font-mono px-2.5 py-0.5 rounded-full tabular-nums">
                          +{p.taskInstance?.campaign?.rewardPerAction?.toFixed(2)} USDT
                        </span>
                        {isX && (
                          <span
                            className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                              handleMatches
                                ? 'bg-[#34F5BE]/10 text-[#34F5BE] border-[#34F5BE]/25'
                                : handleMismatch
                                ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                                : 'bg-white/[0.04] text-slate-400 border-white/[0.08]'
                            }`}
                          >
                            {handleMatches
                              ? `✓ X @${boundX} matched${p.taskInstance?.user?.xVerified ? ' · Bio Verified' : ''}`
                              : handleMismatch
                              ? `⚠ @${proofXAuthor} ≠ @${boundX}`
                              : boundX
                              ? `X @${boundX}${p.taskInstance?.user?.xVerified ? ' · Bio Verified' : ''}`
                              : proofXAuthor
                              ? `Unlinked X (@${proofXAuthor})`
                              : 'X Quest'}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className="text-slate-200 font-mono">@{p.taskInstance?.user?.username}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          · Trust {p.taskInstance?.user?.trustScore}/100
                        </span>
                        {(boundX || proofXAuthor) && (
                          <a
                            href={`https://x.com/${boundX || proofXAuthor}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#38BDF8] hover:underline font-mono"
                          >
                            <span>Inspect @{boundX || proofXAuthor}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      <div className="p-3 bg-[#07090F] rounded-xl border border-white/[0.07]">
                        <ProofPayloadPreview payload={p.payload} />
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleProofDecision(p.id, 'APPROVE')}
                        className="nq-btn-mint py-2 px-3.5 rounded-xl text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Approve & Credit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRejectPrompt({
                            kind: 'proof',
                            id: p.id,
                            title: p.taskInstance?.campaign?.title || 'Proof Submission',
                          })
                        }
                        className="py-2 px-3.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-xl text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
            );
                })}
          </div>
        )}
      </div>
        )}

      {activeTab === 'withdrawals' && (
        <div className="space-y-4">
          <h2 className="font-display text-sm font-bold text-white uppercase tracking-[0.06em]">Withdrawal Requests</h2>

          {withdrawals.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-slate-500">
              No pending withdrawal requests.
            </div>
          ) : (
            <div className="space-y-3">
              {withdrawals.map((w) => (
                <div
                  key={w.id}
                  className="nq-inset p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-base font-bold text-[#34F5BE] font-mono tabular-nums">
                        ${w.amount.toFixed(2)} {w.currency}
                      </span>
                      <span className="text-[11px] font-mono font-medium px-2.5 py-0.5 rounded-full bg-[#38BDF8]/10 text-[#38BDF8] border border-[#38BDF8]/25">
                        {w.network}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 font-mono break-all">
                      To: <span className="text-slate-200 select-all">{w.destinationAddress}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                      @{w.user?.username} · Trust {w.user?.trustScore}/100
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setTxHashInput('');
                        setAuthorizePrompt({
                          id: w.id,
                          amount: w.amount,
                          currency: w.currency,
                          network: w.network,
                          destinationAddress: w.destinationAddress,
                          username: w.user?.username,
                        });
                      }}
                      className="nq-btn-mint py-2 px-3.5 rounded-xl text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Approve Payout</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRejectPrompt({
                          kind: 'withdrawal',
                          id: w.id,
                          title: `$${w.amount.toFixed(2)} ${w.currency} Payout`,
                        })
                      }
                      className="py-2 px-3.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-xl text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 min-h-[40px]"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Reject & Return</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'fraud' && (
        <div className="space-y-4">
          <h2 className="font-display text-sm font-bold text-white uppercase tracking-[0.06em]">Risk & Integrity Cases</h2>

          {fraudCases.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-slate-500">
              No risk cases flagged.
            </div>
          ) : (
            <div className="space-y-3">
              {fraudCases.map((f) => (
                <div
                  key={f.id}
                  className="nq-inset p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-rose-400 font-mono">
                        {f.severity} · Case {f.id.slice(0, 8)}
                      </span>
                      <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-white/[0.05] text-slate-300 border border-white/[0.08] font-mono">
                        {f.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1.5 font-mono break-all">Signals: {f.signals}</p>
                    <p className="text-xs text-slate-500 mt-0.5 break-words">{f.notes}</p>
                  </div>

                  {f.status === 'OPEN' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleFraudResolve(f.id, 'BANNED')}
                        className="py-2 px-3 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold min-h-[38px] transition-colors"
                      >
                        Suspend User
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFraudResolve(f.id, 'CLEARED')}
                        className="nq-btn-secondary py-2 px-3 rounded-xl text-xs font-semibold min-h-[38px]"
                      >
                        Clear Flag
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'campaigns' && (
        <div className="space-y-4">
          <h2 className="font-display text-sm font-bold text-white uppercase tracking-[0.06em]">Campaign Approval Queue</h2>

          {pendingCampaigns.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-slate-500">
              No campaigns awaiting approval.
            </div>
          ) : (
            <div className="space-y-3">
              {pendingCampaigns.map((c) => (
                <div
                  key={c.id}
                  className="nq-inset p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <h4 className="font-display text-sm font-semibold text-white break-words">{c.title}</h4>
                    <p className="text-xs text-slate-400 mt-0.5 break-words">{c.instructions}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-1.5">
                      ${c.rewardPerAction.toFixed(2)}/action · {c.targetSlots} spots · $
                      {c.rewardPool.toFixed(2)} USDT pool
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCampaignReview(c.id, 'APPROVE')}
                      className="nq-btn-mint py-2 px-3.5 rounded-xl text-xs font-semibold min-h-[38px]"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCampaignReview(c.id, 'REJECT')}
                      className="py-2 px-3.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-xl text-xs font-semibold min-h-[38px] transition-colors"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-sm font-bold text-white uppercase tracking-[0.06em]">
              Contributor Directory
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadData();
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Handle, Telegram ID, ref code..."
                  className="w-full h-[38px] pl-8 pr-3 bg-[#07090F] border border-white/[0.08] rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#38BDF8]"
                />
              </div>
              <select
                value={userStatusFilter}
                onChange={(e) => {
                  const next = e.target.value as 'ALL' | 'ACTIVE' | 'FROZEN' | 'SUSPENDED';
                  setUserStatusFilter(next);
                  loadData(userSearch, next);
                }}
                className="h-[38px] bg-[#07090F] border border-white/[0.08] rounded-lg px-2.5 text-xs text-slate-200 focus:outline-none focus:border-[#38BDF8]"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="FROZEN">Frozen</option>
                <option value="SUSPENDED">Suspended</option>
              </select>
              <button
                type="submit"
                className="nq-btn-secondary h-[38px] px-3 rounded-lg text-xs font-medium"
              >
                Search
              </button>
            </form>
          </div>

          {usersList.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-slate-500">
              No matching contributors found.
            </div>
          ) : (
            <div className="space-y-2.5">
              {usersList.map((u) => (
                <div
                  key={u.id}
                  className="nq-inset p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <UserAvatar
                      user={u}
                      sizeClass="w-10 h-10"
                      roundedClass="rounded-xl"
                      textClass="text-xs"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-semibold text-white truncate">
                          {u.username ? `@${u.username}` : u.firstName || 'User'}
                        </span>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${u.status === 'ACTIVE'
                              ? 'bg-[#34F5BE]/10 text-[#34F5BE] border-[#34F5BE]/20'
                              : u.status === 'FROZEN'
                                ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                            }`}
                        >
                          {u.status}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                          TG {u.telegramId}
                        </span>
                        {u.xHandle && (
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#38BDF8]/10 text-[#38BDF8] border border-[#38BDF8]/25">
                            X @{u.xHandle}{u.xVerified ? ' ✓' : ''}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-400 tabular-nums mt-1">
                        Trust {u.trustScore}/100 · {u.completedQuests} quests · {u.referralsCount} refs · Avail ${u.balance.available.toFixed(2)} · Withdrawn ${u.balance.withdrawn.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {u.xHandle && (
                      <button
                        type="button"
                        disabled={updatingUserId === u.id}
                        onClick={async () => {
                          try {
                            setUpdatingUserId(u.id);
                            await api.updateAdminUserXHandle(u.id, null);
                            setBanner({
                              type: 'success',
                              text: `Unlinked X handle from @${u.username || u.telegramId}.`,
                            });
                            await loadData();
                          } catch (err: any) {
                            setBanner({ type: 'error', text: err.message });
                          } finally {
                            setUpdatingUserId(null);
                          }
                        }}
                        className="nq-btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 disabled:opacity-50"
                      >
                        Unlink X
                      </button>
                    )}
                    {u.status !== 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={updatingUserId === u.id}
                        onClick={() => handleUpdateUserStatus(u, 'ACTIVE')}
                        className="nq-btn-mint px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"
                      >
                        Activate
                      </button>
                    )}
                    {u.status === 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={updatingUserId === u.id}
                        onClick={() => handleUpdateUserStatus(u, 'FROZEN')}
                        className="nq-btn-secondary px-3 py-1.5 rounded-lg text-xs font-medium text-amber-300 disabled:opacity-50"
                      >
                        Freeze
                      </button>
                    )}
                    {u.status !== 'SUSPENDED' && (
                      <button
                        type="button"
                        disabled={updatingUserId === u.id}
                        onClick={() => handleUpdateUserStatus(u, 'SUSPENDED')}
                        className="px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-lg text-xs font-medium disabled:opacity-50"
                      >
                        Suspend
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'events' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white uppercase tracking-[0.06em]">
              Platform Audit Log
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {auditEvents.length} recent events
            </span>
          </div>

          {auditEvents.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-slate-500">
              No admin audit events logged yet.
            </div>
          ) : (
            <div className="space-y-2">
              {auditEvents.map((evt) => (
                <div
                  key={evt.id}
                  className="nq-inset p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#38BDF8]">{evt.action}</span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/[0.05] text-slate-300">
                        {evt.targetType}:{evt.targetId.slice(0, 8)}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        by {evt.actorId}
                      </span>
                    </div>
                    {evt.details && (
                      <p className="text-[11px] font-mono text-slate-400 break-all">{evt.details}</p>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                    {new Date(evt.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'audit' && audit && (
        <div className="space-y-5">
          <div className="nq-vault-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-white">Platform Balance Sheet</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Reconciles campaign deposits against earned rewards, platform fees, and payouts.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
              <button
                type="button"
                disabled={exportingLedger}
                onClick={handleDownloadLedgerCsv}
                className="nq-btn-secondary px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{exportingLedger ? 'Exporting...' : 'Download Ledger CSV'}</span>
              </button>
              <div
                className={`px-3 py-1.5 rounded-full border font-mono text-xs font-medium inline-flex items-center gap-1.5 ${audit.isBalanced
                    ? 'bg-[#34F5BE]/10 border-[#34F5BE]/25 text-[#34F5BE]'
                    : 'bg-rose-500/10 border-rose-500/25 text-rose-400'
                  }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{audit.isBalanced ? 'Balanced' : 'Audit Mismatch'}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
            <div className="nq-inset p-3.5">
              <span className="text-slate-400 block text-[11px] font-sans">Escrow Deposits</span>
              <span className="font-display text-sm sm:text-base font-bold text-white mt-1 block">
                ${audit.totalDeposits.toFixed(2)} USDT
              </span>
            </div>
            <div className="nq-inset p-3.5">
              <span className="text-slate-400 block text-[11px] font-sans">Platform Fees (20%)</span>
              <span className="font-display text-sm sm:text-base font-bold text-[#38BDF8] mt-1 block">
                ${audit.totalPlatformFees.toFixed(2)} USDT
              </span>
            </div>
            <div className="nq-inset p-3.5">
              <span className="text-slate-400 block text-[11px] font-sans">Contributor Earnings</span>
              <span className="font-display text-sm sm:text-base font-bold text-[#34F5BE] mt-1 block">
                ${audit.totalRewardsEarned.toFixed(2)} USDT
              </span>
            </div>
            <div className="nq-inset p-3.5">
              <span className="text-slate-400 block text-[11px] font-sans">Settled Payouts</span>
              <span className="font-display text-sm sm:text-base font-bold text-amber-400 mt-1 block">
                ${audit.totalWithdrawalsSettled.toFixed(2)} USDT
              </span>
            </div>
          </div>

          <div className="nq-inset p-4 text-xs text-slate-400 space-y-2 font-mono tabular-nums">
            <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
              <span>Remaining Campaign Escrow:</span>
              <span className="text-slate-100 font-semibold">${audit.totalCampaignEscrowLiability.toFixed(2)} USDT</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
              <span>Contributor Available Balances:</span>
              <span className="text-slate-100 font-semibold">${audit.totalAvailableLiability.toFixed(2)} USDT</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
              <span>Contributor Pending Withdrawals:</span>
              <span className="text-slate-100 font-semibold">${audit.totalPendingLiability.toFixed(2)} USDT</span>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
              <span>Referral Bonuses Paid (from Platform Revenue):</span>
              <span className="text-slate-100 font-semibold">
                ${(audit.totalReferralBonuses ?? 0).toFixed(2)} USDT
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5">
              <span>Net Platform Revenue (Fees - Referral Bonuses):</span>
              <span className="text-[#38BDF8] font-semibold">
                ${(audit.netPlatformRevenue ?? audit.totalPlatformFees).toFixed(2)} USDT
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-1 border-t border-white/[0.07] pt-2 font-semibold text-[#34F5BE]">
              <span>Reconciliation Status:</span>
              <span>
                {audit.isBalanced
                  ? 'Deposits = Remaining Escrow + Earned + Refunds'
                  : 'Reconciliation Failed'}
              </span>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'settings' && (
        <form onSubmit={handleSaveReferralSettings} className="space-y-5 max-w-xl">
          <div>
            <h2 className="font-display text-sm font-bold text-white uppercase tracking-[0.06em]">Referral Program Settings</h2>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Referral signups and counts are always tracked on user profiles. Enable USDT referral bonuses below only when your team is ready to reward inviters from platform fee revenue.
            </p>
          </div>

          <div className="nq-inset p-4 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <span className="text-xs font-semibold text-slate-100 block">
                  Pay USDT Referral Bonuses
                </span>
                <span className="text-[11px] text-slate-400 block mt-0.5">
                  {referralEnabled
                    ? 'Active — referrers earn USDT when an invited user finishes their 1st quest.'
                    : 'Off — referrals are counted only, zero USDT bonus paid.'}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={referralEnabled}
                onClick={() => setReferralEnabled((prev) => !prev)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition shrink-0 ${referralEnabled
                    ? 'bg-[#34F5BE]/15 border-[#34F5BE]/30 text-[#34F5BE]'
                    : 'bg-white/[0.04] border-white/[0.08] text-slate-400'
                  }`}
              >
                {referralEnabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>

            <div>
              <label htmlFor="admin-referral-bonus" className="block text-xs font-medium text-slate-300 mb-1.5">
                Bonus Amount per Invited Friend (USDT)
              </label>
              <input
                id="admin-referral-bonus"
                type="number"
                step="0.10"
                min="0"
                max="100"
                value={referralBonusInput}
                onChange={(e) => setReferralBonusInput(e.target.value)}
                className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-sm text-white font-mono tabular-nums focus:outline-none focus:border-[#38BDF8] transition-colors"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="nq-btn-primary py-2.5 px-4 disabled:opacity-50 rounded-xl text-xs font-semibold min-h-[40px]"
          >
            {savingSettings ? 'Saving...' : 'Save Referral Settings'}
          </button>
        </form>
      )}

      {activeTab === 'monitor' && <MonitorView embedded />}
    </div>

      {/* Reject Reason Dialog */ }
  {
    rejectPrompt && (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06070B]/80 backdrop-blur-md"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setRejectPrompt(null);
            setRejectReason('');
          }
        }}
      >
        <form
          onSubmit={submitRejectPrompt}
          className="nq-card w-full max-w-md rounded-t-2xl rounded-b-none sm:rounded-2xl p-5 sm:p-6 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          <h3 className="font-display text-base font-bold text-white">Reject {rejectPrompt.title}</h3>
          <div>
            <label htmlFor="admin-reject-reason" className="block text-xs font-medium text-slate-400 mb-1.5">
              Reason
            </label>
            <textarea
              id="admin-reject-reason"
              name="rejectReason"
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Provide a clear reason for rejection..."
              className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-3 text-[13px] text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
            />
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setRejectPrompt(null);
                setRejectReason('');
              }}
              className="nq-btn-secondary flex-1 py-2.5 rounded-xl text-xs font-medium min-h-[42px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold min-h-[42px] transition-colors"
            >
              Confirm Reject
            </button>
          </div>
        </form>
      </div>
    )
  }

  {/* Authorize Payout with Real On-Chain TxHash Dialog */ }
  {
    authorizePrompt && (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06070B]/80 backdrop-blur-md"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setAuthorizePrompt(null);
            setTxHashInput('');
          }
        }}
      >
        <form
          onSubmit={submitAuthorizePayout}
          className="nq-card w-full max-w-md rounded-t-2xl rounded-b-none sm:rounded-2xl p-5 sm:p-6 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          <div>
            <h3 className="font-display text-base font-bold text-white">Authorize & Settle Payout</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Send <strong className="text-[#34F5BE] font-mono">${authorizePrompt.amount.toFixed(2)} {authorizePrompt.currency}</strong> on{' '}
              <strong className="text-slate-200 font-mono">{authorizePrompt.network}</strong> from your wallet, then paste the transaction hash below.
            </p>
          </div>

          <div className="nq-inset p-3.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-400">
              <span>Recipient (@{authorizePrompt.username || 'user'})</span>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(authorizePrompt.destinationAddress)}
                className="text-[#38BDF8] hover:text-sky-300 font-medium transition-colors"
              >
                Copy Address
              </button>
            </div>
            <p className="font-mono text-slate-200 break-all select-all">
              {authorizePrompt.destinationAddress}
            </p>
            <div className="pt-2 flex flex-wrap gap-2">
              {authorizePrompt.network === 'TON' && (
                <a
                  href={buildTonkeeperTransferUrl(
                    authorizePrompt.destinationAddress,
                    authorizePrompt.amount,
                    `NexeraQuest payout for @${authorizePrompt.username || 'user'}`
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="nq-btn-secondary w-full py-2 px-3 text-[#38BDF8] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <span>Open in Tonkeeper (Pre-filled USDT)</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              {authorizePrompt.network === 'ARBITRUM' && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const hash = await sendArbitrumUsdtViaBrowserWallet(
                        authorizePrompt.destinationAddress,
                        authorizePrompt.amount
                      );
                      setTxHashInput(hash);
                      setBanner({
                        type: 'success',
                        text: `Broadcast Arbitrum USDT transfer: ${hash}`,
                      });
                    } catch (err: any) {
                      setBanner({ type: 'error', text: err.message });
                    }
                  }}
                  className="nq-btn-secondary w-full py-2 px-3 text-[#38BDF8] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Pay Arbitrum USDT via Browser Wallet</span>
                </button>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="admin-payout-txhash" className="block text-xs font-medium text-slate-300 mb-1.5">
              On-Chain Transaction Hash (txHash)
            </label>
            <input
              id="admin-payout-txhash"
              type="text"
              required
              minLength={6}
              value={txHashInput}
              onChange={(e) => setTxHashInput(e.target.value)}
              placeholder="Paste TON or EVM tx hash (min 6 chars)..."
              className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-3 text-[13px] font-mono text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setAuthorizePrompt(null);
                setTxHashInput('');
              }}
              className="nq-btn-secondary flex-1 py-2.5 rounded-xl text-xs font-medium min-h-[42px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={authorizingPayout}
              className="nq-btn-mint flex-1 py-2.5 disabled:opacity-50 rounded-xl text-xs font-semibold min-h-[42px]"
            >
              {authorizingPayout ? 'Settling...' : 'Confirm & Record Hash'}
            </button>
          </div>
        </form>
      </div>
    )
  }
    </div >
  );
};
