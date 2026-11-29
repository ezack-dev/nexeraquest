import React, { useState, useEffect } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.js';
import { TaskInstance } from '../../types.js';
import { SignInPromptCard } from '../SignInPromptCard.js';
import { ProofPayloadPreview } from '../ProofPayloadPreview.js';
import { CheckCircle2, Clock, AlertTriangle } from 'lucide-react';

export const MyTasksTab: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const [tasks, setTasks] = useState<TaskInstance[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const fetchTasks = async () => {
    if (!user) {
      setTasks([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const data = await api.getUserTasks(user.id);
      setTasks(data);
    } catch (err) {
      console.error('Failed to load tasks:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTasks();
  }, [user]);

  if (!authLoading && !user) {
    return (
      <SignInPromptCard
        title="Sign in to View My Quests"
        description="Connect your Telegram account to track submitted proofs, pending reviews, and earned quests."
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-display font-bold text-white tracking-[-0.03em]">My Quests</h2>
          <p className="text-[13px] text-slate-400 mt-0.5">Active and completed proof submissions</p>
        </div>
        <span className="px-3 py-1.5 rounded-xl nq-card text-xs text-slate-300 font-mono tabular-nums">
          {tasks.length} Total
        </span>
      </div>

      {loading ? (
        <div className="py-14 text-center text-[13px] text-slate-500">Loading your quests...</div>
      ) : tasks.length === 0 ? (
        <div className="p-10 text-center nq-card rounded-2xl">
          <p className="text-sm font-display font-semibold text-slate-200">No quests started yet</p>
          <p className="text-xs text-slate-400 mt-1">Head to Discover to complete your first task.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {tasks.map((task) => {
            const isApproved = task.status === 'APPROVED';
            const isSubmitted = task.status === 'SUBMITTED';
            const isStarted = task.status === 'STARTED';
            const isRejected = task.status === 'REJECTED';

            return (
              <div
                key={task.id}
                className="p-4 sm:p-5 nq-card rounded-2xl space-y-3 flex flex-col justify-between"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex-1 min-w-0">
                    <span className="text-[11px] font-medium text-[#38BDF8] capitalize">
                      {(task.campaign?.category || 'quest').toLowerCase()}
                    </span>
                    <h3 className="font-display text-[15px] font-semibold text-white mt-0.5 leading-snug break-words">
                      {task.campaign?.title}
                    </h3>
                  </div>

                  <div className="shrink-0">
                    {isApproved && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl nq-reward-pill text-xs font-semibold font-mono tabular-nums">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>+{task.campaign?.rewardPerAction.toFixed(2)} USDT</span>
                      </span>
                    )}
                    {isSubmitted && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#2D8CFF]/10 border border-[#2D8CFF]/25 text-[#38BDF8] text-xs font-medium">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Pending Review</span>
                      </span>
                    )}
                    {isStarted && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs font-medium">
                        <Clock className="w-3.5 h-3.5" />
                        <span>In Progress</span>
                      </span>
                    )}
                    {isRejected && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs font-medium">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Rejected</span>
                      </span>
                    )}
                  </div>
                </div>

                {task.proof && (
                  <div className="p-3 nq-inset rounded-xl text-xs text-slate-400 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>Submitted proof</span>
                      <span className="shrink-0 font-mono">
                        {task.completedAt ? new Date(task.completedAt).toLocaleDateString() : 'Recent'}
                      </span>
                    </div>
                    <ProofPayloadPreview payload={task.proof.payload} compact />
                    {task.proof.rejectionReason && (
                      <p className="text-rose-400 text-xs pt-0.5">Reason: {task.proof.rejectionReason}</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
