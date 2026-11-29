import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { OrdersModule } from '../orders/orders.module';
import { PaymentGatewayController, PublicPaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [OrdersModule, AuditModule],
  controllers: [PaymentGatewayController, PublicPaymentsController],
  providers: [PaymentsService, BranchAccessService],
})
export class PaymentsModule {}
