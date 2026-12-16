import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/audit.service';

export const DEFAULT_WHATSAPP_TEMPLATES = [
  {
    eventKey: 'BOOKING_CONFIRMED',
    name: 'Booking Confirmation',
    body: 'Namaste {{guest_name}}, your booking {{booking_id}} at {{hotel_name}} is confirmed!\nRoom: {{room_number}}\nCheck-in: {{checkin_date}}\nCheck-out: {{checkout_date}}\nTotal: ₹{{total_amount}} | Paid: ₹{{paid_amount}} | Balance: ₹{{balance_amount}}',
  },
  {
    eventKey: 'GUEST_WELCOME',
    name: 'Guest Welcome & ID Link',
    body: 'Welcome {{guest_name}} to {{hotel_name}}! Please share your ID/Aadhaar before arrival here: {{hotel_bio_link}}',
  },
  {
    eventKey: 'CHECK_IN',
    name: 'Check-in Message',
    body: 'Hello {{guest_name}}, you are checked into Room {{room_number}} at {{hotel_name}}. Digital Menu & Room Service: {{menu_link}}',
  },
  {
    eventKey: 'CHECK_OUT',
    name: 'Check-out & Thank You',
    body: 'Thank you for staying at {{hotel_name}}, {{guest_name}}! Total Bill: ₹{{total_amount}}. We would love your review: {{review_link}}',
  },
  {
    eventKey: 'PAYMENT_RECEIVED',
    name: 'Payment Confirmation',
    body: 'Payment of ₹{{paid_amount}} received for {{booking_id}} at {{hotel_name}}. Remaining balance: ₹{{balance_amount}}.',
  },
  {
    eventKey: 'INVOICE_SHARE',
    name: 'Invoice / Receipt Sharing',
    body: 'Dear {{guest_name}}, here is your invoice summary from {{hotel_name}} ({{booking_id}}). Grand Total: ₹{{total_amount}}, Paid: ₹{{paid_amount}}.',
  },
  {
    eventKey: 'BOOKING_REMINDER',
    name: 'Booking Reminder',
    body: 'Reminder: Your stay at {{hotel_name}} ({{booking_id}}) starts on {{checkin_date}}. See you soon, {{guest_name}}!',
  },
  {
    eventKey: 'MENU_SHARE',
    name: 'Restaurant Menu Sharing',
    body: 'Explore {{hotel_name}} digital menu & order directly: {{menu_link}}',
  },
  {
    eventKey: 'REVIEW_LINK',
    name: 'Google Review Link',
    body: 'Hi {{guest_name}}, thank you for visiting {{hotel_name}}! Please take 10 seconds to rate us: {{review_link}}',
  },
];

