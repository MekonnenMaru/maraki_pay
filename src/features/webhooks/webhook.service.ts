import { prisma } from '../../config/database';
import { AppError } from '../../shared/utils/errors';
import { paginationMeta, parsePagination } from '../../shared/utils/pagination';

/** Webhooks. Delivery rows for the admin list. */
export async function listWebhookEvents(query: Record<string, unknown> = {}) {
  const { page, limit, skip } = parsePagination(query, { limit: 25 });
  const [items, total] = await Promise.all([
    prisma.webhookEvent.findMany({
      include: { provider: { select: { name: true, code: true } } },
      orderBy: { receivedAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.webhookEvent.count(),
  ]);
  return { items, pagination: paginationMeta(page, limit, total) };
}

/** Webhooks. One delivery, including the payload. */
export async function getWebhookEvent(id: string) {
  const event = await prisma.webhookEvent.findUnique({
    where: { id },
    include: { provider: { select: { name: true, code: true } } },
  });
  if (!event) throw new AppError('Webhook event not found', 404);
  return event;
}
