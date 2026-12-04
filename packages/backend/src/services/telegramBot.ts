import crypto from 'crypto';
import type { Request, Response } from 'express';
import { Bot, GrammyError, InlineKeyboard, webhookCallback } from 'grammy';
import { prisma } from '../prisma.js';

export class TelegramBotService {
  private static bot: Bot | null = null;
  private static botUsername: string | null = null;
  private static webhookHandler: ((req: Request, res: Response) => Promise<void>) | null = null;
  private static pollingRetryTimer: NodeJS.Timeout | null = null;
  private static webhookRetryTimer: NodeJS.Timeout | null = null;
  private static isStopped = false;
  private static mode: 'mock' | 'webhook' | 'polling' | 'api-only' = 'mock';

  private static clearTimers() {
    if (this.pollingRetryTimer) {
      clearTimeout(this.pollingRetryTimer);
      this.pollingRetryTimer = null;
    }
    if (this.webhookRetryTimer) {
      clearTimeout(this.webhookRetryTimer);
      this.webhookRetryTimer = null;
    }
  }

  private static isPublicHttpsUrl(urlStr: string): boolean {
    try {
      const parsed = new URL(urlStr);
      const host = parsed.hostname.toLowerCase();
      return (
        parsed.protocol === 'https:' &&
        host !== 'localhost' &&
        host !== '127.0.0.1' &&
        host !== '::1' &&
        !host.endsWith('.local')
      );
    } catch {
      return false;
    }
  }

