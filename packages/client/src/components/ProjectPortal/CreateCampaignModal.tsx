import React, { useRef, useState } from 'react';
import { api } from '../../api.js';
import { Campaign } from '../../types.js';
import { compressScreenshotFile } from '../../utils/imageCompression.js';
import { BANNER_PRESETS, generateBannerPresetDataUrl } from '../../utils/bannerPresets.js';
import { isXHostname } from '../../utils/xValidation.js';
import {
  CAMPAIGN_CATEGORY_OPTIONS,
  PROOF_TYPE_OPTIONS,
  parseCategories,
  parseProofTypes,
} from '../../utils/campaignMeta.js';
import { CampaignBanner } from '../common/CampaignBanner.js';
import { X, AlertCircle, ImagePlus, Link2, Sparkles, ChevronDown, ChevronUp, Check, Lock } from 'lucide-react';

interface CreateCampaignModalProps {
  defaultSponsorName?: string;
  campaign?: Campaign;
  onClose: () => void;
  onCreated: () => void;
}

function deriveTaskType(categories: string[], proofTypes: string[], externalUrl: string): string {
  if (isXHostname(externalUrl)) return 'TWITTER_FOLLOW';
  if (proofTypes.includes('AUTOMATIC_MEMBERSHIP') || categories.includes('COMMUNITY')) return 'TELEGRAM_JOIN';
  if (categories.includes('GROWTH')) return 'REFERRAL';
  if (categories.includes('TESTING') || proofTypes.includes('TEXT_RESPONSE')) return 'FEEDBACK';
  return 'CONTENT_SUBMIT';
}

function toggleSelection(current: string[], itemId: string): string[] {
  if (current.includes(itemId)) {
    return current.length > 1 ? current.filter((v) => v !== itemId) : current;
  }
  return [...current, itemId];
}

