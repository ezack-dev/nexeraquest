import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { TrustService } from '../services/trustService.js';
import { TelegramBotService } from '../services/telegramBot.js';
import { SettingsService } from '../services/settingsService.js';
import {
  computeIsAdmin,
  requireAuth,
  signSessionToken,
  verifySessionToken,
} from '../middleware/authMiddleware.js';

export const authRouter = Router();

const MAX_AUTH_AGE_SECONDS = 86400;
const MAX_FUTURE_SKEW_SECONDS = 300;

function safeHexEqual(actualHex: string, expectedHex: string): boolean {
  if (!/^[a-f0-9]+$/i.test(actualHex) || !/^[a-f0-9]+$/i.test(expectedHex)) {
    return false;
  }
  const actualBuf = Buffer.from(actualHex.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');
  if (actualBuf.length === 0 || actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Validates Telegram Mini App initData hash using WebAppData HMAC-SHA256.
 * Always fails closed when TELEGRAM_BOT_TOKEN is missing or uses a mock prefix.
 */
function verifyTelegramWebAppData(initData: string, botToken: string): boolean {
  if (!initData || !botToken || botToken.startsWith('mock_')) {
    return false;
  }

  try {
    const urlParams = new URLSearchParams(initData);
    const hash = urlParams.get('hash');
    const authDate = Number(urlParams.get('auth_date'));
    if (!hash || !Number.isFinite(authDate) || authDate <= 0) {
      return false;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec - authDate > MAX_AUTH_AGE_SECONDS || authDate - nowSec > MAX_FUTURE_SKEW_SECONDS) {
      return false;
    }

    urlParams.delete('hash');
    const dataCheckArr: string[] = [];
    urlParams.sort();
    urlParams.forEach((val, key) => dataCheckArr.push(`${key}=${val}`));
    const dataCheckString = dataCheckArr.join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const calculateHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    return safeHexEqual(hash, calculateHash);
  } catch {
    return false;
  }
}

/**
 * Validates Telegram Login Widget payload using SHA256(botToken) HMAC-SHA256
 */
function verifyTelegramLoginWidget(payload: Record<string, unknown>, botToken: string): boolean {
  if (!botToken || botToken.startsWith('mock_')) {
    return false;
  }

  try {
    const hash = typeof payload.hash === 'string' ? payload.hash : '';
    const authDate = Number(payload.auth_date);
    const id = payload.id;
    if (!hash || !id || !Number.isFinite(authDate) || authDate <= 0) {
      return false;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec - authDate > MAX_AUTH_AGE_SECONDS || authDate - nowSec > MAX_FUTURE_SKEW_SECONDS) {
      return false;
    }

    const allowedFields = ['auth_date', 'first_name', 'id', 'last_name', 'photo_url', 'username'] as const;
    const dataCheckArr = allowedFields
      .filter((k) => payload[k] !== undefined && payload[k] !== null && payload[k] !== '')
      .sort()
      .map((k) => `${k}=${payload[k]}`);

    const dataCheckString = dataCheckArr.join('\n');
    const secretKey = crypto.createHash('sha256').update(botToken).digest();
    const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    return safeHexEqual(hash, calculatedHash);
  } catch {
    return false;
  }
}

function sanitizePhotoUrl(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

async function upsertTelegramUser(params: {
  telegramId: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  photoUrl?: string | null;
  isRealTelegram?: boolean;
  clearMissingPhoto?: boolean;
  referralCode?: string;
}) {
  let user = await prisma.user.findUnique({
    where: { telegramId: params.telegramId },
    include: { balanceAccount: true },
  });

  if (!user) {
    const genRefCode = `NQ${Math.random().toString(36).substring(2, 7).toUpperCase()}`;

    let referredById: string | undefined = undefined;
    const normalizedRefCode = params.referralCode?.trim().toUpperCase();
    if (normalizedRefCode) {
      const referrer = await prisma.user.findUnique({
        where: { referralCode: normalizedRefCode },
      });
      if (referrer) referredById = referrer.id;
    }

    user = await prisma.user.create({
      data: {
        telegramId: params.telegramId,
        username: params.username || `tg_${params.telegramId}`,
        firstName: params.firstName || 'Telegram',
        lastName: params.lastName ?? '',
        photoUrl: params.photoUrl ?? null,
        referralCode: genRefCode,
        referredById,
        balanceAccount: {
          create: {
            available: 0,
            pending: 0,
            withdrawn: 0,
          },
        },
      },
      include: { balanceAccount: true },
    });
  } else {
    const nextUsername = params.username || (params.isRealTelegram ? `tg_${params.telegramId}` : user.username);
    const nextFirstName = params.firstName || user.firstName || 'Telegram';
    const nextLastName =
      params.lastName !== undefined
        ? params.lastName
        : (user.lastName ?? '');
    const nextPhotoUrl =
      params.photoUrl !== undefined
        ? params.photoUrl
        : params.clearMissingPhoto
        ? null
        : (user.photoUrl ?? null);

    const hasChanges = params.isRealTelegram
      ? nextUsername !== user.username ||
        nextFirstName !== user.firstName ||
        nextLastName !== user.lastName ||
        nextPhotoUrl !== user.photoUrl
      : Boolean(
          (params.username && nextUsername !== user.username) ||
            (params.firstName && nextFirstName !== user.firstName) ||
            (params.lastName !== undefined && nextLastName !== user.lastName) ||
            (params.photoUrl !== undefined && nextPhotoUrl !== user.photoUrl)
        );

    if (hasChanges) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          username: nextUsername,
          firstName: nextFirstName,
          lastName: nextLastName,
          photoUrl: nextPhotoUrl,
        },
        include: { balanceAccount: true },
      });
    }
  }

  return user;
}

