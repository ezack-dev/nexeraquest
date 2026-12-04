import { prisma } from '../prisma.js';

export class LedgerError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'LedgerError';
    this.statusCode = statusCode;
  }
}

export class LedgerService {
  /**
   * Records project escrow deposit:
   * 1. Credits campaign reward pool to campaign escrow
   * 2. Credits platform fee to platform revenue account
   */
  static async recordCampaignDeposit(
    campaignId: string,
    rewardPool: number,
    platformFee: number,
    projectWalletOrRef?: string
  ) {
    return await prisma.$transaction(async (tx) => {
      const existingDeposit = await tx.ledgerEntry.findFirst({
        where: {
          campaignId,
          type: 'CAMPAIGN_DEPOSIT',
        },
      });
      if (existingDeposit) {
        throw new LedgerError('Campaign escrow has already been funded.', 400);
      }

      // 1. Credit campaign reward pool escrow
      const rewardEntry = await tx.ledgerEntry.create({
        data: {
          campaignId,
          type: 'CAMPAIGN_DEPOSIT',
          direction: 'CREDIT',
          amount: rewardPool,
          currency: 'USDT',
          referenceId: projectWalletOrRef || 'MANUAL_DEPOSIT',
          description: `Pre-funded reward pool for campaign ${campaignId}`,
        },
      });

      // 2. Credit platform fee revenue
      const feeEntry = await tx.ledgerEntry.create({
        data: {
          campaignId,
          type: 'PLATFORM_FEE',
          direction: 'CREDIT',
          amount: platformFee,
          currency: 'USDT',
          referenceId: projectWalletOrRef || 'MANUAL_DEPOSIT',
          description: `Platform verification fee (20%) for campaign ${campaignId}`,
        },
      });

      return { rewardEntry, feeEntry };
    });
  }

