import type { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const MIN_PASSWORD_LENGTH = 12;

/**
 * Creates the platform super-admin from environment variables. No credential
 * ships in the code, and an existing account's password is never touched
 * unless MASTER_ADMIN_RESET=true is set (forgotten-password recovery).
 */
export async function ensureMasterAdmin(
  prisma: PrismaClient,
  env: Record<string, string | undefined>,
  log: (message: string) => void,
): Promise<'created' | 'reset' | 'unchanged' | 'skipped'> {
  const email = env.MASTER_ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.MASTER_ADMIN_PASSWORD ?? '';

  if (!email || !password) {
    if (!(await prisma.user.findFirst({ where: { isSuperAdmin: true } }))) {
      log('No super-admin yet. Set MASTER_ADMIN_EMAIL and MASTER_ADMIN_PASSWORD, then restart.');
    }
    return 'skipped';
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    log(`MASTER_ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters; super-admin not changed.`);
    return 'skipped';
  }

  const existing = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
  });
  if (existing) {
    if (env.MASTER_ADMIN_RESET !== 'true') return 'unchanged';
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        passwordHash: await bcrypt.hash(password, 12),
        isSuperAdmin: true,
        isActive: true,
      },
    });
    log('Super-admin password reset. Remove MASTER_ADMIN_RESET now.');
    return 'reset';
  }

  const restaurant =
    (await prisma.restaurant.findFirst({ orderBy: { createdAt: 'asc' } })) ??
    (await prisma.restaurant.create({
      data: { id: 'restrocore-platform-admin', name: 'RestroCore Platform Root', currency: 'INR' },
    }));
  const role =
    (await prisma.role.findFirst({ where: { restaurantId: restaurant.id, name: 'OWNER' } })) ??
    (await prisma.role.create({
      data: { restaurantId: restaurant.id, name: 'OWNER', label: 'Owner' },
    }));

  await prisma.user.create({
    data: {
      restaurantId: restaurant.id,
      roleId: role.id,
      name: env.MASTER_ADMIN_NAME?.trim() || 'Master Admin',
      email,
      passwordHash: await bcrypt.hash(password, 12),
      isSuperAdmin: true,
      isActive: true,
    },
  });
  log('Super-admin created.');
  return 'created';
}
