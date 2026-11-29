import { Controller, Get, Header, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '@restrocore/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { localDate } from '../../common/time';
import { PrismaService } from '../../prisma/prisma.service';
import { safeEqual, sign } from '../payments/payment-crypto';
import { soldOutRanges, toIcal } from './ical';

const feedToken = (categoryId: string) => sign(`ical:${categoryId}`, process.env.JWT_SECRET!);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Calendar feeds that booking sites import to stop double booking. */
@ApiTags('hotel')
@Controller('v1')
export class IcalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: BranchAccessService,
  ) {}

  @Auth('hotel.setup')
  @Get('hotel/ical-links')
  async links(@CurrentUser() u: SessionUser, @Query('branchId') branchId: string) {
    await this.access.assertAccess(u.restaurantId, branchId, u.id);
    const categories = await this.prisma.roomCategory.findMany({
      where: { branchId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return categories.map((c) => ({
      id: c.id,
      name: c.name,
      path: `/api/v1/public/ical/${c.id}?token=${feedToken(c.id)}`,
    }));
  }

  @Get('public/ical/:categoryId')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  async feed(@Param('categoryId') categoryId: string, @Query('token') token: string) {
    if (!safeEqual(feedToken(categoryId), token ?? '')) {
      throw new NotFoundException('Calendar not found');
    }
    const category = await this.prisma.roomCategory.findUnique({
      where: { id: categoryId },
      include: { branch: { include: { restaurant: { select: { timezone: true } } } } },
    });
    if (!category) throw new NotFoundException('Calendar not found');
    const today = localDate(new Date(), category.branch.restaurant.timezone);
    const [rooms, bookings] = await Promise.all([
      this.prisma.room.count({ where: { categoryId, isActive: true, status: { not: 'MAINTENANCE' } } }),
      this.prisma.booking.findMany({
        where: {
          categoryId,
          status: { in: ['CONFIRMED', 'CHECKED_IN'] },
          checkOut: { gt: new Date(`${today}T00:00:00Z`) },
        },
        select: { checkIn: true, checkOut: true },
      }),
    ]);
    const stays = bookings.map((b) => ({ checkIn: isoDay(b.checkIn), checkOut: isoDay(b.checkOut) }));
    return toIcal(categoryId, soldOutRanges(stays, rooms, today, 365));
  }
}
