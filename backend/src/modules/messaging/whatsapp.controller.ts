import { Body, Controller, Delete, Get, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '@restrocore/types';
import { z } from 'zod';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { WhatsappService } from './whatsapp.service';

const configSchema = z.object({
  phoneNumberId: z.string().trim().regex(/^\d{5,30}$/, 'Phone number ID is the number shown by Meta'),
  token: z.string().trim().min(20).max(1000).optional(),
  language: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/, 'Use a code like en or en_US'),
  sendBills: z.boolean(),
});
const testSchema = z.object({ to: z.string().trim().min(8).max(20) });

@ApiTags('messaging')
@Controller('v1/messaging/whatsapp')
export class WhatsappController {
  constructor(
    private readonly whatsapp: WhatsappService,
    private readonly branchAccess: BranchAccessService,
  ) {}

  private check(user: SessionUser, branchId: string) {
    return this.branchAccess.assertAccess(user.restaurantId, branchId, user.id);
  }

  @Auth('settings.manage')
  @Get()
  async get(@CurrentUser() user: SessionUser, @Query('branchId') branchId: string) {
    await this.check(user, branchId);
    return this.whatsapp.getConfig(branchId);
  }

  @Auth('settings.manage')
  @Put()
  async save(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Body(new ZodValidationPipe(configSchema)) body: z.infer<typeof configSchema>,
  ) {
    await this.check(user, branchId);
    return this.whatsapp.saveConfig(branchId, body);
  }

  @Auth('settings.manage')
  @Delete()
  async remove(@CurrentUser() user: SessionUser, @Query('branchId') branchId: string) {
    await this.check(user, branchId);
    return this.whatsapp.removeConfig(branchId);
  }

  // Meta's built-in sample template, to prove the token and number work.
  @Auth('settings.manage')
  @Post('test')
  async test(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Body(new ZodValidationPipe(testSchema)) body: z.infer<typeof testSchema>,
  ) {
    await this.check(user, branchId);
    return this.whatsapp.send(branchId, body.to, 'hello_world', [], 'en_US');
  }
}