  /**
   * Atomically funds a PENDING_REVIEW campaign and activates it in one transaction
   */
  static async fundCampaign(campaignId: string, depositRef?: string) {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.campaign.findUnique({ where: { id: campaignId } });
      if (!existing) {
        throw new LedgerError('Campaign not found', 404);
      }

      const claimed = await tx.campaign.updateMany({
        where: { id: campaignId, status: 'PENDING_REVIEW' },
        data: { status: 'ACTIVE' },
      });
      if (claimed.count === 0) {
        throw new LedgerError(`Campaign is already ${existing.status} and cannot be funded again.`, 400);
      }

      const existingDeposit = await tx.ledgerEntry.findFirst({
        where: { campaignId, type: 'CAMPAIGN_DEPOSIT' },
      });
      if (existingDeposit) {
        throw new LedgerError('Campaign escrow has already been funded.', 400);
      }

      await tx.ledgerEntry.create({
        data: {
          campaignId,
          type: 'CAMPAIGN_DEPOSIT',
          direction: 'CREDIT',
          amount: existing.rewardPool,
          currency: 'USDT',
          referenceId: depositRef || 'SIMULATED_ESCROW_TX',
          description: `Pre-funded reward pool for campaign ${campaignId}`,
        },
      });

      await tx.ledgerEntry.create({
        data: {
          campaignId,
          type: 'PLATFORM_FEE',
          direction: 'CREDIT',
          amount: existing.platformFee,
          currency: 'USDT',
          referenceId: depositRef || 'SIMULATED_ESCROW_TX',
          description: `Platform verification fee (20%) for campaign ${campaignId}`,
        },
      });

      return tx.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    });
  }

  /**
   * Atomically closes a campaign and records any unclaimed reward slot refund
   */
  static async closeCampaign(campaignId: string) {
    return await prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.findUnique({ where: { id: campaignId } });
      if (!campaign) {
        throw new LedgerError('Campaign not found', 404);
      }

      const claimed = await tx.campaign.updateMany({
        where: { id: campaignId, status: { not: 'CLOSED' } },
        data: { status: 'CLOSED' },
      });
      if (claimed.count === 0) {
        throw new LedgerError('Campaign is already closed', 400);
      }

      const existingRefund = await tx.ledgerEntry.findFirst({
        where: { campaignId, type: 'CAMPAIGN_REFUND' },
      });
      if (existingRefund) {
        throw new LedgerError(`Refund for campaign ${campaignId} has already been processed.`, 400);
      }

      const unclaimedSlots = Math.max(0, campaign.targetSlots - campaign.completedSlots);
      const refundAmount = Number((unclaimedSlots * campaign.rewardPerAction).toFixed(2));

      if (refundAmount > 0) {
        await tx.ledgerEntry.create({
          data: {
            campaignId,
            type: 'CAMPAIGN_REFUND',
            direction: 'DEBIT',
            amount: refundAmount,
            currency: 'USDT',
            referenceId: `refund_${campaignId}`,
            description: 'Refund of unclaimed escrow balance upon campaign closure.',
          },
        });
      }

      // Close out any lingering un-approved tasks/proofs since remaining slots are now refunded
      const openTasks = await tx.taskInstance.findMany({
        where: {
          campaignId,
          status: { in: ['STARTED', 'SUBMITTED'] },
        },
        select: { id: true },
      });
      if (openTasks.length > 0) {
        const openTaskIds = openTasks.map((t) => t.id);
        await tx.proof.updateMany({
          where: {
            taskInstanceId: { in: openTaskIds },
            status: 'PENDING',
          },
          data: {
            status: 'REJECTED',
            rejectionReason: 'Campaign closed by sponsor before proof review',
          },
        });
        await tx.taskInstance.updateMany({
          where: { id: { in: openTaskIds } },
          data: { status: 'ABANDONED' },
        });
      }

      const updated = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId } });
      return { campaign: updated, refundAmount, unclaimedSlots };
    });
  }

  /**
   * Permanently removes a campaign and all its quest/proof/fraud references everywhere,
   * while refunding any unspent escrow and detaching LedgerEntry campaign foreign keys
   * so financial balances and audit solvency remain intact.
   */
  static async deleteCampaign(campaignId: string) {
    return await prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.findUnique({
        where: { id: campaignId },
        include: {
          project: {
            select: { name: true },
          },
        },
      });
      if (!campaign) {
        throw new LedgerError('Campaign not found', 404);
      }

      const ledgerEntries = await tx.ledgerEntry.findMany({
        where: { campaignId },
        select: { type: true, direction: true, amount: true },
      });

      let totalDeposited = 0;
      let totalRewardsEarned = 0;
      let alreadyRefunded = 0;

      for (const entry of ledgerEntries) {
        if (entry.type === 'CAMPAIGN_DEPOSIT') {
          totalDeposited += entry.amount;
        } else if (entry.type === 'REWARD_EARNED' && entry.direction === 'CREDIT') {
          totalRewardsEarned += entry.amount;
        } else if (entry.type === 'CAMPAIGN_REFUND') {
          alreadyRefunded += entry.amount;
        }
      }

      const refundAmount = Number(
        Math.max(0, totalDeposited - totalRewardsEarned - alreadyRefunded).toFixed(2)
      );

      if (refundAmount > 0) {
        await tx.ledgerEntry.create({
          data: {
            campaignId: null,
            type: 'CAMPAIGN_REFUND',
            direction: 'DEBIT',
            amount: refundAmount,
            currency: 'USDT',
            referenceId: `refund_${campaignId}`,
            description: `Refund of unclaimed escrow upon removal of campaign "${campaign.title}".`,
          },
        });
      }

      // Preserve settled financial ledger entries while detaching FK so the campaign row can be removed cleanly
      await tx.ledgerEntry.updateMany({
        where: { campaignId },
        data: { campaignId: null },
      });

      const tasks = await tx.taskInstance.findMany({
        where: { campaignId },
        select: { id: true },
      });
      const taskIds = tasks.map((t) => t.id);

      if (taskIds.length > 0) {
        await tx.proof.deleteMany({
          where: { taskInstanceId: { in: taskIds } },
        });
        await tx.fraudCase.deleteMany({
          where: {
            OR: [
              { subjectType: 'CAMPAIGN', subjectId: campaignId },
              { subjectType: 'TASK_INSTANCE', subjectId: { in: taskIds } },
            ],
          },
        });
        await tx.taskInstance.deleteMany({
          where: { campaignId },
        });
      } else {
        await tx.fraudCase.deleteMany({
          where: { subjectType: 'CAMPAIGN', subjectId: campaignId },
        });
      }

      await tx.campaign.delete({
        where: { id: campaignId },
      });

      return {
        deletedCampaignId: campaignId,
        title: campaign.title,
        projectId: campaign.projectId,
        sponsorName: campaign.project?.name || 'Sponsor',
        refundAmount,
        removedTaskCount: taskIds.length,
      };
    });
  }

  /**
   * Atomically adds additional pre-funded reward slots to an ACTIVE, PAUSED, or COMPLETED campaign
   */
  static async topUpCampaign(campaignId: string, additionalSlots: number, depositRef?: string) {
    return await prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.findUnique({ where: { id: campaignId } });
      if (!campaign) {
        throw new LedgerError('Campaign not found', 404);
      }

      if (!['ACTIVE', 'PAUSED', 'COMPLETED'].includes(campaign.status)) {
        throw new LedgerError(`Cannot top up a campaign with status ${campaign.status}.`, 400);
      }

      const additionalPool = Number((additionalSlots * campaign.rewardPerAction).toFixed(2));
      const additionalFee = Number((additionalPool * 0.20).toFixed(2));
      const additionalCost = Number((additionalPool + additionalFee).toFixed(2));
      const refId = depositRef || `TOPUP_${campaignId.slice(0, 8)}_${Date.now()}`;

      const nextStatus = campaign.status === 'COMPLETED' ? 'ACTIVE' : campaign.status;

      const updated = await tx.campaign.update({
        where: { id: campaignId },
        data: {
          targetSlots: { increment: additionalSlots },
          rewardPool: { increment: additionalPool },
          platformFee: { increment: additionalFee },
          totalCost: { increment: additionalCost },
          status: nextStatus,
        },
      });

      await tx.ledgerEntry.create({
        data: {
          campaignId,
          type: 'CAMPAIGN_DEPOSIT',
          direction: 'CREDIT',
          amount: additionalPool,
          currency: 'USDT',
          referenceId: refId,
          description: `Top-up reward pool (+${additionalSlots} slots) for campaign ${campaignId}`,
        },
      });

      await tx.ledgerEntry.create({
        data: {
          campaignId,
          type: 'PLATFORM_FEE',
          direction: 'CREDIT',
          amount: additionalFee,
          currency: 'USDT',
          referenceId: refId,
          description: `Top-up platform fee (20%) for campaign ${campaignId}`,
        },
      });

      return {
        campaign: updated,
        additionalSlots,
        additionalPool,
        additionalFee,
        additionalCost,
      };
    });
  }

  /**
   * Records verified contributor reward credit:
   * 1. Debits campaign escrow
   * 2. Credits contributor available balance
   * 3. Prevents duplicate credit via unique reference check
   */
  static async recordRewardCredit(
    userId: string,
    campaignId: string,
    taskInstanceId: string,
    rewardAmount: number
  ) {
    return await prisma.$transaction(async (tx) => {
      // Check idempotency: Ensure this task hasn't already been credited
      const existingCredit = await tx.ledgerEntry.findFirst({
        where: {
          referenceId: `task_${taskInstanceId}`,
          type: 'REWARD_EARNED',
        },
      });

      if (existingCredit) {
        throw new Error(`Reward for task instance ${taskInstanceId} has already been credited.`);
      }

      // Ensure user balance account exists
      let balanceAccount = await tx.balanceAccount.findUnique({
        where: { userId },
      });

      if (!balanceAccount) {
        balanceAccount = await tx.balanceAccount.create({
          data: {
            userId,
            available: 0,
            pending: 0,
            withdrawn: 0,
          },
        });
      }

      // 1. Debit campaign escrow entry
      await tx.ledgerEntry.create({
        data: {
          campaignId,
          type: 'REWARD_EARNED',
          direction: 'DEBIT',
          amount: rewardAmount,
          currency: 'USDT',
          referenceId: `task_${taskInstanceId}`,
          description: `Escrow debit for verified task by user ${userId}`,
        },
      });

      // 2. Credit contributor balance entry
      const creditEntry = await tx.ledgerEntry.create({
        data: {
          accountId: balanceAccount.id,
          campaignId,
          type: 'REWARD_EARNED',
          direction: 'CREDIT',
          amount: rewardAmount,
          currency: 'USDT',
          referenceId: `task_${taskInstanceId}`,
          description: `Verified quest reward for campaign ${campaignId}`,
        },
      });

      // 3. Increment contributor available balance
      const updatedAccount = await tx.balanceAccount.update({
        where: { id: balanceAccount.id },
        data: {
          available: { increment: rewardAmount },
        },
      });

      return { creditEntry, updatedAccount };
    });
  }

  /**
   * Atomically verifies balance, reserves funds (Available -> Pending), and creates Withdrawal row
   */
  static async createAndReserveWithdrawal(params: {
    userId: string;
    amount: number;
    network: string;
    destinationAddress: string;
  }) {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: params.userId },
        include: { balanceAccount: true },
      });

      if (!user || !user.balanceAccount) {
        throw new LedgerError('User or balance account not found', 404);
      }

      if (user.status === 'FROZEN' || user.status === 'SUSPENDED') {
        throw new LedgerError('Account frozen. Withdrawals suspended.', 403);
      }

      const debit = await tx.balanceAccount.updateMany({
        where: {
          userId: params.userId,
          available: { gte: params.amount },
        },
        data: {
          available: { decrement: params.amount },
          pending: { increment: params.amount },
        },
      });

      if (debit.count === 0) {
        const freshAccount = await tx.balanceAccount.findUnique({ where: { userId: params.userId } });
        const avail = freshAccount?.available ?? user.balanceAccount.available;
        throw new LedgerError(`Insufficient available balance (${avail.toFixed(2)} USDT available).`, 400);
      }

      const withdrawal = await tx.withdrawal.create({
        data: {
          userId: params.userId,
          amount: params.amount,
          currency: 'USDT',
          network: params.network,
          destinationAddress: params.destinationAddress,
          status: 'REQUESTED',
        },
      });

      await tx.ledgerEntry.create({
        data: {
          accountId: user.balanceAccount.id,
          type: 'WITHDRAWAL_REQUESTED',
          direction: 'DEBIT',
          amount: params.amount,
          currency: 'USDT',
          referenceId: `withdrawal_${withdrawal.id}`,
          description: `Funds reserved for pending withdrawal ${withdrawal.id}`,
        },
      });

      return withdrawal;
    });
  }

  /**
   * Atomically claims a REQUESTED withdrawal and settles Pending -> Withdrawn in one transaction
   */
  static async authorizeWithdrawal(withdrawalId: string, txHash: string, authorizedBy: string) {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.withdrawal.findUnique({ where: { id: withdrawalId } });
      if (!existing) {
        throw new LedgerError('Withdrawal not found', 404);
      }

      const claimed = await tx.withdrawal.updateMany({
        where: { id: withdrawalId, status: 'REQUESTED' },
        data: {
          status: 'COMPLETED',
          txHash,
          authorizedBy,
          settledAt: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw new LedgerError(`Withdrawal is already in state ${existing.status}`, 400);
      }

      const account = await tx.balanceAccount.findUnique({ where: { userId: existing.userId } });
      if (!account) {
        throw new LedgerError(`Account not found for user ${existing.userId}`, 404);
      }

      const settled = await tx.balanceAccount.updateMany({
        where: { id: account.id, pending: { gte: existing.amount } },
        data: {
          pending: { decrement: existing.amount },
          withdrawn: { increment: existing.amount },
        },
      });
      if (settled.count === 0) {
        throw new LedgerError('Insufficient pending balance to settle withdrawal.', 400);
      }

      await tx.ledgerEntry.create({
        data: {
          accountId: account.id,
          type: 'WITHDRAWAL_SETTLED',
          direction: 'DEBIT',
          amount: existing.amount,
          currency: 'USDT',
          referenceId: `withdrawal_${existing.id}`,
          description: `On-chain payout settled: txHash ${txHash}`,
        },
      });

      return tx.withdrawal.findUniqueOrThrow({ where: { id: withdrawalId } });
    });
  }

  /**
   * Atomically rejects a REQUESTED withdrawal and reverses Pending -> Available in one transaction
   */
  static async rejectWithdrawal(withdrawalId: string, reason: string) {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.withdrawal.findUnique({ where: { id: withdrawalId } });
      if (!existing) {
        throw new LedgerError('Withdrawal not found', 404);
      }

      const claimed = await tx.withdrawal.updateMany({
        where: { id: withdrawalId, status: 'REQUESTED' },
        data: {
          status: 'REJECTED',
          rejectionReason: reason || 'Risk check failed',
        },
      });
      if (claimed.count === 0) {
        throw new LedgerError(`Withdrawal is already in state ${existing.status}`, 400);
      }

      const account = await tx.balanceAccount.findUnique({ where: { userId: existing.userId } });
      if (!account) {
        throw new LedgerError(`Account not found for user ${existing.userId}`, 404);
      }

      const reversed = await tx.balanceAccount.updateMany({
        where: { id: account.id, pending: { gte: existing.amount } },
        data: {
          pending: { decrement: existing.amount },
          available: { increment: existing.amount },
        },
      });
      if (reversed.count === 0) {
        throw new LedgerError('Insufficient pending balance to reverse withdrawal.', 400);
      }

      await tx.ledgerEntry.create({
        data: {
          accountId: account.id,
          type: 'REWARD_REVERSED',
          direction: 'CREDIT',
          amount: existing.amount,
          currency: 'USDT',
          referenceId: `withdrawal_${existing.id}`,
          description: `Withdrawal rejected: ${reason || 'Admin rejected'}. Funds returned to available balance.`,
        },
      });

      return tx.withdrawal.findUniqueOrThrow({ where: { id: withdrawalId } });
    });
  }

  /**
   * Moves available balance to pending during withdrawal request
   */
  static async recordWithdrawalRequest(
    userId: string,
    withdrawalId: string,
    amount: number
  ) {
    return await prisma.$transaction(async (tx) => {
      const account = await tx.balanceAccount.findUnique({
        where: { userId },
      });

      if (!account) {
        throw new Error('Insufficient available balance for withdrawal.');
      }

      const debited = await tx.balanceAccount.updateMany({
        where: { id: account.id, available: { gte: amount } },
        data: {
          available: { decrement: amount },
          pending: { increment: amount },
        },
      });

      if (debited.count === 0) {
        throw new Error('Insufficient available balance for withdrawal.');
      }

      const updatedAccount = await tx.balanceAccount.findUniqueOrThrow({
        where: { id: account.id },
      });

      // Ledger audit entry
      const entry = await tx.ledgerEntry.create({
        data: {
          accountId: account.id,
          type: 'WITHDRAWAL_REQUESTED',
          direction: 'DEBIT',
          amount,
          currency: 'USDT',
          referenceId: `withdrawal_${withdrawalId}`,
          description: `Funds reserved for pending withdrawal ${withdrawalId}`,
        },
      });

      return { entry, updatedAccount };
    });
  }

  /**
   * Finalizes withdrawal settlement after on-chain transaction
   */
  static async recordWithdrawalSettlement(
    userId: string,
    withdrawalId: string,
    amount: number,
    txHash: string
  ) {
    return await prisma.$transaction(async (tx) => {
      const account = await tx.balanceAccount.findUnique({
        where: { userId },
      });

      if (!account) {
        throw new Error(`Account not found for user ${userId}`);
      }

      const updatedAccount = await tx.balanceAccount.update({
        where: { id: account.id },
        data: {
          pending: { decrement: amount },
          withdrawn: { increment: amount },
        },
      });

      const entry = await tx.ledgerEntry.create({
        data: {
          accountId: account.id,
          type: 'WITHDRAWAL_SETTLED',
          direction: 'DEBIT',
          amount,
          currency: 'USDT',
          referenceId: `withdrawal_${withdrawalId}`,
          description: `On-chain payout settled: txHash ${txHash}`,
        },
      });

      return { entry, updatedAccount };
    });
  }

  /**
   * Reverses withdrawal request on rejection/failure
   */
  static async recordWithdrawalReversal(
    userId: string,
    withdrawalId: string,
    amount: number,
    reason: string
  ) {
    return await prisma.$transaction(async (tx) => {
      const account = await tx.balanceAccount.findUnique({
        where: { userId },
      });

      if (!account) {
        throw new Error(`Account not found for user ${userId}`);
      }

      const updatedAccount = await tx.balanceAccount.update({
        where: { id: account.id },
        data: {
          pending: { decrement: amount },
          available: { increment: amount },
        },
      });

      const entry = await tx.ledgerEntry.create({
        data: {
          accountId: account.id,
          type: 'REWARD_REVERSED',
          direction: 'CREDIT',
          amount,
          currency: 'USDT',
          referenceId: `withdrawal_${withdrawalId}`,
          description: `Withdrawal rejected: ${reason}. Funds returned to available balance.`,
        },
      });

      return { entry, updatedAccount };
    });
  }

  /**
   * Unclaimed campaign slot refund
   */
  static async recordCampaignRefund(campaignId: string, refundAmount: number) {
    return await prisma.$transaction(async (tx) => {
      const existingRefund = await tx.ledgerEntry.findFirst({
        where: { campaignId, type: 'CAMPAIGN_REFUND' },
      });
      if (existingRefund) {
        throw new Error(`Refund for campaign ${campaignId} has already been processed.`);
      }

      return await tx.ledgerEntry.create({
        data: {
          campaignId,
          type: 'CAMPAIGN_REFUND',
          direction: 'DEBIT',
          amount: refundAmount,
          currency: 'USDT',
          referenceId: `refund_${campaignId}`,
          description: `Refund of unclaimed escrow balance upon campaign closure.`,
        },
      });
    });
  }

  /**
   * Credits a one-time referral bonus from platform revenue when a referred friend completes their first quest
   */
  static async recordReferralBonus(
    referredUserId: string,
    referrerUserId: string,
    bonusAmount: number
  ) {
    if (bonusAmount <= 0) return null;

    return await prisma.$transaction(async (tx) => {
      const refKey = `referral_${referredUserId}`;
      const existing = await tx.ledgerEntry.findFirst({
        where: {
          referenceId: refKey,
          type: 'REFERRAL_BONUS',
        },
      });
      if (existing) {
        return null;
      }

      let balanceAccount = await tx.balanceAccount.findUnique({
        where: { userId: referrerUserId },
      });

      if (!balanceAccount) {
        balanceAccount = await tx.balanceAccount.create({
          data: {
            userId: referrerUserId,
            available: 0,
            pending: 0,
            withdrawn: 0,
          },
        });
      }

      // Debit platform revenue marketing pool
      await tx.ledgerEntry.create({
        data: {
          type: 'REFERRAL_BONUS',
          direction: 'DEBIT',
          amount: bonusAmount,
          currency: 'USDT',
          referenceId: refKey,
          description: `Referral bonus funded from platform revenue for onboarding ${referredUserId}`,
        },
      });

      // Credit referrer's available balance
      const creditEntry = await tx.ledgerEntry.create({
        data: {
          accountId: balanceAccount.id,
          type: 'REFERRAL_BONUS',
          direction: 'CREDIT',
          amount: bonusAmount,
          currency: 'USDT',
          referenceId: refKey,
          description: `Referral bonus earned for invited contributor ${referredUserId}`,
        },
      });

      const updatedAccount = await tx.balanceAccount.update({
        where: { id: balanceAccount.id },
        data: { available: { increment: bonusAmount } },
      });

      return { creditEntry, updatedAccount };
    });
  }

  /**
   * Platform-wide financial reconciliation audit
   */
  static async auditLedger() {
    const entries = await prisma.ledgerEntry.findMany();

    let totalDeposits = 0;
    let totalPlatformFees = 0;
    let totalRewardsEarned = 0;
    let totalReferralBonuses = 0;
    let totalWithdrawalsRequested = 0;
    let totalWithdrawalsSettled = 0;
    let totalRefunds = 0;

    const fundedCampaignIds = new Set<string>();

    for (const e of entries) {
      if (e.type === 'CAMPAIGN_DEPOSIT') {
        totalDeposits += e.amount;
        if (e.campaignId) fundedCampaignIds.add(e.campaignId);
      } else if (e.type === 'PLATFORM_FEE') totalPlatformFees += e.amount;
      else if (e.type === 'REWARD_EARNED' && e.direction === 'CREDIT') totalRewardsEarned += e.amount;
      else if (e.type === 'REFERRAL_BONUS' && e.direction === 'CREDIT') totalReferralBonuses += e.amount;
      else if (e.type === 'WITHDRAWAL_REQUESTED') totalWithdrawalsRequested += e.amount;
      else if (e.type === 'WITHDRAWAL_SETTLED') totalWithdrawalsSettled += e.amount;
      else if (e.type === 'CAMPAIGN_REFUND') totalRefunds += e.amount;
    }

    const accounts = await prisma.balanceAccount.findMany();
    const totalAvailableLiability = accounts.reduce((sum, a) => sum + a.available, 0);
    const totalPendingLiability = accounts.reduce((sum, a) => sum + a.pending, 0);
    const totalWithdrawnRecorded = accounts.reduce((sum, a) => sum + a.withdrawn, 0);

    const activeCampaigns = await prisma.campaign.findMany({
      where: {
        id: { in: Array.from(fundedCampaignIds) },
        status: { in: ['ACTIVE', 'PAUSED', 'PENDING_REVIEW'] },
      },
    });

    const totalCampaignEscrowLiability = activeCampaigns.reduce(
      (sum, c) => sum + Math.max(0, (c.targetSlots - c.completedSlots) * c.rewardPerAction),
      0
    );

    const totalContributorLiabilities = totalRewardsEarned + totalReferralBonuses;

    const escrowBalanced =
      Math.abs(totalDeposits - (totalRewardsEarned + totalCampaignEscrowLiability + totalRefunds)) < 0.01;
    const walletBalanced =
      Math.abs(
        totalContributorLiabilities - (totalAvailableLiability + totalPendingLiability + totalWithdrawnRecorded)
      ) < 0.01;

    const isBalanced = escrowBalanced && walletBalanced;

    return {
      totalDeposits,
      totalPlatformFees,
      totalReferralBonuses,
      netPlatformRevenue: Number((totalPlatformFees - totalReferralBonuses).toFixed(2)),
      totalRewardsEarned,
      totalWithdrawalsSettled,
      totalRefunds,
      totalAvailableLiability,
      totalPendingLiability,
      totalWithdrawnRecorded,
      totalCampaignEscrowLiability,
      escrowBalanced,
      walletBalanced,
      isBalanced,
      totalEntriesCount: entries.length,
    };
  }
}
