import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BulkTableCreateDto,
  FloorDto,
  FloorUpdateDto,
  TableDto,
  TableLayoutUpdateDto,
  TableStatusDto,
  TableUpdateDto,
} from '@restrocore/types';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';

@Injectable()
export class TablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  listFloors(branchId: string) {
    return this.prisma.floor.findMany({
      where: { branchId },
      orderBy: { sortOrder: 'asc' },
      include: {
        tables: {
          include: { assignedWaiter: { select: { id: true, name: true } } },
        },
      },
    });
  }

  createFloor(branchId: string, dto: FloorDto) {
    return this.prisma.floor.create({ data: { ...dto, branchId } });
  }

  async updateFloor(branchId: string, id: string, dto: FloorUpdateDto) {
    await this.assertFloorInBranch(branchId, id);
    return this.prisma.floor.update({ where: { id }, data: dto });
  }

  async createTable(branchId: string, dto: TableDto) {
    await this.assertFloorInBranch(branchId, dto.floorId);
    const table = await this.prisma.table.create({ data: dto });
    this.realtime.emitToBranch(branchId, 'table.updated', table);
    return table;
  }

  async createTables(branchId: string, dto: BulkTableCreateDto) {
    await this.assertFloorInBranch(branchId, dto.floorId);

    const numbers = dto.numbers.map((n) => n.trim()).filter(Boolean);
    const duplicatesInBatch = numbers.filter(
      (n, i) => numbers.indexOf(n) !== i,
    );
    if (duplicatesInBatch.length > 0) {
      throw new BadRequestException(
        `Table numbers must be unique: ${[...new Set(duplicatesInBatch)].join(', ')} ${duplicatesInBatch.length > 1 ? 'are' : 'is'} repeated.`,
      );
    }

    const existing = await this.prisma.table.findMany({
      where: { floorId: dto.floorId, number: { in: numbers } },
      select: { number: true },
    });
    if (existing.length > 0) {
      const clashes = existing.map((t) => t.number).join(', ');
      throw new BadRequestException(
        `These table numbers already exist on this floor: ${clashes}. Choose different numbers.`,
      );
    }

    const tables = await this.prisma.$transaction(
      numbers.map((number, index) =>
        this.prisma.table.create({
          data: {
            floorId: dto.floorId,
            number,
            capacity: dto.capacity,
            shape: dto.shape,
            color: dto.color,
            posX: 20 + (index % 5) * 100,
            posY: 20 + Math.floor(index / 5) * 100,
          },
        }),
      ),
    );
    tables.forEach((table) =>
      this.realtime.emitToBranch(branchId, 'table.updated', table),
    );
    return tables;
  }

  async updateTable(branchId: string, id: string, dto: TableUpdateDto) {
    await this.assertTableInBranch(branchId, id);
    const table = await this.prisma.table.update({ where: { id }, data: dto });
    this.realtime.emitToBranch(branchId, 'table.updated', table);
    return table;
  }

  async updateTableLayout(branchId: string, updates: TableLayoutUpdateDto[]) {
    const owned = await this.prisma.table.findMany({
      where: { id: { in: updates.map((u) => u.id) }, floor: { branchId } },
      select: { id: true },
    });
    if (owned.length !== updates.length) {
      throw new BadRequestException(
        'One or more tables are invalid for this branch',
      );
    }

    const results = await this.prisma.$transaction(
      updates.map(({ id, ...rest }) =>
        this.prisma.table.update({ where: { id }, data: rest }),
      ),
    );
    this.realtime.emitToBranch(branchId, 'table.layout.updated', results);
    return results;
  }

  async updateTableStatus(
    branchId: string,
    id: string,
    status: TableStatusDto,
    assignedWaiterId?: string,
  ) {
    await this.assertTableInBranch(branchId, id);
    // A table with an unpaid bill cannot be marked free/reserved/cleaning by
    // hand - that is how a live order ended up hidden behind an "Available"
    // tile. Pay or cancel the bill first (both release the table themselves).
    if (status !== 'OCCUPIED') {
      const open = await this.prisma.order.findFirst({
        where: { tableId: id, status: 'OPEN' },
        select: { orderNumber: true },
      });
      if (open) {
        throw new ConflictException(
          `This table has an open bill (#${open.orderNumber}) - pay or cancel it first`,
        );
      }
    }
    const table = await this.prisma.table.update({
      where: { id },
      data: {
        status,
        statusSince: new Date(),
        ...(status !== 'OCCUPIED' ? { combinedWithId: null } : {}),
        ...(assignedWaiterId ? { assignedWaiterId } : {}),
      },
    });
    this.realtime.emitToBranch(branchId, 'table.updated', table);

    // When a primary table is freed/cleared, automatically free all tables combined with it.
    if (status !== 'OCCUPIED') {
      const joined = await this.prisma.table.findMany({
        where: { combinedWithId: id, floor: { branchId } },
        select: { id: true },
      });
      if (joined.length > 0) {
        await this.prisma.table.updateMany({
          where: { id: { in: joined.map((j) => j.id) } },
          data: { status: 'AVAILABLE', combinedWithId: null, statusSince: new Date() },
        });
        for (const j of joined) {
          this.realtime.emitToBranch(branchId, 'table.updated', { id: j.id, status: 'AVAILABLE', combinedWithId: null });
        }
      }
    }
    return table;
  }

  async combineTables(branchId: string, primaryTableId: string, tableIds: string[]) {
    const secondaryIds = [...new Set(tableIds.filter((id) => id && id !== primaryTableId))];
    if (secondaryIds.length === 0) {
      throw new BadRequestException('Select at least one other table to combine');
    }
    const allIds = [primaryTableId, ...secondaryIds];
    const found = await this.prisma.table.findMany({
      where: { id: { in: allIds }, floor: { branchId } },
      select: { id: true, number: true, status: true },
    });
    if (found.length !== allIds.length) {
      throw new BadRequestException('One or more selected tables are invalid for this branch');
    }

    await this.prisma.$transaction(async (tx) => {
      // Check if any selected tables already have open orders; consolidate onto primaryTableId.
      const openOrders = await tx.order.findMany({
        where: { branchId, tableId: { in: allIds }, status: 'OPEN' },
        include: { payments: { select: { id: true } } },
        orderBy: { createdAt: 'asc' },
      });
      const primaryOrder = openOrders.find((o) => o.tableId === primaryTableId) ?? openOrders[0];
      if (primaryOrder) {
        if (primaryOrder.tableId !== primaryTableId) {
          await tx.order.update({
            where: { id: primaryOrder.id },
            data: { tableId: primaryTableId },
          });
        }
        for (const src of openOrders) {
          if (src.id === primaryOrder.id) continue;
          if (src.payments.length > 0 || primaryOrder.payments.length > 0) {
            throw new ConflictException('Cannot merge orders that already have partial payments');
          }
          await tx.orderItem.updateMany({ where: { orderId: src.id }, data: { orderId: primaryOrder.id } });
          await tx.kot.updateMany({ where: { orderId: src.id }, data: { orderId: primaryOrder.id } });
          const items = await tx.orderItem.findMany({ where: { orderId: primaryOrder.id } });
          const subtotal = items.reduce((s, i) => s + Number(i.lineTotal), 0);
          const taxAmount = items.reduce((s, i) => {
            const rate = Number(i.taxRateSnapshot) || 0;
            return s + (Number(i.lineTotal) * rate) / (100 + rate);
          }, 0);
          await tx.order.update({
            where: { id: primaryOrder.id },
            data: { subtotal, taxAmount, totalAmount: subtotal },
          });
          await tx.order.update({
            where: { id: src.id },
            data: { status: 'CANCELLED', notes: `Combined into order ${primaryOrder.orderNumber}` },
          });
        }
      }

      await tx.table.update({
        where: { id: primaryTableId },
        data: { status: 'OCCUPIED', combinedWithId: null, statusSince: new Date() },
      });
      await tx.table.updateMany({
        where: { id: { in: secondaryIds } },
        data: { status: 'OCCUPIED', combinedWithId: primaryTableId, statusSince: new Date() },
      });
    });

    for (const id of allIds) {
      this.realtime.emitToBranch(branchId, 'table.updated', { id });
    }
    this.realtime.emitToBranch(branchId, 'order.updated', { branchId });
    return { ok: true, primaryTableId, combinedIds: secondaryIds };
  }

  async unlinkTable(branchId: string, id: string) {
    await this.assertTableInBranch(branchId, id);
    const open = await this.prisma.order.findFirst({
      where: { tableId: id, status: 'OPEN' },
      select: { id: true },
    });
    const updated = await this.prisma.table.update({
      where: { id },
      data: {
        combinedWithId: null,
        ...(open ? {} : { status: 'AVAILABLE', statusSince: new Date() }),
      },
    });
    this.realtime.emitToBranch(branchId, 'table.updated', updated);
    return updated;
  }

  async deleteTable(branchId: string, id: string) {
    await this.assertTableInBranch(branchId, id);
    await this.prisma.table.delete({ where: { id } });
    this.realtime.emitToBranch(branchId, 'table.deleted', { id });
    return { ok: true };
  }

  async rotateQrToken(branchId: string, id: string) {
    const table = await this.prisma.table.findFirst({
      where: { id, floor: { branchId } },
    });
    if (!table) throw new NotFoundException('Table not found');

    // opaque, unguessable token — not the table's own id, so a leaked QR
    // image can't be used to enumerate other tables' ids/data
    const qrToken = randomBytes(16).toString('hex');
    return this.prisma.table.update({ where: { id }, data: { qrToken } });
  }

  private async assertFloorInBranch(branchId: string, floorId: string) {
    const floor = await this.prisma.floor.findFirst({
      where: { id: floorId, branchId },
    });
    if (!floor) throw new NotFoundException('Floor not found');
  }

  private async assertTableInBranch(branchId: string, tableId: string) {
    const table = await this.prisma.table.findFirst({
      where: { id: tableId, floor: { branchId } },
    });
    if (!table) throw new NotFoundException('Table not found');
  }

  /** Open guest requests (call waiter / bring bill) for a branch. */
  listOpenRequests(branchId: string) {
    return this.prisma.tableRequest.findMany({
      where: { branchId, resolvedAt: null },
      include: { table: { select: { id: true, number: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  listRequestHistory(branchId: string) {
    return this.prisma.tableRequest.findMany({
      where: { branchId, resolvedAt: { not: null } },
      include: { table: { select: { id: true, number: true, name: true } } },
      orderBy: { resolvedAt: 'desc' },
      take: 50,
    });
  }

  async acceptRequest(branchId: string, id: string, userId: string) {
    const request = await this.prisma.tableRequest.findFirst({
      where: { id, branchId },
    });
    if (!request) throw new NotFoundException('Request not found');
    const updated = await this.prisma.tableRequest.update({
      where: { id },
      data: { acceptedAt: request.acceptedAt ?? new Date(), acceptedById: request.acceptedById ?? userId },
    });
    this.realtime.emitToBranch(branchId, 'table.updated', { tableId: request.tableId });
    return updated;
  }

  async resolveRequest(branchId: string, id: string) {
    const request = await this.prisma.tableRequest.findFirst({
      where: { id, branchId },
    });
    if (!request) throw new NotFoundException('Request not found');
    const updated = await this.prisma.tableRequest.update({
      where: { id },
      data: { resolvedAt: new Date() },
    });
    this.realtime.emitToBranch(branchId, 'table.request', { id });
    return updated;
  }
}
