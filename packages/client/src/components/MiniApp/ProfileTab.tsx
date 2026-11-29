import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext.js';
import { api } from '../../api.js';
import { UserAvatar } from '../UserAvatar.js';
import { SignInPromptCard } from '../SignInPromptCard.js';
import { Shield, Award, Users, Copy, Check, TrendingUp } from 'lucide-react';

export const ProfileTab: React.FC = () => {
  const { user, authMode, loading: authLoading, authConfig } = useAuth();
  const [profileData, setProfileData] = useState<any>(null);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (!user) {
      setProfileData(null);
      return;
    }
    const fetchProfile = async () => {
      try {
        const data = await api.getUserProfile(user.id);
        setProfileData(data);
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
  const trustTier =
    trustScore >= 80 ? 'Elite Contributor' : trustScore >= 65 ? 'Verified Pioneer' : 'Member';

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Identity & Trust Card */}
        <div className="lg:col-span-5 space-y-3.5">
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
                className={`text-[11px] font-mono font-medium px-2.5 py-1 rounded-lg border shrink-0 ${
                  authMode === 'demo'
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
                <span className="text-xs font-medium text-[#34F5BE] inline-flex items-center gap-1 mt-1">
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
                className="flex-1 min-w-0 nq-inset rounded-xl px-3 py-2 text-xs text-slate-300 font-mono select-all focus:outline-none"
              />
              <button
                type="button"
                onClick={copyRefLink}
                className="px-4 py-2 nq-btn-primary rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 min-h-[38px]"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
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
                      className={`font-mono font-semibold text-xs tabular-nums shrink-0 ${
                        evt.delta >= 0 ? 'text-[#34F5BE]' : 'text-rose-400'
                      }`}
                    >
                      {evt.delta >= 0 ? `+${evt.delta}` : evt.delta}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
