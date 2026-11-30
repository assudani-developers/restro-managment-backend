import type { PrismaService } from '../prisma/prisma.service';

/**
 * Running numbers (orders, bookings, POs) are counted per database. A local
 * install that syncs with a central server can create records while offline,
 * so it adds a short tag of its own; otherwise both sides would issue the same
 * number and the offline record would be rejected as a duplicate on sync.
 * The central server and standalone installs get no tag.
 */
export async function deviceTag(prisma: PrismaService): Promise<string> {
  const rows = await prisma.$queryRawUnsafe<{ deviceId: string }[]>(
    `SELECT "deviceId" FROM sync_state WHERE id = 1 AND enabled AND role = 'client'`,
  );
  const id = rows?.[0]?.deviceId;
  return id ? `L${id.slice(0, 3).toUpperCase()}` : '';
}
