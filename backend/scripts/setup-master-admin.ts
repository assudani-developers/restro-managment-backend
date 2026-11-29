// Usage: MASTER_ADMIN_EMAIL=... MASTER_ADMIN_PASSWORD=... pnpm setup:master-admin
import { PrismaClient } from '@prisma/client';
import { ensureMasterAdmin } from '../src/auth/master-admin';

const prisma = new PrismaClient();

ensureMasterAdmin(prisma, process.env, console.log)
  .then((result) => console.log(`Result: ${result}`))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
