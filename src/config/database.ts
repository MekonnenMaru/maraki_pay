import { PrismaClient } from '@prisma/client';
import { env } from '../config/env';
import { logger } from '../shared/utils/logger';

// Attach PrismaClient to globalThis with custom type to avoid multiple instances 
// during dev hot-reload
const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

/** Database. Shared Prisma client. */
export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development'
      ? ['warn', 'error']
      : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/** Database. Opens the connection used by the running server. */
export async function connectDatabase(): Promise<void> {
  try {
    await prisma.$connect();
    logger.info('MySQL connected');
  } catch (error) {
    logger.error({ error }, 'MySQL connection failed');
    throw error;
  }
}

/** Database. Closes the Prisma connection. */
export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  logger.info('MySQL disconnected');
}


    //               PrismaClient
    //                    │
    //                    ▼
    //           ┌─────────────────┐
    //           │  globalForPrisma │
    //           └────────┬────────┘
    //                    │
    //           Already exists?
    //              /          \
    //            YES           NO
    //             │             │
    //             ▼             ▼
    //          reuse       new PrismaClient
    //             │             │
    //             └──────┬──────┘
    //                    ▼
    //                 prisma
    //                    │
    //          ┌─────────┴─────────┐
    //          ▼                   ▼
    //  connectDatabase()    disconnectDatabase()
    //          │                   │
    //          ▼                   ▼
    //    prisma.$connect()  prisma.$disconnect()
    //          │
    //          ▼
    //        MySQL
