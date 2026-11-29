import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { SessionUser } from '@restrocore/types';
import { z } from 'zod';
import { AuditAction } from '../../audit/audit-action';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { PaymentsService } from './payments.service';

const configSchema = z.object({
  keyId: z.string().trim().regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, 'That is not a Razorpay key ID'),
  keySecret: z.string().trim().min(10).max(200),
});
const tokenSchema = z.object({ token: z.string().length(64) });
const confirmSchema = tokenSchema.extend({
  razorpayOrderId: z.string().min(8).max(64),
  paymentId: z.string().min(8).max(64),
  signature: z.string().length(64),
});

@ApiTags('payments')
@Controller('v1/payment-gateway')
export class PaymentGatewayController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly branchAccess: BranchAccessService,
  ) {}

  private access(u: SessionUser, branchId: string) {
    return this.branchAccess.assertAccess(u.restaurantId, branchId, u.id);
  }

  @Auth('settings.manage')
  @Get()
  async get(@CurrentUser() u: SessionUser, @Query('branchId') branchId: string) {
    await this.access(u, branchId);
    return this.payments.getConfig(branchId);
  }

  @Auth('settings.manage')
  @AuditAction('payment_gateway.saved', 'Branch')
  @Put()
  async save(
    @CurrentUser() u: SessionUser,
    @Query('branchId') branchId: string,
    @Body(new ZodValidationPipe(configSchema)) body: unknown,
  ) {
    await this.access(u, branchId);
    const dto = body as z.infer<typeof configSchema>;
    return this.payments.saveConfig(branchId, dto.keyId, dto.keySecret);
  }

  @Auth('settings.manage')
  @AuditAction('payment_gateway.removed', 'Branch')
  @Delete()
  async remove(@CurrentUser() u: SessionUser, @Query('branchId') branchId: string) {
    await this.access(u, branchId);
    return this.payments.removeConfig(branchId);
  }
}

// Guest-facing: authorised by the per-order token returned when ordering.
@ApiTags('public')
@Controller('v1/public/pay')
export class PublicPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get(':orderId')
  status(@Param('orderId') orderId: string, @Query('token') token: string) {
    return this.payments.status(orderId, token ?? '');
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post(':orderId/start')
  start(
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(tokenSchema)) body: unknown,
  ) {
    return this.payments.start(orderId, (body as z.infer<typeof tokenSchema>).token);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post(':orderId/confirm')
  confirm(
    @Param('orderId') orderId: string,
    @Body(new ZodValidationPipe(confirmSchema)) body: unknown,
  ) {
    const d = body as z.infer<typeof confirmSchema>;
    return this.payments.confirm(orderId, d.token, d.razorpayOrderId, d.paymentId, d.signature);
  }
}
