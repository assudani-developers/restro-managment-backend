import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  createFeedbackSchema,
  type CreateFeedbackDto,
  type SessionUser,
} from '@restrocore/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { FeedbackService } from './feedback.service';

/** Guest side: no account, reached from a QR code or shared link. */
@ApiTags('public')
@Controller('v1/public/branch/:branchId/feedback')
export class PublicFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  place(@Param('branchId') branchId: string) {
    return this.feedback.place(branchId);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post()
  create(
    @Param('branchId') branchId: string,
    @Body(new ZodValidationPipe(createFeedbackSchema)) body: CreateFeedbackDto,
  ) {
    return this.feedback.create(branchId, body);
  }
}

@ApiTags('feedback')
@Controller('v1/feedback')
export class FeedbackController {
  constructor(
    private readonly feedback: FeedbackService,
    private readonly branchAccess: BranchAccessService,
  ) {}

  @Auth('customers.manage')
  @Get()
  async list(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId, user.id);
    return this.feedback.list(branchId);
  }
}
