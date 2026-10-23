import 'dotenv/config';
import '../config/env';
import { generatePrismaClient, syncPrismaDatabase } from '../config/db-sync';

try {
  syncPrismaDatabase();
  generatePrismaClient();
  console.log('Database sync complete (schema applied + Prisma client generated)');
  process.exit(0);
} catch (error) {
  console.error('Database sync failed:', error);
  process.exit(1);
}
