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

/** Database. Applies schema to MySQL and regenerates the Prisma client (always both). */
export function syncPrismaDatabase(): void {
  const prisma = prismaCliPath();
  const cwd = projectRoot();
  execSync(`"${prisma}" db push`, { cwd, stdio: 'inherit', env: process.env });
  execSync(`"${prisma}" generate`, { cwd, stdio: 'inherit', env: process.env });
}
