import type { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

export const MIN_PASSWORD_LENGTH = 10;
/** The platform has at most this many super-admin logins. */
export const MAX_SUPER_ADMINS = 2;

type EnvLogin = {
  identifier: string;
  password: string;
  name?: string;
};

function readEnvLogins(env: Record<string, string | undefined>): EnvLogin[] {
  const pairs: Array<[string | undefined, string | undefined, string | undefined]> = [
    [env.MASTER_ADMIN_EMAIL, env.MASTER_ADMIN_PASSWORD, env.MASTER_ADMIN_NAME],
    [env.MASTER_ADMIN2_EMAIL, env.MASTER_ADMIN2_PASSWORD, env.MASTER_ADMIN2_NAME],
  ];
  const logins: EnvLogin[] = [];
  for (const [rawId, rawPw, rawName] of pairs) {
    const identifier = rawId?.trim().toLowerCase();
    const password = rawPw ?? '';
    if (!identifier || !password) continue;
    logins.push({ identifier, password, name: rawName?.trim() });
  }
  return logins;
}

/**
 * Creates/syncs the platform super-admin(s) from environment variables
 * (MASTER_ADMIN_EMAIL/PASSWORD and optional MASTER_ADMIN2_EMAIL/PASSWORD).
 * An existing super-admin's password is never overwritten on restart unless
 * MASTER_ADMIN_RESET=true is set.
 */
export async function ensureMasterAdmin(
  prisma: PrismaClient,
  env: Record<string, string | undefined>,
  log: (message: string) => void,
): Promise<'created' | 'reset' | 'unchanged' | 'skipped'> {
  const logins = readEnvLogins(env);

  if (logins.length === 0) {
    if (!(await prisma.user.findFirst({ where: { isSuperAdmin: true, isActive: true } }))) {
      log('No super-admin yet. Set MASTER_ADMIN_EMAIL and MASTER_ADMIN_PASSWORD, then restart.');
    }
    return 'skipped';
  }

  for (const login of logins) {
    if (login.password.length < MIN_PASSWORD_LENGTH) {
      log(
        `Password for "${login.identifier}" must be at least ${MIN_PASSWORD_LENGTH} characters; super-admin not changed.`,
      );
      return 'skipped';
    }
  }

  const reset = env.MASTER_ADMIN_RESET === 'true';
  const matchedIds: string[] = [];
  let outcome: 'created' | 'reset' | 'unchanged' = 'unchanged';

  for (const login of logins) {
    const existing = await prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: login.identifier, mode: 'insensitive' } },
          { name: { equals: login.identifier, mode: 'insensitive' } },
        ],
      },
    });

    if (existing) {
      matchedIds.push(existing.id);
      if (reset || !existing.isSuperAdmin || !existing.isActive) {
        await prisma.user.update({
          where: { id: existing.id },
          data: {
            ...(reset ? { passwordHash: await bcrypt.hash(login.password, 12) } : {}),
            isSuperAdmin: true,
            isActive: true,
          },
        });
        if (reset) outcome = 'reset';
        else if (outcome === 'unchanged') outcome = 'created';
      }
      continue;
    }

    if (
      logins.length === 1 &&
      (await prisma.user.count({ where: { isSuperAdmin: true, isActive: true } })) >= MAX_SUPER_ADMINS
    ) {
      log('Two super-admins already exist; MASTER_ADMIN_EMAIL ignored.');
      return 'skipped';
    }

    const { restaurantId, roleId } = await platformHome(prisma);
    const created = await prisma.user.create({
      data: {
        restaurantId,
        roleId,
        name: login.name || login.identifier,
        email: login.identifier,
        passwordHash: await bcrypt.hash(login.password, 12),
        isSuperAdmin: true,
        isActive: true,
      },
    });
    matchedIds.push(created.id);
    outcome = 'created';
  }

  // When both env admins are configured, keep only those two as super-admins.
  if (logins.length === MAX_SUPER_ADMINS && matchedIds.length === MAX_SUPER_ADMINS && prisma.user.updateMany) {
    await prisma.user.updateMany({
      where: { isSuperAdmin: true, id: { notIn: matchedIds } },
      data: { isSuperAdmin: false, isActive: false },
    });
  }

  if (outcome === 'reset') log('Super-admin password reset. Remove MASTER_ADMIN_RESET now.');
  else if (outcome === 'created') log('Super-admin synced from environment.');
  return outcome;
}

/** Every user needs a restaurant and a role; super-admins use the first one. */
export async function platformHome(prisma: Pick<PrismaClient, 'restaurant' | 'role'>) {
  const restaurant =
    (await prisma.restaurant.findFirst({ orderBy: { createdAt: 'asc' } })) ??
    (await prisma.restaurant.create({
      data: { id: 'restrocore-platform-admin', name: 'Morihix HMS Platform Root', currency: 'INR' },
    }));
  const role =
    (await prisma.role.findFirst({ where: { restaurantId: restaurant.id, name: 'OWNER' } })) ??
    (await prisma.role.create({
      data: { restaurantId: restaurant.id, name: 'OWNER', label: 'Owner' },
    }));
  return { restaurantId: restaurant.id, roleId: role.id };
}
