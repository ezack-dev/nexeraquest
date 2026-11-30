import { prisma } from '../prisma.js';
import { LedgerService } from './ledgerService.js';
import { TrustService } from './trustService.js';
import { TelegramBotService } from './telegramBot.js';
import { SettingsService } from './settingsService.js';

const SCREENSHOT_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_SCREENSHOT_PAYLOAD_CHARS = 1_500_000;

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
   * Triggers automatic referrer bonus once when a referred user completes their first quest,
   * ONLY when referralBonusEnabled is enabled by an Admin in PlatformSettings.
   */
  private static async triggerReferralBonusIfEligible(userId: string) {
    const settings = await SettingsService.getSettings();
    if (!settings.referralBonusEnabled) return;

    const bonusAmount = Number(settings.referralBonusAmount ?? 0);
    if (!Number.isFinite(bonusAmount) || bonusAmount <= 0) return;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, referredById: true, username: true },
    });

    if (!user?.referredById || user.referredById === user.id) return;

    const approvedCount = await prisma.taskInstance.count({
      where: { userId, status: 'APPROVED' },
    });

    if (approvedCount !== 1) return;

    const credited = await LedgerService.recordReferralBonus(user.id, user.referredById, bonusAmount);
    if (!credited) return;

    await TrustService.adjustTrustScore(
      user.referredById,
      'REFERRAL_BONUS',
      2,
      `Referral bonus (+${bonusAmount.toFixed(2)} USDT) for @${user.username || 'friend'}'s first quest`
    );

    const referrer = await prisma.user.findUnique({
      where: { id: user.referredById },
      select: { telegramId: true },
    });
    if (referrer?.telegramId) {
      await TelegramBotService.sendNotification(
        referrer.telegramId,
        `🎉 Your invited friend @${user.username || 'contributor'} completed their first quest! *+${bonusAmount.toFixed(2)} USDT* referral bonus has been credited to your balance.`
      );
    }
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
   * Shared atomic approval & reward settlement helper used by both automatic Telegram checks
   * and manual Admin proof approval
   */
  static async approveAndSettleTask(
    taskInstanceId: string,
    userId: string,
    campaign: {
      id: string;
      title: string;
      rewardPerAction: number;
      completedSlots: number;
      targetSlots: number;
      status: string;
      proofType: string;
    },
    proofPayload: string | null,
    trustReason: string
  ) {
    if (campaign.completedSlots >= campaign.targetSlots) {
      throw new Error('Campaign has already reached maximum target slots');
    }

    if (proofPayload !== null) {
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
    } else {
      const claimedProof = await prisma.proof.updateMany({
        where: { taskInstanceId, status: 'PENDING' },
        data: {
          status: 'VERIFIED',
          verifiedAt: new Date(),
        },
      });
      if (claimedProof.count === 0) {
        throw new Error('Proof has already been processed.');
      }
    }

    const slotClaim = await prisma.campaign.updateMany({
      where: {
        id: campaign.id,
        completedSlots: { lt: campaign.targetSlots },
      },
      data: {
        completedSlots: { increment: 1 },
      },
    });

    if (slotClaim.count === 0) {
      if (proofPayload === null) {
        await prisma.proof.updateMany({
          where: { taskInstanceId, status: 'VERIFIED' },
          data: { status: 'PENDING', verifiedAt: null },
        });
      }
      throw new Error('Campaign has already reached maximum target slots');
    }

    if (campaign.completedSlots + 1 >= campaign.targetSlots) {
      await prisma.campaign.updateMany({
        where: { id: campaign.id, completedSlots: { gte: campaign.targetSlots }, status: 'ACTIVE' },
        data: { status: 'COMPLETED' },
      });
    }

    await prisma.taskInstance.update({
      where: { id: taskInstanceId },
      data: {
        status: 'APPROVED',
        completedAt: new Date(),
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

    await this.triggerReferralBonusIfEligible(userId);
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

      await this.approveAndSettleTask(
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
   * Submits proof (link, text, or screenshot image) for mandatory Admin review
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

    if (proofType === 'SCREENSHOT_UPLOAD') {
      const isDataImg = SCREENSHOT_DATA_URL_REGEX.test(trimmedPayload);
      const isHttpsImg = trimmedPayload.startsWith('https://');
      if ((!isDataImg && !isHttpsImg) || trimmedPayload.length > MAX_SCREENSHOT_PAYLOAD_CHARS) {
        throw new Error(
          'Invalid screenshot image. Please upload a PNG, JPEG, or WebP screenshot (under 1.5MB).'
        );
      }
    }

    // Anti-cheat: Check if identical payload was already submitted/verified by another user
    const isDuplicate = await TrustService.checkDuplicateProof(trimmedPayload, taskInstanceId);
    if (isDuplicate) {
      await TrustService.adjustTrustScore(
        userId,
        'FRAUD_FLAG',
        -20,
        `Duplicate proof submission detected for campaign ${campaign.title}`
      );
      throw new Error(
        'This proof payload has already been submitted by another user. Plagiarism/Sybil attempt flagged.'
      );
    }

    return this.queueForAdminReview(
      taskInstanceId,
      proofType,
      trimmedPayload,
      'Proof submitted! Queued for admin review before reward payout.'
    );
  }
}
