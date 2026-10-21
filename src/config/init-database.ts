import mysql from 'mysql2/promise';
import { env } from '../config/env';
import { syncPrismaDatabase } from './db-sync';
import { logger } from '../shared/utils/logger';

function assertSafeDatabaseName(name: string): string {
  if (!/^[a-zA-Z0-9_]+$/.test(name)) {
    throw new Error(`Invalid database name: ${name}`);
  }
  return name;
}

/** Database. Creates the MySQL database when it is missing. */
export async function ensureDatabaseExists(): Promise<void> {
  if (env.NODE_ENV === 'production') {
    // Managed MySQL (remote host): database already exists; CREATE DATABASE often denied.
    logger.info('Skipping CREATE DATABASE in production');
    return;
  }

  const databaseName = assertSafeDatabaseName(env.MYSQL_NAME);

  const connection = await mysql.createConnection({
    host: env.MYSQL_HOST,
    port: env.MYSQL_PORT,
    user: env.MYSQL_USER,
    password: env.MYSQL_PASSWORD,
  });

  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    logger.info({ database: databaseName }, 'Database ready');
  } finally {
    await connection.end();
  }
}

/** Database. Applies the Prisma schema and regenerates the client. */
export function syncDatabaseSchema(): void {
  const runPush =
    env.NODE_ENV !== 'production' || process.env.RUN_DB_PUSH === 'true' || process.env.RUN_DB_PUSH === '1';

  if (!runPush) {
    logger.info(
      'Skipping database sync on startup in production (run `npm run db` after deploy, or set RUN_DB_PUSH=true)',
    );
    return;
  }

  try {
    syncPrismaDatabase();
    logger.info('Database schema synced and Prisma client generated');
  } catch (error) {
    logger.error({ error }, 'Database sync failed');
    if (env.NODE_ENV === 'production') {
      logger.warn('Continuing without schema sync — run `npm run db` manually');
      return;
    }
    throw error;
  }
}

/** Database. Creates the database, applies the schema, and seeds defaults. */
export async function initDatabase(options: { seed?: boolean } = {}): Promise<void> {
  const shouldSeed = options.seed ?? env.NODE_ENV === 'development';

  await ensureDatabaseExists();
  syncDatabaseSchema();

  if (shouldSeed) {
    const { seedDatabase } = await import('./seed');
    await seedDatabase();
    logger.info('Database seeded');
  }
}
