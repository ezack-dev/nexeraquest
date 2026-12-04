import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { VerificationService } from '../services/verificationService.js';
import { TrustService } from '../services/trustService.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { parseProofTypes } from '../utils/campaignMeta.js';

export const taskRouter = Router();

const startTaskBodySchema = z.object({
  campaignId: z.string().trim().min(1, 'Missing campaignId or userId'),
  userId: z.string().trim().min(1).optional(),
});

const verifyTaskBodySchema = z.object({
  payload: z.string().optional(),
  proofType: z.string().trim().max(64).optional(),
});

/**
 * POST /api/tasks/start
 * Starts a task instance for the authenticated contributor
 */
taskRouter.post('/start', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const rawUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : undefined;
    if (rawUserId && rawUserId !== req.auth!.userId && !req.auth!.isAdmin) {
      res.status(403).json({ error: 'Cannot start a task for another user.' });
      return;
    }

    const parsedBody = startTaskBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Missing campaignId or userId' });
      return;
    }

    const { campaignId } = parsedBody.data;
    const userId = parsedBody.data.userId || req.auth!.userId;

    if (userId !== req.auth!.userId && !req.auth!.isAdmin) {
      res.status(403).json({ error: 'Cannot start a task for another user.' });
      return;
    }

    // 1. Check user status
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (user.status === 'FROZEN' || user.status === 'SUSPENDED') {
      res.status(403).json({
        error: 'Your account is frozen due to low trust score or fraud investigation. Contact support.',
      });
      return;
    }

    // 2. Velocity check (anti-bot)
    const velocity = await TrustService.checkVelocity(userId);
    if (!velocity.allowed) {
      res.status(429).json({ error: velocity.reason });
      return;
    }

    // 3. Campaign availability check (reserving SUBMITTED slots to prevent over-subscription)
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    if (campaign.status !== 'ACTIVE') {
      res.status(400).json({ error: `Campaign is currently ${campaign.status}` });
      return;
    }

    // 4. Duplicate prevention: check if user already has an active, submitted, or approved task
    const existing = await prisma.taskInstance.findFirst({
      where: {
        campaignId,
        userId,
        status: { in: ['STARTED', 'SUBMITTED', 'APPROVED'] },
      },
    });

    if (existing) {
      if (existing.status === 'APPROVED') {
        res.status(400).json({ error: 'You have already completed this quest and received your reward.' });
        return;
      }
      if (existing.status === 'SUBMITTED') {
        res.status(400).json({ error: 'Your proof is already submitted and awaiting admin review.' });
        return;
      }
      // Return existing in-progress task instance
      res.json({
        message: 'Task already in progress',
        taskInstance: existing,
      });
      return;
    }

    const occupiedSlots = await VerificationService.getOccupiedSlotsCount(campaignId);
    if (campaign.completedSlots >= campaign.targetSlots || occupiedSlots >= campaign.targetSlots) {
      res.status(400).json({
        error: 'All reward slots for this campaign are already filled or pending review!',
      });
      return;
    }

    // 5. Create new TaskInstance
    const taskInstance = await prisma.taskInstance.create({
      data: {
        campaignId,
        userId,
        status: 'STARTED',
      },
      include: {
        campaign: true,
      },
    });

    res.status(201).json({
      message: 'Quest started! Follow the instructions and submit verification.',
      taskInstance,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/tasks/:id/verify
 * Initiates Telegram membership verification or submits proof for Admin review
 */
taskRouter.post('/:id/verify', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = verifyTaskBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Proof payload must be a string.' });
      return;
    }
    const { payload, proofType: requestedProofType } = parsedBody.data;

    const task = await prisma.taskInstance.findUnique({
      where: { id },
      include: { campaign: true, user: true },
    });

    if (!task || !task.campaign) {
      res.status(404).json({ error: 'Task instance or campaign not found' });
      return;
    }

    if (task.userId !== req.auth!.userId && !req.auth!.isAdmin) {
      res.status(403).json({ error: 'You can only submit proof for your own quest.' });
      return;
    }

    if (task.status === 'APPROVED') {
      res.status(400).json({ error: 'Task has already been approved and rewarded.' });
      return;
    }

    if (task.status === 'SUBMITTED') {
      res.status(400).json({ error: 'Proof has already been submitted and is awaiting admin review.' });
      return;
    }

    const allowedProofTypes = parseProofTypes(task.campaign.proofType);
    const normalizedRequested = requestedProofType?.trim().toUpperCase();
    const chosenProofType = normalizedRequested || allowedProofTypes[0];

    if (!allowedProofTypes.includes(chosenProofType as any)) {
      res.status(400).json({
        error: `Verification method "${chosenProofType}" is not enabled for this quest.`,
      });
      return;
    }

    if (chosenProofType === 'AUTOMATIC_MEMBERSHIP') {
      const result = await VerificationService.verifyAutomaticTask(
        task.id,
        task.userId,
        task.campaignId
      );
      res.json(result);
    } else {
      if (!payload || !payload.trim()) {
        res.status(400).json({ error: 'Proof payload (link or text) is required.' });
        return;
      }

      const result = await VerificationService.submitManualProof(
        task.id,
        task.userId,
        task.campaignId,
        chosenProofType,
        payload
      );
      res.json(result);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Verification failed';
    res.status(400).json({ error: message });
  }
});

/**
 * GET /api/tasks/user/:userId
 * Retrieves authenticated user's tasks
 */
taskRouter.get('/user/:userId', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = String(req.params.userId);
    if (userId !== req.auth!.userId && !req.auth!.isAdmin) {
      res.status(403).json({ error: 'Cannot view tasks for another user.' });
      return;
    }

    const tasks = await prisma.taskInstance.findMany({
      where: {
        userId,
        status: { not: 'ABANDONED' },
      },
      include: {
        campaign: {
          include: {
            project: {
              select: {
                id: true,
                name: true,
                website: true,
                telegramChannel: true,
                twitterHandle: true,
              },
            },
          },
        },
        proof: true,
      },
      orderBy: { startedAt: 'desc' },
    });

    res.json(tasks);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});
