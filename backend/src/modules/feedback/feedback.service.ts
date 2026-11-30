import { Injectable, NotFoundException } from '@nestjs/common';
import type { CreateFeedbackDto } from '@restrocore/types';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class FeedbackService {
  constructor(private readonly prisma: PrismaService) {}

  /** What a guest may see before submitting: just where they are. */
  async place(branchId: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: { name: true, restaurant: { select: { name: true } } },
    });
    if (!branch) throw new NotFoundException('This feedback link is not valid');
    return { branch: branch.name, restaurant: branch.restaurant.name };
  }

  async create(branchId: string, dto: CreateFeedbackDto) {
    await this.place(branchId);
    await this.prisma.feedback.create({ data: { ...dto, branchId } });
    return { ok: true };
  }

  async list(branchId: string) {
    const [items, groups] = await Promise.all([
      this.prisma.feedback.findMany({
        where: { branchId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      this.prisma.feedback.groupBy({
        by: ['rating'],
        where: { branchId },
        _count: { _all: true },
      }),
    ]);
    const counts = [1, 2, 3, 4, 5].map(
      (r) => groups.find((g) => g.rating === r)?._count._all ?? 0,
    );
    const total = counts.reduce((a, b) => a + b, 0);
    const average = total
      ? counts.reduce((sum, n, i) => sum + n * (i + 1), 0) / total
      : 0;
    return { items, counts, total, average: Math.round(average * 10) / 10 };
  }
}
