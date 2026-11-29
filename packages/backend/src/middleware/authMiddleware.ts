import { NextFunction, Request, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../prisma.js';

export const DEFAULT_ADMIN_TELEGRAM_IDS = ['7314935431', '6345453567', '8085339222'];

export interface AuthContextInfo {
  userId: string;
  telegramId: string;
  authMode: string;
  isAdmin: boolean;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContextInfo;
    }
  }
}

export function getSessionSecret(): string {
  return process.env.SESSION_SECRET || process.env.TELEGRAM_BOT_TOKEN || 'nexeraquest_dev_session_secret';
}

export function getAdminTelegramIds(): Set<string> {
  const configured = process.env.ADMIN_TELEGRAM_IDS;
  const rawList =
    configured && configured.trim().length > 0
      ? configured.split(/[\s,]+/)
      : DEFAULT_ADMIN_TELEGRAM_IDS;

  return new Set(rawList.map((id) => id.trim()).filter(Boolean));
}

export function isAdminTelegramId(telegramId?: string | null): boolean {
  if (!telegramId) return false;
  return getAdminTelegramIds().has(String(telegramId).trim());
}

export function computeIsAdmin(user: { telegramId?: string | null }, authMode?: string): boolean {
  if (isAdminTelegramId(user.telegramId)) return true;
  if (authMode === 'admin_passcode') return true;
  if (
    process.env.ENABLE_DEMO_AUTH !== 'false' &&
    authMode === 'demo' &&
    user.telegramId === 'demo_admin'
  ) {
    return true;
  }
  return false;
}

export function signSessionToken(userId: string, authMode: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      mode: authMode,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
    })
  ).toString('base64url');

  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');

  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): { uid: string; mode: string } | null {
  try {
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;

    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(payload)
      .digest('base64url');

    if (sig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;

    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded.uid || !decoded.exp || decoded.exp < Date.now()) return null;

    return { uid: decoded.uid, mode: decoded.mode || 'telegram_widget' };
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

async function resolveAuthFromRequest(req: Request): Promise<AuthContextInfo | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  const decoded = verifySessionToken(token);
  if (!decoded) return null;

  if (decoded.mode === 'demo' && process.env.ENABLE_DEMO_AUTH === 'false') {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.uid },
    select: { id: true, telegramId: true },
  });
  if (!user) return null;

  return {
    userId: user.id,
    telegramId: user.telegramId,
    authMode: decoded.mode,
    isAdmin: computeIsAdmin(user, decoded.mode),
  };
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const resolved = await resolveAuthFromRequest(req);
    if (resolved) req.auth = resolved;
  } catch {
    // Ignore optional auth failures
  }
  next();
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const resolved = await resolveAuthFromRequest(req);
    if (!resolved) {
      res.status(401).json({ error: 'Authentication required. Please sign in with Telegram.' });
      return;
    }
    req.auth = resolved;
    next();
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Authentication check failed' });
  }
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const resolved = await resolveAuthFromRequest(req);
    if (!resolved) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!resolved.isAdmin) {
      res.status(403).json({ error: 'Admin authorization required.' });
      return;
    }
    req.auth = resolved;
    next();
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Admin authorization check failed' });
  }
}
