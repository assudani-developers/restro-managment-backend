import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { CartItemDto, PublicBranchOrderDto } from '@restrocore/types';
import { NotificationsService } from '../../notifications/notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { payToken } from '../payments/payment-crypto';
import { OrdersService } from '../orders/orders.service';

@Injectable()
export class PublicMenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async getTenantBySlug(rawSlug: string) {
    const slug = rawSlug.trim().toLowerCase();
    const r = await this.prisma.restaurant.findUnique({
      where: { slug },
      select: {
        id: true,
        name: true,
        slug: true,
        businessType: true,
        logoUrl: true,
        tagline: true,
        brandColor: true,
        accentColor: true,
        isActive: true,
        branches: { where: { isActive: true }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' }, take: 1 },
      },
    });
    if (!r) throw new NotFoundException('Property not found');
    return {
      id: r.id,
      name: r.name,
      slug: r.slug,
      businessType: r.businessType,
      logoUrl: r.logoUrl,
      tagline: r.tagline,
      brandColor: r.brandColor,
      accentColor: r.accentColor,
      isActive: r.isActive,
      defaultBranchId: r.branches[0]?.id ?? null,
    };
  }

  private async resolveTable(qrToken: string) {
    const table = await this.prisma.table.findUnique({
      where: { qrToken },
      include: { floor: { include: { branch: { include: { restaurant: true } } } } },
    });
    if (!table) throw new NotFoundException('This QR code is not recognized');
    return table;
  }

  async getMenuByQrToken(qrToken: string) {
    const table = await this.resolveTable(qrToken);
    const branch = table.floor.branch;
    const categories = await this.menuCategoriesForBranch(branch.id);
    const r = branch.restaurant;
    const soldOut = new Set(
      (
        await this.prisma.menuItem.findMany({
          where: { branchId: branch.id, isSoldOut: true },
          select: { id: true },
        })
      ).map((m) => m.id),
    );
    return {
      branchName: branch.name,
      tableName: table.name ?? `Table ${table.number}`,
      brand: {
        hotelName: r.name,
        tagline: r.tagline,
        logoUrl: r.logoUrl,
        coverImageUrl: r.coverImageUrl,
        brandColor: r.brandColor ?? '#7A2E1F',
        accentColor: r.accentColor ?? '#C9973F',
        currency: r.currency,
        wifiName: branch.wifiName,
        wifiPassword: branch.wifiPassword,
        instagramUrl: branch.instagramUrl,
        facebookUrl: branch.facebookUrl,
        reviewUrl: r.reviewUrl,
        stampEnabled: r.stampEnabled,
        stampTarget: r.stampTarget,
        stampRewardTitle: r.stampRewardTitle,
        upiVpa: r.upiVpa,
        upiPayeeName: r.upiPayeeName,
        gstPercent: Number(branch.posTaxRatePercent ?? branch.defaultGstPercent ?? 5),
      },
      categories: categories.map((c) => ({
        ...c,
        items: c.items.map((i) => ({ ...i, isSoldOut: soldOut.has(i.id) })),
      })),
    };
  }

  /** Public digital menu for a whole branch, used for universal table QR and direct delivery ordering. */
  async getBranchMenu(branchId: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      include: {
        restaurant: true,
        floors: {
          include: {
            tables: {
              where: { status: { not: 'OUT_OF_SERVICE' } },
              orderBy: { number: 'asc' },
            },
          },
        },
      },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    const categories = await this.menuCategoriesForBranch(branchId);
    const tables = branch.floors.flatMap((f) =>
      f.tables.map((t) => ({
        id: t.id,
        number: t.number,
        name: t.name ?? `Table ${t.number}`,
        status: t.status,
      })),
    );

    const soldOut = new Set(
      (
        await this.prisma.menuItem.findMany({
          where: { branchId, isSoldOut: true },
          select: { id: true },
        })
      ).map((m) => m.id),
    );

    return {
      branchId: branch.id,
      branchName: branch.name,
      restaurantName: branch.restaurant.name,
      tagline: branch.restaurant.tagline,
      logoUrl: branch.restaurant.logoUrl,
      coverImageUrl: branch.restaurant.coverImageUrl,
      currency: branch.restaurant.currency,
      menuDesign: (branch.restaurant.menuDesign as Record<string, unknown> | null) ?? {
        themeId: 'haveli',
        qrThemeId: 'classic',
      },
      tables,
      categories: categories.map((c) => ({
        ...c,
        items: c.items.map((i) => ({ ...i, isSoldOut: soldOut.has(i.id) })),
      })),
    };
  }

