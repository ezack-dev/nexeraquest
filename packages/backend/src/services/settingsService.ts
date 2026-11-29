import { prisma } from '../prisma.js';

export class SettingsService {
  /**
   * Returns persistent platform feature settings (referral rewards OFF by default until admin enables)
   */
  static async getSettings() {
    let settings = await prisma.platformSettings.findUnique({
      where: { id: 'default' },
    });

    if (!settings) {
      settings = await prisma.platformSettings.create({
        data: {
          id: 'default',
          referralBonusEnabled: false,
          referralBonusAmount: 1.0,
        },
      });
    }

    return settings;
  }

  static async updateReferralSettings(params: {
    enabled: boolean;
    bonusAmount: number;
    updatedBy?: string;
  }) {
    const cleanAmount = Number(params.bonusAmount);
    if (!Number.isFinite(cleanAmount) || cleanAmount < 0 || cleanAmount > 100) {
      throw new Error('Referral bonus amount must be between 0 and 100 USDT.');
    }

    const rounded = Number(cleanAmount.toFixed(2));

    return prisma.platformSettings.upsert({
      where: { id: 'default' },
      update: {
        referralBonusEnabled: Boolean(params.enabled),
        referralBonusAmount: rounded,
        updatedBy: params.updatedBy || 'ADMIN',
      },
      create: {
        id: 'default',
        referralBonusEnabled: Boolean(params.enabled),
        referralBonusAmount: rounded,
        updatedBy: params.updatedBy || 'ADMIN',
      },
    });
  }
}
