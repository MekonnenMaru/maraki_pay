import { prisma } from '../config/database';

async function main() {
  const tables = await prisma.$queryRawUnsafe<{ [k: string]: string }[]>('SHOW TABLES');
  console.log(tables);
  try {
    const cols = await prisma.$queryRawUnsafe('DESCRIBE PaymentMethod');
    console.log('PaymentMethod', cols);
  } catch (e) {
    console.log('PaymentMethod missing or error', String(e));
  }
  try {
    const cols = await prisma.$queryRawUnsafe('DESCRIBE PaymentOrder');
    console.log('PaymentOrder', cols);
  } catch (e) {
    console.log('PaymentOrder missing or error', String(e));
  }
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
