/**
 * Sets the two platform super-admin logins and disables any other super-admin.
 * Passwords are typed at the prompt (hidden) and stored only as hashes.
 *
 *   npm run set-admins                      (from source)
 *   node dist/src/auth/set-admins.js        (in the built container)
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { MAX_SUPER_ADMINS, MIN_PASSWORD_LENGTH, platformHome } from './master-admin';

export interface AdminLogin {
  username: string;
  password: string;
}

const matches = (username: string) => ({
  OR: [
    { email: { equals: username, mode: 'insensitive' as const } },
    { name: { equals: username, mode: 'insensitive' as const } },
    { phone: username },
  ],
});

/** Finds the account each username signs in to, and who would be disabled. */
export async function planAdmins(prisma: PrismaClient, usernames: string[]) {
  if (usernames.length !== MAX_SUPER_ADMINS || new Set(usernames.map((u) => u.toLowerCase())).size !== MAX_SUPER_ADMINS) {
    throw new Error(`Exactly ${MAX_SUPER_ADMINS} different usernames are needed`);
  }
  const accounts: ({ id: string; name: string; isSuperAdmin: boolean } | null)[] = [];
  for (const username of usernames) {
    if (username.length < 3) throw new Error('A username needs at least 3 characters');
    const found = await prisma.user.findMany({ where: matches(username), select: { id: true, name: true, isSuperAdmin: true } });
    // Sign-in takes the first match, so a username shared by two accounts is unsafe.
    if (found.length > 1) throw new Error(`"${username}" matches ${found.length} accounts. Rename the other account first.`);
    accounts.push(found[0] ?? null);
  }
  const keep = accounts.flatMap((a) => (a ? [a.id] : []));
  const disable = await prisma.user.findMany({
    where: { isSuperAdmin: true, id: { notIn: keep } },
    select: { id: true, name: true, email: true },
  });
  return { accounts, disable };
}

export async function setAdmins(prisma: PrismaClient, logins: AdminLogin[]) {
  for (const l of logins) {
    if (l.password.length < MIN_PASSWORD_LENGTH) {
      throw new Error(`The password for "${l.username}" must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
  }
  const { accounts, disable } = await planAdmins(prisma, logins.map((l) => l.username));
  const hashes = await Promise.all(logins.map((l) => bcrypt.hash(l.password, 12)));
  await prisma.$transaction(async (tx) => {
    await tx.user.updateMany({
      where: { id: { in: disable.map((u) => u.id) } },
      data: { isSuperAdmin: false, isActive: false },
    });
    const home = await platformHome(tx);
    for (const [i, login] of logins.entries()) {
      const data = { passwordHash: hashes[i], isSuperAdmin: true, isActive: true };
      const existing = accounts[i];
      if (existing) await tx.user.update({ where: { id: existing.id }, data });
      else await tx.user.create({ data: { ...data, ...home, name: login.username, email: login.username.toLowerCase() } });
    }
  });
  return { disabled: disable.length };
}

/**
 * Run at every server start. When both admin logins are given in the
 * environment (MASTER_ADMIN_* and MASTER_ADMIN2_*), makes sure exactly those
 * two are the super-admins. An account that is already one keeps its password
 * unless MASTER_ADMIN_RESET=true. Returns false when the pair is not given.
 */
export async function ensureBothAdmins(
  prisma: PrismaClient,
  env: Record<string, string | undefined>,
  log: (message: string) => void,
): Promise<boolean> {
  const logins = ['MASTER_ADMIN', 'MASTER_ADMIN2'].map((prefix) => ({
    username: env[`${prefix}_EMAIL`]?.trim() ?? '',
    password: env[`${prefix}_PASSWORD`] ?? '',
  }));
  if (logins.some((l) => !l.username || !l.password)) return false;
  if (logins.some((l) => l.password.length < MIN_PASSWORD_LENGTH)) {
    log(`Admin passwords must be at least ${MIN_PASSWORD_LENGTH} characters; super-admins not changed.`);
    return true;
  }

  const { accounts, disable } = await planAdmins(prisma, logins.map((l) => l.username));
  const reset = env.MASTER_ADMIN_RESET === 'true';
  // Anyone newly made super-admin gets the configured password, so an existing
  // account that happens to share the name cannot keep its own.
  const setPassword = accounts.map((a) => reset || !a?.isSuperAdmin);
  const hashes = await Promise.all(
    logins.map((l, i) => (setPassword[i] ? bcrypt.hash(l.password, 12) : null)),
  );

  await prisma.$transaction(async (tx) => {
    if (disable.length) {
      await tx.user.updateMany({
        where: { id: { in: disable.map((u) => u.id) } },
        data: { isSuperAdmin: false, isActive: false },
      });
    }
    for (const [i, login] of logins.entries()) {
      const hash = hashes[i];
      const data = { isSuperAdmin: true, isActive: true, ...(hash ? { passwordHash: hash } : {}) };
      const existing = accounts[i];
      if (existing) {
        await tx.user.update({ where: { id: existing.id }, data });
      } else {
        const home = await platformHome(tx);
        await tx.user.create({
          data: { ...data, ...home, passwordHash: hash!, name: login.username, email: login.username.toLowerCase() },
        });
      }
    }
  });
  log(`Both super-admins are ready${disable.length ? `; disabled ${disable.length} other super-admin(s)` : ''}.`);
  return true;
}

// ---- command line -------------------------------------------------------

function ask(question: string, hidden = false): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(hidden ? answer : answer.trim());
    });
    muted = hidden;
  });
}

async function main() {
  if (!process.stdin.isTTY) throw new Error('Run this in a terminal so the passwords can be typed');
  const prisma = new PrismaClient();
  try {
    const logins: AdminLogin[] = [];
    for (let n = 1; n <= MAX_SUPER_ADMINS; n++) {
      const username = await ask(`Admin ${n} username: `);
      const password = await ask(`Admin ${n} password (hidden, ${MIN_PASSWORD_LENGTH}+ characters): `, true);
      if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      if ((await ask('Type the password again: ', true)) !== password) throw new Error('Passwords do not match');
      logins.push({ username, password });
    }
    const { accounts, disable } = await planAdmins(prisma, logins.map((l) => l.username));
    console.log('\nThis will:');
    logins.forEach((l, i) => console.log(`  ${accounts[i] ? 'update' : 'create'} super-admin "${l.username}"`));
    disable.forEach((u) => console.log(`  DISABLE super-admin "${u.name}" (${u.email})`));
    if ((await ask('Type yes to continue: ')) !== 'yes') {
      console.log('Nothing changed.');
      return;
    }
    await setAdmins(prisma, logins);
    console.log('Done. Only these two super-admin logins are active.');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