interface ResponseUserInput {
  id: string;
  telegramId: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  photoUrl: string | null;
  xHandle?: string | null;
  xVerified?: boolean;
  trustScore: number;
  status: string;
  referralCode: string;
  balanceAccount: unknown;
}

function formatUserResponse(user: ResponseUserInput, authMode?: string) {
  return {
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
    balance: user.balanceAccount,
    isAdmin: computeIsAdmin(user, authMode),
  };
}

const telegramAuthBodySchema = z.object({
  initData: z.string().max(8192).optional(),
  mockUser: z
    .object({
      telegramId: z.string().trim().min(1).max(64).optional(),
      username: z.string().trim().min(1).max(64).optional(),
      firstName: z.string().trim().min(1).max(64).optional(),
      lastName: z.string().trim().max(64).optional(),
      photoUrl: z.string().max(512).optional(),
    })
    .optional(),
  referralCode: z.string().trim().max(64).optional(),
});

const telegramWidgetBodySchema = z.object({
  widgetData: z.record(z.unknown()),
  referralCode: z.string().trim().max(64).optional(),
});

const sessionRestoreBodySchema = z.object({
  sessionToken: z.string().trim().min(1),
});

const referralBindBodySchema = z.object({
  userId: z.string().trim().min(1).optional(),
  referralCode: z.string().trim().min(1).max(64),
});

/**
 * GET /api/auth/config
 * Public auth configuration for client (Telegram bot handle, admin fallback, & demo flag)
 */
authRouter.get('/config', async (_req: Request, res: Response): Promise<void> => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const settings = await SettingsService.getSettings();
    res.json({
      botUsername: TelegramBotService.getBotUsername(),
      telegramAuthConfigured: TelegramBotService.isLive(),
      demoModeEnabled: process.env.ENABLE_DEMO_AUTH !== 'false',
      adminPasscodeEnabled: Boolean(process.env.ADMIN_PASSCODE?.trim()),
      referralBonusEnabled: settings.referralBonusEnabled,
      referralBonusAmount: settings.referralBonusAmount,
    });
  } catch {
    res.json({
      botUsername: TelegramBotService.getBotUsername(),
      telegramAuthConfigured: TelegramBotService.isLive(),
      demoModeEnabled: process.env.ENABLE_DEMO_AUTH !== 'false',
      adminPasscodeEnabled: Boolean(process.env.ADMIN_PASSCODE?.trim()),
      referralBonusEnabled: false,
      referralBonusAmount: 1.0,
    });
  }
});

/**
 * POST /api/auth/telegram
 * Authenticates user from Telegram Mini App or Hybrid Browser Demo
 */
