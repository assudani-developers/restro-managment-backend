import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
  UsePipes,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import {
  branchSettingsSchema,
  restaurantSettingsSchema,
  type SessionUser,
} from '@restrocore/types';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BranchAccessService } from '../../common/services/branch-access.service';
import {
  assertValidImageSignature,
  imageUploadOptions,
} from '../../common/upload/image-upload.config';
import { SettingsService } from './settings.service';

@ApiTags('settings')
@Controller('v1/settings')
export class SettingsController {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly branchAccess: BranchAccessService,
  ) {}

  @Auth('settings.manage')
  @Get('bill-template')
  getBillTemplate(@CurrentUser() user: SessionUser) {
    return this.settingsService.getBillTemplate(user.restaurantId);
  }

  @Auth('settings.manage')
  @Patch('bill-template')
  updateBillTemplate(
    @CurrentUser() user: SessionUser,
    @Body() body: Record<string, unknown>,
  ) {
    return this.settingsService.updateBillTemplate(user.restaurantId, user.id, body);
  }

  @Auth('settings.manage')
  @Get('qr-design')
  getQrDesign(@CurrentUser() user: SessionUser) {
    return this.settingsService.getQrDesign(user.restaurantId);
  }

  @Auth('settings.manage')
  @Patch('qr-design')
  updateQrDesign(
    @CurrentUser() user: SessionUser,
    @Body() body: Record<string, unknown>,
  ) {
    return this.settingsService.updateQrDesign(user.restaurantId, user.id, body);
  }

  @Auth('settings.manage')
  @Post('ai-review-reply')
  generateAiReviewReply(
    @CurrentUser() user: SessionUser,
    @Body()
    body: { guestName?: string; rating?: number; reviewText?: string; tone?: string },
  ) {
    return this.settingsService.generateAiReviewReply(user.restaurantId, body);
  }

  @Auth()
  @Post('whatsapp-ai-reply')
  generateWhatsappAiReply(
    @CurrentUser() user: SessionUser,
    @Body() body: { customerName?: string; incomingMessage: string },
  ) {
    return this.settingsService.generateWhatsappAiReply(user.restaurantId, body);
  }

  @Auth('settings.manage')
  @Get('deleted-records')
  async listDeletedRecords(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId, user.id);
    return this.settingsService.listDeletedRecords(branchId);
  }

  @Auth('settings.manage')
  @Post('restore-record')
  async restoreDeletedRecord(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Body() body: { entity: 'order' | 'booking' | 'room' | 'customer'; id: string },
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId, user.id);
    return this.settingsService.restoreDeletedRecord(
      branchId,
      user.id,
      body.entity,
      body.id,
    );
  }

  @Auth('settings.manage')
  @Get()
  async get(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId, user.id);
    return this.settingsService.get(user.restaurantId, branchId);
  }

  @Auth('settings.manage')
  @Patch('restaurant')
  @UsePipes(new ZodValidationPipe(restaurantSettingsSchema))
  async updateRestaurant(
    @CurrentUser() user: SessionUser,
    @Body() body: unknown,
  ) {
    return this.settingsService.updateRestaurant(
      user.restaurantId,
      user.id,
      body as never,
    );
  }

  @Auth('settings.manage')
  @Post('restaurant/logo')
  @UseInterceptors(FileInterceptor('file', imageUploadOptions))
  uploadRestaurantLogo(@UploadedFile() file?: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }
    // See menu.controller.ts's uploadItemImage — same rationale for
    // checking the bytes on disk before this URL is saved and served back
    // publicly as the restaurant's branding.
    assertValidImageSignature(file.path);
    return { url: `/api/uploads/${file.filename}` };
  }

  @Auth('settings.manage')
  @Patch('delete-pin')
  async setDeletePin(
    @CurrentUser() user: SessionUser,
    @Body() body: { pin?: string },
  ) {
    return this.settingsService.setDeletePin(
      user.restaurantId,
      user,
      body?.pin ?? '',
    );
  }

  @Auth('settings.manage')
  @Patch('branch')
  @UsePipes(new ZodValidationPipe(branchSettingsSchema))
  async updateBranch(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId, user.id);
    return this.settingsService.updateBranch(branchId, user.id, body as never);
  }

  @Auth('settings.manage')
  @Post('kiosk/:action')
  async setKiosk(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Param('action') action: string,
  ) {
    if (action !== 'enable' && action !== 'rotate' && action !== 'disable') {
      throw new BadRequestException('Unknown kiosk action');
    }
    await this.branchAccess.assertAccess(user.restaurantId, branchId, user.id);
    return this.settingsService.setKioskToken(branchId, user.id, action);
  }

  @Auth('settings.manage')
  @Get('gst-profiles')
  getGstProfiles(@CurrentUser() user: SessionUser) {
    return this.settingsService.getGstProfiles(user.restaurantId);
  }

  @Auth('settings.manage')
  @Post('gst-profiles')
  createGstProfile(
    @CurrentUser() user: SessionUser,
    @Body()
    body: {
      name: string;
      legalName?: string;
      gstin: string;
      address?: string;
      state?: string;
      stateCode?: string;
      invoicePrefix?: string;
      defaultTaxRate?: number;
    },
  ) {
    return this.settingsService.createGstProfile(user.restaurantId, user.id, body);
  }

  @Auth('settings.manage')
  @Patch('gst-profiles/:id')
  updateGstProfile(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      legalName?: string;
      gstin?: string;
      address?: string;
      state?: string;
      stateCode?: string;
      invoicePrefix?: string;
      defaultTaxRate?: number;
      isActive?: boolean;
    },
  ) {
    return this.settingsService.updateGstProfile(user.restaurantId, user.id, id, body);
  }

  @Auth('settings.manage')
  @Patch('gst-mappings')
  setGstMappings(
    @CurrentUser() user: SessionUser,
    @Body() body: { mappings: Array<{ section: string; gstProfileId: string | null }> },
  ) {
    return this.settingsService.setGstSectionMappings(
      user.restaurantId,
      user.id,
      body.mappings ?? [],
    );
  }
}
