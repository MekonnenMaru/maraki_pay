import { execSync } from 'child_process';
import path from 'path';
import mysql from 'mysql2/promise';
import { env } from '../config/env';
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
    // Managed MySQL (Plesk, remote host): database already exists; CREATE DATABASE often denied.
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

/** Database. Applies the Prisma schema. */
export function syncDatabaseSchema(): void {
  const runPush =
    env.NODE_ENV !== 'production' || process.env.RUN_DB_PUSH === 'true' || process.env.RUN_DB_PUSH === '1';

  if (!runPush) {
    logger.info(
      'Skipping prisma db push on startup in production (run `npm run db:push` once, or set RUN_DB_PUSH=true)',
    );
    return;
  }

  const projectRoot = path.resolve(__dirname, '../..');

  try {
    const prismaCli =
      process.platform === 'win32'
        ? path.join(projectRoot, 'node_modules', '.bin', 'prisma.cmd')
        : path.join(projectRoot, 'node_modules', '.bin', 'prisma');
    execSync(`"${prismaCli}" db push --skip-generate`, {
      cwd: projectRoot,
      stdio: 'inherit',
      env: process.env,
    });
    logger.info('Database schema synced');
  } catch (error) {
    logger.error({ error }, 'prisma db push failed');
    if (env.NODE_ENV === 'production') {
      logger.warn('Continuing without schema sync — fix DB or run db push manually');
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