authRouter.post('/telegram', async (req: Request, res: Response): Promise<void> => {
  try {
    const parsedBody = telegramAuthBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid Telegram authentication payload.' });
      return;
    }

    const { initData, mockUser, referralCode } = parsedBody.data;
    const botToken = process.env.TELEGRAM_BOT_TOKEN || 'mock_token';
    const demoEnabled = process.env.ENABLE_DEMO_AUTH !== 'false';

    let telegramId = '';
    let username = 'guest';
    let firstName = 'Web3';
    let lastName: string | undefined = undefined;
    let photoUrl: string | null | undefined = undefined;
    let isRealTelegram = false;
    let authMode: 'telegram_miniapp' | 'demo' = 'demo';

    if (initData) {
      const isValid = verifyTelegramWebAppData(initData, botToken);
      if (!isValid) {
        res.status(401).json({ error: 'Invalid Telegram WebApp authentication hash' });
        return;
      }

      const params = new URLSearchParams(initData);
      const userParam = params.get('user');
      if (!userParam) {
        res.status(400).json({ error: 'Missing Telegram user profile in initData' });
        return;
      }

      let parsedUser: Record<string, unknown>;
      try {
        parsedUser = JSON.parse(userParam) as Record<string, unknown>;
      } catch {
        res.status(400).json({ error: 'Malformed Telegram user payload' });
        return;
      }

      telegramId = parsedUser.id !== undefined ? String(parsedUser.id) : '';
      username = typeof parsedUser.username === 'string' && parsedUser.username
        ? parsedUser.username
        : `tg_${telegramId}`;
      firstName = typeof parsedUser.first_name === 'string' ? parsedUser.first_name : '';
      lastName = typeof parsedUser.last_name === 'string' ? parsedUser.last_name : '';
      photoUrl = parsedUser.photo_url !== undefined ? sanitizePhotoUrl(parsedUser.photo_url) : undefined;
      isRealTelegram = true;
      authMode = 'telegram_miniapp';
    } else if (demoEnabled) {
      if (mockUser) {
        telegramId = mockUser.telegramId || `demo_${Date.now()}`;
        username = mockUser.username || `demouser_${telegramId.slice(-4)}`;
        firstName = mockUser.firstName || 'Demo';
        lastName = mockUser.lastName !== undefined ? mockUser.lastName : undefined;
        photoUrl = mockUser.photoUrl !== undefined ? sanitizePhotoUrl(mockUser.photoUrl) : undefined;
      } else {
        telegramId = 'demo_user_101';
        username = 'alex_web3';
        firstName = 'Alex';
        lastName = 'Rivers';
      }
    } else {
      res.status(401).json({ error: 'Telegram authentication is required in strict mode.' });
      return;
    }

    if (!telegramId) {
      res.status(400).json({ error: 'Missing Telegram identity' });
      return;
    }

    const user = await upsertTelegramUser({
      telegramId,
      username,
      firstName,
      lastName,
      photoUrl,
      isRealTelegram,
      referralCode,
    });

    res.json({
      user: formatUserResponse(user, authMode),
      authMode,
      sessionToken: signSessionToken(user.id, authMode),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Authentication failed';
    console.error('Auth error:', error);
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/auth/telegram-widget
 * Authenticates real Telegram user signing in via Telegram Login Widget in web browser
 */
authRouter.post('/telegram-widget', async (req: Request, res: Response): Promise<void> => {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
    if (!botToken || botToken.startsWith('mock_')) {
      res.status(400).json({ error: 'Live TELEGRAM_BOT_TOKEN is not configured on the server.' });
      return;
    }

    const parsedBody = telegramWidgetBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Invalid Telegram widget payload.' });
      return;
    }

    const { widgetData, referralCode } = parsedBody.data;
    if (!verifyTelegramLoginWidget(widgetData, botToken)) {
      res.status(401).json({ error: 'Invalid or expired Telegram Login Widget signature.' });
      return;
    }

    const telegramId = String(widgetData.id);
    const widgetUsername = typeof widgetData.username === 'string' && widgetData.username ? widgetData.username : `tg_${telegramId}`;
    const widgetFirstName = typeof widgetData.first_name === 'string' && widgetData.first_name ? widgetData.first_name : 'Telegram';
    const widgetLastName = typeof widgetData.last_name === 'string' ? widgetData.last_name : '';

    const user = await upsertTelegramUser({
      telegramId,
      username: widgetUsername,
      firstName: widgetFirstName,
      lastName: widgetLastName,
      photoUrl: widgetData.photo_url !== undefined ? sanitizePhotoUrl(widgetData.photo_url) : undefined,
      isRealTelegram: true,
      clearMissingPhoto: true,
      referralCode,
    });

    res.json({
      user: formatUserResponse(user, 'telegram_widget'),
      authMode: 'telegram_widget',
      sessionToken: signSessionToken(user.id, 'telegram_widget'),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Telegram widget authentication failed';
    console.error('Telegram Widget Auth error:', error);
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/auth/session
 * Restores an authenticated Telegram session token
 */
authRouter.post('/session', async (req: Request, res: Response): Promise<void> => {
  try {
    const parsedBody = sessionRestoreBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(401).json({ error: 'Missing session token' });
      return;
    }

    const decoded = verifySessionToken(parsedBody.data.sessionToken);
    if (!decoded) {
      res.status(401).json({ error: 'Invalid or expired session token' });
      return;
    }

    if (decoded.mode === 'demo' && process.env.ENABLE_DEMO_AUTH === 'false') {
      res.status(401).json({ error: 'Demo sessions are disabled in strict mode.' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.uid },
      include: { balanceAccount: true },
    });

    if (!user) {
      res.status(404).json({ error: 'Session user not found' });
      return;
    }

    res.json({
      user: formatUserResponse(user, decoded.mode),
      authMode: decoded.mode,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Session restoration failed';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/auth/admin-login
 * Optional admin passcode fallback when ADMIN_PASSCODE env var is configured
 */
authRouter.post('/admin-login', async (req: Request, res: Response): Promise<void> => {
  try {
    const configuredPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (!configuredPasscode) {
      res.status(400).json({
        error: 'Admin passcode login is disabled. Sign in with an authorized admin Telegram account.',
      });
      return;
    }

    const submitted = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!submitted) {
      res.status(400).json({ error: 'Passcode is required.' });
      return;
    }

    const expectedHash = crypto.createHash('sha256').update(configuredPasscode).digest();
    const actualHash = crypto.createHash('sha256').update(submitted).digest();
    if (!crypto.timingSafeEqual(expectedHash, actualHash)) {
      res.status(401).json({ error: 'Invalid admin passcode.' });
      return;
    }

    const user = await upsertTelegramUser({
      telegramId: 'admin_passcode_operator',
      username: 'admin_operator',
      firstName: 'Platform',
      lastName: 'Admin',
    });

    res.json({
      user: formatUserResponse(user, 'admin_passcode'),
      authMode: 'admin_passcode',
      sessionToken: signSessionToken(user.id, 'admin_passcode'),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Admin login failed';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/auth/referral/bind
 * Attaches a referrer code with cyclic/self-referral protection
 */
authRouter.post('/referral/bind', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const parsedBody = referralBindBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Missing or invalid referralCode' });
      return;
    }

    const { userId, referralCode } = parsedBody.data;
    const effectiveUserId = userId || req.auth!.userId;
    const normalizedCode = referralCode.toUpperCase();

    if (effectiveUserId !== req.auth!.userId && !req.auth!.isAdmin) {
      res.status(403).json({ error: 'You can only bind a referral for your own account.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: effectiveUserId } });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (user.referredById) {
      res.status(400).json({ error: 'User already has an attributed referrer' });
      return;
    }

    const referrer = await prisma.user.findUnique({ where: { referralCode: normalizedCode } });
    if (!referrer) {
      res.status(404).json({ error: 'Invalid referral code' });
      return;
    }

    const hasCycle = await TrustService.checkReferralCycle(effectiveUserId, referrer.id);
    if (hasCycle) {
      res.status(400).json({ error: 'Cyclic or self-referral rejected by anti-fraud policy' });
      return;
    }

    const updated = await prisma.user.update({
      where: { id: effectiveUserId },
      data: { referredById: referrer.id },
    });

    res.json({ success: true, referredById: updated.referredById });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to bind referral code';
    res.status(500).json({ error: message });
  }
});
