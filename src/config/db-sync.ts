import { execSync } from 'child_process';
import path from 'path';

function prismaCliPath(): string {
  const projectRoot = path.resolve(__dirname, '../..');
  return process.platform === 'win32'
    ? path.join(projectRoot, 'node_modules', '.bin', 'prisma.cmd')
    : path.join(projectRoot, 'node_modules', '.bin', 'prisma');
}

function projectRoot(): string {
  return path.resolve(__dirname, '../..');
}

/**
 * Database. Applies the Prisma schema.
 * Skips client generation: this process already has the Windows query engine open,
 * and `prisma generate` cannot replace that file (EPERM).
 * Regenerate with `pnpm db:generate` while the dev server is stopped.
 */
export function syncPrismaDatabase(): void {
  const prisma = prismaCliPath();
  const cwd = projectRoot();
  execSync(`"${prisma}" db push --skip-generate`, { cwd, stdio: 'inherit', env: process.env });
}

/** Database. Regenerates the Prisma client. Stop `pnpm run dev` first on Windows. */
export function generatePrismaClient(): void {
  const prisma = prismaCliPath();
  execSync(`"${prisma}" generate`, {
    cwd: projectRoot(),
    stdio: 'inherit',
    env: process.env,
  });
}
