import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db, audit } = vi.hoisted(() => ({
  audit: vi.fn(),
  db: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    paymentOrder: { count: vi.fn(), updateMany: vi.fn() },
    apiKey: { deleteMany: vi.fn() },
    authIdentity: { deleteMany: vi.fn() },
    emailCode: { deleteMany: vi.fn() },
    $transaction: (run: (tx: unknown) => unknown) => run(db),
  } as any,
}));
vi.mock('../../config/database', () => ({ prisma: db }));
vi.mock('../audit/audit.service', () => ({ writeAuditLog: audit }));
vi.mock('../catalog/catalog.service', () => ({ getDefaultPlan: async () => ({ code: 'FREE' }) }));

import { registerSchema } from '../auth/auth.schema';
import { deleteUser } from './deleted-user';

const person = { id: 'u1', email: 'abebe@example.com', role: 'USER' };
const admin = { actorUserId: 'admin' };

beforeEach(() => {
  vi.clearAllMocks();
  db.user.findUnique.mockResolvedValue(person);
  db.paymentOrder.count.mockResolvedValue(0);
});

describe('deleteUser', () => {
  it('removes personal details, sign-in and keys', async () => {
    await deleteUser('u1', admin);
    const { data } = db.user.update.mock.lastCall[0];
    expect(data).toMatchObject({ name: 'Deleted user', email: 'u1@deleted.invalid', isActive: false });
    expect(db.apiKey.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(db.authIdentity.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(audit.mock.lastCall![0]).toMatchObject({ actorUserId: 'admin', description: 'Deleted user abebe@example.com' });
  });

  it.each([
    ['an admin', { ...person, role: 'ADMIN' }, 'admin accounts'],
    ['yourself', { ...person, id: 'admin' }, 'your own'],
    ['someone already deleted', { ...person, email: 'u1@deleted.invalid' }, 'not found'],
    ['nobody', null, 'not found'],
  ])('refuses %s', async (_name, found, message) => {
    db.user.findUnique.mockResolvedValue(found);
    await expect(deleteUser('u1', admin)).rejects.toThrow(message);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('refuses while a payment waits for review', async () => {
    db.paymentOrder.count.mockResolvedValue(1);
    await expect(deleteUser('u1', admin)).rejects.toThrow('waiting for review');
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it('keeps the placeholder email off limits for sign-ups', () => {
    const input = { name: 'Abebe', email: 'x@Deleted.invalid', password: 'long-enough' };
    expect(registerSchema.safeParse(input).success).toBe(false);
  });
});
