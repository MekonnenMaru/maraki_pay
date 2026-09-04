import { PrismaClient } from '@prisma/client';
import { seedDatabase } from '../src/config/seed';

const prisma = new PrismaClient();

seedDatabase(prisma)
  .catch(console.error)
  .finally(() => prisma.$disconnect());
