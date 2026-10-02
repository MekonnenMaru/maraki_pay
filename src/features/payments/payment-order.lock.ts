import { Prisma } from '@prisma/client';

/** Row lock for payment order mutations (MySQL InnoDB). */
export async function lockPaymentOrderForUpdate(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM PaymentOrder WHERE id = ${orderId} FOR UPDATE`;
}
