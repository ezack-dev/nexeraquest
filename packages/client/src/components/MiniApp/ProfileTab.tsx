import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.js';
import { api } from '../../api.js';
import { LeaderboardEntry } from '../../types.js';
import { UserAvatar } from '../UserAvatar.js';
import { SignInPromptCard } from '../SignInPromptCard.js';
import { Shield, Award, Users, Copy, Check, TrendingUp, Trophy, ExternalLink, Link2, ShieldCheck } from 'lucide-react';

function getTrustTierInfo(score: number) {
  if (score >= 80) {
    return {
      label: 'Elite Validator',
      nextLabel: null,
      nextThreshold: 100,
      progressPct: 100,
      colorClass: 'text-[#34F5BE]',
    };
  }
  if (score >= 65) {
    return {
      label: 'Verified Pioneer',
      nextLabel: 'Elite Validator (80)',
      nextThreshold: 80,
      progressPct: Math.min(100, ((score - 65) / 15) * 100),
      colorClass: 'text-[#38BDF8]',
    };
  }
  if (score > 20) {
    return {
      label: 'Contributor',
      nextLabel: 'Verified Pioneer (65)',
      nextThreshold: 65,
      progressPct: Math.min(100, (score / 65) * 100),
      colorClass: 'text-[#34F5BE]',
    };
  }
  return {
    label: 'Restricted',
    nextLabel: 'Active Restoration (21+)',
    nextThreshold: 21,
    progressPct: Math.min(100, (score / 21) * 100),
    colorClass: 'text-rose-400',
  };
}

