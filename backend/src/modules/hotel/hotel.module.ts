import { WhatsappModule } from '../messaging/whatsapp.module';
import { Module } from '@nestjs/common';
import { AuditModule } from '../../audit/audit.module';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { NotificationsModule } from '../../notifications/notifications.module';
import { OrdersModule } from '../orders/orders.module';
import { PublicModule } from '../public/public.module';
import { HotelController, HotelPublicController } from './hotel.controller';
import { IcalController } from './ical.controller';
import { HotelNotifyService } from './hotel-notify.service';
import { HotelEnterpriseService } from './hotel-enterprise.service';
import { HotelPublicService } from './hotel-public.service';
import { HotelResortService } from './hotel-resort.service';
import { HotelService } from './hotel.service';

@Module({
  imports: [AuditModule, OrdersModule, NotificationsModule, PublicModule, WhatsappModule],
  controllers: [HotelController, HotelPublicController, IcalController],
  providers: [HotelService, HotelResortService, HotelNotifyService, HotelPublicService, HotelEnterpriseService, BranchAccessService],
  exports: [HotelService],
})
export class HotelModule {}
