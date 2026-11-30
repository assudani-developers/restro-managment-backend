import type { PrismaClient } from '@prisma/client';
import { ensureBothAdmins } from './set-admins';

const env = {
  MASTER_ADMIN_EMAIL: 'First_Admin',
  MASTER_ADMIN_PASSWORD: 'test-pw-10',
  MASTER_ADMIN2_EMAIL: 'second_admin',
  MASTER_ADMIN2_PASSWORD: 'test-pw-two',
};

function fake(matches: unknown[][] = [[], []]) {
  const found = [...matches];
  const user = {
    findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.OR ? found.shift() : [])),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const one = { findFirst: jest.fn().mockResolvedValue({ id: 'x' }) };
  const tx = { user, restaurant: one, role: one };
  const prisma = { ...tx, $transaction: (run: (t: unknown) => unknown) => run(tx) };
  return { prisma: prisma as unknown as PrismaClient, user };
}

describe('ensureBothAdmins', () => {
  it('does nothing unless both logins are given', async () => {
    const { prisma, user } = fake();
    expect(await ensureBothAdmins(prisma, { ...env, MASTER_ADMIN2_PASSWORD: '' }, () => {})).toBe(false);
    expect(user.create).not.toHaveBeenCalled();
  });

  it('creates both, accepting a 10 character password', async () => {
    const { prisma, user } = fake();
    await ensureBothAdmins(prisma, env, () => {});
    expect(user.create).toHaveBeenCalledTimes(2);
    expect(user.create.mock.calls[0][0].data).toMatchObject({ name: 'First_Admin', email: 'first_admin', isSuperAdmin: true });
  });

  it('refuses a 9 character password', async () => {
    const { prisma, user } = fake();
    await ensureBothAdmins(prisma, { ...env, MASTER_ADMIN_PASSWORD: 'ninechars' }, () => {});
    expect(user.create).not.toHaveBeenCalled();
  });

  it('keeps an admin password on restart but replaces a non-admin one', async () => {
    const { prisma, user } = fake([[{ id: 'a', isSuperAdmin: true }], [{ id: 'b', isSuperAdmin: false }]]);
    await ensureBothAdmins(prisma, env, () => {});
    expect(user.update.mock.calls[0][0].data).not.toHaveProperty('passwordHash');
    expect(user.update.mock.calls[1][0].data).toHaveProperty('passwordHash');
  });
});
