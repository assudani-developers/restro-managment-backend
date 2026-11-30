import { Body, Controller, ForbiddenException, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { SessionUser } from '@restrocore/types';
import { z } from 'zod';
import { Auth } from '../common/decorators/auth.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { recentErrors, recordError } from './error-log';

const reportSchema = z.object({
  message: z.string().min(1).max(500),
  where: z.string().max(200).default(''),
  stack: z.string().max(2000).optional(),
});

@ApiTags('monitoring')
@Controller('v1/monitor')
export class MonitoringController {
  // Open on purpose: a crash on the login or a guest page must be reportable.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('client-error')
  report(@Body(new ZodValidationPipe(reportSchema)) body: z.infer<typeof reportSchema>) {
    recordError({ source: 'browser', ...body });
    return { ok: true };
  }

  // Covers every restaurant on the server, so platform admins only.
  @Auth()
  @Get('errors')
  errors(@CurrentUser() user: SessionUser) {
    if (!user.isSuperAdmin) throw new ForbiddenException('Platform admins only');
    return recentErrors();
  }
}