export const ProfileTab: React.FC = () => {
  const { user, authMode, loading: authLoading, authConfig, refreshUser } = useAuth();
  const [profileData, setProfileData] = useState<any>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [copied, setCopied] = useState<boolean>(false);
  const [copiedBioCode, setCopiedBioCode] = useState<boolean>(false);
  const [xInput, setXInput] = useState<string>('');
  const [savingX, setSavingX] = useState<boolean>(false);
  const [verifyingX, setVerifyingX] = useState<boolean>(false);
  const [xFeedback, setXFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api.getLeaderboard().then(setLeaderboard).catch(() => setLeaderboard([]));
  }, []);

  useEffect(() => {
    if (!user) {
      setProfileData(null);
      return;
    }
    const fetchProfile = async () => {
      try {
        const data = await api.getUserProfile(user.id);
        setProfileData(data);
        setXInput(data?.user?.xHandle ? `@${data.user.xHandle}` : '');
      } catch (err) {
        console.error('Failed to load profile:', err);
      }
    };
    fetchProfile();
  }, [user]);

  if (!authLoading && !user) {
    return (
      <SignInPromptCard
        title="Sign in to View Profile"
        description="Connect your Telegram account to view your Trust Score, referral link, and reputation history."
      />
    );
  }

  const botHandle = authConfig.botUsername || 'nexeraquest_bot';
  const referralLink = `https://t.me/${botHandle}?start=ref_${user?.referralCode || 'NQ123'}`;

  const copyRefLink = () => {
    navigator.clipboard.writeText(referralLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const displayUser = profileData?.user || user;
  const fullName =
    [displayUser?.firstName, displayUser?.lastName].filter(Boolean).join(' ') ||
    displayUser?.username ||
    'Contributor';
  const trustScore = displayUser?.trustScore ?? 50;
  const tierInfo = getTrustTierInfo(trustScore);
  const trustTier = tierInfo.label;

  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (trustScore / 100) * circumference;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-display font-bold text-white tracking-[-0.03em]">
          Reputation Passport
        </h2>
        <p className="text-[13px] text-slate-400 mt-0.5">
          On-chain quest identity, Trust Score, and referral graph
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Left: Identity & Trust Card */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-5 nq-vault-card rounded-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <UserAvatar
                  user={displayUser}
                  sizeClass="w-12 h-12"
                  roundedClass="rounded-xl"
                  textClass="text-base"
                />
                <div className="min-w-0">
                  <h3 className="text-base font-display font-bold text-white tracking-[-0.02em] truncate">
                    {fullName}
                  </h3>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    @{displayUser?.username || 'user'}
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-mono font-medium px-2.5 py-1 rounded-lg border shrink-0 ${authMode === 'demo'
                    ? 'bg-white/[0.05] border-white/[0.08] text-slate-400'
                    : 'bg-[#2D8CFF]/15 border-[#2D8CFF]/30 text-[#38BDF8]'
                  }`}
              >
                {authMode === 'telegram_miniapp'
                  ? 'Mini App'
                  : authMode === 'telegram_widget'
                    ? 'Telegram'
                    : authMode === 'admin_passcode'
                      ? 'Admin'
                      : 'Sandbox'}
              </span>
            </div>

            {/* Trust Score Summary */}
            <div className="p-4 nq-inset rounded-xl flex items-center justify-between gap-4">
              <div>
                <span className="text-xs text-slate-400 block">Trust Score</span>
                <div className="flex items-baseline gap-1 mt-0.5">
                  <span className="text-2xl font-display font-bold text-white font-mono tabular-nums">
                    {trustScore}
                  </span>
                  <span className="text-xs text-slate-500 font-mono">/ 100</span>
                </div>
                <span className={`text-xs font-medium inline-flex items-center gap-1 mt-1 ${tierInfo.colorClass}`}>
                  <Shield className="w-3.5 h-3.5" />
                  <span>{trustTier}</span>
                </span>
              </div>

              <div className="relative w-16 h-16 flex items-center justify-center shrink-0">
                <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                  <defs>
                    <linearGradient id="nqTrustRing" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#38BDF8" />
                      <stop offset="1" stopColor="#20E3B2" />
                    </linearGradient>
                  </defs>
                  <circle cx="32" cy="32" r={radius} stroke="rgba(255,255,255,0.08)" strokeWidth="5" fill="none" />
                  <circle
                    cx="32"
                    cy="32"
                    r={radius}
                    stroke="url(#nqTrustRing)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    fill="none"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                  />
                </svg>
                <span className="absolute text-xs font-mono font-semibold text-white tabular-nums">
                  {trustScore}%
                </span>
              </div>
            </div>

            {/* Next Trust Tier Progress */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>{tierInfo.nextLabel ? `Next: ${tierInfo.nextLabel}` : 'Maximum Reputation Tier'}</span>
                <span className="tabular-nums">
                  {tierInfo.nextLabel ? `${Math.max(0, tierInfo.nextThreshold - trustScore)} pts to go` : '100%'}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#2D8CFF] to-[#20E3B2] transition-all"
                  style={{ width: `${Math.max(6, tierInfo.progressPct)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-3.5 nq-card rounded-2xl text-center">
              <Award className="w-4 h-4 text-[#34F5BE] mx-auto mb-1" />
              <span className="text-[11px] text-slate-400 block">Completed</span>
              <span className="text-sm font-display font-bold text-white font-mono tabular-nums">
                {profileData?.stats?.completedQuests ?? 0}
              </span>
            </div>
            <div className="p-3.5 nq-card rounded-2xl text-center">
              <TrendingUp className="w-4 h-4 text-[#38BDF8] mx-auto mb-1" />
              <span className="text-[11px] text-slate-400 block">Approval</span>
              <span className="text-sm font-display font-bold text-white font-mono tabular-nums">
                {profileData?.stats?.approvalRate ?? 100}%
              </span>
            </div>
            <div className="p-3.5 nq-card rounded-2xl text-center">
              <Users className="w-4 h-4 text-slate-300 mx-auto mb-1" />
              <span className="text-[11px] text-slate-400 block">Referrals</span>
              <span className="text-sm font-display font-bold text-white font-mono tabular-nums">
                {profileData?.stats?.referralsCount ?? 0}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Invite Link & Score History */}
        <div className="lg:col-span-7 space-y-4">
          <div className="p-5 nq-card rounded-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label htmlFor="referral-link-input" className="font-display font-semibold text-sm text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#38BDF8]" />
                <span>Invite Friends</span>
              </label>
              {authConfig.referralBonusEnabled && (authConfig.referralBonusAmount ?? 0) > 0 ? (
                <span className="nq-reward-pill px-2.5 py-0.5 rounded-lg font-mono text-xs tabular-nums">
                  +{(authConfig.referralBonusAmount ?? 1).toFixed(2)} USDT / invite
                </span>
              ) : (
                <span className="text-slate-400 font-mono text-[11px]">Referral Tracking</span>
              )}
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {authConfig.referralBonusEnabled && (authConfig.referralBonusAmount ?? 0) > 0
                ? 'Earn rewards when friends sign up through your link and complete their first quest.'
                : 'Share your invite link with friends to track your referrals on your profile.'}
            </p>

            <div className="flex items-center gap-2 pt-0.5">
              <input
                id="referral-link-input"
                name="referralLink"
                type="text"
                readOnly
                value={referralLink}
                className="flex-1 min-w-0 h-10 nq-inset rounded-xl px-3 text-xs text-slate-300 font-mono select-all focus:outline-none"
              />
              <button
                type="button"
                onClick={copyRefLink}
                className="h-10 px-4 nq-btn-primary rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {/* Linked X Account */}
          <div className="p-5 nq-card rounded-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="profile-x-handle" className="font-display font-semibold text-sm text-white flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-[#38BDF8]" />
                <span>Linked X Account</span>
              </label>
              {displayUser?.xHandle ? (
                <div className="flex items-center gap-1.5">
                  <a
                    href={`https://x.com/${displayUser.xHandle}`}
                    target="_blank"
                    rel="noreferrer"
                    className="nq-reward-pill px-2.5 py-0.5 rounded-lg font-mono text-xs inline-flex items-center gap-1 hover:opacity-90"
                  >
                    <span>@{displayUser.xHandle}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  {displayUser.xVerified ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#34F5BE]/15 border border-[#34F5BE]/30 text-[#34F5BE] text-[11px] font-mono font-semibold">
                      <ShieldCheck className="w-3 h-3" />
                      <span>Verified</span>
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-lg bg-amber-500/12 border border-amber-400/25 text-amber-300 text-[11px] font-mono">
                      Unverified
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-[11px] font-mono text-amber-400">Not Linked</span>
              )}
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Bind your public X (@handle) so only your posts can be submitted for X quests. Put{' '}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(`NQ-${displayUser?.referralCode || 'USER'}`);
                  setCopiedBioCode(true);
                  setTimeout(() => setCopiedBioCode(false), 1800);
                }}
                title="Copy bio verification code"
                className="inline-flex items-center gap-1 font-mono text-slate-100 bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] rounded px-1.5 py-0.5 text-[11px] transition"
              >
                <span>NQ-{displayUser?.referralCode || 'USER'}</span>
                {copiedBioCode ? <Check className="w-2.5 h-2.5 text-[#34F5BE]" /> : <Copy className="w-2.5 h-2.5 text-[#38BDF8]" />}
              </button>{' '}
              in your X bio, then tap <strong className="text-slate-200">Verify Bio Code</strong> for instant ownership verification (+3 Trust).
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!xInput.trim()) return;
                try {
                  setSavingX(true);
                  setXFeedback(null);
                  const res = await api.bindXHandle(xInput);
                  await refreshUser();
                  const freshProfile = user ? await api.getUserProfile(user.id) : null;
                  if (freshProfile) setProfileData(freshProfile);
                  setXInput(`@${res.xHandle}`);
                  setXFeedback({ type: 'success', text: res.message });
                } catch (err: any) {
                  setXFeedback({ type: 'error', text: err.message || 'Failed to link X handle' });
                } finally {
                  setSavingX(false);
                }
              }}
              className="flex flex-wrap sm:flex-nowrap items-center gap-2"
            >
              <input
                id="profile-x-handle"
                type="text"
                value={xInput}
                onChange={(e) => setXInput(e.target.value)}
                placeholder="@your_x_handle or https://x.com/..."
                className="flex-1 min-w-[160px] h-10 nq-inset rounded-xl px-3 text-xs text-slate-200 font-mono placeholder-slate-500 focus:outline-none focus:border-[#38BDF8]"
              />
              <button
                type="submit"
                disabled={savingX || !xInput.trim()}
                className="nq-btn-secondary h-10 px-3.5 rounded-xl text-xs font-semibold shrink-0 disabled:opacity-50"
              >
                {savingX ? 'Saving...' : displayUser?.xHandle ? 'Update' : 'Link X'}
              </button>
              {displayUser?.xHandle && !displayUser?.xVerified && (
                <button
                  type="button"
                  disabled={verifyingX}
                  onClick={async () => {
                    try {
                      setVerifyingX(true);
                      setXFeedback(null);
                      const res = await api.verifyXBio();
                      await refreshUser();
                      const freshProfile = user ? await api.getUserProfile(user.id) : null;
                      if (freshProfile) setProfileData(freshProfile);
                      setXFeedback({ type: 'success', text: res.message });
                    } catch (err: any) {
                      setXFeedback({ type: 'error', text: err.message || 'Bio verification failed' });
                    } finally {
                      setVerifyingX(false);
                    }
                  }}
                  className="nq-btn-mint h-10 px-3.5 rounded-xl text-xs font-semibold shrink-0 inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{verifyingX ? 'Checking...' : 'Verify Bio Code'}</span>
                </button>
              )}
            </form>
            {xFeedback && (
              <p className={`text-xs ${xFeedback.type === 'success' ? 'text-[#34F5BE]' : 'text-rose-400'}`}>
                {xFeedback.text}
              </p>
            )}
          </div>

          {/* Reputation History */}
          <div className="p-5 nq-card rounded-2xl space-y-3">
            <h3 className="text-sm font-display font-semibold text-white">Score History</h3>
            {!profileData?.recentTrustEvents || profileData.recentTrustEvents.length === 0 ? (
              <div className="p-6 nq-inset rounded-xl text-center text-xs text-slate-500">
                No score updates yet.
              </div>
            ) : (
              <div className="space-y-2">
                {profileData.recentTrustEvents.map((evt: any) => (
                  <div
                    key={evt.id}
                    className="p-3 nq-inset rounded-xl flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-200 truncate">{evt.reason}</p>
                      <p className="text-[11px] text-slate-500">{new Date(evt.createdAt).toLocaleDateString()}</p>
                    </div>
                    <span
                      className={`font-mono font-semibold text-xs tabular-nums shrink-0 ${evt.delta >= 0 ? 'text-[#34F5BE]' : 'text-rose-400'
                        }`}
                    >
                      {evt.delta >= 0 ? `+${evt.delta}` : evt.delta}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Top Contributors Leaderboard */}
          <div className="p-5 nq-card rounded-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-white flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-400" />
                <span>Top Contributors</span>
              </h3>
              <span className="text-[11px] font-mono text-slate-500">Top {leaderboard.length}</span>
            </div>

            {leaderboard.length === 0 ? (
              <div className="p-6 nq-inset rounded-xl text-center text-xs text-slate-500">
                Complete quests to rank on the leaderboard.
              </div>
            ) : (
              <div className="space-y-2">
                {leaderboard.map((entry, idx) => {
                  const isMe = entry.id === user?.id;
                  const entryName =
                    [entry.firstName, entry.lastName].filter(Boolean).join(' ') ||
                    entry.username ||
                    'Contributor';

                  return (
                    <div
                      key={entry.id}
                      className={`p-2.5 nq-inset rounded-xl flex items-center justify-between gap-3 text-xs ${isMe ? 'border-[#38BDF8]/40 bg-[#2D8CFF]/10' : ''
                        }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 text-center font-mono font-bold text-slate-400 tabular-nums shrink-0">
                          #{idx + 1}
                        </span>
                        <UserAvatar
                          user={entry}
                          sizeClass="w-7 h-7"
                          roundedClass="rounded-lg"
                          textClass="text-[11px]"
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-200 truncate">
                            {entryName}{' '}
                            {isMe && <span className="text-[10px] font-mono text-[#38BDF8]">(You)</span>}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono truncate">
                            {entry.completedQuests} quests verified
                          </p>
                        </div>
                      </div>
                      <span className="font-mono font-semibold text-[#34F5BE] tabular-nums shrink-0">
                        {entry.trustScore} Trust
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
