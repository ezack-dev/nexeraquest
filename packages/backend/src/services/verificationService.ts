import { prisma } from '../prisma.js';
import { LedgerService } from './ledgerService.js';
import { TrustService } from './trustService.js';
import { TelegramBotService } from './telegramBot.js';

export class VerificationService {
  /**
   * Counts occupied slots (both APPROVED and SUBMITTED proofs) to prevent over-subscription
   */
  static async getOccupiedSlotsCount(campaignId: string, excludeTaskInstanceId?: string): Promise<number> {
    return prisma.taskInstance.count({
      where: {
        campaignId,
        status: { in: ['APPROVED', 'SUBMITTED'] },
        ...(excludeTaskInstanceId ? { id: { not: excludeTaskInstanceId } } : {}),
      },
    });
  }

  /**
   * Shared helper to queue a task submission for Admin review (with $0 paid until approved)
   */
  private static async queueForAdminReview(
    taskInstanceId: string,
    proofType: string,
    payload: string,
    message: string
  ): Promise<{ status: 'PENDING'; success: false; message: string }> {
    await prisma.$transaction(async (tx) => {
      await tx.proof.upsert({
        where: { taskInstanceId },
        update: {
          proofType,
          payload,
          status: 'PENDING',
          rejectionReason: null,
        },
        create: {
          taskInstanceId,
          proofType,
          payload,
          status: 'PENDING',
        },
      });

      await tx.taskInstance.update({
        where: { id: taskInstanceId },
        data: {
          status: 'SUBMITTED',
        },
      });
    });

    return {
      status: 'PENDING',
      success: false,
      message,
    };
  }

  /**
   * Shared atomic settlement helper for verified tasks
   */
  private static async settleVerifiedTask(
    taskInstanceId: string,
    userId: string,
    campaign: { id: string; title: string; rewardPerAction: number; completedSlots: number; targetSlots: number; status: string; proofType: string },
    proofPayload: string,
    trustReason: string
  ) {
    await prisma.proof.upsert({
      where: { taskInstanceId },
      update: {
        payload: proofPayload,
        status: 'VERIFIED',
        verifiedAt: new Date(),
      },
      create: {
        taskInstanceId,
        proofType: campaign.proofType,
        payload: proofPayload,
        status: 'VERIFIED',
        verifiedAt: new Date(),
      },
    });

    await prisma.taskInstance.update({
      where: { id: taskInstanceId },
      data: {
        status: 'APPROVED',
        completedAt: new Date(),
      },
    });

    await prisma.campaign.update({
      where: { id: campaign.id },
      data: {
        completedSlots: { increment: 1 },
        status:
          campaign.completedSlots + 1 >= campaign.targetSlots
            ? 'COMPLETED'
            : campaign.status,
      },
    });

    await LedgerService.recordRewardCredit(
      userId,
      campaign.id,
      taskInstanceId,
      campaign.rewardPerAction
    );

    await TrustService.adjustTrustScore(
      userId,
      'QUEST_APPROVED',
      2,
      trustReason
    );
  }

  /**
   * Verifies Telegram channel membership via Bot API getChatMember when available,
   * or queues for Admin review if automatic membership check cannot inspect the channel.
   */
  static async verifyAutomaticTask(
    taskInstanceId: string,
    userId: string,
    campaignId: string
  ): Promise<{ success: boolean; status: 'VERIFIED' | 'PENDING'; message: string }> {
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      include: { project: true },
    });

    if (!campaign) {
      throw new Error('Campaign not found');
    }

    if (campaign.status !== 'ACTIVE') {
      throw new Error(`Campaign is currently ${campaign.status}`);
    }

    const occupiedSlots = await this.getOccupiedSlotsCount(campaignId, taskInstanceId);
    if (campaign.completedSlots >= campaign.targetSlots || occupiedSlots >= campaign.targetSlots) {
      throw new Error('All reward slots for this campaign are already filled or pending review.');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { telegramId: true, username: true },
    });

    if (!user) {
      throw new Error('User not found');
    }

    const channelTarget = campaign.externalUrl || campaign.project?.telegramChannel;
    const check = await TelegramBotService.verifyChannelMembership(channelTarget, user.telegramId);

    if (check.checked) {
      if (!check.isMember) {
        throw new Error(
          'Telegram check did not find your account in the channel yet. Please join the channel first and tap Verify again.'
        );
      }

      await this.settleVerifiedTask(
        taskInstanceId,
        userId,
        campaign,
        `Verified via Telegram getChatMember (${channelTarget}) at ${new Date().toISOString()}`,
        `Completed quest: ${campaign.title}`
      );

      return {
        success: true,
        status: 'VERIFIED',
        message: `Membership verified! ${campaign.rewardPerAction.toFixed(2)} USDT credited to your balance.`,
      };
    }

    // Fallback: Bot cannot inspect channel directly -> queue for Admin review (zero auto-payout)
    return this.queueForAdminReview(
      taskInstanceId,
      campaign.proofType,
      `Channel join claimed by @${user.username || user.telegramId} (target: ${channelTarget || 'N/A'})`,
      'Submitted for admin review! Reward will be credited once an admin approves.'
    );
  }

  /**
   * Submits proof for mandatory Admin review (no URL auto-approval bypasses)
   */
  static async submitManualProof(
    taskInstanceId: string,
    userId: string,
    campaignId: string,
    proofType: string,
    payload: string
  ): Promise<{ status: 'PENDING'; success: false; message: string }> {
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
    });

    if (!campaign) throw new Error('Campaign not found');
    if (campaign.status !== 'ACTIVE') throw new Error(`Campaign is currently ${campaign.status}`);

    const occupiedSlots = await this.getOccupiedSlotsCount(campaignId, taskInstanceId);
    if (campaign.completedSlots >= campaign.targetSlots || occupiedSlots >= campaign.targetSlots) {
      throw new Error('All reward slots for this campaign are already filled or pending review.');
    }

    const trimmedPayload = payload.trim();

    // Anti-cheat: Check if identical payload was already submitted/verified by another user
    const isDuplicate = await TrustService.checkDuplicateProof(trimmedPayload, taskInstanceId);
    if (isDuplicate) {
      await TrustService.adjustTrustScore(
        userId,
        'FRAUD_FLAG',
        -20,
        `Duplicate proof submission detected for campaign ${campaign.title}`
      );
      throw new Error('This proof payload has already been submitted by another user. Plagiarism/Sybil attempt flagged.');
    }

    return this.queueForAdminReview(
      taskInstanceId,
      proofType,
      trimmedPayload,
      'Proof submitted! Queued for admin review before reward payout.'
    );
  }
}
