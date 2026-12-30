import { prisma } from '../config/database';
import { isCbeFtNumber } from '../features/providers/cbe/cbe.reference';

/**
 * One-time cleanup: rows saved under a CBE receipt link move to their FT number.
 * Only reports by default. Pass --apply to write. Rows whose FT number is already stored are left alone.
 */
const apply = process.argv.includes('--apply');

function ftFrom(raw: unknown): string | null {
  const reference = (raw as { reference?: unknown } | null)?.reference;
  return isCbeFtNumber(reference) ? reference.toUpperCase() : null;
}

async function moveRows(
  label: string,
  rows: { id: string; reference: string; rawResponse: unknown }[],
  isTaken: (ft: string) => Promise<boolean>,
  update: (id: string, ft: string) => Promise<unknown>,
) {
  const seen = new Set<string>();
  let moved = 0;
  let duplicates = 0;
  let unknown = 0;
  for (const row of rows) {
    const ft = ftFrom(row.rawResponse);
    if (!ft) {
      unknown++;
    } else if (seen.has(ft) || (await isTaken(ft))) {
      duplicates++;
      console.log(`${label}: ${row.id} is a second record of ${ft}`);
    } else {
      seen.add(ft);
      if (apply) await update(row.id, ft);
      moved++;
    }
  }
  console.log(
    `${label}: ${moved} ${apply ? 'moved' : 'to move'}, ${duplicates} duplicate, ${unknown} without an FT number`,
  );
}

async function main() {
  const provider = await prisma.provider.findFirst({ where: { code: 'CBE' } });
  if (provider) {
    const providerId = provider.id;
    await moveRows(
      'Verifications',
      await prisma.verification.findMany({
        where: { providerId, NOT: { reference: { startsWith: 'FT' } } },
        select: { id: true, reference: true, rawResponse: true },
        orderBy: { createdAt: 'asc' },
      }),
      async (reference) =>
        (await prisma.verification.count({ where: { providerId, reference } })) > 0,
      (id, reference) => prisma.verification.update({ where: { id }, data: { reference } }),
    );
  }
  await moveRows(
    'Billing receipts',
    await prisma.billingPaymentReceipt.findMany({
      where: { providerCode: 'CBE', NOT: { reference: { startsWith: 'FT' } } },
      select: { id: true, reference: true, rawResponse: true },
      orderBy: { verifiedAt: 'asc' },
    }),
    async (reference) =>
      (await prisma.billingPaymentReceipt.count({ where: { providerCode: 'CBE', reference } })) > 0,
    (id, reference) => prisma.billingPaymentReceipt.update({ where: { id }, data: { reference } }),
  );
  if (!apply) console.log('Nothing was changed. Run again with --apply to write.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
