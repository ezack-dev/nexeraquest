import React, { useRef, useState } from 'react';
import { api } from '../../api.js';
import { compressScreenshotFile } from '../../utils/imageCompression.js';
import { CampaignBanner } from '../common/CampaignBanner.js';
import { X, AlertCircle, ImagePlus, Link2, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';

interface CreateCampaignModalProps {
  defaultSponsorName?: string;
  onClose: () => void;
  onCreated: () => void;
}

const CATEGORIES = [
  { id: 'COMMUNITY', label: 'Community' },
  { id: 'SOCIAL', label: 'Social (X)' },
  { id: 'GROWTH', label: 'Growth' },
  { id: 'CREATIVE', label: 'Creative' },
  { id: 'TESTING', label: 'Testnet' },
] as const;

const PROOF_OPTIONS = [
  { id: 'AUTOMATIC_MEMBERSHIP', label: 'Auto Bot Check', hint: 'Instant Telegram check' },
  { id: 'LINK_SUBMISSION', label: 'Post / Action URL', hint: 'Verify tweet or link' },
  { id: 'SCREENSHOT_UPLOAD', label: 'Screenshot Proof', hint: 'Visual submission' },
  { id: 'TEXT_RESPONSE', label: 'Written Report', hint: 'Detailed text review' },
] as const;

function deriveTaskType(category: string, proofType: string): string {
  if (category === 'SOCIAL' || proofType === 'LINK_SUBMISSION') return 'TWITTER_FOLLOW';
  if (category === 'GROWTH') return 'REFERRAL';
  if (category === 'CREATIVE') return 'CONTENT_SUBMIT';
  if (category === 'TESTING' || proofType === 'TEXT_RESPONSE') return 'FEEDBACK';
  return 'TELEGRAM_JOIN';
}

export const CreateCampaignModal: React.FC<CreateCampaignModalProps> = ({
  defaultSponsorName = '',
  onClose,
  onCreated,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sponsorName, setSponsorName] = useState(defaultSponsorName);
  const [sponsorTelegram, setSponsorTelegram] = useState('');
  const [sponsorWebsite, setSponsorWebsite] = useState('');
  const [showSponsorExtras, setShowSponsorExtras] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('COMMUNITY');
  const [proofType, setProofType] = useState('AUTOMATIC_MEMBERSHIP');
  const [instructions, setInstructions] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [showBannerUrlInput, setShowBannerUrlInput] = useState(false);
  const [compressingBanner, setCompressingBanner] = useState(false);

  const [rewardPerAction, setRewardPerAction] = useState('0.50');
  const [targetSlots, setTargetSlots] = useState('100');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const reward = parseFloat(rewardPerAction) || 0;
  const slots = parseInt(targetSlots, 10) || 0;
  const rewardPool = reward * slots;
  const platformFee = rewardPool * 0.2;
  const totalCost = rewardPool + platformFee;

  const handleBannerFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError('');
    setCompressingBanner(true);
    try {
      const dataUrl = await compressScreenshotFile(file);
      setBannerUrl(dataUrl);
      setShowBannerUrlInput(false);
    } catch (err: any) {
      setError(err?.message || 'Could not process banner image.');
    } finally {
      setCompressingBanner(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedSponsor = sponsorName.trim();
    if (!trimmedSponsor) {
      setError('Enter the Sponsor / Project Name manually to launch this quest.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const created = await api.createCampaign({
        sponsorName: trimmedSponsor,
        sponsorTelegram: sponsorTelegram.trim() || undefined,
        sponsorWebsite: sponsorWebsite.trim() || undefined,
        title: title.trim(),
        description: description.trim(),
        category,
        taskType: deriveTaskType(category, proofType),
        instructions: instructions.trim(),
        externalUrl: externalUrl.trim() || null,
        bannerUrl: bannerUrl.trim() || null,
        rewardPerAction: reward,
        targetSlots: slots,
        proofType,
      });

      await api.fundCampaign(created.id);
      onCreated();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to launch campaign');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#06070B]/80 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full sm:max-w-lg nq-card rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">Launch Manual Campaign</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Enter sponsor details, upload a quest banner, and lock escrow.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-slate-400 hover:text-white p-2 rounded-lg hover:bg-white/[0.06] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-5 overflow-y-auto space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl flex items-center gap-2 text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Live Web3 Banner Preview & Uploader */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-300 font-medium flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Campaign Banner Preview</span>
              </span>
              {bannerUrl && (
                <button
                  type="button"
                  onClick={() => setBannerUrl('')}
                  className="text-[11px] text-rose-300 hover:text-rose-200 font-medium transition-colors"
                >
                  Reset to Default Theme
                </button>
              )}
            </div>

            <CampaignBanner
              bannerUrl={bannerUrl.trim() || null}
              category={category}
              sponsorName={sponsorName.trim() || 'Sponsor Brand'}
              title={title.trim() || 'Your Web3 Quest Title'}
              subtitle={title.trim() || 'Preview how contributors will see your quest card'}
              heightClass="h-28"
              topRight={
                <span className="nq-reward-pill px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold tabular-nums">
                  +${reward > 0 ? reward.toFixed(2) : '0.50'} USDT
                </span>
              }
            />

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleBannerFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={compressingBanner}
                onClick={() => fileInputRef.current?.click()}
                className="nq-btn-secondary px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>{compressingBanner ? 'Optimizing...' : bannerUrl ? 'Replace Banner Image' : 'Upload Banner Image'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowBannerUrlInput((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition inline-flex items-center gap-1.5 ${showBannerUrlInput
                    ? 'bg-[#38BDF8]/12 border-[#38BDF8]/35 text-[#38BDF8]'
                    : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:text-white'
                  }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Paste Image URL</span>
              </button>
            </div>

            {showBannerUrlInput && (
              <div>
                <label htmlFor="camp-banner-url" className="sr-only">
                  Banner Image HTTPS URL
                </label>
                <input
                  id="camp-banner-url"
                  type="url"
                  placeholder="https://cdn.example.com/quest-banner.png"
                  value={bannerUrl.startsWith('data:') ? '' : bannerUrl}
                  onChange={(e) => setBannerUrl(e.target.value)}
                  className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-xs font-mono text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
                />
              </div>
            )}
          </div>

          {/* Manual Sponsor Name Input (no dropdown) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="camp-sponsor-name" className="block text-xs text-slate-300 font-medium">
                Sponsor / Project Name *
              </label>
              <button
                type="button"
                onClick={() => setShowSponsorExtras((prev) => !prev)}
                className="text-[11px] text-[#38BDF8] hover:text-sky-300 inline-flex items-center gap-1 font-medium"
              >
                <span>{showSponsorExtras ? 'Hide Brand Links' : '+ Brand Telegram / Web'}</span>
                {showSponsorExtras ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            </div>
            <input
              id="camp-sponsor-name"
              type="text"
              required
              placeholder="Type sponsor name, e.g. TonVerse DEX"
              value={sponsorName}
              onChange={(e) => setSponsorName(e.target.value)}
              className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
            />
            {showSponsorExtras && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                <input
                  id="camp-sponsor-telegram"
                  type="text"
                  placeholder="Sponsor Telegram (optional)"
                  value={sponsorTelegram}
                  onChange={(e) => setSponsorTelegram(e.target.value)}
                  className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
                />
                <input
                  id="camp-sponsor-website"
                  type="url"
                  placeholder="https://sponsor.xyz (optional)"
                  value={sponsorWebsite}
                  onChange={(e) => setSponsorWebsite(e.target.value)}
                  className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor="camp-title" className="block text-xs text-slate-300 font-medium mb-1.5">
              Campaign Title *
            </label>
            <input
              id="camp-title"
              type="text"
              required
              placeholder="e.g. Join Official Announcements Channel"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
            />
          </div>

          <div>
            <label htmlFor="camp-description" className="block text-xs text-slate-300 font-medium mb-1.5">
              Short Description *
            </label>
            <input
              id="camp-description"
              type="text"
              required
              placeholder="What makes this protocol quest exciting?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
            />
          </div>

          {/* Manual Pill Selectors (no native dropdowns) */}
          <div className="space-y-2">
            <span className="block text-xs text-slate-300 font-medium">Category</span>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${active
                        ? 'bg-gradient-to-r from-[#2D8CFF] to-[#38BDF8] text-[#05070C] font-semibold border-transparent shadow-sm'
                        : 'bg-[#07090F] border-white/[0.08] text-slate-300 hover:text-white hover:border-white/[0.18]'
                      }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs text-slate-300 font-medium">Verification Method</span>
            <div className="grid grid-cols-2 gap-2">
              {PROOF_OPTIONS.map((opt) => {
                const active = proofType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setProofType(opt.id)}
                    className={`text-left px-3 py-2 rounded-xl border transition ${active
                        ? 'bg-[#38BDF8]/12 border-[#38BDF8]/45 text-white'
                        : 'bg-[#07090F] border-white/[0.08] text-slate-300 hover:border-white/[0.18]'
                      }`}
                  >
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="camp-external-url" className="block text-xs text-slate-300 font-medium mb-1.5">
              Target Action URL
            </label>
            <input
              id="camp-external-url"
              type="text"
              placeholder="e.g. https://t.me/your_channel or https://x.com/..."
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
            />
          </div>

          <div>
            <label htmlFor="camp-instructions" className="block text-xs text-slate-300 font-medium mb-1.5">
              Step-by-Step Instructions *
            </label>
            <textarea
              id="camp-instructions"
              required
              rows={3}
              placeholder={'1. Visit target URL\n2. Complete action\n3. Submit proof or tap Verify'}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] resize-none transition-colors"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="camp-reward" className="block text-xs text-slate-300 font-medium mb-1.5">
                Reward per Spot (USDT) *
              </label>
              <input
                id="camp-reward"
                type="number"
                step="0.05"
                min="0.05"
                required
                value={rewardPerAction}
                onChange={(e) => setRewardPerAction(e.target.value)}
                className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] font-mono text-white focus:outline-none focus:border-[#38BDF8] tabular-nums transition-colors"
              />
            </div>

            <div>
              <label htmlFor="camp-slots" className="block text-xs text-slate-300 font-medium mb-1.5">
                Target Completions *
              </label>
              <input
                id="camp-slots"
                type="number"
                min="1"
                required
                value={targetSlots}
                onChange={(e) => setTargetSlots(e.target.value)}
                className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] font-mono text-white focus:outline-none focus:border-[#38BDF8] tabular-nums transition-colors"
              />
            </div>
          </div>

          <div className="nq-inset p-4 space-y-2">
            <div className="flex justify-between text-xs text-slate-400">
              <span>Escrow Reward Pool ({slots} × ${reward.toFixed(2)})</span>
              <span className="font-mono text-slate-200 tabular-nums">${rewardPool.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-xs text-slate-400">
              <span>Platform Verification Fee (20%)</span>
              <span className="font-mono text-slate-200 tabular-nums">${platformFee.toFixed(2)}</span>
            </div>
            <div className="border-t border-white/[0.08] pt-2.5 flex justify-between items-center font-medium">
              <span className="text-[13px] text-white font-display">Total Upfront Escrow</span>
              <span className="font-mono text-[#34F5BE] font-semibold text-base tabular-nums">
                ${totalCost.toFixed(2)} USDT
              </span>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || compressingBanner}
            className="nq-btn-primary w-full py-3 font-semibold rounded-xl text-[13px] transition disabled:opacity-50 min-h-[44px]"
          >
            {loading ? 'Locking Escrow & Launching...' : `Fund Escrow & Launch ($${totalCost.toFixed(2)})`}
          </button>
        </form>
      </div>
    </div>
  );
};
