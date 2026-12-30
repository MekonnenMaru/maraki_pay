import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Prisma, UserRole } from '@prisma/client';
import { prisma } from '../../config/database';
import { DELETED_DOMAIN, isDeletedEmail } from '../../shared/utils/deletedEmail';
import { AppError, ForbiddenError, NotFoundError } from '../../shared/utils/errors';
import { writeAuditLog } from '../audit/audit.service';
import { getDefaultPlan } from '../catalog/catalog.service';

/** Deleted users. Filter that leaves them out of user lists and counts. */
export const notDeleted: Prisma.UserWhereInput = { NOT: { email: { endsWith: DELETED_DOMAIN } } };

/**
 * Admin. Deletes a subscriber for good: personal details, sign-in and API keys go, and the email is free again.
 * Payments, checks and credit history stay under "Deleted user", because the stored receipts are
 * what stops one bank payment from being used twice.
 */
export async function deleteUser(
  userId: string,
  actor: { actorUserId?: string; ipAddress?: string | null; userAgent?: string | null } = {},
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || isDeletedEmail(user.email)) throw new NotFoundError('User not found');
  if (user.id === actor.actorUserId) throw new ForbiddenError('You cannot delete your own account');
  if (user.role === UserRole.ADMIN) throw new ForbiddenError('Cannot delete admin accounts');

  const defaultPlan = await getDefaultPlan();
  // Nobody knows this password.
  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);

  await prisma.$transaction(async (tx) => {
    const waiting = await tx.paymentOrder.count({ where: { userId, status: 'SUBMITTED' } });
    if (waiting) {
      throw new AppError('This user has a payment waiting for review. Confirm or reject it first.', 409);
    }
    await tx.paymentOrder.updateMany({
      where: { userId, status: 'AWAITING_PAYMENT' },
      data: { status: 'CANCELLED' },
    });
    await tx.apiKey.deleteMany({ where: { userId } });
    await tx.authIdentity.deleteMany({ where: { userId } });
    await tx.emailCode.deleteMany({ where: { email: user.email } });
    await tx.user.update({
      where: { id: userId },
      data: {
        name: 'Deleted user',
        email: `${userId}${DELETED_DOMAIN}`,
        passwordHash,
        isActive: false,
        plan: defaultPlan.code,
        planValidUntil: null,
        activePlanTermId: null,
      },
    });
  });

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'USER_DISABLED',
    targetType: 'User',
    targetId: userId,
    description: `Deleted user ${user.email}`,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
}
