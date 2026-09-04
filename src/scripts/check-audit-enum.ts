import { prisma } from '../config/database';

async function main() {
  const cols = await prisma.$queryRawUnsafe<{ Type: string }[]>(
    "SHOW COLUMNS FROM AuditLog LIKE 'action'",
  );
  console.log(cols[0]?.Type);
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
