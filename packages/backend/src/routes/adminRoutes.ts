import { Router, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { LedgerError, LedgerService } from '../services/ledgerService.js';
import { TrustService } from '../services/trustService.js';
import { VerificationService } from '../services/verificationService.js';
import { SettingsService } from '../services/settingsService.js';
import { TelegramBotService } from '../services/telegramBot.js';
import { recordAuditEvent } from '../services/auditService.js';
import { normalizeXHandle } from '../utils/xProofUtils.js';
import { requireAdmin } from '../middleware/authMiddleware.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

const campaignReviewSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT']),
  reason: z.string().trim().max(500).optional(),
});

const proofDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reason: z.string().trim().max(500).optional(),
});

const authorizeWithdrawalSchema = z.object({
  txHash: z
    .string()
    .trim()
    .min(6, 'A valid blockchain transaction hash (min 6 characters) is required to confirm payout.')
    .max(256),
  authorizedBy: z.string().trim().max(120).optional(),
});

const rejectWithdrawalSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

const resolveFraudSchema = z.object({
  action: z.enum(['CLEARED', 'BANNED']),
  notes: z.string().trim().max(500).optional(),
});

const referralSettingsSchema = z.object({
  enabled: z.boolean(),
  bonusAmount: z.coerce.number().finite().min(0).max(100).optional(),
});

const updateUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'FROZEN', 'SUSPENDED']),
  reason: z.string().trim().max(300).optional(),
});

const adminUpdateXHandleSchema = z.object({
  xHandle: z.string().trim().max(120).nullable(),
});

/**
 * GET /api/admin/overview
 * High-level operations KPI metrics
 */