  static getBotUsername(): string | null {
    return this.botUsername || process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, '') || null;
  }

  static getMode(): 'mock' | 'webhook' | 'polling' | 'api-only' {
    return this.mode;
  }

  static isLive(): boolean {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    return Boolean(token && !token.startsWith('mock_'));
  }

  static async handleWebhook(req: Request, res: Response) {
    if (!this.webhookHandler) {
      res.status(503).json({ error: 'Telegram webhook is not enabled on this instance' });
      return;
    }
    await this.webhookHandler(req, res);
  }

  static async init(token: string, webAppUrl: string) {
    this.isStopped = false;
    this.clearTimers();
    this.webhookHandler = null;

    if (!token || token.startsWith('mock_')) {
      this.mode = 'mock';
      console.log('ℹ️ Telegram Bot running in mock mode (Set TELEGRAM_BOT_TOKEN for live Telegram connectivity).');
      return null;
    }

    try {
      this.bot = new Bot(token);

      this.bot.catch((err) => {
        console.warn('⚠️ Telegram Bot middleware error:', err.message);
      });

      // Initialize botInfo early so /api/auth/config and webhook callbacks know botUsername immediately
      try {
        await this.bot.init();
        this.botUsername = this.bot.botInfo.username ?? null;
      } catch (meErr: any) {
        console.warn('⚠️ Could not initialize bot getMe():', meErr?.message);
      }

      // Handle /start with optional referral payload: /start ref_USER123
      this.bot.command('start', async (ctx) => {
        const payload = ctx.match;
        const username = ctx.from?.username || ctx.from?.first_name || 'Contributor';

        let launchUrl = webAppUrl;
        if (payload && payload.startsWith('ref_')) {
          const refCode = payload.replace('ref_', '');
          const separator = webAppUrl.includes('?') ? '&' : '?';
          launchUrl = `${webAppUrl}${separator}ref=${encodeURIComponent(refCode)}`;
        }

        const keyboard = new InlineKeyboard()
          .webApp('🚀 Open NexeraQuest App', launchUrl)
          .row()
          .url('📢 Announcements', 'https://t.me/nexeraquest')
          .url('💬 Community Chat', 'https://t.me/nexeraquest_chat');

        await ctx.reply(
          `👋 Welcome to *NexeraQuest*, @${username}!\n\n` +
            `🎯 *QUEST. CONTRIBUTE. EARN.*\n\n` +
            `Complete verified Web3 tasks, build your on-chain Trust Score, and earn instant crypto payouts.\n\n` +
            `💰 *100% Pre-Funded Rewards in Escrow*\n` +
            `🛡️ *Non-Custodial Payouts to your Wallet*\n\n` +
            `Tap below to launch the Mini App and start earning:`,
          {
            parse_mode: 'Markdown',
            reply_markup: keyboard,
          }
        );
      });

      // Handle /quests
      this.bot.command('quests', async (ctx) => {
        const activeCampaigns = await prisma.campaign.findMany({
          where: { status: 'ACTIVE' },
          take: 3,
        });

        let text = `🔥 *Trending NexeraQuest Campaigns:*\n\n`;
        activeCampaigns.forEach((c, idx) => {
          text += `${idx + 1}. *${c.title}*\n`;
          text += `   💰 Reward: *${c.rewardPerAction.toFixed(2)} USDT*\n`;
          text += `   👥 Slots: *${c.completedSlots}/${c.targetSlots} filled*\n\n`;
        });

        const keyboard = new InlineKeyboard().webApp('⚡ View All Quests', webAppUrl);

        await ctx.reply(text, {
          parse_mode: 'Markdown',
          reply_markup: keyboard,
        });
      });

      // Handle /balance
      this.bot.command('balance', async (ctx) => {
        const telegramId = ctx.from?.id.toString();
        const user = telegramId
          ? await prisma.user.findUnique({
              where: { telegramId },
              include: { balanceAccount: true },
            })
          : null;

        const available = user?.balanceAccount?.available ?? 0;
        const pending = user?.balanceAccount?.pending ?? 0;
        const trust = user?.trustScore ?? 50;

        const keyboard = new InlineKeyboard().webApp('💳 Cash Out / Wallet', webAppUrl);

        await ctx.reply(
          `💳 *Your NexeraQuest Balance*\n\n` +
            `• Available: *${available.toFixed(2)} USDT*\n` +
            `• Pending Cash-out: *${pending.toFixed(2)} USDT*\n` +
            `• Trust Score: *${trust}/100*\n\n` +
            `Withdraw directly to your TON or EVM wallet inside the app.`,
          {
            parse_mode: 'Markdown',
            reply_markup: keyboard,
          }
        );
      });

      const cleanBaseUrl = webAppUrl.replace(/\/+$/, '');
      const forcePolling = process.env.TELEGRAM_POLLING === 'true';

      if (!forcePolling && this.isPublicHttpsUrl(cleanBaseUrl) && process.env.NODE_ENV !== 'test') {
        const webhookUrl = `${cleanBaseUrl}/api/telegram/webhook`;
        const secretToken = crypto
          .createHmac('sha256', token)
          .update('nexeraquest-tg-webhook-v1')
          .digest('hex')
          .slice(0, 48);

        this.webhookHandler = webhookCallback(this.bot, 'express', {
          secretToken,
          onTimeout: 'return',
          timeoutMilliseconds: 10_000,
        }) as unknown as (req: Request, res: Response) => Promise<void>;
        this.mode = 'webhook';

        await this.registerWebhook(webhookUrl, secretToken);
        return this.bot;
      }

      if (!forcePolling) {
        const existingWebhook = await this.bot.api.getWebhookInfo().catch(() => null);
        if (existingWebhook?.url) {
          this.mode = 'api-only';
          console.log(
            `ℹ️ Remote Telegram webhook active (${existingWebhook.url}); skipping local polling to protect production webhook. Set TELEGRAM_POLLING=true to override.`
          );
          return this.bot;
        }
      }

      this.startPollingWithBackoff(webAppUrl);
      return this.bot;
    } catch (err) {
      console.warn('⚠️ Could not start Telegram bot with provided token:', err);
      return null;
    }
  }

  private static async registerWebhook(webhookUrl: string, secretToken: string, attempt = 1) {
    if (!this.bot || this.isStopped) return;
    try {
      await this.bot.api.setWebhook(webhookUrl, {
        secret_token: secretToken,
        drop_pending_updates: false,
      });
      console.log(
        `🤖 Telegram Bot @${this.botUsername || 'unknown'} webhook active at ${webhookUrl}`
      );
    } catch (err: any) {
      if (this.isStopped) return;
      const retryAfterSec =
        err instanceof GrammyError && err.error_code === 429 && err.parameters?.retry_after
          ? Number(err.parameters.retry_after) + 1
          : 0;
      const delayMs = retryAfterSec > 0 ? retryAfterSec * 1000 : Math.min(30_000, attempt * 5_000);
      console.warn(
        `⚠️ Failed to register Telegram webhook (attempt ${attempt}): ${err?.message || err}`
      );
      if (attempt < 5) {
        this.webhookRetryTimer = setTimeout(() => {
          void this.registerWebhook(webhookUrl, secretToken, attempt + 1);
        }, delayMs);
      }
    }
  }

  private static startPollingWithBackoff(webAppUrl: string, attempt = 1) {
    if (!this.bot || this.isStopped) return;
    this.mode = 'polling';
    const botRef = this.bot;

    botRef
      .start({
        onStart: (botInfo) => {
          this.botUsername = botInfo.username ?? null;
          console.log(
            `🤖 Telegram Bot @${botInfo.username} started polling (WebApp: ${webAppUrl}).`
          );
        },
      })
      .catch((err: any) => {
        if (this.isStopped || this.bot !== botRef) return;
        const isConflict =
          err instanceof GrammyError
            ? err.error_code === 409
            : String(err?.message || '').includes('409');
        const delayMs = Math.min(30_000, attempt * 5_000);
        console.warn(
          isConflict
            ? `⚠️ Telegram polling conflict (409) — another instance is polling; retrying in ${delayMs / 1000}s...`
            : `⚠️ Telegram polling stopped unexpectedly (${err?.message || err}); retrying in ${delayMs / 1000}s...`
        );
        this.pollingRetryTimer = setTimeout(() => {
          this.startPollingWithBackoff(webAppUrl, Math.min(attempt + 1, 6));
        }, delayMs);
      });
  }

  static async stop() {
    this.isStopped = true;
    this.clearTimers();
    if (this.bot && this.mode === 'polling') {
      try {
        await this.bot.stop();
        console.log('🛑 Telegram Bot polling stopped cleanly.');
      } catch (err) {
        console.warn('⚠️ Error stopping Telegram Bot:', err);
      }
    }
  }

  static escapeMarkdown(text: string): string {
    return text.replace(/([_*`[\]])/g, '\\$1');
  }

  static buildExplorerTxUrl(network: string, txHash: string): string | null {
    const net = network.toUpperCase();
    const cleanHash = txHash.trim();
    if (!cleanHash) return null;
    if (net === 'TON') {
      return `https://tonviewer.com/transaction/${encodeURIComponent(cleanHash)}`;
    }
    if (net === 'ARBITRUM' && /^0x[a-fA-F0-9]{64}$/.test(cleanHash)) {
      return `https://arbiscan.io/tx/${encodeURIComponent(cleanHash)}`;
    }
    if (net === 'POLYGON' && /^0x[a-fA-F0-9]{64}$/.test(cleanHash)) {
      return `https://polygonscan.com/tx/${encodeURIComponent(cleanHash)}`;
    }
    return null;
  }

  static async sendNotification(
    telegramId: string,
    message: string,
    options?: { buttonLabel?: string; buttonUrl?: string }
  ) {
    if (!this.bot || !this.isLive()) return;
    const numericId = Number(telegramId);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) return;

    try {
      const replyMarkup =
        options?.buttonLabel && options?.buttonUrl
          ? new InlineKeyboard().url(options.buttonLabel, options.buttonUrl)
          : undefined;

      await this.bot.api.sendMessage(telegramId, message, {
        parse_mode: 'Markdown',
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    } catch (e) {
      console.warn(`Failed to send Telegram notification to ${telegramId}:`, e);
    }
  }

  static async notifyAdmins(
    message: string,
    options?: { buttonLabel?: string; buttonUrl?: string }
  ) {
    if (!this.bot || !this.isLive()) return;
    const rawIds = process.env.ADMIN_TELEGRAM_IDS || '';
    const adminIds = Array.from(
      new Set(
        rawIds
          .split(',')
          .map((s) => s.trim())
          .filter((s) => /^\d+$/.test(s))
      )
    );
    if (adminIds.length === 0) return;
    await Promise.all(adminIds.map((id) => this.sendNotification(id, message, options)));
  }

  /**
   * Extracts a public @channel handle or numeric chat_id suitable for Telegram Bot getChatMember
   */
  static extractChatTarget(urlOrHandle?: string | null): string | number | null {
    if (!urlOrHandle) return null;
    const trimmed = urlOrHandle.trim();
    if (!trimmed) return null;

    if (/^-?\d+$/.test(trimmed)) {
      return Number(trimmed);
    }

    if (trimmed.startsWith('@')) {
      const clean = trimmed.slice(1).split(/[/?#]/)[0];
      return clean ? `@${clean}` : null;
    }

    try {
      const parsed = new URL(trimmed);
      if (!parsed.hostname.endsWith('t.me') && !parsed.hostname.endsWith('telegram.me')) {
        return null;
      }
      const segment = parsed.pathname.split('/').filter(Boolean)[0];
      // Private invite hashes (+abc or joinchat/abc) cannot be resolved by username
      if (!segment || segment.startsWith('+') || segment === 'joinchat') {
        return null;
      }
      return `@${segment.replace(/^@/, '')}`;
    } catch {
      return null;
    }
  }

  /**
   * Checks real Telegram channel/group membership via Bot API getChatMember.
   * Note: Telegram requires the bot to be an administrator of the target channel/group.
   */
  static async verifyChannelMembership(
    channelUrlOrHandle: string | null | undefined,
    telegramUserId: string
  ): Promise<{ checked: boolean; isMember: boolean; reason?: string }> {
    if (!this.bot || !this.isLive()) {
      return { checked: false, isMember: false, reason: 'Telegram bot is not running in live mode' };
    }

    const chatTarget = this.extractChatTarget(channelUrlOrHandle);
    if (!chatTarget) {
      return {
        checked: false,
        isMember: false,
        reason: 'Channel URL is missing or uses a private invite link',
      };
    }

    const userIdNum = Number(telegramUserId);
    if (!Number.isSafeInteger(userIdNum) || userIdNum <= 0) {
      return { checked: false, isMember: false, reason: 'Invalid numeric Telegram user ID' };
    }

    try {
      const member = await this.bot.api.getChatMember(chatTarget, userIdNum);
      const isMember =
        member.status === 'creator' ||
        member.status === 'administrator' ||
        member.status === 'member' ||
        (member.status === 'restricted' && Boolean((member as any).is_member));

      return { checked: true, isMember };
    } catch (err: any) {
      const msg = err?.description || err?.message || 'Unable to verify membership automatically';
      console.warn(`⚠️ getChatMember(${String(chatTarget)}, ${userIdNum}) skipped: ${msg}`);
      return { checked: false, isMember: false, reason: msg };
    }
  }
}
