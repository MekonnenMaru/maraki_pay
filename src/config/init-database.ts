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

export async function ensureDatabaseExists(): Promise<void> {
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

export function syncDatabaseSchema(): void {
  const projectRoot = path.resolve(__dirname, '../..');

  execSync('npx prisma db push --skip-generate', {
    cwd: projectRoot,
    stdio: 'inherit',
    env: process.env,
  });

  logger.info('Database schema synced');
}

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
