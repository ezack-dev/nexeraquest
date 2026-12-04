import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { authRouter } from './routes/authRoutes.js';
import { campaignRouter } from './routes/campaignRoutes.js';
import { taskRouter } from './routes/taskRoutes.js';
import { userRouter } from './routes/userRoutes.js';
import { adminRouter } from './routes/adminRoutes.js';
import { prisma } from './prisma.js';
import { TelegramBotService } from './services/telegramBot.js';
import { createRateLimiter } from './middleware/rateLimiter.js';

const TELEGRAM_WEB_ORIGINS = new Set([
  'https://web.telegram.org',
  'https://webk.telegram.org',
  'https://weba.telegram.org',
]);

function isAllowedOrigin(origin: string, requestHost: string | undefined, allowedOrigins: string[]): boolean {
  if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
    return true;
  }
  if (TELEGRAM_WEB_ORIGINS.has(origin)) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    if (requestHost && parsed.host === requestHost) {
      return true;
    }
    if (
      process.env.NODE_ENV !== 'production' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function resolveClientDistPath(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../client/dist'),
    path.resolve(process.cwd(), 'packages/client/dist'),
    path.resolve(process.cwd(), '../client/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

export function createApp(options?: { serveClient?: boolean }) {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = [
    process.env.CORS_ORIGIN || 'http://localhost:5173',
    process.env.WEB_APP_URL,
    process.env.RENDER_EXTERNAL_URL,
  ].filter(Boolean) as string[];

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      if (!origin) {
        callback(null, { origin: true, credentials: true });
        return;
      }
      const allowed = isAllowedOrigin(origin, req.headers.host, allowedOrigins);
      callback(null, { origin: allowed, credentials: true });
    })
  );
  app.use(express.json({ limit: '2mb' }));

  const globalApiLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 600,
    keyPrefix: 'api_global',
    message: 'Too many requests. Please slow down and try again shortly.',
  });
  const authLimiter = createRateLimiter({
    windowMs: 5 * 60_000,
    maxRequests: 40,
    keyPrefix: 'api_auth',
    message: 'Too many authentication attempts. Please wait a few minutes.',
  });
  const adminPasscodeLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 5,
    keyPrefix: 'api_admin_passcode',
    message: 'Too many admin passcode attempts. Try again in 15 minutes.',
  });
  const taskWriteLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    keyPrefix: 'api_task_write',
    message: 'Action rate limit exceeded. Please wait a minute.',
  });
  const withdrawWriteLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'api_withdraw_write',
    message: 'Withdrawal rate limit exceeded. Please wait a minute.',
  });

  app.use('/api', (req, res, next) => {
    if (req.path === '/health' || req.path === '/telegram/webhook') return next();
    globalApiLimiter(req, res, next);
  });
  app.post('/api/telegram/webhook', (req, res, next) => {
    TelegramBotService.handleWebhook(req, res).catch(next);
  });
  app.use('/api/auth/admin-login', adminPasscodeLimiter);
  app.use('/api/auth/telegram', authLimiter);
  app.use('/api/auth/telegram-widget', authLimiter);
  app.use('/api/tasks', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    taskWriteLimiter(req, res, next);
  });
  app.use('/api/user/withdraw', withdrawWriteLimiter);

  // Request logger
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - start;
      if (req.originalUrl.startsWith('/api') && process.env.NODE_ENV !== 'test') {
        console.log(`[${req.method}] ${req.originalUrl} - ${res.statusCode} (${duration}ms)`);
      }
    });
    next();
  });

  // Health checks (supports GET & HEAD for Render and external uptime monitors)
  const handleHealthCheck = async (req: express.Request, res: express.Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const startedAt = Date.now();
    try {
      await prisma.$queryRaw`SELECT 1`;
      const dbLatencyMs = Date.now() - startedAt;
      if (req.method === 'HEAD') {
        res.status(200).end();
        return;
      }
      res.json({
        status: 'ok',
        service: 'nexeraquest',
        database: 'connected',
        dbLatencyMs,
        uptimeSeconds: Math.floor(process.uptime()),
        uptime: process.uptime(),
        telegramBot: TelegramBotService.isLive() ? 'live' : 'mock',
        timestamp: new Date().toISOString(),
      });
    } catch (err: any) {
      if (req.method === 'HEAD') {
        res.status(503).end();
        return;
      }
      res.status(503).json({
        status: 'unhealthy',
        service: 'nexeraquest',
        database: 'disconnected',
        error: err.message,
        timestamp: new Date().toISOString(),
      });
    }
  };

  for (const healthPath of ['/health', '/healthz', '/api/health']) {
    app.get(healthPath, handleHealthCheck);
    app.head(healthPath, handleHealthCheck);
  }

  // Mount API routes
  app.use('/api/auth', authRouter);
  app.use('/api/campaigns', campaignRouter);
  app.use('/api/tasks', taskRouter);
  app.use('/api/user', userRouter);
  app.use('/api/admin', adminRouter);

  // Serve built React frontend in single-service production deployments (e.g. Render)
  const clientDist = resolveClientDistPath();
  const shouldServeClient = options?.serveClient ?? process.env.NODE_ENV !== 'test';
  if (clientDist && shouldServeClient) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path === '/health' || req.path === '/healthz') {
        return next();
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return app;
}
