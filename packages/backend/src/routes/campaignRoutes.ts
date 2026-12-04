import { Router, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../prisma.js';
import { LedgerError, LedgerService } from '../services/ledgerService.js';
import { recordAuditEvent } from '../services/auditService.js';
import { optionalAuth, requireAdmin } from '../middleware/authMiddleware.js';
import {
  ALLOWED_CAMPAIGN_CATEGORIES,
  ALLOWED_PROOF_TYPES,
  parseAndValidateMultiEnum,
} from '../utils/campaignMeta.js';

export const campaignRouter = Router();

function isSafeBannerUrl(value: string): boolean {
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(value)) {
    return value.length <= 1_500_000;
  }
  if (value.length > 2048) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const normalizedBannerUrlSchema = z.preprocess(
  (val) => {
    if (typeof val !== 'string') return val;
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  },
  z
    .string()
    .refine(isSafeBannerUrl, {
      message: 'Banner must be an https:// image URL or an uploaded PNG/JPEG/WebP image under 1.5MB',
    })
    .nullable()
    .optional()
);

const multiEnumField = z
  .union([
    z.string().trim().max(200),
    z.array(z.string().trim().min(1).max(64)).min(1).max(10),
  ])
  .optional();

const createCampaignSchema = z
  .object({
    projectId: z.string().trim().min(1).optional(),
    sponsorName: z.string().trim().min(1, 'Sponsor / project name is required').max(100).optional(),
    sponsorTelegram: z.string().trim().max(256).nullable().optional(),
    sponsorWebsite: z.string().trim().max(512).nullable().optional(),
    title: z.string().trim().min(1, 'Missing required campaign parameters').max(160),
    description: z.string().trim().max(2000).optional(),
    category: multiEnumField,
    categories: z.array(z.string().trim().min(1).max(64)).min(1).max(10).optional(),
    taskType: z.string().trim().max(64).optional(),
    instructions: z.string().trim().max(2000).optional(),
    externalUrl: z.string().trim().max(512).nullable().optional(),
    bannerUrl: normalizedBannerUrlSchema,
    rewardPerAction: z.coerce.number().finite().positive('Reward per completion must be positive'),
    targetSlots: z.coerce.number().finite().int('Target slots must be an integer').positive('Target slots must be positive'),
    proofType: multiEnumField,
    proofTypes: z.array(z.string().trim().min(1).max(64)).min(1).max(10).optional(),
  })
  .refine(
    (data) => Boolean((data.projectId && data.projectId.length > 0) || (data.sponsorName && data.sponsorName.length > 0)),
    { message: 'Missing required campaign parameters: provide sponsorName or projectId' }
  );

const updateCampaignSchema = z.object({
  projectId: z.string().trim().min(1).optional(),
  sponsorName: z.string().trim().min(1, 'Sponsor / project name cannot be empty').max(100).optional(),
  sponsorTelegram: z.string().trim().max(256).nullable().optional(),
  sponsorWebsite: z.string().trim().max(512).nullable().optional(),
  title: z.string().trim().min(1, 'Campaign title cannot be empty').max(160).optional(),
  description: z.string().trim().max(2000).optional(),
  category: multiEnumField,
  categories: z.array(z.string().trim().min(1).max(64)).min(1).max(10).optional(),
  taskType: z.string().trim().max(64).optional(),
  instructions: z.string().trim().max(2000).optional(),
  externalUrl: z.string().trim().max(512).nullable().optional(),
  bannerUrl: normalizedBannerUrlSchema,
  proofType: multiEnumField,
  proofTypes: z.array(z.string().trim().min(1).max(64)).min(1).max(10).optional(),
});

async function resolveOrCreateSponsorTx(
  tx: Prisma.TransactionClient,
  params: {
    projectId?: string;
    sponsorName?: string;
    sponsorTelegram?: string | null;
    sponsorWebsite?: string | null;
  }
) {
  if (params.projectId) {
    const project = await tx.project.findUnique({ where: { id: params.projectId } });
    if (!project) {
      return { notFound: true as const };
    }
    return {
      notFound: false as const,
      projectId: project.id,
      sponsorName: project.name,
      autoCreated: false,
    };
  }

  const normalizedName = (params.sponsorName || '').trim();
  const existingProjects = await tx.project.findMany({
    select: { id: true, name: true },
  });
  const matched = existingProjects.find(
    (p) => p.name.trim().toLowerCase() === normalizedName.toLowerCase()
  );

  if (matched) {
    return {
      notFound: false as const,
      projectId: matched.id,
      sponsorName: matched.name,
      autoCreated: false,
    };
  }

  const createdProject = await tx.project.create({
    data: {
      name: normalizedName,
      telegramChannel: params.sponsorTelegram?.trim() || null,
      website: params.sponsorWebsite?.trim() || null,
      status: 'APPROVED',
    },
  });

  return {
    notFound: false as const,
    projectId: createdProject.id,
    sponsorName: createdProject.name,
    autoCreated: true,
  };
}

const topUpCampaignSchema = z.object({
  additionalSlots: z.coerce
    .number()
    .finite()
    .int('Additional slots must be a whole number')
    .min(1, 'Minimum top-up is 1 slot')
    .max(100_000, 'Maximum single top-up is 100,000 slots'),
  depositRef: z.string().trim().max(256).optional(),
});

/**
 * GET /api/campaigns
 * Lists public active campaigns (or all campaigns for admins) with reserved slot counts
 */
campaignRouter.get('/', optionalAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const { category, proofType, sort, search, minReward, status, projectId } = req.query;

    const where: Prisma.CampaignWhereInput = {};

    if (status === 'ALL' && req.auth?.isAdmin) {
      // Admins can view all campaign states inside Project Portal
    } else if (typeof status === 'string' && status && req.auth?.isAdmin) {
      where.status = status;
    } else {
      where.status = 'ACTIVE';
    }

    if (typeof projectId === 'string' && projectId) {
      where.projectId = projectId;
    }

    if (typeof category === 'string' && category.trim() && category.trim().toUpperCase() !== 'ALL') {
      where.category = { contains: category.trim().toUpperCase() };
    }

    if (typeof proofType === 'string' && proofType.trim() && proofType.trim().toUpperCase() !== 'ALL') {
      where.proofType = { contains: proofType.trim().toUpperCase() };
    }

    if (typeof search === 'string' && search.trim()) {
      const searchStr = search.trim();
      where.OR = [
        { title: { contains: searchStr } },
        { description: { contains: searchStr } },
        { project: { name: { contains: searchStr } } },
      ];
    }

    if (typeof minReward === 'string' && minReward.trim()) {
      const parsedMinReward = Number(minReward);
      if (Number.isFinite(parsedMinReward) && parsedMinReward >= 0) {
        where.rewardPerAction = { gte: parsedMinReward };
      }
    }

    const orderBy: Prisma.CampaignOrderByWithRelationInput =
      sort === 'reward_desc' ? { rewardPerAction: 'desc' } : { createdAt: 'desc' };

    const campaigns = await prisma.campaign.findMany({
      where,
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
      orderBy,
    });

    const campaignIds = campaigns.map((c) => c.id);
    const pendingGroups =
      campaignIds.length > 0
        ? await prisma.taskInstance.groupBy({
          by: ['campaignId'],
          where: {
            campaignId: { in: campaignIds },
            status: 'SUBMITTED',
          },
          _count: { _all: true },
        })
        : [];

    const pendingCountMap = new Map<string, number>();
    for (const row of pendingGroups) {
      pendingCountMap.set(row.campaignId, row._count._all);
    }

    const enriched = campaigns.map((c) => {
      const pendingReviewSlots = pendingCountMap.get(c.id) || 0;
      const reservedSlots = Math.min(c.targetSlots, c.completedSlots + pendingReviewSlots);
      return {
        ...c,
        pendingReviewSlots,
        reservedSlots,
      };
    });

    if (sort === 'spots_desc') {
      enriched.sort((a, b) => (b.targetSlots - b.reservedSlots) - (a.targetSlots - a.reservedSlots));
    }

    res.json(enriched);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/campaigns/projects/list
 * Admin-only: Lists registered Web3 project sponsors
 */
campaignRouter.get('/projects/list', requireAdmin, async (_req: Request, res: Response): Promise<void> => {
  try {
    const projects = await prisma.project.findMany({
      orderBy: { createdAt: 'asc' },
    });
    res.json(projects);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/campaigns/projects
 * Admin-only: Registers a new sponsor/project brand when sponsors onboard via admin
 */
campaignRouter.post('/projects', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, description, website, telegramChannel, twitterHandle, contactEmail } = req.body;
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    if (!trimmedName) {
      res.status(400).json({ error: 'Sponsor project name is required.' });
      return;
    }

    const project = await prisma.project.create({
      data: {
        name: trimmedName,
        description: description?.trim() || null,
        website: website?.trim() || null,
        telegramChannel: telegramChannel?.trim() || null,
        twitterHandle: twitterHandle?.trim() || null,
        contactEmail: contactEmail?.trim() || null,
        status: 'APPROVED',
      },
    });

    res.status(201).json(project);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/campaigns/:id
 * Retrieves campaign detail
 */
campaignRouter.get('/:id', optionalAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: {
        project: true,
        _count: {
          select: { taskInstances: true },
        },
      },
    });

    if (!campaign || (campaign.status !== 'ACTIVE' && !req.auth?.isAdmin)) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const pendingReviewSlots = await prisma.taskInstance.count({
      where: { campaignId: id, status: 'SUBMITTED' },
    });

    res.json({
      ...campaign,
      pendingReviewSlots,
      reservedSlots: Math.min(campaign.targetSlots, campaign.completedSlots + pendingReviewSlots),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/campaigns
 * Admin-only: Creates a new campaign on behalf of a sponsor
 */
campaignRouter.post('/', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const parsedBody = createCampaignSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Missing required campaign parameters' });
      return;
    }

    const {
      projectId,
      sponsorName,
      sponsorTelegram,
      sponsorWebsite,
      title,
      description,
      category,
      categories,
      taskType,
      instructions,
      externalUrl,
      bannerUrl,
      rewardPerAction,
      targetSlots,
      proofType,
      proofTypes,
    } = parsedBody.data;

    const parsedCats = parseAndValidateMultiEnum(
      categories ?? category,
      ALLOWED_CAMPAIGN_CATEGORIES,
      ['COMMUNITY']
    );
    if (!parsedCats.ok) {
      res.status(400).json({ error: `Unsupported category "${parsedCats.invalidToken}".` });
      return;
    }

    const parsedProofs = parseAndValidateMultiEnum(
      proofTypes ?? proofType,
      ALLOWED_PROOF_TYPES,
      ['AUTOMATIC_MEMBERSHIP']
    );
    if (!parsedProofs.ok) {
      res.status(400).json({ error: `Unsupported verification method "${parsedProofs.invalidToken}".` });
      return;
    }

    const serializedCategory = parsedCats.values.join(',');
    const serializedProofType = parsedProofs.values.join(',');

    const reward = Number(rewardPerAction.toFixed(2));
    const slots = targetSlots;
    const rewardPool = Number((reward * slots).toFixed(2));
    const platformFee = Number((rewardPool * 0.20).toFixed(2)); // Canonical 20% platform fee
    const totalCost = Number((rewardPool + platformFee).toFixed(2));

    const txResult = await prisma.$transaction(async (tx) => {
      const resolved = await resolveOrCreateSponsorTx(tx, {
        projectId,
        sponsorName,
        sponsorTelegram,
        sponsorWebsite,
      });
      if (resolved.notFound) {
        return { notFound: true as const };
      }

      const campaign = await tx.campaign.create({
        data: {
          projectId: resolved.projectId,
          title,
          description: description || '',
          category: serializedCategory,
          taskType: taskType || 'TELEGRAM_JOIN',
          instructions: instructions || '',
          externalUrl: externalUrl || null,
          bannerUrl: bannerUrl ?? null,
          rewardPerAction: reward,
          targetSlots: slots,
          rewardPool,
          platformFee,
          totalCost,
          proofType: serializedProofType,
          status: 'PENDING_REVIEW', // Created, awaiting escrow funding & admin approval
        },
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
      });

      return {
        notFound: false as const,
        campaign,
        sponsorAutoCreated: resolved.autoCreated,
        resolvedSponsorName: resolved.sponsorName,
      };
    });

    if (txResult.notFound) {
      res.status(404).json({ error: 'Sponsor project not found' });
      return;
    }

    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'CAMPAIGN_CREATED',
      targetType: 'CAMPAIGN',
      targetId: txResult.campaign.id,
      details: {
        projectId: txResult.campaign.projectId,
        sponsorName: txResult.resolvedSponsorName,
        sponsorAutoCreated: txResult.sponsorAutoCreated,
        hasBanner: Boolean(txResult.campaign.bannerUrl),
      },
    });

    res.status(201).json(txResult.campaign);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to create campaign';
    res.status(500).json({ error: message });
  }
});

/**
 * PATCH /api/campaigns/:id
 * Admin-only: Updates campaign copy, banner, sponsor, categories, or verification methods
 * without altering pre-funded escrow amounts/slots.
 */
campaignRouter.patch('/:id', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = updateCampaignSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid campaign update fields' });
      return;
    }

    const {
      projectId,
      sponsorName,
      sponsorTelegram,
      sponsorWebsite,
      title,
      description,
      category,
      categories,
      taskType,
      instructions,
      externalUrl,
      bannerUrl,
      proofType,
      proofTypes,
    } = parsedBody.data;

    let serializedCategory: string | undefined;
    if (categories !== undefined || category !== undefined) {
      const parsedCats = parseAndValidateMultiEnum(
        categories ?? category,
        ALLOWED_CAMPAIGN_CATEGORIES,
        ['COMMUNITY']
      );
      if (!parsedCats.ok) {
        res.status(400).json({ error: `Unsupported category "${parsedCats.invalidToken}".` });
        return;
      }
      serializedCategory = parsedCats.values.join(',');
    }

    let serializedProofType: string | undefined;
    if (proofTypes !== undefined || proofType !== undefined) {
      const parsedProofs = parseAndValidateMultiEnum(
        proofTypes ?? proofType,
        ALLOWED_PROOF_TYPES,
        ['AUTOMATIC_MEMBERSHIP']
      );
      if (!parsedProofs.ok) {
        res.status(400).json({ error: `Unsupported verification method "${parsedProofs.invalidToken}".` });
        return;
      }
      serializedProofType = parsedProofs.values.join(',');
    }

    const txResult = await prisma.$transaction(async (tx) => {
      const existing = await tx.campaign.findUnique({
        where: { id },
        include: { project: { select: { name: true } } },
      });
      if (!existing) {
        return { errorStatus: 404 as const, error: 'Campaign not found' };
      }

      if (existing.status === 'CLOSED' || existing.status === 'REJECTED') {
        return {
          errorStatus: 400 as const,
          error: `Cannot edit a ${existing.status} campaign.`,
        };
      }

      let nextProjectId = existing.projectId;
      let resolvedSponsorName = existing.project?.name || '';
      if (projectId || sponsorName) {
        const resolved = await resolveOrCreateSponsorTx(tx, {
          projectId,
          sponsorName,
          sponsorTelegram,
          sponsorWebsite,
        });
        if (resolved.notFound) {
          return { errorStatus: 404 as const, error: 'Sponsor project not found' };
        }
        nextProjectId = resolved.projectId;
        resolvedSponsorName = resolved.sponsorName;
      }

      const updateData: Prisma.CampaignUncheckedUpdateInput = {
        projectId: nextProjectId,
        ...(title !== undefined ? { title } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(serializedCategory !== undefined ? { category: serializedCategory } : {}),
        ...(taskType !== undefined ? { taskType } : {}),
        ...(instructions !== undefined ? { instructions } : {}),
        ...(externalUrl !== undefined ? { externalUrl } : {}),
        ...(bannerUrl !== undefined ? { bannerUrl } : {}),
        ...(serializedProofType !== undefined ? { proofType: serializedProofType } : {}),
      };

      const updated = await tx.campaign.update({
        where: { id },
        data: updateData,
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
      });

      return { errorStatus: null, campaign: updated, resolvedSponsorName };
    });

    if (txResult.errorStatus !== null) {
      res.status(txResult.errorStatus).json({ error: txResult.error });
      return;
    }

    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'CAMPAIGN_UPDATED',
      targetType: 'CAMPAIGN',
      targetId: id,
      details: {
        title: txResult.campaign.title,
        sponsorName: txResult.resolvedSponsorName,
        hasBanner: Boolean(txResult.campaign.bannerUrl),
      },
    });

    res.json({
      success: true,
      message: `Campaign "${txResult.campaign.title}" updated.`,
      campaign: txResult.campaign,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to update campaign';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/campaigns/:id/fund
 * Atomically locks escrow funds and activates campaign (idempotent against duplicate funding)
 */
campaignRouter.post('/:id/fund', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const depositRef = typeof req.body?.depositRef === 'string' ? req.body.depositRef.trim() : undefined;

    const updated = await LedgerService.fundCampaign(id, depositRef);

    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'CAMPAIGN_FUNDED',
      targetType: 'CAMPAIGN',
      targetId: updated.id,
      details: { rewardPool: updated.rewardPool, platformFee: updated.platformFee },
    });

    res.json({
      success: true,
      message: `Escrow funded! ${updated.rewardPool} USDT locked for rewards, ${updated.platformFee} USDT platform fee recorded.`,
      campaign: updated,
    });
  } catch (error: unknown) {
    if (error instanceof LedgerError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Failed to fund campaign';
    res.status(500).json({ error: message });
  }
});

