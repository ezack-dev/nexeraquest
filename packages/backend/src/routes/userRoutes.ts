import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { LedgerError, LedgerService } from '../services/ledgerService.js';
import { recordAuditEvent } from '../services/auditService.js';
import { TrustService } from '../services/trustService.js';
import { XVerificationService } from '../services/xVerificationService.js';
import { isXQuest, normalizeXHandle } from '../utils/xProofUtils.js';
import { computeIsAdmin, requireAuth } from '../middleware/authMiddleware.js';

export const userRouter = Router();

/**
 * GET /api/user/leaderboard
 * Public reputation & verified quest leaderboard (no sensitive fields exposed)
 */
userRouter.get('/leaderboard', async (_req: Request, res: Response): Promise<void> => {
  try {
    const users = await prisma.user.findMany({
      where: { status: 'ACTIVE' },
      select: {
        id: true,
        username: true,
        firstName: true,
        lastName: true,
        photoUrl: true,
        trustScore: true,
      },
      orderBy: [{ trustScore: 'desc' }, { createdAt: 'asc' }],
      take: 15,
    });

    const userIds = users.map((u) => u.id);
    const approvedCounts =
      userIds.length > 0
        ? await prisma.taskInstance.groupBy({
            by: ['userId'],
            where: { userId: { in: userIds }, status: 'APPROVED' },
            _count: { _all: true },
          })
        : [];

    const countMap = new Map<string, number>();
    for (const row of approvedCounts) {
      countMap.set(row.userId, row._count._all);
    }

    const ranked = users
      .map((u) => ({
        id: u.id,
        username: u.username,
        firstName: u.firstName,
        lastName: u.lastName,
        photoUrl: u.photoUrl ?? null,
        trustScore: u.trustScore,
        completedQuests: countMap.get(u.id) || 0,
      }))
      .sort((a, b) => b.completedQuests - a.completedQuests || b.trustScore - a.trustScore)
      .slice(0, 10);

    res.json(ranked);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load leaderboard';
    res.status(500).json({ error: message });
  }
});

const SUPPORTED_NETWORKS = ['TON', 'ARBITRUM', 'POLYGON'] as const;

const withdrawBodySchema = z.object({
  userId: z.string().trim().min(1).optional(),
  amount: z.coerce.number().finite().min(0.5, 'Minimum withdrawal amount is 0.50 USDT').max(100_000),
  destinationAddress: z.string().trim().min(1, 'Missing required withdrawal fields'),
  network: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine(
      (v): v is (typeof SUPPORTED_NETWORKS)[number] =>
        (SUPPORTED_NETWORKS as readonly string[]).includes(v),
      'Unsupported payout network. Expected TON, ARBITRUM, or POLYGON.'
    )
    .optional(),
});

/**
 * GET /api/user/profile/:id
 * Full contributor profile, Trust Score, quests, approval rate, referrals
 */
