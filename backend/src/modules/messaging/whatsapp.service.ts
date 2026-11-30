import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { decryptSecret, encryptSecret } from '../payments/payment-crypto';
import { templateName, templatePayload, toWhatsappNumber } from './whatsapp';

const GRAPH = 'https://graph.facebook.com/v21.0';

export interface SendResult {
  ok: boolean;
  error?: string;
}

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getConfig(branchId: string) {
    const row = await this.prisma.whatsappSettings.findUnique({ where: { branchId } });
    return {
      configured: !!row,
      phoneNumberId: row?.phoneNumberId ?? '',
      language: row?.language ?? 'en',
      sendBills: row?.sendBills ?? false,
    };
  }

  async saveConfig(
    branchId: string,
    dto: { phoneNumberId: string; token?: string; language: string; sendBills: boolean },
  ) {
    const { token, ...rest } = dto;
    const existing = await this.prisma.whatsappSettings.findUnique({ where: { branchId } });
    if (!existing && !token) throw new BadRequestException('Enter the access token');
    const tokenEnc = token ? encryptSecret(token, process.env.JWT_SECRET!) : existing!.tokenEnc;
    await this.prisma.whatsappSettings.upsert({
      where: { branchId },
      create: { branchId, ...rest, tokenEnc },
      update: { ...rest, tokenEnc },
    });
    return this.getConfig(branchId);
  }

  async removeConfig(branchId: string) {
    await this.prisma.whatsappSettings.deleteMany({ where: { branchId } });
    return this.getConfig(branchId);
  }

  isConfigured(branchId: string) {
    return this.prisma.whatsappSettings.findUnique({ where: { branchId } }).then((row) => !!row);
  }

  /** Never throws: a message must not break a booking or a payment. */
  async send(
    branchId: string,
    to: string,
    template: string,
    params: string[],
    language?: string,
  ): Promise<SendResult> {
    try {
      const row = await this.prisma.whatsappSettings.findUnique({ where: { branchId } });
      if (!row) return { ok: false, error: 'WhatsApp is not set up' };
      const number = toWhatsappNumber(to);
      if (!number) return { ok: false, error: 'Not a phone number' };
      const res = await fetch(`${GRAPH}/${encodeURIComponent(row.phoneNumberId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${decryptSecret(row.tokenEnc, process.env.JWT_SECRET!)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(templatePayload(number, template, language ?? row.language, params)),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return { ok: true };
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return { ok: false, error: body?.error?.message ?? `WhatsApp replied ${res.status}` };
    } catch (err) {
      this.logger.warn(`WhatsApp send failed: ${String(err)}`);
      return { ok: false, error: 'Could not reach WhatsApp (no internet?)' };
    }
  }

  /** Bill summary after payment, template morihix_bill: restaurant, order, amount. */
  async sendBill(branchId: string, orderId: string) {
    try {
      const row = await this.prisma.whatsappSettings.findUnique({ where: { branchId } });
      if (!row?.sendBills) return;
      const order = await this.prisma.order.findFirst({
        where: { id: orderId, branchId },
        include: { customer: true, branch: { include: { restaurant: true } } },
      });
      const phone = order?.customer?.phone ?? order?.deliveryPhone;
      if (!order || !phone) return;
      const result = await this.send(branchId, phone, templateName('bill'), [
        order.branch.restaurant.name,
        order.orderNumber,
        `${order.branch.restaurant.currency} ${Number(order.totalAmount).toFixed(2)}`,
      ]);
      await this.prisma.guestNotificationLog.create({
        data: {
          branchId,
          trigger: 'BILL',
          channel: 'WHATSAPP',
          recipient: phone,
          body: `Bill ${order.orderNumber} from ${order.branch.restaurant.name}: ${Number(order.totalAmount).toFixed(2)}`,
          status: result.ok ? 'SENT' : 'FAILED',
          error: result.error ?? null,
        },
      });
    } catch (err) {
      this.logger.warn(`WhatsApp bill not sent: ${String(err)}`);
    }
  }
}
