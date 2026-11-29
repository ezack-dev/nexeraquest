import React, { useState, useEffect } from 'react';
import { Campaign, TaskInstance } from '../../types.js';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.js';
import { ProofPayloadPreview } from '../ProofPayloadPreview.js';
import { compressScreenshotFile } from '../../utils/imageCompression.js';
import { X, ExternalLink, ShieldCheck, CheckCircle2, AlertCircle, Clock, ArrowRight, Upload, Trash2 } from 'lucide-react';

interface QuestModalProps {
  campaign: Campaign;
  existingTask?: TaskInstance;
  onClose: () => void;
  onComplete: () => void;
}

export const QuestModal: React.FC<QuestModalProps> = ({ campaign, existingTask, onClose, onComplete }) => {
  const { user, refreshUser, setShowLoginModal } = useAuth();
  const [taskInstance, setTaskInstance] = useState<TaskInstance | null>(existingTask || null);
  const [loading, setLoading] = useState<boolean>(false);
  const [proofPayload, setProofPayload] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<string | null>(null);
  const [claimedLocally, setClaimedLocally] = useState<boolean>(false);
  const [reservedLocally, setReservedLocally] = useState<boolean>(false);
  const [initialCompleted] = useState<number>(
    Math.max(campaign.completedSlots, campaign.reservedSlots ?? campaign.completedSlots)
  );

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
      const res = await api.verifyTask(taskInstance.id, proofPayload);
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

  const baseUsed = Math.max(campaign.completedSlots, campaign.reservedSlots ?? campaign.completedSlots);
  const effectiveCompleted = reservedLocally
    ? Math.max(baseUsed, initialCompleted + 1)
    : baseUsed;
  const slotsRemaining = Math.max(0, campaign.targetSlots - effectiveCompleted);

  const alreadyApproved = existingTask?.status === 'APPROVED' && !successResult;
  const alreadySubmitted = existingTask?.status === 'SUBMITTED' && !successResult;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-lg bg-[#13151B] border-t sm:border border-white/[0.1] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-medium text-zinc-400 truncate">
              {campaign.project?.name || 'Verified Sponsor'}
            </span>
            <span className="text-zinc-600">·</span>
            <span className="text-xs font-medium text-emerald-400 inline-flex items-center gap-1 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Funded</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quest modal"
            className="p-1.5 text-zinc-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <div>
            <h2 className="text-lg font-semibold text-white tracking-[-0.02em] break-words">
              {campaign.title}
            </h2>
            <p className="text-[13px] text-zinc-400 mt-1 leading-relaxed">{campaign.description}</p>
          </div>

          {/* Reward & Availability */}
          <div className="grid grid-cols-2 gap-3 p-3.5 bg-[#0E1015] border border-white/[0.07] rounded-xl">
            <div>
              <span className="text-xs text-zinc-400 block">Reward</span>
              <p className="text-base sm:text-lg font-semibold text-emerald-400 font-mono tabular-nums mt-0.5">
                +{campaign.rewardPerAction.toFixed(2)} USDT
              </p>
            </div>
            <div>
              <span className="text-xs text-zinc-400 block">Remaining Spots</span>
              <p className="text-base sm:text-lg font-semibold text-zinc-100 font-mono tabular-nums mt-0.5">
                {slotsRemaining} / {campaign.targetSlots}
              </p>
            </div>
          </div>

          {/* Instructions */}
          <div>
            <h3 className="text-xs font-semibold text-zinc-300 mb-2">How to Complete</h3>
            <div className="p-3.5 bg-[#0E1015] border border-white/[0.07] rounded-xl text-[13px] text-zinc-300 leading-relaxed whitespace-pre-line break-words">
              {campaign.instructions || campaign.description}
            </div>
          </div>

          {/* External Action Link */}
          {campaign.externalUrl && !alreadyApproved && (
            <a
              href={campaign.externalUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-[#191C24] hover:bg-white/[0.09] border border-white/[0.1] rounded-xl text-[13px] font-medium text-[#3390EC] transition min-h-[44px]"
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
            <div className="p-4 bg-emerald-500/10 border border-emerald-500/25 rounded-xl space-y-1.5">
              <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4" />
                <span>Quest Completed · +{campaign.rewardPerAction.toFixed(2)} USDT</span>
              </div>
              <p className="text-xs text-zinc-300">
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
            <div className="p-4 bg-[#3390EC]/10 border border-[#3390EC]/25 rounded-xl space-y-1.5">
              <div className="flex items-center gap-2 text-[#3390EC] font-semibold text-sm">
                <Clock className="w-4 h-4" />
                <span>Submission Under Review</span>
              </div>
              <p className="text-xs text-zinc-300">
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
            <div className="p-4 bg-emerald-500/10 border border-emerald-500/25 rounded-xl text-center space-y-2">
              <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-400 mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h4 className="text-sm font-semibold text-emerald-300">
                {claimedLocally ? 'Reward Credited' : 'Proof Submitted'}
              </h4>
              <p className="text-[13px] text-zinc-300">{successResult}</p>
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
                  className="w-full py-3 px-4 bg-[#3390EC] hover:bg-[#2481CC] text-white font-semibold rounded-xl transition text-sm flex items-center justify-center gap-2 min-h-[46px]"
                >
                  <span>Sign in with Telegram to Start</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : !taskInstance ? (
                <button
                  type="button"
                  onClick={handleStartTask}
                  disabled={loading || slotsRemaining === 0}
                  className="w-full py-3 px-4 bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 font-semibold rounded-xl transition text-sm flex items-center justify-center gap-2 min-h-[46px]"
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
                  <div className="p-3 bg-[#0E1015] border border-white/[0.07] rounded-xl text-xs text-zinc-300 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#3390EC] shrink-0" />
                    <span>Complete the steps above, then submit verification below.</span>
                  </div>

                  {campaign.proofType === 'SCREENSHOT_UPLOAD' ? (
                    <div className="space-y-2.5">
                      <span className="block text-xs font-medium text-zinc-300">
                        Upload Screenshot Proof (PNG, JPEG, or WebP)
                      </span>

                      {proofPayload && proofPayload.startsWith('data:image/') ? (
                        <div className="p-3 bg-[#0E1015] border border-white/[0.08] rounded-xl space-y-2.5">
                          <img
                            src={proofPayload}
                            alt="Selected screenshot preview"
                            className="max-h-48 w-auto mx-auto rounded-lg border border-white/[0.08] object-contain"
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
                        <label className="flex flex-col items-center justify-center gap-2 p-5 bg-[#0E1015] hover:bg-[#161922] border border-dashed border-white/[0.15] rounded-xl cursor-pointer transition text-center">
                          <Upload className="w-5 h-5 text-[#3390EC]" />
                          <span className="text-xs font-medium text-zinc-200">
                            Tap to select screenshot from your device
                          </span>
                          <span className="text-[11px] text-zinc-500">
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
                  ) : campaign.proofType !== 'AUTOMATIC_MEMBERSHIP' ? (
                    <div>
                      <label
                        htmlFor="proof-payload-input"
                        className="block text-xs font-medium text-zinc-300 mb-1.5"
                      >
                        {campaign.proofType === 'LINK_SUBMISSION'
                          ? 'Your Post or Repost URL'
                          : 'Your Feedback or Bug Report'}
                      </label>
                      <textarea
                        id="proof-payload-input"
                        name="proofPayload"
                        value={proofPayload}
                        onChange={(e) => setProofPayload(e.target.value)}
                        placeholder={
                          campaign.proofType === 'LINK_SUBMISSION'
                            ? 'https://x.com/your_handle/status/...'
                            : 'Write your feedback here...'
                        }
                        rows={3}
                        className="w-full bg-[#0E1015] border border-white/[0.08] rounded-xl p-3 text-[13px] text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-[#3390EC] transition"
                      />
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={handleVerify}
                    disabled={
                      loading ||
                      (campaign.proofType === 'SCREENSHOT_UPLOAD' && !proofPayload.startsWith('data:image/'))
                    }
                    className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold rounded-xl transition text-sm flex items-center justify-center gap-2 min-h-[46px]"
                  >
                    {loading ? (
                      <Clock className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>
                          {campaign.proofType === 'AUTOMATIC_MEMBERSHIP'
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
