import { prisma } from '../prisma.js';

export type AuditActorRole = 'USER' | 'PROJECT_ADMIN' | 'SUPER_ADMIN' | 'SYSTEM';

export async function recordAuditEvent(params: {
  actorId: string;
  actorRole: AuditActorRole;
  action: string;
  targetType: string;
  targetId: string;
  details?: Record<string, unknown>;
}) {
  try {
    await prisma.auditEvent.create({
      data: {
        actorId: params.actorId,
        actorRole: params.actorRole,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        details: params.details ? JSON.stringify(params.details) : null,
      },
    });
  } catch (err) {
    console.warn('⚠️ Failed to record audit event:', err);
  }
}
