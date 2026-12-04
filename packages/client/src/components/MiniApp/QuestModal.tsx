import React, { useState, useEffect } from 'react';
import { Campaign, TaskInstance } from '../../types.js';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.js';
import { ProofPayloadPreview } from '../ProofPayloadPreview.js';
import { CampaignBanner } from '../common/CampaignBanner.js';
import { compressScreenshotFile } from '../../utils/imageCompression.js';
import { isXQuestCampaign } from '../../utils/xValidation.js';
import { parseProofTypes, PROOF_TYPE_OPTIONS } from '../../utils/campaignMeta.js';
import {
  X,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Clock,
  ArrowRight,
  Upload,
  Trash2,
  Link2,
} from 'lucide-react';

interface QuestModalProps {
  campaign: Campaign;
  existingTask?: TaskInstance;
  onClose: () => void;
  onComplete: () => void;
}

export const QuestModal: React.FC<QuestModalProps> = ({
  campaign,
  existingTask,
  onClose,
  onComplete,
}) => {
  const { user, refreshUser, setShowLoginModal } = useAuth();
  const allowedProofTypes = parseProofTypes(campaign.proofType);
  const [selectedProofType, setSelectedProofType] = useState<string>(allowedProofTypes[0]);
  const [taskInstance, setTaskInstance] = useState<TaskInstance | null>(existingTask || null);
  const [loading, setLoading] = useState<boolean>(false);
  const [proofPayload, setProofPayload] = useState<string>('');
  const [xHandleInput, setXHandleInput] = useState<string>('');
  const [bindingX, setBindingX] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<string | null>(null);
  const [claimedLocally, setClaimedLocally] = useState<boolean>(false);
  const [reservedLocally, setReservedLocally] = useState<boolean>(false);
  const [initialCompleted] = useState<number>(
    Math.max(campaign.completedSlots, campaign.reservedSlots ?? campaign.completedSlots)
  );

  useEffect(() => {
    setSelectedProofType(parseProofTypes(campaign.proofType)[0]);
    setProofPayload('');
    setError(null);
  }, [campaign.id, campaign.proofType]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleStartTask = async () => {
    if (!user) return;
    try {
      setLoading(true);
      setError(null);
      const res = await api.startTask(campaign.id, user.id);
      setTaskInstance(res.taskInstance);
    } catch (err: any) {
      setError(err.message || 'Failed to start quest');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    if (!taskInstance) return;
    try {
      setLoading(true);
      setError(null);
      const res = await api.verifyTask(taskInstance.id, proofPayload, selectedProofType);
      setSuccessResult(res.message);
      if (res.success || res.status === 'VERIFIED') {
        setClaimedLocally(true);
        setReservedLocally(true);
      } else if (res.status === 'PENDING') {
        setReservedLocally(true);
      }
      await refreshUser();
      onComplete();
    } catch (err: any) {
      setError(err.message || 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  const isXQuest = selectedProofType === 'LINK_SUBMISSION' && isXQuestCampaign(campaign);

  const handleQuickBindX = async () => {
    if (!xHandleInput.trim()) return;
    try {
      setBindingX(true);
      setError(null);
      await api.bindXHandle(xHandleInput);
      await refreshUser();
      setXHandleInput('');
    } catch (err: any) {
      setError(err.message || 'Could not link X handle');
    } finally {
      setBindingX(false);
    }
  };

  const baseUsed = Math.max(campaign.completedSlots, campaign.reservedSlots ?? campaign.completedSlots);
  const effectiveCompleted = reservedLocally ? Math.max(baseUsed, initialCompleted + 1) : baseUsed;
  const slotsRemaining = Math.max(0, campaign.targetSlots - effectiveCompleted);

  const alreadyApproved = existingTask?.status === 'APPROVED' && !successResult;
  const alreadySubmitted = existingTask?.status === 'SUBMITTED' && !successResult;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-lg nq-card border-t sm:border border-white/[0.12] rounded-t-2xl rounded-b-none sm:rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-medium text-slate-300 truncate">
              {campaign.project?.name || 'Verified Sponsor'}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-xs font-medium text-[#34F5BE] inline-flex items-center gap-1 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Escrow Backed</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quest modal"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <CampaignBanner
            bannerUrl={campaign.bannerUrl}
            category={campaign.category}
            sponsorName={campaign.project?.name || 'Verified Sponsor'}
            title={campaign.title}
            heightClass="h-32 sm:h-36"
            topRight={
              <span className="px-2.5 py-1 rounded-xl nq-reward-pill font-mono font-semibold text-xs tabular-nums">
                +{campaign.rewardPerAction.toFixed(2)} USDT
              </span>
            }
          />

          <div>
            <h2 className="text-lg font-display font-bold text-white tracking-[-0.02em] break-words">
              {campaign.title}
            </h2>
            <p className="text-[13px] text-slate-400 mt-1.5 leading-relaxed">{campaign.description}</p>
          </div>

          {/* Reward & Availability */}
          <div className="grid grid-cols-2 gap-3 p-4 nq-inset rounded-xl">
            <div>
              <span className="text-xs text-slate-400 block">Bounty Reward</span>
              <p className="text-base sm:text-lg font-display font-bold text-[#34F5BE] font-mono tabular-nums mt-0.5">
                +{campaign.rewardPerAction.toFixed(2)} USDT
              </p>
            </div>
            <div>
              <span className="text-xs text-slate-400 block">Remaining Spots</span>
              <p className="text-base sm:text-lg font-display font-bold text-white font-mono tabular-nums mt-0.5">
                {slotsRemaining} / {campaign.targetSlots}
              </p>
            </div>
          </div>

          {/* Instructions */}
          <div>
            <h3 className="text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
              Task Instructions
            </h3>
            <div className="p-3.5 nq-inset rounded-xl text-[13px] text-slate-300 leading-relaxed whitespace-pre-line break-words">
              {campaign.instructions || campaign.description}
            </div>
          </div>

          {/* External Action Link */}
          {campaign.externalUrl && !alreadyApproved && (
            <a
              href={campaign.externalUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 nq-btn-secondary rounded-xl text-[13px] font-medium text-[#38BDF8] min-h-[44px]"
            >
              <span>Open Task Link</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          )}

          {/* Error Banner */}
          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl flex items-start gap-2 text-[13px] text-rose-300">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="break-words">{error}</span>
            </div>
          )}

          {/* Already Approved Receipt */}
          {alreadyApproved && (
            <div className="p-4 bg-[#20E3B2]/10 border border-[#20E3B2]/25 rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-[#34F5BE] font-display font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4" />
                <span>Quest Completed · +{campaign.rewardPerAction.toFixed(2)} USDT</span>
              </div>
              <p className="text-xs text-slate-300">
                Your submission has been verified and credited to your balance.
              </p>
              {existingTask?.proof?.payload && (
                <div className="pt-1.5">
                  <ProofPayloadPreview payload={existingTask.proof.payload} compact />
                </div>
              )}
            </div>
          )}

          {/* Already Submitted Pending Review */}
          {alreadySubmitted && (
            <div className="p-4 bg-[#2D8CFF]/10 border border-[#2D8CFF]/25 rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-[#38BDF8] font-display font-semibold text-sm">
                <Clock className="w-4 h-4" />
                <span>Submission Under Review</span>
              </div>
              <p className="text-xs text-slate-300">
                Your proof is in queue. Your balance will update automatically once approved.
              </p>
              {existingTask?.proof?.payload && (
                <div className="pt-1.5">
                  <ProofPayloadPreview payload={existingTask.proof.payload} compact />
                </div>
              )}
            </div>
          )}

          {/* Fresh Completion Confirmation */}
          {successResult && (
            <div className="p-4 bg-[#20E3B2]/10 border border-[#20E3B2]/25 rounded-xl text-center space-y-2">
              <div className="w-10 h-10 rounded-full bg-[#20E3B2]/20 text-[#34F5BE] mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h4 className="text-sm font-display font-semibold text-[#34F5BE]">
                {claimedLocally ? 'Reward Credited' : 'Submitted for Review'}
              </h4>
              <p className="text-[13px] text-slate-300">{successResult}</p>
            </div>
          )}

          {/* Active Execution Controls */}
          {!successResult && !alreadyApproved && !alreadySubmitted && (
            <div className="pt-1">
              {!user ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setShowLoginModal(true);
                  }}
                  className="w-full py-3 px-4 nq-btn-primary font-semibold rounded-xl text-sm flex items-center justify-center gap-2 min-h-[46px]"
                >
                  <span>Sign in with Telegram to Start</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : !taskInstance ? (
                <button
                  type="button"
                  onClick={handleStartTask}
                  disabled={loading || slotsRemaining === 0}
                  className="w-full py-3 px-4 nq-btn-primary disabled:opacity-40 font-semibold rounded-xl text-sm flex items-center justify-center gap-2 min-h-[46px]"
                >
                  {loading ? (
                    <Clock className="w-4 h-4 animate-spin" />
                  ) : slotsRemaining === 0 ? (
                    <span>All Spots Reserved</span>
                  ) : (
                    <>
                      <span>Start Quest</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              ) : (
                <div className="space-y-3">
                  <div className="p-3 nq-inset rounded-xl text-xs text-slate-300 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#38BDF8] shrink-0" />
                    <span>Complete the steps above, then submit verification below.</span>
                  </div>

                  {allowedProofTypes.length > 1 && (
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-slate-300">
                        Choose Verification Method
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {allowedProofTypes.map((method) => {
                          const meta = PROOF_TYPE_OPTIONS.find((o) => o.id === method);
                          const active = selectedProofType === method;
                          return (
                            <button
                              key={method}
                              type="button"
                              onClick={() => {
                                setSelectedProofType(method);
                                setProofPayload('');
                                setError(null);
                              }}
                              className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                                active
                                  ? 'bg-[#38BDF8]/15 border-[#38BDF8]/45 text-white font-semibold'
                                  : 'bg-[#07090F] border-white/[0.08] text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {meta?.label || method}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {selectedProofType === 'SCREENSHOT_UPLOAD' ? (
                    <div className="space-y-2.5">
                      <span className="block text-xs font-medium text-slate-300">
                        Upload Screenshot Proof (PNG, JPEG, or WebP)
                      </span>

                      {proofPayload && proofPayload.startsWith('data:image/') ? (
                        <div className="p-3 nq-inset rounded-xl space-y-2.5">
                          <img
                            src={proofPayload}
                            alt="Selected screenshot preview"
                            className="max-h-48 w-auto mx-auto rounded-lg border border-white/[0.1] object-contain"
                          />
                          <button
                            type="button"
                            onClick={() => setProofPayload('')}
                            className="w-full py-2 px-3 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove & Choose Another</span>
                          </button>
                        </div>
                      ) : (
                        <label className="flex flex-col items-center justify-center gap-2 p-5 nq-inset hover:border-[#38BDF8]/40 border border-dashed border-white/[0.16] rounded-xl cursor-pointer transition text-center">
                          <Upload className="w-5 h-5 text-[#38BDF8]" />
                          <span className="text-xs font-medium text-slate-200">
                            Tap to select screenshot from your device
                          </span>
                          <span className="text-[11px] text-slate-500">
                            Automatically compressed for fast upload
                          </span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="sr-only"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              try {
                                setError(null);
                                const compressed = await compressScreenshotFile(file);
                                setProofPayload(compressed);
                              } catch (imgErr: any) {
                                setError(imgErr.message || 'Could not process screenshot');
                              }
                            }}
                          />
                        </label>
                      )}
                    </div>
                  ) : selectedProofType !== 'AUTOMATIC_MEMBERSHIP' ? (
                      <div className="space-y-2.5">
                        {isXQuest && (
                          <div className="p-3 nq-inset rounded-xl space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-slate-200 inline-flex items-center gap-1.5">
                                <Link2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                                <span>X Account Verification</span>
                              </span>
                              {user.xHandle ? (
                                <span className="nq-reward-pill px-2 py-0.5 rounded-md font-mono text-[11px]">
                                  Linked: @{user.xHandle}
                                </span>
                              ) : (
                                <span className="text-[11px] font-mono text-amber-400">Handle not linked</span>
                              )}
                            </div>
                            {!user.xHandle && (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={xHandleInput}
                                  onChange={(e) => setXHandleInput(e.target.value)}
                                  placeholder="@your_x_handle"
                                  className="flex-1 min-w-0 bg-[#07090F] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-[#38BDF8]"
                                />
                                <button
                                  type="button"
                                  disabled={bindingX || !xHandleInput.trim()}
                                  onClick={handleQuickBindX}
                                  className="nq-btn-secondary px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 disabled:opacity-50"
                                >
                                  {bindingX ? 'Linking...' : 'Link X'}
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="proof-payload-input"
                            className="block text-xs font-medium text-slate-300 mb-1.5"
                          >
                            {selectedProofType === 'LINK_SUBMISSION'
                              ? isXQuest
                                ? 'Your X Post or Profile URL'
                                : 'Your Proof URL'
                              : 'Your Feedback or Bug Report'}
                          </label>
                          <textarea
                            id="proof-payload-input"
                            name="proofPayload"
                            value={proofPayload}
                            onChange={(e) => setProofPayload(e.target.value)}
                            placeholder={
                              selectedProofType === 'LINK_SUBMISSION'
                                ? user.xHandle && isXQuest
                                  ? `https://x.com/${user.xHandle}/status/...`
                                  : 'https://x.com/your_handle/status/...'
                                : 'Write your feedback here...'
                            }
                            rows={3}
                            className="w-full nq-inset rounded-xl p-3 text-[13px] text-slate-100 placeholder-slate-500 focus:outline-none focus:border-[#38BDF8] transition"
                          />
                          {isXQuest && (
                            <p className="text-[11px] text-slate-500 mt-1">
                              Requires a valid <span className="font-mono text-slate-400">https://x.com/...</span> post or profile link
                              {user.xHandle ? ` authored by @${user.xHandle}.` : '.'}
                            </p>
                          )}
                        </div>
                      </div>
                  ) : null}

                      <button
                        type="button"
                        onClick={handleVerify}
                        disabled={
                          loading ||
                          (selectedProofType === 'SCREENSHOT_UPLOAD' && !proofPayload.startsWith('data:image/'))
                        }
                        className="w-full py-3 px-4 nq-btn-mint disabled:opacity-50 font-semibold rounded-xl text-sm flex items-center justify-center gap-2 min-h-[46px]"
                      >
                        {loading ? (
                          <Clock className="w-4 h-4 animate-spin" />
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>
                              {selectedProofType === 'AUTOMATIC_MEMBERSHIP'
                                ? 'Check & Verify'
                                : 'Submit Proof'}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
      </div>
      </div>
      );
};
