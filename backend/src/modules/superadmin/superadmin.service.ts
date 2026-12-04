import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { DEFAULT_MODULES_BY_BUSINESS, DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, STAFF_ROLES, registerSchema, type BusinessType } from '@restrocore/types';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async getPlatformOverview() {
    const [
      totalRestaurants,
      activeRestaurants,
      totalBranches,
      totalOrders,
      totalUsers,
      revenueResult,
    ] = await Promise.all([
      this.prisma.restaurant.count(),
      this.prisma.restaurant.count({ where: { isActive: true } }),
      this.prisma.branch.count(),
      this.prisma.order.count(),
      this.prisma.user.count(),
      this.prisma.order.aggregate({
        _sum: { totalAmount: true },
        where: { status: 'PAID' },
      }),
    ]);

    const totalRevenue = Number(revenueResult._sum.totalAmount ?? 0);

    return {
      totalRestaurants,
      activeRestaurants,
      totalBranches,
      totalOrders,
      totalUsers,
      totalRevenue,
      version: 'v2.0-SaaS',
    };
  }

  async getAllRestaurants() {
    const restaurants = await this.prisma.restaurant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        branches: {
          select: {
            id: true,
            name: true,
            address: true,
            phone: true,
            isActive: true,
            _count: { select: { orders: true } },
          },
        },
        users: {
          where: { isSuperAdmin: false, role: { name: 'OWNER' } },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            isActive: true,
            createdAt: true,
          },
        },
        _count: {
          select: {
            branches: true,
            users: true,
          },
        },
      },
    });

    return restaurants.map((r: any) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      businessType: r.businessType,
      enabledModules: r.enabledModules,
      legalName: r.legalName,
      logoUrl: r.logoUrl,
      currency: r.currency,
      timezone: r.timezone,
      isActive: r.isActive,
      plan: r.plan,
      createdAt: r.createdAt,
      branchesCount: r._count?.branches ?? 0,
      usersCount: r._count?.users ?? 0,
      branches: r.branches,
      owner: r.users?.[0] ?? null,
    }));
  }

  async createRestaurant(dto: {
    restaurantName: string;
    slug?: string;
    legalName?: string;
    currency?: string;
    timezone?: string;
    branchName?: string;
    branchAddress?: string;
    branchPhone?: string;
    gstNumber?: string;
    country?: string;
    tableCount?: number;
    kitchenStations?: string[];
    ownerName: string;
    ownerEmail: string;
    ownerPassword: string;
    ownerPhone?: string;
    plan?: string;
    businessType?: BusinessType;
    enabledModules?: string[];
  }) {
    const restaurantName = typeof dto.restaurantName === 'string' ? dto.restaurantName.trim() : '';
    const branchName = typeof dto.branchName === 'string' ? dto.branchName.trim() : '';
    const ownerName = typeof dto.ownerName === 'string' ? dto.ownerName.trim() : '';
    const ownerEmail = typeof dto.ownerEmail === 'string' ? dto.ownerEmail.trim() : '';
    const registration = registerSchema.safeParse({
      restaurantName,
      branchName,
      ownerName,
      email: ownerEmail,
      password: dto.ownerPassword,
      businessType: dto.businessType ?? 'RESTAURANT',
    });

    if (!registration.success) {
      throw new BadRequestException(
        'Enter a restaurant name, branch name, owner name, valid email, and password of at least 8 characters',
      );
    }

    if (
      dto.tableCount !== undefined &&
      (!Number.isInteger(dto.tableCount) || dto.tableCount < 0 || dto.tableCount > 50)
    ) {
      throw new BadRequestException('Table count must be an integer between 0 and 50');
    }

    const existing = await this.prisma.user.findFirst({
      where: { email: { equals: ownerEmail, mode: 'insensitive' } },
    });
    if (existing) {
      throw new BadRequestException('An account with this email already exists');
    }

    // Ensure permissions are seeded
    for (const permission of PERMISSIONS) {
      await this.prisma.permission.upsert({
        where: { key: permission.key },
        update: {},
        create: permission,
      });
    }
    const allPermissions = await this.prisma.permission.findMany();

    const passwordHash = await bcrypt.hash(dto.ownerPassword, 12);
    const baseSlug = (dto.slug || restaurantName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `property-${Date.now()}`;
    const slugTaken = await this.prisma.restaurant.findUnique({ where: { slug: baseSlug }, select: { id: true } });
    const slug = slugTaken ? `${baseSlug}-${randomBytes(2).toString('hex')}` : baseSlug;

    return this.prisma.$transaction(async (tx) => {
      const restaurant = await tx.restaurant.create({
        data: {
          name: restaurantName,
          slug,
          legalName: dto.legalName?.trim() || null,
          currency: dto.currency || 'INR',
          timezone: dto.timezone || 'Asia/Kolkata',
          plan: dto.plan ?? 'ENTERPRISE',
          businessType: dto.businessType ?? 'RESTAURANT',
          enabledModules: dto.enabledModules ?? [...DEFAULT_MODULES_BY_BUSINESS[dto.businessType ?? 'RESTAURANT']],
          isActive: true,
        },
      });

      const branch = await tx.branch.create({
        data: {
          restaurantId: restaurant.id,
          name: branchName,
          address: dto.branchAddress,
          phone: dto.branchPhone,
          gstNumber: dto.gstNumber,
          country: dto.country || 'IN',
        },
      });

      // Create pre-configured kitchen stations
      if (dto.kitchenStations && (!Array.isArray(dto.kitchenStations) || dto.kitchenStations.length > 20)) {
        throw new BadRequestException('Choose no more than 20 kitchen stations');
      }
      const stations = Array.isArray(dto.kitchenStations)
        ? dto.kitchenStations
            .filter((station): station is string => typeof station === 'string')
            .map((station) => station.trim())
            .filter(Boolean)
        : [];
      for (const stationName of stations) {
        await tx.kitchenStation.create({
          data: {
            branchId: branch.id,
            name: stationName,
          },
        });
      }

      // Create all default roles for this restaurant so staff/billing/kitchen roles work out of the box
      const permByKey = new Map(allPermissions.map((p) => [p.key, p.id]));
      let ownerRoleId = '';
      const roleIds = new Map<string, string>();
      for (const roleName of STAFF_ROLES) {
        const keys = DEFAULT_ROLE_PERMISSIONS[roleName];
        const roleLabel =
          roleName === 'CASHIER'
            ? 'Cashier / Billing'
            : roleName
                .split('_')
                .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
                .join(' ');
        const createdRole = await tx.role.create({
          data: {
            restaurantId: restaurant.id,
            name: roleName,
            label: roleLabel,
            isSystem: roleName === 'OWNER',
            permissions: {
              create: keys
                .map((k) => permByKey.get(k))
                .filter((id): id is string => Boolean(id))
                .map((permissionId) => ({ permissionId })),
            },
          },
        });
        roleIds.set(roleName, createdRole.id);
        if (roleName === 'OWNER') ownerRoleId = createdRole.id;
      }

      // Create owner user
      const owner = await tx.user.create({
        data: {
          restaurantId: restaurant.id,
          roleId: ownerRoleId,
          name: ownerName,
          email: ownerEmail,
          phone: dto.ownerPhone,
          passwordHash,
          branches: { create: { branchId: branch.id } },
        },
      });

      // Auto-create role-wise sub-logins so the outlet can be shared & used immediately
      const resolvedModules =
        dto.enabledModules ?? [...DEFAULT_MODULES_BY_BUSINESS[dto.businessType ?? 'RESTAURANT']];
      const hasHotel =
        dto.businessType === 'HOTEL' ||
        dto.businessType === 'RESORT' ||
        dto.businessType === 'CHAIN' ||
        resolvedModules.includes('rooms');
      const subRoles = hasHotel
        ? (['RECEPTIONIST', 'WAITER', 'KITCHEN', 'CASHIER', 'HOUSEKEEPING'] as const)
        : (['WAITER', 'KITCHEN', 'CASHIER'] as const);
      const subLogins: { role: string; label: string; email: string; password: string }[] = [];
      for (const rName of subRoles) {
        const rId = roleIds.get(rName);
        if (!rId) continue;
        const rawPass = randomBytes(4).toString('hex');
        const subEmail = `${rName.toLowerCase()}@${slug}.morix.hms`;
        const subHash = await bcrypt.hash(rawPass, 12);
        await tx.user.create({
          data: {
            restaurantId: restaurant.id,
            roleId: rId,
            name: `${restaurantName} ${rName.charAt(0) + rName.slice(1).toLowerCase()}`,
            email: subEmail,
            passwordHash: subHash,
            branches: { create: { branchId: branch.id } },
          },
        });
        subLogins.push({
          role: rName,
          label: rName === 'CASHIER' ? 'Cashier / Billing' : rName.charAt(0) + rName.slice(1).toLowerCase(),
          email: subEmail,
          password: rawPass,
        });
      }

      // Create Floor & Tables for ready-to-run operations
      const floor = await tx.floor.create({
        data: {
          branchId: branch.id,
          name: 'Main Dining Floor',
        },
      });

      const count = dto.tableCount ?? 15;
      for (let i = 1; i <= count; i++) {
        const row = Math.floor((i - 1) / 4);
        const col = (i - 1) % 4;
        await tx.table.create({
          data: {
            floorId: floor.id,
            number: String(i),
            name: `Table ${i}`,
            capacity: (i % 3 === 0) ? 6 : 4,
            shape: (i % 3 === 0) ? 'ROUND' : 'SQUARE',
            posX: 30 + col * 90,
            posY: 30 + row * 90,
          },
        });
      }

      return {
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        slug: restaurant.slug,
        businessType: restaurant.businessType,
        branchId: branch.id,
        ownerId: owner.id,
        ownerEmail: owner.email,
        ownerPhone: owner.phone,
        tableCount: count,
        stationsCount: stations.length,
        subLogins,
      };
    });
  }

  async getTenantCrm() {
    const restaurants = await this.prisma.restaurant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        users: {
          where: { isSuperAdmin: false, role: { name: 'OWNER' } },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            isActive: true,
            createdAt: true,
          },
        },
        branches: {
          select: {
            id: true,
            name: true,
            phone: true,
            _count: { select: { orders: true } },
          },
        },
        _count: {
          select: {
            branches: true,
            users: true,
          },
        },
      },
    });

    const crmTenants = await Promise.all(
      restaurants.map(async (r: any) => {
        const orderAgg = await this.prisma.order.aggregate({
          where: { branch: { restaurantId: r.id }, status: 'PAID' },
          _sum: { totalAmount: true },
          _count: { id: true },
        });

        const owner = r.users[0] ?? null;

        return {
          restaurantId: r.id,
          restaurantName: r.name,
          legalName: r.legalName,
          plan: r.plan,
          isActive: r.isActive,
          createdAt: r.createdAt,
          currency: r.currency,
          owner: owner
            ? {
                id: owner.id,
                name: owner.name,
                email: owner.email,
                phone: owner.phone,
                isActive: owner.isActive,
              }
            : null,
          branchesCount: r._count.branches,
          totalOrders: orderAgg._count.id,
          totalGmv: Number(orderAgg._sum.totalAmount ?? 0),
        };
      }),
    );

    return crmTenants;
  }

  async getSubscriptions() {
    const restaurants = await this.prisma.restaurant.findMany({
      select: {
        id: true,
        name: true,
        plan: true,
        isActive: true,
        createdAt: true,
        currency: true,
        users: {
          where: { isSuperAdmin: false, role: { name: 'OWNER' } },
          take: 1,
          select: { name: true, email: true, phone: true },
        },
        _count: { select: { branches: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const PLAN_PRICES: Record<string, number> = {
      STARTER: 49,
      GROWTH: 99,
      ENTERPRISE: 199,
      CUSTOM: 299,
    };

    let totalMrr = 0;
    const items = restaurants.map((r: any) => {
      const price = PLAN_PRICES[r.plan?.toUpperCase()] ?? 199;
      if (r.isActive) totalMrr += price;
      const created = new Date(r.createdAt);
      const nextBilling = new Date(created);
      nextBilling.setMonth(nextBilling.getMonth() + 1);

      return {
        id: r.id,
        restaurantName: r.name,
        plan: r.plan,
        monthlyFee: price,
        currency: 'USD',
        status: r.isActive ? 'ACTIVE' : 'SUSPENDED',
        billingCycle: 'MONTHLY',
        nextBillingDate: nextBilling.toISOString(),
        owner: r.users[0] ?? null,
        branchesCount: r._count.branches,
        createdAt: r.createdAt,
      };
    });

    return {
      totalMrr,
      totalArr: totalMrr * 12,
      activeSubscribers: restaurants.filter((r: any) => r.isActive).length,
      planBreakdown: {
        STARTER: restaurants.filter((r: any) => r.plan === 'STARTER').length,
        GROWTH: restaurants.filter((r: any) => r.plan === 'GROWTH').length,
        ENTERPRISE: restaurants.filter((r: any) => r.plan === 'ENTERPRISE').length,
      },
      subscriptions: items,
    };
  }

  async toggleRestaurantStatus(id: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id },
      include: { branches: { select: { id: true } } },
    });
    if (!restaurant) throw new NotFoundException('Restaurant not found');

    const nextActive = !restaurant.isActive;
    const updated = await this.prisma.restaurant.update({
      where: { id },
      data: { isActive: nextActive },
    });

    // Real-time broadcast: If suspended, alert all active terminal & KDS connections
    for (const b of restaurant.branches) {
      this.realtime.emitToBranch(b.id, 'restaurant:status_changed', {
        restaurantId: id,
        isActive: nextActive,
      });
    }

    return { id: updated.id, isActive: updated.isActive };
  }

  async switchRestaurant(superAdminUserId: string, targetRestaurantId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: superAdminUserId },
    });
    if (!user?.isSuperAdmin) {
      throw new ForbiddenException('Only SaaS SuperAdmin can switch restaurant context');
    }

    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: targetRestaurantId },
      include: { branches: { take: 1, select: { id: true, name: true } } },
    });
    if (!restaurant) throw new NotFoundException('Restaurant not found');

    let defaultBranchId = restaurant.branches[0]?.id ?? null;
    if (!defaultBranchId) {
      const created = await this.addBranch(restaurant.id, { name: 'Main Branch' });
      defaultBranchId = created.id;
    }

    const token = this.jwt.sign({
      sub: user.id,
      impersonatedRestaurantId: restaurant.id,
    });

    return {
      token,
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
      },
      branchId: defaultBranchId,
    };
  }

  async switchBack(superAdminUserId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: superAdminUserId },
    });
    if (!user?.isSuperAdmin) {
      throw new ForbiddenException('Only SaaS SuperAdmin can reset context');
    }

    const token = this.jwt.sign({
      sub: user.id,
    });

    return { token };
  }

  async deleteRestaurant(id: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id },
    });
    if (!restaurant) throw new NotFoundException('Restaurant not found');

    await this.prisma.restaurant.delete({ where: { id } });
    return { ok: true, deletedId: id };
  }

  async getCredentialsBundle(id: string, resetPasswords = false) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id },
      include: {
        roles: true,
        branches: { select: { id: true }, take: 1 },
        users: {
          where: { isActive: true, isSuperAdmin: false },
          include: { role: { select: { name: true, label: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!restaurant) throw new NotFoundException('Restaurant not found');

    let slug = restaurant.slug;
    if (!slug) {
      const baseSlug =
        restaurant.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || `outlet-${Date.now()}`;
      const taken = await this.prisma.restaurant.findUnique({
        where: { slug: baseSlug },
        select: { id: true },
      });
      slug = taken ? `${baseSlug}-${randomBytes(2).toString('hex')}` : baseSlug;
      await this.prisma.restaurant.update({
        where: { id: restaurant.id },
        data: { slug },
      });
    }

    const firstBranchId = restaurant.branches[0]?.id;
    const roleByName = new Map(restaurant.roles.map((r) => [r.name, r]));
    const hasHotel =
      restaurant.businessType === 'HOTEL' ||
      restaurant.businessType === 'RESORT' ||
      restaurant.businessType === 'CHAIN' ||
      restaurant.enabledModules.includes('rooms');

    const entries: { role: string; label: string; name: string; email: string; password?: string }[] = [];

    if (resetPasswords && firstBranchId) {
      const expected = hasHotel
        ? ['RECEPTIONIST', 'WAITER', 'KITCHEN', 'CASHIER', 'HOUSEKEEPING']
        : ['WAITER', 'KITCHEN', 'CASHIER'];
      for (const rName of expected) {
        const already = restaurant.users.some((u) => u.role?.name === rName);
        const roleRow = roleByName.get(rName);
        if (!already && roleRow) {
          const rawPass = randomBytes(4).toString('hex');
          const subEmail = `${rName.toLowerCase()}@${slug}.morix.hms`;
          const clash = await this.prisma.user.findFirst({ where: { restaurantId: restaurant.id, email: subEmail } });
          if (!clash) {
            const u = await this.prisma.user.create({
              data: {
                restaurantId: restaurant.id,
                roleId: roleRow.id,
                name: `${restaurant.name} ${roleRow.label}`,
                email: subEmail,
                passwordHash: await bcrypt.hash(rawPass, 12),
                branches: { create: { branchId: firstBranchId } },
              },
              include: { role: { select: { name: true, label: true } } },
            });
            restaurant.users.push(u);
          }
        }
      }
    }

    for (const u of restaurant.users) {
      let plainPassword: string | undefined;
      if (resetPasswords) {
        plainPassword = randomBytes(4).toString('hex');
        await this.prisma.user.update({
          where: { id: u.id },
          data: { passwordHash: await bcrypt.hash(plainPassword, 12) },
        });
      }
      entries.push({
        role: u.role?.name ?? 'STAFF',
        label: u.role?.label ?? 'Staff',
        name: u.name,
        email: u.email ?? '',
        ...(plainPassword ? { password: plainPassword } : {}),
      });
    }

    return {
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      slug,
      businessType: restaurant.businessType,
      plan: restaurant.plan,
      subdomainUrl: `https://${slug}.hms.morihix.com`,
      resetPasswords,
      users: entries,
    };
  }

  async listAllUsers(search?: string, restaurantId?: string) {
    const q = search?.trim();
    const users = await this.prisma.user.findMany({
      where: {
        isSuperAdmin: false,
        ...(restaurantId ? { restaurantId } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
                { phone: { contains: q, mode: 'insensitive' } },
                { restaurant: { name: { contains: q, mode: 'insensitive' } } },
                { role: { label: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
        createdAt: true,
        role: { select: { id: true, name: true, label: true } },
        restaurant: { select: { id: true, name: true, slug: true, businessType: true } },
      },
      orderBy: [{ restaurant: { name: 'asc' } }, { createdAt: 'asc' }],
      take: 1000,
    });
    return users;
  }

  async updateUserCredentials(
    userId: string,
    dto: { name?: string; email?: string; phone?: string | null; password?: string; isActive?: boolean },
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.isSuperAdmin) throw new NotFoundException('User not found');

    const nextEmail = dto.email?.trim().toLowerCase();
    if (nextEmail && nextEmail !== user.email) {
      const clash = await this.prisma.user.findFirst({
        where: { restaurantId: user.restaurantId, email: nextEmail, id: { not: userId } },
      });
      if (clash) throw new ConflictException('That email/login ID is already used in this outlet');
    }

    if (dto.password && dto.password.trim().length < 6) {
      throw new BadRequestException('Password must be at least 6 characters');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name?.trim() ? { name: dto.name.trim() } : {}),
        ...(nextEmail ? { email: nextEmail } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone?.trim() || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.password?.trim() ? { passwordHash: await bcrypt.hash(dto.password.trim(), 12) } : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
        role: { select: { name: true, label: true } },
        restaurant: { select: { id: true, name: true, slug: true } },
      },
    });
    return updated;
  }

  // In-memory or persisted platform config
  private platformConfig = {
    platformName: 'Morihix HMS',
    maintenanceMode: false,
    announcement: 'Morihix HMS is live. All POS, KDS & QR systems are operational.',
    supportEmail: 'support@restrocore.com',
    supportPhone: '+91 80000 12345',
    allowRegistration: true,
    planPrices: {
      STARTER: 49,
      GROWTH: 99,
      ENTERPRISE: 199,
    },
  };

  getPlatformConfig() {
    return this.platformConfig;
  }

  updatePlatformConfig(dto: any) {
    this.platformConfig = { ...this.platformConfig, ...dto };
    return this.platformConfig;
  }

  async updateRestaurant(
    id: string,
    dto: {
      name?: string;
      legalName?: string;
      plan?: string;
      currency?: string;
      timezone?: string;
      upiVpa?: string;
      upiPayeeName?: string;
      isActive?: boolean;
      businessType?: BusinessType;
      enabledModules?: string[];
    },
  ) {
    const restaurant = await this.prisma.restaurant.findUnique({ where: { id } });
    if (!restaurant) throw new NotFoundException('Restaurant not found');

    const updated = await this.prisma.restaurant.update({
      where: { id },
      data: {
        ...(dto.name ? { name: dto.name } : {}),
        ...(dto.legalName !== undefined ? { legalName: dto.legalName } : {}),
        ...(dto.plan ? { plan: dto.plan } : {}),
        ...(dto.currency ? { currency: dto.currency } : {}),
        ...(dto.timezone ? { timezone: dto.timezone } : {}),
        ...(dto.upiVpa !== undefined ? { upiVpa: dto.upiVpa } : {}),
        ...(dto.upiPayeeName !== undefined ? { upiPayeeName: dto.upiPayeeName } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.businessType ? { businessType: dto.businessType } : {}),
        ...(dto.enabledModules ? { enabledModules: dto.enabledModules } : {}),
      },
    });
    this.realtime.emitToRestaurant(id, 'hotel.settings', {});
    return updated;
  }

  async addBranch(
    restaurantId: string,
    dto: {
      name: string;
      address?: string;
      phone?: string;
      gstNumber?: string;
    },
  ) {
    const restaurant = await this.prisma.restaurant.findUnique({ where: { id: restaurantId } });
    if (!restaurant) throw new NotFoundException('Restaurant not found');

    return this.prisma.$transaction(async (tx) => {
      const branch = await tx.branch.create({
        data: {
          restaurantId,
          name: dto.name,
          address: dto.address,
          phone: dto.phone,
          gstNumber: dto.gstNumber,
          country: restaurant.currency === 'INR' ? 'IN' : 'US',
        },
      });

      // Create default floor and tables
      const floor = await tx.floor.create({
        data: {
          branchId: branch.id,
          name: 'Ground Floor',
        },
      });

      for (let i = 1; i <= 15; i++) {
        await tx.table.create({
          data: {
            floorId: floor.id,
            number: String(i),
            name: `Table ${i}`,
            capacity: 4,
            shape: 'SQUARE',
            posX: 30 + ((i - 1) % 5) * 90,
            posY: 30 + Math.floor((i - 1) / 5) * 90,
          },
        });
      }

      await tx.kitchenStation.create({
        data: {
          branchId: branch.id,
          name: 'Main Kitchen',
        },
      });

      return branch;
    });
  }

  async updateBranch(
    branchId: string,
    dto: {
      name?: string;
      address?: string;
      phone?: string;
      gstNumber?: string;
      isActive?: boolean;
    },
  ) {
    const branch = await this.prisma.branch.findUnique({ where: { id: branchId } });
    if (!branch) throw new NotFoundException('Branch not found');

    const updated = await this.prisma.branch.update({
      where: { id: branchId },
      data: {
        ...(dto.name ? { name: dto.name } : {}),
        ...(dto.address !== undefined ? { address: dto.address } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.gstNumber !== undefined ? { gstNumber: dto.gstNumber } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    return updated;
  }

  async updateOwner(
    restaurantId: string,
    dto: {
      name?: string;
      email?: string;
      phone?: string;
      password?: string;
    },
  ) {
    const owner = await this.prisma.user.findFirst({
      where: { restaurantId, isSuperAdmin: false, role: { name: 'OWNER' } },
    });
    if (!owner) throw new NotFoundException('Owner user not found for this restaurant');

    const data: any = {};
    if (dto.name) data.name = dto.name;
    if (dto.email) data.email = dto.email;
    if (dto.phone !== undefined) data.phone = dto.phone;
    if (dto.password) {
      data.passwordHash = await bcrypt.hash(dto.password, 12);
    }

    const updated = await this.prisma.user.update({
      where: { id: owner.id },
      data,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
      },
    });

    return updated;
  }

  async updateBillTemplate(
    restaurantId: string,
    dto: { template?: Record<string, unknown>; lockedFields?: string[] },
  ) {
    const r = await this.prisma.restaurant.findUnique({ where: { id: restaurantId } });
    if (!r) throw new NotFoundException('Restaurant not found');
    const updated = await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: {
        ...(dto.template !== undefined ? { billTemplate: dto.template as never } : {}),
        ...(dto.lockedFields !== undefined ? { billLockedFields: dto.lockedFields } : {}),
      },
      select: { billTemplate: true, billLockedFields: true },
    });
    return { template: updated.billTemplate, lockedFields: updated.billLockedFields };
  }

  /** Creates the DRD demo client THAR HOTEL (3 floors, 30 rooms, 15 tables, 50m geo-fence) idempotently. */
  async createDemoTharHotel() {
    const existing = await this.prisma.restaurant.findUnique({
      where: { slug: 'thar-hotel' },
      include: { branches: { select: { id: true }, take: 1 } },
    });
    if (existing) {
      return {
        alreadyExists: true,
        restaurantId: existing.id,
        restaurantName: existing.name,
        slug: existing.slug,
        branchId: existing.branches[0]?.id ?? null,
        ownerEmail: 'owner@tharhotel.demo',
      };
    }

    const created = await this.createRestaurant({
      restaurantName: 'THAR HOTEL',
      slug: 'thar-hotel',
      legalName: 'Thar Hospitality Pvt Ltd',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      branchName: 'Jaisalmer Flagship',
      branchAddress: 'Sam Road, Jaisalmer, Rajasthan',
      branchPhone: '+91 98290 00001',
      gstNumber: '08AABCT1234F1Z5',
      country: 'IN',
      tableCount: 15,
      kitchenStations: ['Main Kitchen', 'Tandoor & Grill', 'Beverages & Bar'],
      ownerName: 'Thar Hotel Malik',
      ownerEmail: 'owner@tharhotel.demo',
      ownerPassword: 'TharHotel@2026',
      ownerPhone: '+91 98290 00001',
      plan: 'ENTERPRISE',
      businessType: 'HOTEL',
      enabledModules: [
        'pos', 'tables', 'kds', 'qrMenu', 'reservations', 'delivery',
        'rooms', 'bookings', 'housekeeping', 'roomService', 'inventory', 'accounting',
      ],
    });

    await this.prisma.branch.update({
      where: { id: created.branchId },
      data: {
        geofenceEnabled: true,
        geofenceRadiusM: 50,
        latitude: 26.9157,
        longitude: 70.9083,
        wifiName: 'THAR_GUEST_WIFI',
        wifiPassword: 'Thar@Guest2026',
      },
    });

    const categories = await Promise.all([
      this.prisma.roomCategory.create({
        data: { branchId: created.branchId, name: 'Standard', code: 'STD', baseRate: 2500, extraGuestRate: 500, bedType: 'DOUBLE', amenities: ['AC', 'Wi-Fi', 'TV'] },
      }),
      this.prisma.roomCategory.create({
        data: { branchId: created.branchId, name: 'Deluxe', code: 'DLX', baseRate: 4200, extraGuestRate: 800, bedType: 'KING', amenities: ['AC', 'Wi-Fi', 'Breakfast', 'Balcony'] },
      }),
      this.prisma.roomCategory.create({
        data: { branchId: created.branchId, name: 'Royal Suite', code: 'STE', baseRate: 7500, extraGuestRate: 1200, bedType: 'SUITE', amenities: ['AC', 'Wi-Fi', 'Breakfast', 'Bathtub', 'Desert View'] },
      }),
    ]);

    const floorNames = ['Ground Floor', '1st Floor', '2nd Floor'];
    const roomRows = Array.from({ length: 30 }, (_, idx) => {
      const floorIdx = Math.floor(idx / 10);
      const numInFloor = (idx % 10) + 1;
      const number = floorIdx === 0 ? `G-${String(numInFloor).padStart(2, '0')}` : `${floorIdx}${String(numInFloor).padStart(2, '0')}`;
      const cat = categories[floorIdx] ?? categories[0];
      return {
        branchId: created.branchId,
        categoryId: cat.id,
        number,
        floorLabel: floorNames[floorIdx],
        qrToken: `thar-rm-${randomBytes(8).toString('hex')}`,
      };
    });
    await this.prisma.room.createMany({ data: roomRows });

    return {
      alreadyExists: false,
      ...created,
      slug: 'thar-hotel',
      roomsCount: 30,
      ownerPassword: 'TharHotel@2026',
    };
  }
}
