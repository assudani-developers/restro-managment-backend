import { Body, Controller, Get, Param, Patch, Post, UsePipes } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  publicBranchOrderSchema,
  publicOrderSchema,
  publicRequestSchema,
  type PublicBranchOrderDto,
} from '@restrocore/types';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PublicMenuService } from './public-menu.service';

// Deliberately unauthenticated — this is the customer-facing table-QR menu
// and ordering flow. No @Auth() here on purpose: a guest scanning a table's
// QR code has no account. Only reachable by the opaque per-table qrToken,
// never by a guessable id — see TablesService.rotateQrToken.
@ApiTags('public')
@Controller('v1/public')
export class PublicMenuController {
  constructor(private readonly publicMenuService: PublicMenuService) {}

  @Get('tenant/:slug')
  getTenantBySlug(@Param('slug') slug: string) {
    return this.publicMenuService.getTenantBySlug(slug);
  }

  @Get('menu/:qrToken')
  getMenu(@Param('qrToken') qrToken: string) {
    return this.publicMenuService.getMenuByQrToken(qrToken);
  }

  @Get('branch/:branchId/menu')
  getBranchMenu(@Param('branchId') branchId: string) {
    return this.publicMenuService.getBranchMenu(branchId);
  }

  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('branch/:branchId/order')
  createBranchOrder(
    @Param('branchId') branchId: string,
    @Body(new ZodValidationPipe(publicBranchOrderSchema)) body: unknown,
  ) {
    return this.publicMenuService.createBranchOrder(
      branchId,
      body as PublicBranchOrderDto,
    );
  }

  // Tighter than the app-wide default (300/min) — this is unauthenticated
  // and directly creates kitchen tickets, so it's a more attractive abuse
  // target than an authenticated staff endpoint.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('menu/:qrToken/order')
  @UsePipes(new ZodValidationPipe(publicOrderSchema))
  createOrder(@Param('qrToken') qrToken: string, @Body() body: unknown) {
    const { items, guestName } = body as { items: never; guestName: string };
    return this.publicMenuService.createOrder(qrToken, items, guestName);
  }

  @Get('menu/:qrToken/status')
  getStatus(@Param('qrToken') qrToken: string) {
    return this.publicMenuService.getStatus(qrToken);
  }

  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('menu/:qrToken/request')
  createRequest(@Param('qrToken') qrToken: string, @Body() body: unknown) {
    const parsed = publicRequestSchema.parse(body);
    const note =
      typeof (body as { note?: unknown })?.note === 'string'
        ? (body as { note: string }).note.slice(0, 60)
        : undefined;
    return this.publicMenuService.createRequest(qrToken, parsed.type, note);
  }

  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('loyalty/lookup')
  lookupLoyalty(@Body() body: { identifier?: string }) {
    return this.publicMenuService.lookupLoyalty(body.identifier ?? '');
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Patch('loyalty/consent')
  updateLoyaltyConsent(@Body() body: { customerId?: string; marketingOptOut?: boolean }) {
    return this.publicMenuService.updateLoyaltyConsent(body.customerId ?? '', Boolean(body.marketingOptOut));
  }
}