/**
 * GET /api/campaigns/:id/telemetry
 * Real-time campaign statistics for project dashboard
 */
campaignRouter.get('/:id/telemetry', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const campaign = await prisma.campaign.findUnique({
      where: { id },
    });

    if (!campaign) {
      res.status(404).json({ error: 'Campaign not found' });
      return;
    }

    const completedSlots = campaign.completedSlots;
    const remainingSlots = Math.max(0, campaign.targetSlots - completedSlots);
    const spentBudget = Number((completedSlots * campaign.rewardPerAction).toFixed(2));
    const remainingBudget = Number((remainingSlots * campaign.rewardPerAction).toFixed(2));
    const completionRate =
      campaign.targetSlots > 0 ? Number(((completedSlots / campaign.targetSlots) * 100).toFixed(1)) : 0;

    // Get verified attempts breakdown
    const approvedCount = await prisma.taskInstance.count({
      where: { campaignId: id, status: 'APPROVED' },
    });
    const pendingCount = await prisma.taskInstance.count({
      where: { campaignId: id, status: 'SUBMITTED' },
    });
    const rejectedCount = await prisma.taskInstance.count({
      where: { campaignId: id, status: 'REJECTED' },
    });
    const totalStarted = await prisma.taskInstance.count({
      where: { campaignId: id },
    });

    res.json({
      campaignId: id,
      title: campaign.title,
      status: campaign.status,
      targetSlots: campaign.targetSlots,
      completedSlots,
      remainingSlots,
      rewardPerAction: campaign.rewardPerAction,
      rewardPool: campaign.rewardPool,
      spentBudget,
      remainingBudget,
      completionRate,
      breakdown: {
        approved: approvedCount,
        pendingReview: pendingCount,
        rejected: rejectedCount,
        totalStarted,
      },
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/campaigns/:id/export
 * Exports verified participants for project sponsors
 */
campaignRouter.get('/:id/export', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const tasks = await prisma.taskInstance.findMany({
      where: {
        campaignId: id,
        status: 'APPROVED',
      },
      include: {
        user: {
          select: {
            telegramId: true,
            username: true,
            trustScore: true,
          },
        },
        proof: true,
      },
      orderBy: { completedAt: 'asc' },
    });

    const exportData = tasks.map((t, idx) => ({
      index: idx + 1,
      telegramId: t.user.telegramId,
      username: t.user.username ? `@${t.user.username}` : 'N/A',
      trustScore: t.user.trustScore,
      completedAt: t.completedAt?.toISOString(),
      proofPayload: t.proof?.payload || 'N/A',
    }));

    res.json({
      campaignId: id,
      totalVerified: exportData.length,
      participants: exportData,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

campaignRouter.post('/:id/pause', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const claimed = await prisma.campaign.updateMany({
      where: { id, status: 'ACTIVE' },
      data: { status: 'PAUSED' },
    });
    if (claimed.count === 0) {
      const existing = await prisma.campaign.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
      }
      res.status(400).json({ error: `Only ACTIVE campaigns can be paused (currently ${existing.status}).` });
      return;
    }

    const updated = await prisma.campaign.findUniqueOrThrow({ where: { id } });
    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'CAMPAIGN_PAUSED',
      targetType: 'CAMPAIGN',
      targetId: id,
      details: { title: updated.title },
    });

    res.json({ success: true, message: `Campaign "${updated.title}" paused.`, campaign: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to pause campaign';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/campaigns/:id/resume
 * Resumes a PAUSED campaign back to ACTIVE
 */
campaignRouter.post('/:id/resume', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const claimed = await prisma.campaign.updateMany({
      where: { id, status: 'PAUSED' },
      data: { status: 'ACTIVE' },
    });
    if (claimed.count === 0) {
      const existing = await prisma.campaign.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
      }
      res.status(400).json({ error: `Only PAUSED campaigns can be resumed (currently ${existing.status}).` });
      return;
    }

    const updated = await prisma.campaign.findUniqueOrThrow({ where: { id } });
    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'CAMPAIGN_RESUMED',
      targetType: 'CAMPAIGN',
      targetId: id,
      details: { title: updated.title },
    });

    res.json({ success: true, message: `Campaign "${updated.title}" resumed.`, campaign: updated });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to resume campaign';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/campaigns/:id/topup
 * Adds additional pre-funded slots and escrow deposits to an existing campaign
 */
campaignRouter.post('/:id/topup', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const parsedBody = topUpCampaignSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid top-up parameters' });
      return;
    }

    const result = await LedgerService.topUpCampaign(
      id,
      parsedBody.data.additionalSlots,
      parsedBody.data.depositRef
    );

    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'CAMPAIGN_TOPPED_UP',
      targetType: 'CAMPAIGN',
      targetId: id,
      details: {
        additionalSlots: result.additionalSlots,
        additionalPool: result.additionalPool,
        additionalFee: result.additionalFee,
      },
    });

    res.json({
      success: true,
      message: `Added +${result.additionalSlots} slots (+${result.additionalPool.toFixed(2)} USDT escrow, +${result.additionalFee.toFixed(2)} USDT fee).`,
      ...result,
    });
  } catch (error: unknown) {
    if (error instanceof LedgerError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Failed to top up campaign';
    res.status(500).json({ error: message });
  }
});

