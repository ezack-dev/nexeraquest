import { Router, Request, Response } from 'express';
import { prisma } from '../prisma.js';
import { LedgerService } from '../services/ledgerService.js';
import { TrustService } from '../services/trustService.js';
import { VerificationService } from '../services/verificationService.js';
import { SettingsService } from '../services/settingsService.js';
import { requireAdmin } from '../middleware/authMiddleware.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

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
    const { action, reason } = req.body; // action: 'APPROVE' | 'REJECT'

    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const updated = await prisma.campaign.update({
      where: { id },
      data: {
        status: action === 'APPROVE' ? 'ACTIVE' : 'REJECTED',
        rejectionReason: action === 'REJECT' ? reason : null,
      },
    });

    res.json({ success: true, campaign: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/admin/proofs/pending
 */
adminRouter.get('/proofs/pending', async (req: Request, res: Response): Promise<void> => {
  try {
    const proofs = await prisma.proof.findMany({
      where: { status: 'PENDING' },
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
    const { decision, reason } = req.body; // decision: 'APPROVE' | 'REJECT'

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

      res.json({ success: true, message: 'Proof approved and reward settled.' });
    } else {
      // REJECT
      await prisma.proof.update({
        where: { id },
        data: {
          status: 'REJECTED',
          rejectionReason: reason || 'Proof does not satisfy task requirements',
        },
      });

      await prisma.taskInstance.update({
        where: { id: task.id },
        data: {
          status: 'REJECTED',
        },
      });

      // Decrease Trust Score (-10)
      await TrustService.adjustTrustScore(
        task.userId,
        'PROOF_REJECTED',
        -10,
        `Rejected proof: ${reason || 'Incomplete submission'}`
      );

      res.json({ success: true, message: 'Proof rejected.' });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message });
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
    const { txHash, authorizedBy } = req.body;

    const withdrawal = await prisma.withdrawal.findUnique({ where: { id } });
    if (!withdrawal) {
      res.status(404).json({ error: 'Withdrawal not found' });
      return;
    }

    if (withdrawal.status !== 'REQUESTED') {
      res.status(400).json({ error: `Withdrawal is already in state ${withdrawal.status}` });
      return;
    }

    const trimmedTxHash = typeof txHash === 'string' ? txHash.trim() : '';
    if (trimmedTxHash.length < 6) {
      res.status(400).json({
        error: 'A valid blockchain transaction hash (min 6 characters) is required to confirm payout.',
      });
      return;
    }

    // 1. Double-entry ledger settlement (Pending -> Withdrawn)
    await LedgerService.recordWithdrawalSettlement(
      withdrawal.userId,
      withdrawal.id,
      withdrawal.amount,
      trimmedTxHash
    );

    // 2. Update status
    const updated = await prisma.withdrawal.update({
      where: { id },
      data: {
        status: 'COMPLETED',
        txHash: trimmedTxHash,
        authorizedBy: req.auth?.telegramId || authorizedBy || 'ADMIN',
        settledAt: new Date(),
      },
    });

    res.json({
      success: true,
      message: `Withdrawal authorized and settled. Transaction Hash: ${trimmedTxHash}`,
      withdrawal: updated,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/admin/withdrawals/:id/reject
 */
adminRouter.post('/withdrawals/:id/reject', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const { reason } = req.body;

    const withdrawal = await prisma.withdrawal.findUnique({ where: { id } });
    if (!withdrawal) {
      res.status(404).json({ error: 'Withdrawal not found' });
      return;
    }

    if (withdrawal.status !== 'REQUESTED') {
      res.status(400).json({ error: `Withdrawal is already in state ${withdrawal.status}` });
      return;
    }

    // 1. Reverse balance (Pending -> Available)
    await LedgerService.recordWithdrawalReversal(
      withdrawal.userId,
      withdrawal.id,
      withdrawal.amount,
      reason || 'Admin rejected'
    );

    // 2. Mark withdrawal as rejected
    const updated = await prisma.withdrawal.update({
      where: { id },
      data: {
        status: 'REJECTED',
        rejectionReason: reason || 'Risk check failed',
      },
    });

    res.json({
      success: true,
      message: 'Withdrawal rejected and funds refunded to user available balance.',
      withdrawal: updated,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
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
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/admin/fraud/cases/:id/resolve
 */
adminRouter.post('/fraud/cases/:id/resolve', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const { action, notes } = req.body; // action: 'CLEARED' | 'BANNED'

    const fraudCase = await prisma.fraudCase.findUnique({ where: { id } });
    if (!fraudCase) {
      res.status(404).json({ error: 'Fraud case not found' });
      return;
    }

    if (action === 'BANNED' && fraudCase.subjectType === 'USER') {
      await prisma.user.update({
        where: { id: fraudCase.subjectId },
        data: { status: 'SUSPENDED' },
      });
    } else if (action === 'CLEARED' && fraudCase.subjectType === 'USER') {
      await prisma.user.update({
        where: { id: fraudCase.subjectId },
        data: { status: 'ACTIVE' },
      });
    }

    const updated = await prisma.fraudCase.update({
      where: { id },
      data: {
        status: action === 'BANNED' ? 'RESOLVED_BANNED' : 'RESOLVED_CLEARED',
        notes: notes || `Resolved as ${action}`,
      },
    });

    res.json({ success: true, fraudCase: updated });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/admin/ledger/audit
 */
adminRouter.get('/ledger/audit', async (req: Request, res: Response): Promise<void> => {
  try {
    const audit = await LedgerService.auditLedger();
    res.json(audit);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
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
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * PUT /api/admin/settings/referral
 * Admin toggles referral USDT payouts and bonus amount while keeping referral count tracking active
 */
adminRouter.put('/settings/referral', async (req: Request, res: Response): Promise<void> => {
  try {
    const { enabled, bonusAmount } = req.body;
    const settings = await SettingsService.updateReferralSettings({
      enabled: Boolean(enabled),
      bonusAmount: Number(bonusAmount ?? 1.0),
      updatedBy: req.auth?.telegramId || 'ADMIN',
    });
    res.json({
      success: true,
      message: settings.referralBonusEnabled
        ? `Referral rewards enabled (${settings.referralBonusAmount.toFixed(2)} USDT / invite).`
        : 'Referral rewards disabled. Referrals will continue being counted.',
      settings,
    });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});