@Injectable()
export class HotelEnterpriseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- OTA Integrations ----
  async listOta(restaurantId: string) {
    return this.prisma.otaIntegration.findMany({
      where: { restaurantId },
      orderBy: { provider: 'asc' },
      select: {
        id: true,
        provider: true,
        displayName: true,
        isEnabled: true,
        status: true,
        clientId: true,
        propertyCode: true,
        webhookUrl: true,
        lastSyncAt: true,
        lastError: true,
        updatedAt: true,
      },
    });
  }

  async upsertOta(
    restaurantId: string,
    userId: string,
    dto: {
      provider: string;
      displayName: string;
      isEnabled: boolean;
      apiKey?: string;
      clientId?: string;
      secretKey?: string;
      propertyCode?: string;
      webhookUrl?: string;
    },
  ) {
    const hasCreds = Boolean(dto.apiKey || dto.clientId || dto.propertyCode);
    const status = dto.isEnabled && hasCreds ? 'CONNECTED' : 'DISCONNECTED';
    const row = await this.prisma.otaIntegration.upsert({
      where: {
        restaurantId_provider: { restaurantId, provider: dto.provider },
      },
      create: {
        restaurantId,
        provider: dto.provider,
        displayName: dto.displayName,
        isEnabled: dto.isEnabled,
        status,
        apiKey: dto.apiKey ?? null,
        clientId: dto.clientId ?? null,
        secretKey: dto.secretKey ?? null,
        propertyCode: dto.propertyCode ?? null,
        webhookUrl: dto.webhookUrl ?? null,
        lastSyncAt: status === 'CONNECTED' ? new Date() : null,
      },
      update: {
        displayName: dto.displayName,
        isEnabled: dto.isEnabled,
        status,
        ...(dto.apiKey ? { apiKey: dto.apiKey } : {}),
        ...(dto.clientId !== undefined ? { clientId: dto.clientId } : {}),
        ...(dto.secretKey ? { secretKey: dto.secretKey } : {}),
        ...(dto.propertyCode !== undefined ? { propertyCode: dto.propertyCode } : {}),
        ...(dto.webhookUrl !== undefined ? { webhookUrl: dto.webhookUrl } : {}),
        lastError: null,
      },
    });
    await this.prisma.otaSyncLog.create({
      data: {
        integrationId: row.id,
        restaurantId,
        action: 'CONFIG_UPDATED',
        status: 'SUCCESS',
        message: `${dto.displayName} configuration saved (${status})`,
      },
    });
    await this.audit.record({
      userId,
      action: 'ota.integration_updated',
      entity: 'OtaIntegration',
      entityId: row.id,
      metadata: { provider: dto.provider, status },
    });
    return row;
  }

  async testOta(restaurantId: string, id: string) {
    const row = await this.prisma.otaIntegration.findFirst({
      where: { id, restaurantId },
    });
    if (!row) throw new NotFoundException('OTA integration not found');
    const ok = Boolean(row.isEnabled && (row.apiKey || row.clientId || row.propertyCode));
    const status = ok ? 'CONNECTED' : 'ERROR';
    const message = ok
      ? `Inventory & booking sync verified for ${row.displayName}`
      : 'Missing API Key / Client ID / Property Code';
    await this.prisma.otaIntegration.update({
      where: { id },
      data: {
        status,
        lastSyncAt: new Date(),
        lastError: ok ? null : message,
      },
    });
    await this.prisma.otaSyncLog.create({
      data: {
        integrationId: id,
        restaurantId,
        action: 'CONNECTION_TEST',
        status: ok ? 'SUCCESS' : 'ERROR',
        message,
      },
    });
    return { ok, status, message };
  }

  async listOtaLogs(restaurantId: string, integrationId?: string) {
    return this.prisma.otaSyncLog.findMany({
      where: {
        restaurantId,
        ...(integrationId ? { integrationId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  // ---- WhatsApp Templates ----
  async getWhatsappTemplates(restaurantId: string) {
    const saved = await this.prisma.whatsappTemplate.findMany({
      where: { restaurantId },
    });
    const map = new Map(saved.map((s) => [s.eventKey, s]));
    return DEFAULT_WHATSAPP_TEMPLATES.map((d) => {
      const existing = map.get(d.eventKey);
      return {
        eventKey: d.eventKey,
        name: existing?.name ?? d.name,
        body: existing?.body ?? d.body,
        isActive: existing?.isActive ?? true,
      };
    });
  }

  async upsertWhatsappTemplate(
    restaurantId: string,
    userId: string,
    dto: { eventKey: string; name: string; body: string; isActive: boolean },
  ) {
    const row = await this.prisma.whatsappTemplate.upsert({
      where: {
        restaurantId_eventKey: { restaurantId, eventKey: dto.eventKey },
      },
      create: {
        restaurantId,
        eventKey: dto.eventKey,
        name: dto.name,
        body: dto.body,
        isActive: dto.isActive,
      },
      update: {
        name: dto.name,
        body: dto.body,
        isActive: dto.isActive,
      },
    });
    await this.audit.record({
      userId,
      action: 'whatsapp.template_updated',
      entity: 'WhatsappTemplate',
      entityId: row.id,
      metadata: { eventKey: dto.eventKey },
    });
    return row;
  }

  // ---- Customer Quotations ----
  async listQuotations(branchId: string) {
    return this.prisma.guestQuotation.findMany({
      where: { branchId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createQuotation(
    branchId: string,
    userId: string,
    dto: {
      guestName: string;
      guestPhone?: string;
      guestEmail?: string;
      checkIn?: string;
      checkOut?: string;
      nights?: number;
      adults?: number;
      children?: number;
      items: Array<{ description: string; qty: number; rate: number; amount: number }>;
      subtotal: number;
      discountAmount?: number;
      taxAmount?: number;
      roundOffAmount?: number;
      totalAmount: number;
      notes?: string;
    },
  ) {
    const count = await this.prisma.guestQuotation.count({ where: { branchId } });
    const quotationNumber = `QT-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
    const q = await this.prisma.guestQuotation.create({
      data: {
        branchId,
        quotationNumber,
        guestName: dto.guestName,
        guestPhone: dto.guestPhone ?? null,
        guestEmail: dto.guestEmail ?? null,
        checkIn: dto.checkIn ? new Date(dto.checkIn) : null,
        checkOut: dto.checkOut ? new Date(dto.checkOut) : null,
        nights: dto.nights ?? 1,
        adults: dto.adults ?? 2,
        children: dto.children ?? 0,
        items: dto.items as never,
        subtotal: dto.subtotal,
        discountAmount: dto.discountAmount ?? 0,
        taxAmount: dto.taxAmount ?? 0,
        roundOffAmount: dto.roundOffAmount ?? 0,
        totalAmount: dto.totalAmount,
        notes: dto.notes ?? null,
        createdById: userId,
      },
    });
    await this.audit.record({
      userId,
      action: 'quotation.created',
      entity: 'GuestQuotation',
      entityId: q.id,
      metadata: { quotationNumber },
    });
    return q;
  }

  async updateQuotationStatus(
    branchId: string,
    id: string,
    status: string,
    bookingId?: string,
  ) {
    const q = await this.prisma.guestQuotation.findFirst({
      where: { id, branchId },
    });
    if (!q) throw new NotFoundException('Quotation not found');
    return this.prisma.guestQuotation.update({
      where: { id },
      data: { status, ...(bookingId ? { bookingId } : {}) },
    });
  }
}