/**
 * POST /api/campaigns/:id/close
 * Closes campaign and refunds unclaimed escrow to project
 */
campaignRouter.post('/:id/close', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const { campaign, refundAmount, unclaimedSlots } = await LedgerService.closeCampaign(id);

    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'CAMPAIGN_CLOSED',
      targetType: 'CAMPAIGN',
      targetId: id,
      details: { refundAmount, unclaimedSlots },
    });

    res.json({
      success: true,
      message: `Campaign closed. ${refundAmount.toFixed(2)} USDT (${unclaimedSlots} unclaimed slots) refunded to project account.`,
      campaign,
      refundAmount,
    });
  } catch (error: unknown) {
    if (error instanceof LedgerError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Failed to close campaign';
    res.status(500).json({ error: message });
  }
});

/**
 * DELETE /api/campaigns/:id
 * Permanently removes a campaign, deletes its tasks/proofs everywhere, and refunds unspent escrow
 */
campaignRouter.delete('/:id', requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id);
    const result = await LedgerService.deleteCampaign(id);

    await recordAuditEvent({
      actorId: req.auth?.telegramId || 'ADMIN',
      actorRole: 'SUPER_ADMIN',
      action: 'CAMPAIGN_DELETED',
      targetType: 'CAMPAIGN',
      targetId: id,
      details: {
        title: result.title,
        projectId: result.projectId,
        sponsorName: result.sponsorName,
        refundAmount: result.refundAmount,
        removedTaskCount: result.removedTaskCount,
      },
    });

    res.json({
      success: true,
      message:
        result.refundAmount > 0
          ? `Campaign "${result.title}" removed everywhere and ${result.refundAmount.toFixed(2)} USDT unclaimed escrow refunded.`
          : `Campaign "${result.title}" removed completely.`,
      ...result,
    });
  } catch (error: unknown) {
    if (error instanceof LedgerError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    const message = error instanceof Error ? error.message : 'Failed to delete campaign';
    res.status(500).json({ error: message });
  }
});
