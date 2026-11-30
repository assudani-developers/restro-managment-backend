import { Module } from '@nestjs/common';
import { BranchAccessService } from '../../common/services/branch-access.service';
import {
  FeedbackController,
  PublicFeedbackController,
} from './feedback.controller';
import { FeedbackService } from './feedback.service';

@Module({
  controllers: [FeedbackController, PublicFeedbackController],
  providers: [FeedbackService, BranchAccessService],
})
export class FeedbackModule {}
