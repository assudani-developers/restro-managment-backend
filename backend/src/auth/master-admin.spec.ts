import type { PrismaClient } from '@prisma/client';
import { ensureMasterAdmin } from './master-admin';

const fake = (existing: unknown) => {
  const user = {
    findFirst: jest.fn().mockResolvedValue(existing),
    update: jest.fn(),
    create: jest.fn(),
  };
  const one = { findFirst: jest.fn().mockResolvedValue({ id: 'x' }), create: jest.fn() };
  return { prisma: { user, restaurant: one, role: one } as unknown as PrismaClient, user };
};
const env = { MASTER_ADMIN_EMAIL: 'a@b.test', MASTER_ADMIN_PASSWORD: 'test-only-password' };

describe('ensureMasterAdmin', () => {
  it('does nothing without env credentials', async () => {
    const { prisma, user } = fake(null);
    expect(await ensureMasterAdmin(prisma, {}, () => {})).toBe('skipped');
    expect(user.create).not.toHaveBeenCalled();
  });

  it('refuses a short password', async () => {
    const { prisma } = fake(null);
    const result = await ensureMasterAdmin(prisma, { ...env, MASTER_ADMIN_PASSWORD: 'short' }, () => {});
    expect(result).toBe('skipped');
  });

  it('never overwrites an existing password on restart', async () => {
    const { prisma, user } = fake({ id: 'u1' });
    expect(await ensureMasterAdmin(prisma, env, () => {})).toBe('unchanged');
    expect(user.update).not.toHaveBeenCalled();
  });

  it('creates the account once', async () => {
    const { prisma, user } = fake(null);
    expect(await ensureMasterAdmin(prisma, env, () => {})).toBe('created');
    expect(user.create).toHaveBeenCalledTimes(1);
  });
});