userRouter.get('/profile/:id', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    if (id !== req.auth!.userId && !req.auth!.isAdmin) {
      res.status(403).json({ error: 'Cannot view profile of another user.' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        balanceAccount: true,
        referrals: {
          select: {
            id: true,
            username: true,
            createdAt: true,
            trustScore: true,
          },
        },
      },
    });

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    // Calculate quest stats & approval rate
    const approvedTasks = await prisma.taskInstance.count({
      where: { userId: id, status: 'APPROVED' },
    });

    const rejectedTasks = await prisma.taskInstance.count({
      where: { userId: id, status: 'REJECTED' },
    });

    const submittedTasks = await prisma.taskInstance.count({
      where: { userId: id, status: 'SUBMITTED' },
    });

    const referralsCount = await prisma.user.count({
      where: { referredById: id },
    });

    const totalDecided = approvedTasks + rejectedTasks;
    const approvalRate = totalDecided > 0 ? Number(((approvedTasks / totalDecided) * 100).toFixed(1)) : 100.0;

    // Fetch recent trust events
    const trustEvents = await prisma.trustEvent.findMany({
      where: { userId: id },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    res.json({
      user: {
        id: user.id,
        telegramId: user.telegramId,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        photoUrl: user.photoUrl ?? null,
        xHandle: user.xHandle ?? null,
        xVerified: Boolean(user.xVerified),
        trustScore: user.trustScore,
        status: user.status,
        referralCode: user.referralCode,
        isAdmin: computeIsAdmin(user, req.auth?.authMode),
        createdAt: user.createdAt,
      },
      stats: {
        completedQuests: approvedTasks,
        pendingReview: submittedTasks,
        rejectedQuests: rejectedTasks,
        approvalRate,
        referralsCount,
      },
      balance: user.balanceAccount,
      recentTrustEvents: trustEvents,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

const bindXHandleBodySchema = z.object({
  xHandle: z.string().trim().min(1, 'Enter your X username or profile URL.').max(120),
});

/**
 * POST /api/user/x-handle
 * Links a unique public X (@handle) to the contributor's account to prevent multi-account reuse
 */
userRouter.post('/x-handle', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const parsedBody = bindXHandleBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid X handle input.' });
      return;
    }

    const normalized = normalizeXHandle(parsedBody.data.xHandle);
    if (!normalized) {
      res.status(400).json({
        error: 'Invalid X handle. Enter @username or https://x.com/username (1-15 letters, numbers, or underscores).',
      });
      return;
    }

    const userId = req.auth!.userId;
    const currentUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, xHandle: true },
    });
    if (!currentUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (currentUser.xHandle === normalized) {
      res.json({ success: true, xHandle: normalized, message: `X handle @${normalized} is already linked.` });
      return;
    }

    if (currentUser.xHandle) {
      const priorXSubmissions = await prisma.taskInstance.findMany({
        where: { userId, status: { in: ['SUBMITTED', 'APPROVED'] } },
        include: { campaign: { select: { taskType: true, externalUrl: true } } },
      });
      if (priorXSubmissions.some((t) => isXQuest(t.campaign))) {
        res.status(403).json({
          error: `Your X handle (@${currentUser.xHandle}) is locked after X quest submissions. Contact an admin to update it.`,
        });
        return;
      }
    }

    await prisma.$transaction(async (tx) => {
      const owner = await tx.user.findFirst({
        where: { xHandle: normalized, id: { not: userId } },
        select: { id: true },
      });
      if (owner) {
        throw new LedgerError(`The X handle @${normalized} is already linked to another NexeraQuest account.`, 409);
      }

      await tx.user.update({
        where: { id: userId },
        data: { xHandle: normalized, xVerified: false },
      });
    });

    await recordAuditEvent({
      actorId: req.auth!.telegramId,
      actorRole: 'USER',
      action: 'USER_X_HANDLE_BOUND',
      targetType: 'USER',
      targetId: userId,
      details: { xHandle: normalized },
    });

    res.json({
      success: true,
      xHandle: normalized,
      xVerified: false,
      message: `Linked X handle @${normalized} to your profile.`,
    });
  } catch (error: unknown) {
    if (error instanceof LedgerError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Failed to link X handle';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/user/x-handle/verify-bio
 * Verifies ownership of the contributor's linked X account by checking for NQ-<referralCode> in their public X bio
 */
userRouter.post('/x-handle/verify-bio', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.auth!.userId;
    const currentUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        telegramId: true,
        xHandle: true,
        xVerified: true,
        referralCode: true,
        trustScore: true,
      },
    });

    if (!currentUser) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (!currentUser.xHandle) {
      res.status(400).json({ error: 'Link your @xHandle first before checking your bio code.' });
      return;
    }

    if (currentUser.xVerified) {
      res.json({
        success: true,
        verified: true,
        xHandle: currentUser.xHandle,
        xVerified: true,
        trustScore: currentUser.trustScore,
        message: `X handle @${currentUser.xHandle} is already verified.`,
      });
      return;
    }

    const expectedCode = `NQ-${currentUser.referralCode}`;
    const check = await XVerificationService.verifyBioContainsCode(currentUser.xHandle, expectedCode);

    if (!check.checked) {
      res.status(503).json({
        error: check.reason || 'Could not reach public X profile service right now.',
      });
      return;
    }

    if (!check.matched) {
      res.status(400).json({
        error:
          check.reason ||
          `Code "${expectedCode}" was not found in @${currentUser.xHandle}'s X bio yet. Add ${expectedCode} to your bio, wait a few seconds, and tap Verify again.`,
      });
      return;
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { xVerified: true },
      select: { id: true, xHandle: true, xVerified: true, trustScore: true },
    });

    let nextTrustScore = updated.trustScore;
    const priorVerificationBonus = await prisma.trustEvent.findFirst({
      where: { userId, eventType: 'X_BIO_VERIFIED' },
      select: { id: true },
    });
    if (!priorVerificationBonus) {
      const trustUpdated = await TrustService.adjustTrustScore(
        userId,
        'X_BIO_VERIFIED',
        3,
        `Verified X handle @${currentUser.xHandle} ownership via bio code`
      );
      nextTrustScore = trustUpdated.trustScore;
    }

    await recordAuditEvent({
      actorId: currentUser.telegramId,
      actorRole: 'USER',
      action: 'USER_X_BIO_VERIFIED',
      targetType: 'USER',
      targetId: userId,
      details: { xHandle: currentUser.xHandle, expectedCode },
    });

    res.json({
      success: true,
      verified: true,
      xHandle: currentUser.xHandle,
      xVerified: true,
      trustScore: nextTrustScore,
      message: priorVerificationBonus
        ? `X account @${currentUser.xHandle} verified via bio ownership code!`
        : `X account @${currentUser.xHandle} verified (+3 Trust Score awarded)!`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to verify X bio code';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/user/balance/:id
 * Available balance, pending cashouts, settled withdrawals, and ledger events
 */
userRouter.get('/balance/:id', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    if (id !== req.auth!.userId && !req.auth!.isAdmin) {
      res.status(403).json({ error: 'Cannot view balance of another user.' });
      return;
    }

    const balanceAccount = await prisma.balanceAccount.findUnique({
      where: { userId: id },
      include: {
        ledgerEntries: {
          orderBy: { timestamp: 'desc' },
          take: 25,
        },
      },
    });

    if (!balanceAccount) {
      res.status(404).json({ error: 'Balance account not found' });
      return;
    }

    const withdrawals = await prisma.withdrawal.findMany({
      where: { userId: id },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    res.json({
      available: balanceAccount.available,
      pending: balanceAccount.pending,
      withdrawn: balanceAccount.withdrawn,
      totalEarnings: Number((balanceAccount.available + balanceAccount.pending + balanceAccount.withdrawn).toFixed(2)),
      ledgerEntries: balanceAccount.ledgerEntries,
      withdrawals,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/user/withdraw
 * Initiates non-custodial cash-out request to user wallet
 */
userRouter.post('/withdraw', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const requestedRawUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : undefined;
    if (requestedRawUserId && requestedRawUserId !== req.auth!.userId && !req.auth!.isAdmin) {
      res.status(403).json({ error: 'Cannot submit withdrawal for another user.' });
      return;
    }

    const parsedBody = withdrawBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid withdrawal fields' });
      return;
    }

    const userId = parsedBody.data.userId || req.auth!.userId;
    const payoutAmount = Number(parsedBody.data.amount.toFixed(2));
    if (!Number.isFinite(payoutAmount) || payoutAmount < 0.5) {
      res.status(400).json({ error: 'Minimum withdrawal amount is 0.50 USDT' });
      return;
    }

    const selectedNet = parsedBody.data.network || 'TON';
    const trimmedAddr = parsedBody.data.destinationAddress;
    const evmRegex = /^0x[a-fA-F0-9]{40}$/;
    const tonRegex = /^((EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}|0:[a-fA-F0-9]{64})$/;

    if ((selectedNet === 'ARBITRUM' || selectedNet === 'POLYGON') && !evmRegex.test(trimmedAddr)) {
      res.status(400).json({ error: `Invalid ${selectedNet} wallet address. Expected a 42-character 0x... EVM address.` });
      return;
    }

    if (selectedNet === 'TON' && !tonRegex.test(trimmedAddr)) {
      res.status(400).json({ error: 'Invalid TON wallet address. Expected EQ.../UQ... (48 chars) or 0:<hex> format.' });
      return;
    }

    const withdrawal = await LedgerService.createAndReserveWithdrawal({
      userId,
      amount: payoutAmount,
      network: selectedNet,
      destinationAddress: trimmedAddr,
    });

    res.status(201).json({
      success: true,
      message: `Withdrawal request for ${payoutAmount.toFixed(2)} USDT submitted successfully.`,
      withdrawal,
    });
  } catch (error: unknown) {
    if (error instanceof LedgerError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Withdrawal failed';
    res.status(500).json({ error: message });
  }
});