  async createBranchOrder(branchId: string, dto: PublicBranchOrderDto) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    const items = dto.items;
    await this.assertNotSoldOut(branchId, items);

    let tableId: string | undefined;
    let waiterId: string | null = null;
    if (dto.orderType === 'DINE_IN') {
      const table = await this.prisma.table.findFirst({
        where: {
          id: dto.tableId,
          floor: { branchId },
          status: { not: 'OUT_OF_SERVICE' },
        },
      });
      if (!table) throw new BadRequestException('Please select a valid table');
      tableId = table.id;
      waiterId = table.assignedWaiterId;

      // Same tab as an earlier round from this table.
      const openOrder = await this.prisma.order.findFirst({
        where: { branchId, tableId, status: 'OPEN' },
      });
      if (openOrder) {
        const updated = await this.ordersService.addItems(
          branchId,
          openOrder.id,
          items,
          { enforceModifierLimits: true, websiteOnly: true },
        );
        return this.guestReceipt(updated);
      }
    }

    const createdById =
      waiterId ??
      (
        await this.prisma.userBranch.findFirst({
          where: { branchId },
          orderBy: { userId: 'asc' },
        })
      )?.userId;
    if (!createdById) {
      throw new NotFoundException('This branch has no staff to receive the order');
    }

    const order = await this.ordersService.createOrder(
      branchId,
      createdById,
      dto.orderType === 'DINE_IN'
        ? {
            type: 'QR_ORDER',
            tableId,
            guestName: dto.guestName || 'Guest (QR)',
            items,
          }
        : {
            type: 'DELIVERY',
            guestName: dto.customerName || 'Delivery Guest',
            delivery: {
              address: dto.deliveryAddress!,
              pincode: dto.pincode ?? '',
              phone: dto.customerPhone!,
            },
            items,
          },
      // This link can be opened from anywhere, so staff confirm each order
      // unless the branch has auto-confirm switched on.
      { channel: 'ONLINE', requireAcceptance: true },
    );
    return this.guestReceipt(order);
  }

  /** Only what the guest needs — never staff ids or internal fields. */
  private guestReceipt(order: {
    id: string;
    orderNumber: string;
    type: string;
    acceptance: string;
    totalAmount: unknown;
  }) {
    return {
      id: order.id,
      payToken: payToken(order.id),
      orderNumber: order.orderNumber,
      type: order.type,
      acceptance: order.acceptance,
      totalAmount: String(order.totalAmount),
    };
  }

  private async assertNotSoldOut(branchId: string, items: CartItemDto[]) {
    const soldOut = await this.prisma.menuItem.findMany({
      where: { branchId, isSoldOut: true, id: { in: items.map((i) => i.menuItemId) } },
      select: { name: true },
    });
    if (soldOut.length) {
      throw new BadRequestException(`${soldOut.map((s) => s.name).join(', ')} is sold out right now`);
    }
  }

  /** Customer-visible menu tree, shared by the table-QR page and the kiosk. */
  menuCategoriesForBranch(branchId: string) {
    return this.prisma.menuCategory.findMany({
      where: { branchId, isActive: true, showOnWebsite: true },
      orderBy: { sortOrder: 'asc' },
      include: {
        items: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            name: true,
            description: true,
            imageUrl: true,
            price: true,
            taxRatePercent: true,
            isVeg: true,
            isVegan: true,
            spiceLevel: true,
            allergens: true,
            modifierGroups: {
              orderBy: { sortOrder: 'asc' },
              select: {
                modifierGroup: {
                  select: {
                    id: true,
                    name: true,
                    minSelect: true,
                    maxSelect: true,
                    isRequired: true,
                    modifiers: {
                      orderBy: { sortOrder: 'asc' },
                      select: {
                        id: true,
                        name: true,
                        priceAdjustment: true,
                        isDefault: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  async createOrder(qrToken: string, items: CartItemDto[], guestName: string) {
    const table = await this.resolveTable(qrToken);
    const branchId = table.floor.branchId;
    await this.assertNotSoldOut(branchId, items);

    // A guest who already ordered once this visit and scans again to add
    // more (e.g. drinks now, food later) should land on the same tab, not
    // open a second order for the table — mirrors how staff add a round
    // from the POS for an occupied table.
    const openOrder = await this.prisma.order.findFirst({
      where: { branchId, tableId: table.id, status: 'OPEN' },
    });
    if (openOrder) {
      return this.ordersService.addItems(branchId, openOrder.id, items, {
        enforceModifierLimits: true,
        websiteOnly: true,
      });
    }

    // A guest scanning a QR code has no staff account, but Order.createdById
    // is a required FK — attribute the order to whoever is on the floor for
    // this table (assigned waiter), falling back to any staff member linked
    // to the branch (every branch has at least its owner) so this never
    // fails for lack of a "system user" that doesn't otherwise exist.
    const createdById =
      table.assignedWaiterId ??
      (
        await this.prisma.userBranch.findFirst({
          where: { branchId },
          orderBy: { userId: 'asc' },
        })
      )?.userId;
    if (!createdById) {
      throw new NotFoundException(
        'This branch has no staff to receive the order',
      );
    }

    return this.ordersService.createOrder(
      branchId,
      createdById,
      {
        type: 'QR_ORDER',
        tableId: table.id,
        guestName,
        items,
      },
      { channel: 'ONLINE' },
    );
  }

  /** Live status of the table's current tab, for the guest's QR page. */
  async getStatus(qrToken: string) {
    const table = await this.resolveTable(qrToken);
    const order = await this.prisma.order.findFirst({
      where: { tableId: table.id, status: { in: ['OPEN', 'BILLED'] } },
      orderBy: { createdAt: 'desc' },
      select: {
        orderNumber: true,
        status: true,
        acceptance: true,
        totalAmount: true,
        createdAt: true,
        items: {
          select: {
            id: true,
            nameSnapshot: true,
            quantity: true,
            status: true,
          },
        },
      },
    });
    const requests = await this.prisma.tableRequest.findMany({
      where: { tableId: table.id, resolvedAt: null },
      select: { type: true },
    });
    return { order, openRequests: requests.map((r) => r.type) };
  }

  /** "Call waiter" / "Bring the bill". One open request per type per table. */
  async createRequest(qrToken: string, type: 'WAITER' | 'BILL', note?: string) {
    const table = await this.resolveTable(qrToken);
    const branchId = table.floor.branchId;
    const existing = await this.prisma.tableRequest.findFirst({
      where: { tableId: table.id, type, resolvedAt: null },
    });
    if (existing && !note) return { ok: true, alreadyRequested: true };

    const request = existing
      ? existing
      : await this.prisma.tableRequest.create({
          data: { branchId, tableId: table.id, type },
        });
    const tableName = table.name ?? `Table ${table.number}`;
    this.realtime.emitToBranch(branchId, 'table.request', {
      id: request.id,
      tableName,
      type,
      note: note ?? null,
    });
    try {
      await this.notifications.notifyByPermission(branchId, 'tables.manage', {
        type: type === 'BILL' ? 'table.bill' : 'table.waiter',
        title: note
          ? `${tableName} requested: ${note}`
          : type === 'BILL'
            ? `${tableName} wants the bill`
            : `${tableName} needs a waiter`,
        body: 'Requested from the table QR code',
        entity: 'Table',
        entityId: table.id,
      });
    } catch {
      // Best-effort: the request row and live event already exist.
    }
    return { ok: true, alreadyRequested: false };
  }

  async lookupLoyalty(rawIdentifier: string) {
    const identifier = rawIdentifier.trim();
    if (identifier.length < 3) {
      throw new BadRequestException('Enter a valid mobile number or email address');
    }
    const customer = await this.prisma.customer.findFirst({
      where: {
        OR: [
          { phone: identifier },
          { email: { equals: identifier, mode: 'insensitive' } },
        ],
      },
      include: {
        orders: {
          where: { status: 'PAID' },
          select: { id: true, orderNumber: true, totalAmount: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });
    if (!customer) throw new NotFoundException('No loyalty profile found for this phone or email');

    const points = customer.loyaltyPoints ?? 0;
    const tier = points >= 2000 ? 'PLATINUM' : points >= 500 ? 'GOLD' : 'SILVER';
    const totalSpent = customer.orders.reduce((s, o) => s + Number(o.totalAmount), 0);

    return {
      id: customer.id,
      name: customer.name ?? 'Valued Guest',
      phone: customer.phone,
      email: customer.email,
      loyaltyPoints: points,
      stamps: customer.stamps ?? 0,
      tier,
      visitCount: customer.orders.length,
      totalSpent: Math.round(totalSpent * 100) / 100,
      marketingOptOut: customer.marketingOptOut,
      recentOrders: customer.orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        totalAmount: Number(o.totalAmount),
        createdAt: o.createdAt,
      })),
    };
  }

  async updateLoyaltyConsent(customerId: string, marketingOptOut: boolean) {
    if (!customerId) throw new BadRequestException('Missing customerId');
    return this.prisma.customer.update({
      where: { id: customerId },
      data: { marketingOptOut },
      select: { id: true, marketingOptOut: true },
    });
  }
}
