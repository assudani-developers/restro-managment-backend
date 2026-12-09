import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

// Phase 1 tenancy check: a branch belongs to exactly one restaurant, and a
// user belongs to exactly one restaurant — this confirms the branchId a
// request references actually belongs to the caller's restaurant. It does
@Injectable()
export class BranchAccessService {
  private readonly accessCache = new Map<string, number>();

  constructor(private readonly prisma: PrismaService) {}

  async assertAccess(restaurantId: string, branchId: string, userId?: string): Promise<void> {
    const cacheKey = `${restaurantId}:${branchId}:${userId ?? ''}`;
    const expiresAt = this.accessCache.get(cacheKey);
    if (expiresAt && expiresAt > Date.now()) return;

    const [branch, user] = await Promise.all([
      this.prisma.branch.findFirst({
        where: { id: branchId, restaurantId },
        select: { id: true },
      }),
      userId
        ? this.prisma.user.findUnique({
            where: { id: userId },
            select: {
              isSuperAdmin: true,
              role: { select: { name: true, isSystem: true } },
              branches: { where: { branchId }, select: { branchId: true } },
            },
          })
        : Promise.resolve(null),
    ]);

    if (!branch) {
      throw new ForbiddenException('Branch not found or not accessible');
    }
    if (userId) {
      if (!user) throw new ForbiddenException('User not found');
      if (
        !user.isSuperAdmin &&
        !(user.role.isSystem && user.role.name === 'OWNER') &&
        user.branches.length === 0
      ) {
        throw new ForbiddenException('You are not assigned to this branch');
      }
    }

    if (this.accessCache.size > 1000) this.accessCache.clear();
    this.accessCache.set(cacheKey, Date.now() + 30_000);
  }
}
