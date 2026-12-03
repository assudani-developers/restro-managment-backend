import type { PrismaClient } from '@prisma/client';
import { ensureMasterAdmin } from './master-admin';

const fake = (existing: unknown, admins = 0) => {
  const user = {
    findFirst: jest.fn().mockResolvedValue(existing),
    update: jest.fn(),
    updateMany: jest.fn(),
    create: jest.fn().mockResolvedValue({ id: 'created-1' }),
    count: jest.fn().mockResolvedValue(admins),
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
    const { prisma, user } = fake({ id: 'u1', isSuperAdmin: true, isActive: true });
    expect(await ensureMasterAdmin(prisma, env, () => {})).toBe('unchanged');
    expect(user.update).not.toHaveBeenCalled();
  });

  it('never adds a third super-admin when only one env admin is set', async () => {
    const { prisma, user } = fake(null, 2);
    expect(await ensureMasterAdmin(prisma, env, () => {})).toBe('skipped');
    expect(user.create).not.toHaveBeenCalled();
  });

  it('creates the account once', async () => {
    const { prisma, user } = fake(null);
    expect(await ensureMasterAdmin(prisma, env, () => {})).toBe('created');
    expect(user.create).toHaveBeenCalledTimes(1);
  });

  it('creates both env admins and disables others when two are set', async () => {
    const { prisma, user } = fake(null);
    const both = {
      ...env,
      MASTER_ADMIN2_EMAIL: 'secondadmin',
      MASTER_ADMIN2_PASSWORD: 'TestAdminPass2!',
    };
    expect(await ensureMasterAdmin(prisma, both, () => {})).toBe('created');
    expect(user.create).toHaveBeenCalledTimes(2);
    expect(user.updateMany).toHaveBeenCalledTimes(1);
  });
});