export const CreateCampaignModal: React.FC<CreateCampaignModalProps> = ({
  defaultSponsorName = '',
  campaign,
  onClose,
  onCreated,
}) => {
  const isEditing = Boolean(campaign);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sponsorName, setSponsorName] = useState(campaign?.project?.name || defaultSponsorName);
  const [sponsorTelegram, setSponsorTelegram] = useState(campaign?.project?.telegramChannel || '');
  const [sponsorWebsite, setSponsorWebsite] = useState(campaign?.project?.website || '');
  const [showSponsorExtras, setShowSponsorExtras] = useState(false);

  const [title, setTitle] = useState(campaign?.title || '');
  const [description, setDescription] = useState(campaign?.description || '');
  const [categories, setCategories] = useState<string[]>(
    campaign ? parseCategories(campaign.category) : ['COMMUNITY']
  );
  const [proofTypes, setProofTypes] = useState<string[]>(
    campaign ? parseProofTypes(campaign.proofType) : ['AUTOMATIC_MEMBERSHIP']
  );
  const [instructions, setInstructions] = useState(campaign?.instructions || '');
  const [externalUrl, setExternalUrl] = useState(campaign?.externalUrl || '');
  const [bannerUrl, setBannerUrl] = useState(campaign?.bannerUrl || '');
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [showBannerUrlInput, setShowBannerUrlInput] = useState(
    Boolean(campaign?.bannerUrl && !campaign.bannerUrl.startsWith('data:'))
  );
  const [compressingBanner, setCompressingBanner] = useState(false);

  const [rewardPerAction, setRewardPerAction] = useState(
    campaign ? campaign.rewardPerAction.toFixed(2) : '0.50'
  );
  const [targetSlots, setTargetSlots] = useState(
    campaign ? String(campaign.targetSlots) : '100'
  );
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
      setSelectedPresetId(null);
      setShowBannerUrlInput(false);
    } catch (err: any) {
      setError(err?.message || 'Could not process banner image.');
    } finally {
      setCompressingBanner(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleSelectBannerPreset = (presetId: string) => {
    try {
      setError('');
      const dataUrl = generateBannerPresetDataUrl(presetId);
      setBannerUrl(dataUrl);
      setSelectedPresetId(presetId);
      setShowBannerUrlInput(false);
    } catch (err: any) {
      setError(err?.message || 'Could not generate preset banner.');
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
      const basePayload = {
        sponsorName: trimmedSponsor,
        sponsorTelegram: sponsorTelegram.trim() || undefined,
        sponsorWebsite: sponsorWebsite.trim() || undefined,
        title: title.trim(),
        description: description.trim(),
        category: categories.join(','),
        taskType: deriveTaskType(categories, proofTypes, externalUrl),
        instructions: instructions.trim(),
        externalUrl: externalUrl.trim() || null,
        bannerUrl: bannerUrl.trim() || null,
        proofType: proofTypes.join(','),
      };

      if (campaign) {
        await api.updateCampaign(campaign.id, basePayload);
      } else {
        const created = await api.createCampaign({
          ...basePayload,
          rewardPerAction: reward,
          targetSlots: slots,
        });
        await api.fundCampaign(created.id);
      }

      onCreated();
      onClose();
    } catch (err: any) {
      setError(err.message || (campaign ? 'Failed to update campaign' : 'Failed to launch campaign'));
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
      <div className="relative w-full sm:max-w-lg nq-card rounded-t-2xl rounded-b-none sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              {isEditing ? 'Edit Campaign' : 'Launch Manual Campaign'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {isEditing
                ? 'Update sponsor info, banner artwork, categories, or verification methods.'
                : 'Enter sponsor details, choose or upload a banner, and lock escrow.'}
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
                  onClick={() => {
                    setBannerUrl('');
                    setSelectedPresetId(null);
                  }}
                  className="text-[11px] text-rose-300 hover:text-rose-200 font-medium transition-colors"
                >
                  Reset to Default Theme
                </button>
              )}
            </div>

            <CampaignBanner
              bannerUrl={bannerUrl.trim() || null}
              category={categories.join(',')}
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
                  onChange={(e) => {
                    setSelectedPresetId(null);
                    setBannerUrl(e.target.value);
                  }}
                  className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-xs font-mono text-white placeholder-slate-600 focus:outline-none focus:border-[#38BDF8] transition-colors"
                />
              </div>
            )}

            {/* Built-in One-Click Web3 Banner Presets */}
            <div className="space-y-1.5 pt-0.5">
              <span className="block text-[11px] text-slate-400 font-medium">
                Or Pick Built-In Web3 Banner Preset
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {BANNER_PRESETS.map((preset) => {
                  const active = selectedPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectBannerPreset(preset.id)}
                      className={`group relative overflow-hidden rounded-xl border px-2.5 py-2 text-left transition ${
                        active
                          ? 'border-[#38BDF8] ring-1 ring-[#38BDF8]/40'
                          : 'border-white/[0.08] hover:border-white/[0.2]'
                      } bg-gradient-to-br ${preset.swatchClass}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-white truncate">
                          {preset.label}
                        </span>
                        {active && <Check className="w-3 h-3 text-[#38BDF8] shrink-0" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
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

          {/* Multi-Select Pill Controls (no native dropdowns) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs text-slate-300 font-medium">Categories *</span>
              <span className="text-[11px] font-mono text-[#38BDF8]">
                Select multiple ({categories.length})
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Select one or more campaign categories">
              {CAMPAIGN_CATEGORY_OPTIONS.map((cat) => {
                const active = categories.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setCategories((prev) => toggleSelection(prev, cat.id))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition inline-flex items-center gap-1.5 ${active
                        ? 'bg-gradient-to-r from-[#2D8CFF] to-[#38BDF8] text-[#05070C] font-semibold border-transparent shadow-sm'
                        : 'bg-[#07090F] border-white/[0.08] text-slate-300 hover:text-white hover:border-white/[0.18]'
                      }`}
                  >
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span>{cat.id === 'SOCIAL' ? 'Social (X)' : cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs text-slate-300 font-medium">Verification Methods *</span>
              <span className="text-[11px] font-mono text-[#34F5BE]">
                Select multiple ({proofTypes.length})
              </span>
            </div>
            <div
              className="grid grid-cols-2 gap-2"
              role="group"
              aria-label="Select one or more verification methods"
            >
              {PROOF_TYPE_OPTIONS.map((opt) => {
                const active = proofTypes.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setProofTypes((prev) => toggleSelection(prev, opt.id))}
                    className={`text-left px-3 py-2 rounded-xl border transition flex items-start justify-between gap-2 ${active
                        ? 'bg-[#38BDF8]/12 border-[#38BDF8]/45 text-white'
                        : 'bg-[#07090F] border-white/[0.08] text-slate-300 hover:border-white/[0.18]'
                      }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{opt.hint}</div>
                    </div>
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition ${active
                          ? 'bg-[#38BDF8] border-[#38BDF8] text-[#05070C]'
                          : 'border-white/[0.18] bg-transparent'
                        }`}
                    >
                      {active && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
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
                disabled={isEditing}
                value={rewardPerAction}
                onChange={(e) => setRewardPerAction(e.target.value)}
                className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] font-mono text-white focus:outline-none focus:border-[#38BDF8] tabular-nums transition-colors disabled:opacity-55 disabled:cursor-not-allowed"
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
                disabled={isEditing}
                value={targetSlots}
                onChange={(e) => setTargetSlots(e.target.value)}
                className="w-full bg-[#07090F] border border-white/[0.08] rounded-xl p-2.5 text-[13px] font-mono text-white focus:outline-none focus:border-[#38BDF8] tabular-nums transition-colors disabled:opacity-55 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          {isEditing ? (
            <div className="nq-inset p-3.5 flex items-center gap-2.5 text-xs text-slate-400">
              <Lock className="w-4 h-4 text-[#38BDF8] shrink-0" />
              <span>
                Escrow budget (<span className="font-mono text-slate-200">${rewardPool.toFixed(2)} USDT</span>) is locked on-ledger. Use <strong className="text-slate-200">Top Up</strong> on Sponsor Dashboard to add more spots.
              </span>
            </div>
          ) : (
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
          )}

          <button
            type="submit"
            disabled={loading || compressingBanner}
            className="nq-btn-primary w-full py-3 font-semibold rounded-xl text-[13px] transition disabled:opacity-50 min-h-[44px]"
          >
            {loading
              ? isEditing
                ? 'Saving Changes...'
                : 'Locking Escrow & Launching...'
              : isEditing
              ? 'Save Campaign Changes'
              : `Fund Escrow & Launch ($${totalCost.toFixed(2)})`}
          </button>
        </form>
      </div>
    </div>
  );
};
