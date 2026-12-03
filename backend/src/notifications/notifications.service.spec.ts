import type { PrismaService } from '../prisma/prisma.service';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { NotificationsService } from './notifications.service';

function setup(recipients: { id: string }[]) {
  const prisma = {
    branch: { findUnique: jest.fn().mockResolvedValue({ restaurantId: 'r1' }) },
    user: { findMany: jest.fn().mockResolvedValue(recipients) },
    notification: { createMany: jest.fn() },
  };
  const realtime = { emitToUsers: jest.fn() };
  const service = new NotificationsService(prisma as unknown as PrismaService, realtime as unknown as RealtimeGateway);
  return { prisma, realtime, service };
}

describe('NotificationsService.notifyByPermission', () => {
  it('also reaches the restaurant owner, who has no branch link', async () => {
    const { prisma, service } = setup([{ id: 'owner' }]);
    await service.notifyByPermission('b1', 'kds.manage', { type: 'order.new', title: 't', body: 'b' });
    const { where } = prisma.user.findMany.mock.calls[0][0];
    expect(where.isSuperAdmin).toBe(false);
    expect(where.OR).toContainEqual({ restaurantId: 'r1', role: { isSystem: true, name: 'OWNER' } });
    expect(prisma.notification.createMany.mock.calls[0][0].data[0].recipientUserId).toBe('owner');
  });

  it('does nothing when nobody should hear it', async () => {
    const { prisma, realtime, service } = setup([]);
    await service.notifyByPermission('b1', 'kds.manage', { type: 'x', title: 't', body: 'b' });
    expect(prisma.notification.createMany).not.toHaveBeenCalled();
    expect(realtime.emitToUsers).not.toHaveBeenCalled();
  });
});