adminRouter.get('/overview', async (req: Request, res: Response): Promise<void> => {
  try {
    const totalUsers = await prisma.user.count();
    const totalCampaigns = await prisma.campaign.count();
    const activeCampaigns = await prisma.campaign.count({ where: { status: 'ACTIVE' } });
    const totalQuestsCompleted = await prisma.taskInstance.count({ where: { status: 'APPROVED' } });
    const pendingProofsCount = await prisma.proof.count({ where: { status: 'PENDING' } });
    const pendingWithdrawalsCount = await prisma.withdrawal.count({ where: { status: 'REQUESTED' } });
    const openFraudCasesCount = await prisma.fraudCase.count({ where: { status: 'OPEN' } });

    const audit = await LedgerService.auditLedger();

    res.json({
      counts: {
        totalUsers,
        totalCampaigns,
        activeCampaigns,
        totalQuestsCompleted,
        pendingProofsCount,
        pendingWithdrawalsCount,
        openFraudCasesCount,
      },
      audit,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/admin/campaigns/pending
 */
adminRouter.get('/campaigns/pending', async (req: Request, res: Response): Promise<void> => {
  try {
    const campaigns = await prisma.campaign.findMany({
      where: { status: 'PENDING_REVIEW' },
      include: { project: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json(campaigns);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/admin/campaigns/:id/review
 */
adminRouter.post('/campaigns/:id/review', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = campaignReviewSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid campaign review action. Expected APPROVE or REJECT.' });
      return;
    }

    const { action, reason } = parsedBody.data;
    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const updated = await prisma.campaign.update({
      where: { id },
      data: {
        status: action === 'APPROVE' ? 'ACTIVE' : 'REJECTED',
        rejectionReason: action === 'REJECT' ? reason || 'Rejected by admin' : null,
      },
    });

    res.json({ success: true, campaign: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Campaign review failed';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/admin/proofs/pending
 */
adminRouter.get('/proofs/pending', async (req: Request, res: Response): Promise<void> => {
  try {
    const proofs = await prisma.proof.findMany({
      where: {
        status: 'PENDING',
        taskInstance: {
          campaign: {
            status: { notIn: ['CLOSED', 'REJECTED'] },
          },
        },
      },
      include: {
        taskInstance: {
          include: {
            user: true,
            campaign: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json(proofs);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/admin/proofs/:id/decision
 */
adminRouter.post('/proofs/:id/decision', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = proofDecisionSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid proof decision. Expected APPROVE or REJECT.' });
      return;
    }
    const { decision, reason } = parsedBody.data;

    const proof = await prisma.proof.findUnique({
      where: { id },
      include: {
        taskInstance: {
          include: { campaign: true, user: true },
        },
      },
    });

    if (!proof || !proof.taskInstance) {
      res.status(404).json({ error: 'Proof or linked task instance record not found' });
      return;
    }

    if (proof.status !== 'PENDING') {
      res.status(400).json({ error: `Proof has already been processed (${proof.status})` });
      return;
    }

    const task = proof.taskInstance;

    if (decision === 'APPROVE') {
      if (['CLOSED', 'REJECTED'].includes(task.campaign.status)) {
        res.status(400).json({
          error: `Cannot approve proof: campaign is ${task.campaign.status} and escrow is no longer active.`,
        });
        return;
      }

      if (task.campaign.completedSlots >= task.campaign.targetSlots) {
        res.status(400).json({ error: 'Campaign has already reached maximum target slots' });
        return;
      }

      await VerificationService.approveAndSettleTask(
        task.id,
        task.userId,
        task.campaign,
        null,
        `Manual proof approved for ${task.campaign.title}`
      );

      const safeTitle = TelegramBotService.escapeMarkdown(task.campaign.title);
      await Promise.all([
        recordAuditEvent({
          actorId: req.auth?.telegramId || 'ADMIN',
          actorRole: 'SUPER_ADMIN',
          action: 'PROOF_APPROVED',
          targetType: 'PROOF',
          targetId: id,
          details: { userId: task.userId, campaignId: task.campaignId, reward: task.campaign.rewardPerAction },
        }),
        TelegramBotService.sendNotification(
          task.user.telegramId,
          `✅ *Proof Approved!*\nYour submission for *${safeTitle}* was verified and *+${task.campaign.rewardPerAction.toFixed(2)} USDT* has been credited to your balance.`
        ),
      ]);

      res.json({ success: true, message: 'Proof approved and reward settled.' });
    } else {
      const rejectionMsg = reason || 'Proof does not satisfy task requirements';
      const claimedReject = await prisma.$transaction(async (tx) => {
        const updatedProof = await tx.proof.updateMany({
          where: { id, status: 'PENDING' },
          data: {
            status: 'REJECTED',
            rejectionReason: rejectionMsg,
          },
        });
        if (updatedProof.count === 0) return false;

        await tx.taskInstance.update({
          where: { id: task.id },
          data: { status: 'REJECTED' },
        });
        return true;
      });

      if (!claimedReject) {
        res.status(400).json({ error: 'Proof has already been processed.' });
        return;
      }

      // Decrease Trust Score (-10)
      await TrustService.adjustTrustScore(
        task.userId,
        'PROOF_REJECTED',
        -10,
        `Rejected proof: ${reason || 'Incomplete submission'}`
      );

      const safeTitle = TelegramBotService.escapeMarkdown(task.campaign.title);
      const safeReason = TelegramBotService.escapeMarkdown(rejectionMsg);
      await Promise.all([
        recordAuditEvent({
          actorId: req.auth?.telegramId || 'ADMIN',
          actorRole: 'SUPER_ADMIN',
          action: 'PROOF_REJECTED',
          targetType: 'PROOF',
          targetId: id,
          details: { userId: task.userId, campaignId: task.campaignId, reason: rejectionMsg },
        }),
        TelegramBotService.sendNotification(
          task.user.telegramId,
          `❌ *Submission Rejected* for *${safeTitle}*.\nReason: _${safeReason}_\n\nYou can review details in My Quests.`
        ),
      ]);

      res.json({ success: true, message: 'Proof rejected.' });
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to process proof decision';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/admin/withdrawals/pending
 */
adminRouter.get('/withdrawals/pending', async (req: Request, res: Response): Promise<void> => {
  try {
    const withdrawals = await prisma.withdrawal.findMany({
      where: { status: 'REQUESTED' },
      include: {
        user: {
          select: {
            id: true,
            telegramId: true,
            username: true,
            trustScore: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json(withdrawals);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/admin/withdrawals/:id/authorize
 * Authorizes payout and records settlement tx hash
 */
adminRouter.post('/withdrawals/:id/authorize', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = authorizeWithdrawalSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({
        error:
          parsedBody.error.issues[0]?.message ||
          'A valid blockchain transaction hash (min 6 characters) is required to confirm payout.',
      });
      return;
    }

    const { txHash, authorizedBy } = parsedBody.data;
    const updated = await LedgerService.authorizeWithdrawal(
      id,
      txHash,
      req.auth?.telegramId || authorizedBy || 'ADMIN'
    );

    const targetUser = await prisma.user.findUnique({
      where: { id: updated.userId },
      select: { telegramId: true },
    });
    const explorerUrl = TelegramBotService.buildExplorerTxUrl(updated.network, txHash);

    await Promise.all([
      recordAuditEvent({
        actorId: req.auth?.telegramId || 'ADMIN',
        actorRole: 'SUPER_ADMIN',
        action: 'WITHDRAWAL_AUTHORIZED',
        targetType: 'WITHDRAWAL',
        targetId: updated.id,
        details: { amount: updated.amount, network: updated.network, txHash },
      }),
      targetUser?.telegramId
        ? TelegramBotService.sendNotification(
            targetUser.telegramId,
            `💸 *Payout Settled!*\n*${updated.amount.toFixed(2)} ${updated.currency}* (${updated.network}) has been sent to your wallet.\nTxHash: \`${txHash}\``,
            explorerUrl ? { buttonLabel: '🔎 View On-Chain Tx', buttonUrl: explorerUrl } : undefined
          )
        : Promise.resolve(),
    ]);

    res.json({
      success: true,
      message: `Withdrawal authorized and settled. Transaction Hash: ${txHash}`,
      withdrawal: updated,
    });
  } catch (error: unknown) {
    if (error instanceof LedgerError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Failed to authorize withdrawal';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/admin/withdrawals/:id/reject
 */
adminRouter.post('/withdrawals/:id/reject', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = rejectWithdrawalSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid rejection payload.' });
      return;
    }

    const rejectReason = parsedBody.data.reason || 'Admin rejected';
    const updated = await LedgerService.rejectWithdrawal(id, rejectReason);

    const targetUser = await prisma.user.findUnique({
      where: { id: updated.userId },
      select: { telegramId: true },
    });
    const safeReason = TelegramBotService.escapeMarkdown(rejectReason);

    await Promise.all([
      recordAuditEvent({
        actorId: req.auth?.telegramId || 'ADMIN',
        actorRole: 'SUPER_ADMIN',
        action: 'WITHDRAWAL_REJECTED',
        targetType: 'WITHDRAWAL',
        targetId: updated.id,
        details: { amount: updated.amount, reason: rejectReason },
      }),
      targetUser?.telegramId
        ? TelegramBotService.sendNotification(
            targetUser.telegramId,
            `↩️ *Withdrawal Returned*\nYour cash-out request for *${updated.amount.toFixed(2)} ${updated.currency}* was returned to your available balance.\nReason: _${safeReason}_`
          )
        : Promise.resolve(),
    ]);

    res.json({
      success: true,
      message: 'Withdrawal rejected and funds refunded to user available balance.',
      withdrawal: updated,
    });
  } catch (error: unknown) {
    if (error instanceof LedgerError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Failed to reject withdrawal';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/admin/fraud/cases
 */
adminRouter.get('/fraud/cases', async (req: Request, res: Response): Promise<void> => {
  try {
    const cases = await prisma.fraudCase.findMany({
      orderBy: { createdAt: 'desc' },
    });
    res.json(cases);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load fraud cases';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/admin/fraud/cases/:id/resolve
 */
adminRouter.post('/fraud/cases/:id/resolve', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = resolveFraudSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid fraud resolution action. Expected CLEARED or BANNED.' });
      return;
    }
    const { action, notes } = parsedBody.data;

    const fraudCase = await prisma.fraudCase.findUnique({ where: { id } });
    if (!fraudCase) {
      res.status(404).json({ error: 'Fraud case not found' });
      return;
    }

    if (fraudCase.status !== 'OPEN') {
      res.status(400).json({ error: `Fraud case is already ${fraudCase.status}` });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (action === 'BANNED' && fraudCase.subjectType === 'USER') {
        await tx.user.update({
          where: { id: fraudCase.subjectId },
          data: { status: 'SUSPENDED' },
        });
      } else if (action === 'CLEARED' && fraudCase.subjectType === 'USER') {
        await tx.user.update({
          where: { id: fraudCase.subjectId },
          data: { status: 'ACTIVE' },
        });
      }

      return tx.fraudCase.update({
        where: { id },
        data: {
          status: action === 'BANNED' ? 'RESOLVED_BANNED' : 'RESOLVED_CLEARED',
          notes: notes || `Resolved as ${action}`,
        },
      });
    });

    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'FRAUD_CASE_RESOLVED',
      targetType: fraudCase.subjectType,
      targetId: fraudCase.subjectId,
      details: { fraudCaseId: id, resolution: action },
    });

    res.json({ success: true, fraudCase: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to resolve fraud case';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/admin/ledger/audit
 */
adminRouter.get('/ledger/audit', async (req: Request, res: Response): Promise<void> => {
  try {
    const audit = await LedgerService.auditLedger();
    res.json(audit);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Audit failed';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/admin/ledger/entries
 * Lists double-entry ledger records for financial review & CSV export
 */
adminRouter.get('/ledger/entries', async (req: Request, res: Response): Promise<void> => {
  try {
    const rawLimit = Number(req.query.limit ?? 200);
    const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.floor(rawLimit))) : 200;

    const entries = await prisma.ledgerEntry.findMany({
      include: {
        campaign: {
          select: { title: true },
        },
        account: {
          select: {
            user: {
              select: { username: true, telegramId: true },
            },
          },
        },
      },
      orderBy: { timestamp: 'desc' },
      take: limit,
    });

    res.json(entries);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load ledger entries';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/admin/users
 * Searchable user directory with Trust Score, balance, referrals, and status
 */
adminRouter.get('/users', async (req: Request, res: Response): Promise<void> => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : 'ALL';
    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 50;

    const where: Prisma.UserWhereInput = {};
    if (statusFilter && statusFilter !== 'ALL' && ['ACTIVE', 'FROZEN', 'SUSPENDED'].includes(statusFilter)) {
      where.status = statusFilter;
    }
    if (q) {
      const cleanX = q.replace(/^@+/, '').toLowerCase();
      where.OR = [
        { username: { contains: q } },
        { firstName: { contains: q } },
        { lastName: { contains: q } },
        { telegramId: { contains: q } },
        { referralCode: { contains: q.toUpperCase() } },
        ...(cleanX ? [{ xHandle: { contains: cleanX } }] : []),
      ];
    }

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        telegramId: true,
        username: true,
        firstName: true,
        lastName: true,
        photoUrl: true,
        xHandle: true,
        xVerified: true,
        status: true,
        trustScore: true,
        referralCode: true,
        createdAt: true,
        balanceAccount: {
          select: { available: true, pending: true, withdrawn: true },
        },
        _count: {
          select: { referrals: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    const userIds = users.map((u) => u.id);
    const completedCounts =
      userIds.length > 0
        ? await prisma.taskInstance.groupBy({
            by: ['userId'],
            where: { userId: { in: userIds }, status: 'APPROVED' },
            _count: { _all: true },
          })
        : [];
    const completedMap = new Map<string, number>();
    for (const row of completedCounts) {
      completedMap.set(row.userId, row._count._all);
    }

    res.json(
      users.map((u) => ({
        id: u.id,
        telegramId: u.telegramId,
        username: u.username,
        firstName: u.firstName,
        lastName: u.lastName,
        photoUrl: u.photoUrl ?? null,
        xHandle: u.xHandle ?? null,
        xVerified: Boolean(u.xVerified),
        status: u.status,
        trustScore: u.trustScore,
        referralCode: u.referralCode,
        createdAt: u.createdAt,
        balance: u.balanceAccount ?? { available: 0, pending: 0, withdrawn: 0 },
        referralsCount: u._count.referrals,
        completedQuests: completedMap.get(u.id) || 0,
      }))
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load users';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/admin/users/:id/status
 * Updates contributor status (ACTIVE, FROZEN, SUSPENDED) and records an audit event
 */
adminRouter.post('/users/:id/status', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = updateUserStatusSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid user status payload. Expected ACTIVE, FROZEN, or SUSPENDED.' });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const { status, reason } = parsedBody.data;
    const updated = await prisma.user.update({
      where: { id },
      data: {
        status,
        trustScore: status === 'ACTIVE' && existing.trustScore <= 20 ? 30 : existing.trustScore,
      },
      select: {
        id: true,
        telegramId: true,
        username: true,
        status: true,
        trustScore: true,
      },
    });

    await Promise.all([
      recordAuditEvent({
        actorId: req.auth?.telegramId || 'ADMIN',
        actorRole: 'SUPER_ADMIN',
        action: 'USER_STATUS_UPDATED',
        targetType: 'USER',
        targetId: id,
        details: { previousStatus: existing.status, status, reason },
      }),
      TelegramBotService.sendNotification(
        existing.telegramId,
        status === 'ACTIVE'
          ? `🛡️ *Account Restored*: Your NexeraQuest contributor account is active again.`
          : `⚠️ *Account Status Updated*: Your NexeraQuest account status is now *${status}*${reason ? ` (${TelegramBotService.escapeMarkdown(reason)})` : ''}.`
      ),
    ]);

    res.json({ success: true, user: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update user status';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/admin/users/:id/x-handle
 * Admin can clear or reassign a contributor's linked X handle
 */
adminRouter.post('/users/:id/x-handle', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = adminUpdateXHandleSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid X handle payload.' });
      return;
    }

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const raw = parsedBody.data.xHandle;
    let nextHandle: string | null = null;
    if (raw && raw.length > 0) {
      nextHandle = normalizeXHandle(raw);
      if (!nextHandle) {
        res.status(400).json({ error: 'Invalid X handle format.' });
        return;
      }
      const owner = await prisma.user.findFirst({
        where: { xHandle: nextHandle, id: { not: id } },
        select: { id: true },
      });
      if (owner) {
        res.status(409).json({ error: `X handle @${nextHandle} is already linked to another account.` });
        return;
      }
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { xHandle: nextHandle, xVerified: false },
      select: { id: true, xHandle: true, xVerified: true },
    });

    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'ADMIN_X_HANDLE_UPDATED',
      targetType: 'USER',
      targetId: id,
      details: { previousXHandle: existing.xHandle, xHandle: nextHandle },
    });

    res.json({ success: true, user: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update user X handle';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/admin/audit-events
 * Chronological admin & platform audit log
 */
adminRouter.get('/audit-events', async (req: Request, res: Response): Promise<void> => {
  try {
    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 50;

    const events = await prisma.auditEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    res.json(events);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load audit events';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/admin/settings
 * Returns platform settings (e.g. referral bonus toggle & amount)
 */
adminRouter.get('/settings', async (_req: Request, res: Response): Promise<void> => {
  try {
    const settings = await SettingsService.getSettings();
    res.json(settings);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load settings';
    res.status(500).json({ error: message });
  }
});

/**
 * PUT /api/admin/settings/referral
 * Admin toggles referral USDT payouts and bonus amount while keeping referral count tracking active
 */
adminRouter.put('/settings/referral', async (req: Request, res: Response): Promise<void> => {
  try {
    const parsedBody = referralSettingsSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid referral settings payload' });
      return;
    }

    const { enabled, bonusAmount } = parsedBody.data;
    const settings = await SettingsService.updateReferralSettings({
      enabled,
      bonusAmount: bonusAmount ?? 1.0,
      updatedBy: req.auth?.telegramId || 'ADMIN',
    });

    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'REFERRAL_SETTINGS_UPDATED',
      targetType: 'PLATFORM_SETTINGS',
      targetId: 'default',
      details: { enabled: settings.referralBonusEnabled, bonusAmount: settings.referralBonusAmount },
    });

    res.json({
      success: true,
      message: settings.referralBonusEnabled
        ? `Referral rewards enabled (${settings.referralBonusAmount.toFixed(2)} USDT / invite).`
        : 'Referral rewards disabled. Referrals will continue being counted.',
      settings,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update referral settings';
    res.status(400).json({ error: message });
  }
});
