import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.js';
import { TaskInstance } from '../../types.js';
import { SignInPromptCard } from '../SignInPromptCard.js';
import { ProofPayloadPreview } from '../ProofPayloadPreview.js';
import { QuestModal } from './QuestModal.js';
import { formatCategoryList } from '../../utils/campaignMeta.js';
import { CheckCircle2, Clock, AlertTriangle, ArrowRight } from 'lucide-react';

type TaskStatusFilter = 'ALL' | 'STARTED' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';

export const MyTasksTab: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const [tasks, setTasks] = useState<TaskInstance[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<TaskStatusFilter>('ALL');
  const [activeTask, setActiveTask] = useState<TaskInstance | null>(null);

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

  const counts = useMemo(() => {
    return {
      ALL: tasks.length,
      STARTED: tasks.filter((t) => t.status === 'STARTED').length,
      SUBMITTED: tasks.filter((t) => t.status === 'SUBMITTED').length,
      APPROVED: tasks.filter((t) => t.status === 'APPROVED').length,
      REJECTED: tasks.filter((t) => t.status === 'REJECTED').length,
    };
  }, [tasks]);

  const visibleTasks = useMemo(() => {
    if (statusFilter === 'ALL') return tasks;
    return tasks.filter((t) => t.status === statusFilter);
  }, [tasks, statusFilter]);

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-display font-bold text-white tracking-[-0.03em]">My Quests</h2>
          <p className="text-[13px] text-slate-400 mt-0.5">Active and completed proof submissions</p>
        </div>
        <span className="px-3 py-1.5 rounded-xl nq-card text-xs text-slate-300 font-mono tabular-nums">
          {tasks.length} Total
        </span>
      </div>

      {/* Status Filter Pills */}
      {tasks.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pb-0.5" role="group" aria-label="Filter my quests by status">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'STARTED', label: 'In Progress' },
              { id: 'SUBMITTED', label: 'Pending Review' },
              { id: 'APPROVED', label: 'Approved' },
              { id: 'REJECTED', label: 'Rejected' },
            ] as const
          ).map((pill) => {
            const active = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`h-8 px-3 rounded-xl text-xs font-medium transition-all border inline-flex items-center gap-1.5 shrink-0 ${
                  active
                    ? 'bg-[#2D8CFF]/15 text-white border-[#2D8CFF]/40 font-semibold'
                    : 'bg-[#0E1118]/90 text-slate-400 border-white/[0.07] hover:text-slate-200'
                }`}
              >
                <span>{pill.label}</span>
                <span className="font-mono text-[11px] opacity-75 tabular-nums">{counts[pill.id]}</span>
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="py-14 text-center text-[13px] text-slate-500">Loading your quests...</div>
      ) : tasks.length === 0 ? (
        <div className="p-10 text-center nq-card rounded-2xl">
          <p className="text-sm font-display font-semibold text-slate-200">No quests started yet</p>
          <p className="text-xs text-slate-400 mt-1">Head to Discover to complete your first task.</p>
        </div>
      ) : visibleTasks.length === 0 ? (
        <div className="p-10 text-center nq-card rounded-2xl space-y-2">
          <p className="text-sm font-display font-semibold text-slate-200">No quests in this status</p>
          <button
            type="button"
            onClick={() => setStatusFilter('ALL')}
            className="nq-btn-secondary px-3.5 py-1.5 rounded-xl text-xs font-medium"
          >
            Show All ({tasks.length})
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleTasks.map((task) => {
            const isApproved = task.status === 'APPROVED';
            const isSubmitted = task.status === 'SUBMITTED';
            const isStarted = task.status === 'STARTED';
            const isRejected = task.status === 'REJECTED';

            return (
              <div
                key={task.id}
                className="p-4 sm:p-5 nq-card rounded-2xl space-y-3 flex flex-col justify-between h-full"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex-1 min-w-0">
                    <span className="text-[11px] font-medium text-[#38BDF8]">
                      {formatCategoryList(task.campaign?.category || 'COMMUNITY')}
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

                {task.campaign && task.campaign.status === 'ACTIVE' && (isStarted || isRejected) && (
                  <button
                    type="button"
                    onClick={() => setActiveTask(task)}
                    className="nq-btn-secondary w-full py-2 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <span>{isStarted ? 'Submit Verification' : 'Resubmit Proof'}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#38BDF8]" />
                  </button>
                )}

                {task.campaign && task.campaign.status !== 'ACTIVE' && !isApproved && (
                  <p className="text-[11px] text-slate-500 font-mono">
                    Campaign status: {task.campaign.status.toLowerCase()}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {activeTask && activeTask.campaign && (
        <QuestModal
          campaign={activeTask.campaign}
          existingTask={activeTask}
          onClose={() => setActiveTask(null)}
          onComplete={() => {
            fetchTasks();
          }}
        />
      )}
    </div>
  );
};
