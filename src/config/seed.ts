import bcrypt from 'bcryptjs';
import { PrismaClient, UserRole } from '@prisma/client';
import { DEFAULT_PROVIDERS } from '../features/providers/provider.service';
import { ensureCatalogDefaults } from '../features/catalog/catalog.service';

/** Database. Creates the demo admin, demo user, banks, and plans. */
export async function seedDatabase(client = new PrismaClient()) {
  await ensureCatalogDefaults(client);
  const { ensureSiteDefaults } = await import('../features/cms/cms.service');
  await ensureSiteDefaults(client);
  const { ensurePaymentMethodDefaults } = await import('../features/payments/payment.service');
  await ensurePaymentMethodDefaults(client);

  const free = await client.plan.findUnique({ where: { code: 'FREE' } });
  const business = await client.plan.findUnique({ where: { code: 'BUSINESS' } });
  const passwordHash = await bcrypt.hash('admin12345', 12);

  // Migrate legacy demo emails from the previous brand
  await client.user.updateMany({
    where: { email: 'admin@verify.et' },
    data: { email: 'admin@maraki.et' },
  });
  await client.user.updateMany({
    where: { email: 'demo@verify.et' },
    data: { email: 'demo@maraki.et' },
  });

  await client.user.upsert({
    where: { email: 'admin@maraki.et' },
    update: {
      role: UserRole.ADMIN,
      isActive: true,
      plan: business?.code ?? 'BUSINESS',
      monthlyLimit: business?.monthlyLimit ?? 50000,
      credits: 50000,
    },
    create: {
      email: 'admin@maraki.et',
      name: 'Admin',
      passwordHash,
      role: UserRole.ADMIN,
      isActive: true,
      plan: business?.code ?? 'BUSINESS',
      monthlyLimit: business?.monthlyLimit ?? 50000,
      credits: 50000,
    },
  });

  await client.user.upsert({
    where: { email: 'demo@maraki.et' },
    update: {
      role: UserRole.USER,
      isActive: true,
      plan: free?.code ?? 'FREE',
      monthlyLimit: free?.monthlyLimit ?? 100,
      credits: 500,
    },
    create: {
      email: 'demo@maraki.et',
      name: 'Demo Subscriber',
      passwordHash: await bcrypt.hash('demo12345', 12),
      role: UserRole.USER,
      isActive: true,
      plan: free?.code ?? 'FREE',
      monthlyLimit: free?.monthlyLimit ?? 100,
      credits: 500,
    },
  });

  for (const provider of DEFAULT_PROVIDERS) {
    await client.provider.upsert({
      where: { code: provider.code },
      update: { name: provider.name },
      create: provider,
    });
  }

  console.log('Seed complete:');
  console.log('  Admin:      admin@maraki.et / admin12345');
  console.log('  Subscriber: demo@maraki.et / demo12345');
}
