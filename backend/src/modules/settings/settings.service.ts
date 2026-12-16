import { randomBytes } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import {
  TAX_REGIME_PRESETS,
  type BranchSettingsDto,
  type RestaurantSettingsDto,
  type SessionUser,
} from '@restrocore/types';
import { AuditService } from '../../audit/audit.service';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(restaurantId: string, branchId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
    });
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId },
    });
    if (!restaurant || !branch) {
      throw new NotFoundException('Restaurant or branch not found');
    }
    const { deletePinHash, ...safeRestaurant } = restaurant;
    return {
      restaurant: {
        ...safeRestaurant,
        hasDeletePin: Boolean(deletePinHash),
      },
      branch,
    };
  }

  async setDeletePin(restaurantId: string, actor: SessionUser, pin: string) {
    if (actor.roleName !== 'OWNER' && !actor.isSuperAdmin) {
      throw new ForbiddenException(
        'Only the restaurant owner can create or change the bill delete PIN',
      );
    }
    const clean = (pin ?? '').trim();
    if (clean.length < 4 || clean.length > 32) {
      throw new BadRequestException(
        'Delete PIN / password must be 4 to 32 characters',
      );
    }
    const deletePinHash = await bcrypt.hash(clean, 10);
    await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: { deletePinHash },
    });
    await this.audit.record({
      userId: actor.id,
      action: 'settings.delete_pin_updated',
      entity: 'Restaurant',
      entityId: restaurantId,
    });
    return { ok: true, hasDeletePin: true };
  }

  async updateRestaurant(
    restaurantId: string,
    userId: string,
    dto: RestaurantSettingsDto,
  ) {
    const updated = await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: dto as never,
    });
    await this.audit.record({
      userId,
      action: 'settings.restaurant_updated',
      entity: 'Restaurant',
      entityId: restaurantId,
      metadata: { changes: dto as never },
    });
    return updated;
  }

  async updateBranch(branchId: string, userId: string, dto: BranchSettingsDto) {
    if (
      dto.kioskDineInEnabled !== undefined ||
      dto.kioskTakeawayEnabled !== undefined
    ) {
      const current = await this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { kioskDineInEnabled: true, kioskTakeawayEnabled: true },
      });
      const dineIn = dto.kioskDineInEnabled ?? current?.kioskDineInEnabled;
      const takeaway =
        dto.kioskTakeawayEnabled ?? current?.kioskTakeawayEnabled;
      if (!dineIn && !takeaway) {
        throw new BadRequestException(
          'The kiosk needs at least one of dine-in or takeaway',
        );
      }
    }
    if (dto.printerConnection === 'NETWORK' || dto.printerHost !== undefined) {
      const current = await this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { printerConnection: true, printerHost: true },
      });
      const connection = dto.printerConnection ?? current?.printerConnection;
      const host =
        dto.printerHost !== undefined ? dto.printerHost : current?.printerHost;
      if (connection === 'NETWORK' && !host) {
        throw new BadRequestException(
          'Enter the printer address (IP or host name) for network printing',
        );
      }
    }
    // Picking a new regime without also stating a mode gets that regime's
    // own default (INDIA_GST/EU_VAT/ES_IVA -> inclusive, US_SALES_TAX ->
    // exclusive) — a picker that silently kept the old mode across a
    // regime switch would quietly mis-price every item on that branch.
    const data =
      dto.taxRegime && dto.taxMode === undefined
        ? { ...dto, taxMode: TAX_REGIME_PRESETS[dto.taxRegime].defaultMode }
        : dto;
    const updated = await this.prisma.branch.update({
      where: { id: branchId },
      data,
    });
    await this.audit.record({
      userId,
      action: 'settings.branch_updated',
      entity: 'Branch',
      entityId: branchId,
      metadata: { changes: dto as never },
    });
    return updated;
  }

  /**
   * Kiosk URL credential. 'enable' keeps an existing token (idempotent),
   * 'rotate' replaces it (the old URL stops working immediately — use when a
   * kiosk is lost or the link leaked), 'disable' removes it entirely.
   */
  async setKioskToken(
    branchId: string,
    userId: string,
    action: 'enable' | 'rotate' | 'disable',
  ) {
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: { kioskToken: true },
    });
    if (!branch) throw new NotFoundException('Branch not found');
    const kioskToken =
      action === 'disable'
        ? null
        : action === 'enable' && branch.kioskToken
          ? branch.kioskToken
          : randomBytes(16).toString('hex');
    await this.prisma.branch.update({
      where: { id: branchId },
      data: { kioskToken },
    });
    await this.audit.record({
      userId,
      action: `settings.kiosk_${action}`,
      entity: 'Branch',
      entityId: branchId,
      // Never log the token itself.
      metadata: { enabled: kioskToken !== null },
    });
    return { kioskToken };
  }

  async getBillTemplate(restaurantId: string) {
    const r = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { billTemplate: true, billLockedFields: true },
    });
    if (!r) throw new NotFoundException('Restaurant not found');
    return { template: r.billTemplate ?? null, lockedFields: r.billLockedFields ?? [] };
  }

  async updateBillTemplate(restaurantId: string, userId: string, template: Record<string, unknown>) {
    const current = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { billTemplate: true, billLockedFields: true },
    });
    if (!current) throw new NotFoundException('Restaurant not found');
    const prev = (current.billTemplate as Record<string, unknown> | null) ?? {};
    const merged: Record<string, unknown> = { ...template };
    // Preserve any top-level keys locked by Master Admin.
    for (const lockedKey of current.billLockedFields ?? []) {
      if (lockedKey in prev) merged[lockedKey] = prev[lockedKey];
    }
    const updated = await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: { billTemplate: merged as never },
      select: { billTemplate: true, billLockedFields: true },
    });
    await this.audit.record({
      userId,
      action: 'settings.bill_template_updated',
      entity: 'Restaurant',
      entityId: restaurantId,
      metadata: { paperSize: String(merged.paperSize ?? 'THERMAL_80') },
    });
    return { template: updated.billTemplate, lockedFields: updated.billLockedFields };
  }

  async getQrDesign(restaurantId: string) {
    const r = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { qrDesign: true },
    });
    if (!r) throw new NotFoundException('Restaurant not found');
    return { design: r.qrDesign ?? null };
  }

  async updateQrDesign(
    restaurantId: string,
    userId: string,
    design: Record<string, unknown>,
  ) {
    const updated = await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: { qrDesign: design as never },
      select: { qrDesign: true },
    });
    await this.audit.record({
      userId,
      action: 'settings.qr_design_updated',
      entity: 'Restaurant',
      entityId: restaurantId,
    });
    return { design: updated.qrDesign };
  }

  async generateAiReviewReply(
    restaurantId: string,
    input: { guestName?: string; rating?: number; reviewText?: string; tone?: string },
  ) {
    const r = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { name: true, reviewUrl: true },
    });
    const brand = r?.name ?? 'our property';
    const guest = input.guestName?.trim() || 'Guest';
    const rating = input.rating ?? 5;
    const tone = input.tone ?? 'warm';
    const reviewText = input.reviewText?.trim() ?? '';

    const apiKey = process.env.OPENAI_API_KEY;
    if (apiKey && reviewText) {
      try {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            messages: [
              {
                role: 'system',
                content: `You write concise, ${tone} hospitality review replies for ${brand}. Keep under 60 words.`,
              },
              {
                role: 'user',
                content: `Guest: ${guest}, Rating: ${rating}/5, Review: ${reviewText}`,
              },
            ],
            temperature: 0.7,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const reply = data.choices?.[0]?.message?.content?.trim();
          if (reply) return { reply, source: 'openai' };
        }
      } catch {
        // Fall through to deterministic template
      }
    }

    if (rating >= 4) {
      return {
        source: 'template',
        reply: `Thank you so much, ${guest}, for your wonderful ${rating}-star review of ${brand}! We are thrilled you enjoyed your experience with us and look forward to welcoming you back soon.`,
      };
    }
    return {
      source: 'template',
      reply: `Dear ${guest}, thank you for sharing your honest feedback about ${brand}. We sincerely apologize that your visit fell short of expectations and would love the chance to make it right on your next visit.`,
    };
  }

  async generateWhatsappAiReply(
    restaurantId: string,
    input: { customerName?: string; incomingMessage: string },
  ) {
    const r = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        name: true,
        whatsappAiEnabled: true,
        whatsappAiPrompt: true,
        reviewUrl: true,
      },
    });
    const brand = r?.name ?? 'our restaurant & hotel';
    const customer = input.customerName?.trim() || 'there';
    const msg = input.incomingMessage.trim();

    const apiKey = process.env.OPENAI_API_KEY;
    if (apiKey) {
      try {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            messages: [
              {
                role: 'system',
                content:
                  r?.whatsappAiPrompt?.trim() ||
                  `You are the polite WhatsApp concierge for ${brand}. Answer guest queries concisely in friendly English/Hinglish.`,
              },
              { role: 'user', content: `Customer (${customer}): ${msg}` },
            ],
            temperature: 0.6,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const reply = data.choices?.[0]?.message?.content?.trim();
          if (reply) return { reply, source: 'openai', enabled: r?.whatsappAiEnabled ?? false };
        }
      } catch {
        // Fall through to smart rule-based reply
      }
    }

    const lower = msg.toLowerCase();
    let reply = `Namaste ${customer}! Thank you for messaging ${brand}. How can we assist you today — table booking, room availability, or menu details?`;
    if (lower.includes('menu') || lower.includes('food') || lower.includes('order')) {
      reply = `Namaste ${customer}! Welcome to ${brand}. You can browse our live menu and place orders directly via our digital QR menu or let us know your table/room number and we'll assist right away!`;
    } else if (lower.includes('room') || lower.includes('book') || lower.includes('price') || lower.includes('tariff')) {
      reply = `Namaste ${customer}! Thank you for checking room availability at ${brand}. Please share your check-in & check-out dates and number of guests, and our reception team will confirm the best rate right away.`;
    } else if (lower.includes('wifi') || lower.includes('password')) {
      reply = `Hi ${customer}! For Wi-Fi access at ${brand}, please scan the QR code on your table/room card or ask reception for today's guest password.`;
    } else if (lower.includes('review') || lower.includes('feedback')) {
      reply = `Thank you ${customer}! We'd love your feedback on ${brand}${r?.reviewUrl ? `: ${r.reviewUrl}` : '.'}`;
    }

    return { reply, source: 'template', enabled: r?.whatsappAiEnabled ?? false };
  }

  async listDeletedRecords(branchId: string) {
    const [orders, bookings, rooms, customers] = await Promise.all([
      this.prisma.order.findMany({
        where: { branchId, deletedAt: { not: null } },
        select: { id: true, orderNumber: true, totalAmount: true, deletedAt: true },
        orderBy: { deletedAt: 'desc' },
        take: 50,
      }),
      this.prisma.booking.findMany({
        where: { branchId, deletedAt: { not: null } },
        select: { id: true, code: true, guestName: true, deletedAt: true },
        orderBy: { deletedAt: 'desc' },
        take: 50,
      }),
      this.prisma.room.findMany({
        where: { branchId, deletedAt: { not: null } },
        select: { id: true, number: true, deletedAt: true },
        orderBy: { deletedAt: 'desc' },
        take: 50,
      }),
      this.prisma.customer.findMany({
        where: { branchId, deletedAt: { not: null } },
        select: { id: true, name: true, phone: true, deletedAt: true },
        orderBy: { deletedAt: 'desc' },
        take: 50,
      }),
    ]);
    return { orders, bookings, rooms, customers };
  }

  async restoreDeletedRecord(
    branchId: string,
    userId: string,
    entity: 'order' | 'booking' | 'room' | 'customer',
    id: string,
  ) {
    if (entity === 'order') {
      await this.prisma.order.updateMany({
        where: { id, branchId },
        data: { deletedAt: null, deletedById: null },
      });
    } else if (entity === 'booking') {
      await this.prisma.booking.updateMany({
        where: { id, branchId },
        data: { deletedAt: null, deletedById: null },
      });
    } else if (entity === 'room') {
      await this.prisma.room.updateMany({
        where: { id, branchId },
        data: { deletedAt: null, deletedById: null, isActive: true },
      });
    } else if (entity === 'customer') {
      await this.prisma.customer.updateMany({
        where: { id, branchId },
        data: { deletedAt: null, deletedById: null },
      });
    }
    await this.audit.record({
      userId,
      action: `record.restored.${entity}`,
      entity,
      entityId: id,
    });
    return { ok: true };
  }

  // ---- Multi-GST Profiles & Section Mapping ----
  async getGstProfiles(restaurantId: string) {
    const [restaurant, profiles, mappings] = await Promise.all([
      this.prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: { multiGstEnabled: true },
      }),
      this.prisma.gstProfile.findMany({
        where: { restaurantId },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.gstSectionMapping.findMany({
        where: { restaurantId },
      }),
    ]);
    return {
      multiGstEnabled: restaurant?.multiGstEnabled ?? true,
      profiles,
      mappings,
    };
  }

  async createGstProfile(
    restaurantId: string,
    userId: string,
    dto: {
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
    const profile = await this.prisma.gstProfile.create({
      data: {
        restaurantId,
        name: dto.name.trim(),
        legalName: dto.legalName?.trim() || null,
        gstin: dto.gstin.trim().toUpperCase(),
        address: dto.address?.trim() || null,
        state: dto.state?.trim() || null,
        stateCode: dto.stateCode?.trim() || null,
        invoicePrefix: dto.invoicePrefix?.trim() || 'INV',
        defaultTaxRate: dto.defaultTaxRate ?? 5,
      },
    });
    await this.audit.record({
      userId,
      action: 'gst_profile.created',
      entity: 'GstProfile',
      entityId: profile.id,
      metadata: { gstin: profile.gstin, name: profile.name },
    });
    return profile;
  }

  async updateGstProfile(
    restaurantId: string,
    userId: string,
    id: string,
    dto: {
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
    const existing = await this.prisma.gstProfile.findFirst({
      where: { id, restaurantId },
    });
    if (!existing) throw new NotFoundException('GST profile not found');
    const updated = await this.prisma.gstProfile.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.legalName !== undefined ? { legalName: dto.legalName?.trim() || null } : {}),
        ...(dto.gstin !== undefined ? { gstin: dto.gstin.trim().toUpperCase() } : {}),
        ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
        ...(dto.state !== undefined ? { state: dto.state?.trim() || null } : {}),
        ...(dto.stateCode !== undefined ? { stateCode: dto.stateCode?.trim() || null } : {}),
        ...(dto.invoicePrefix !== undefined ? { invoicePrefix: dto.invoicePrefix?.trim() || 'INV' } : {}),
        ...(dto.defaultTaxRate !== undefined ? { defaultTaxRate: dto.defaultTaxRate } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    await this.audit.record({
      userId,
      action: 'gst_profile.updated',
      entity: 'GstProfile',
      entityId: id,
    });
    return updated;
  }

  async setGstSectionMappings(
    restaurantId: string,
    userId: string,
    mappings: Array<{ section: string; gstProfileId: string | null }>,
  ) {
    for (const m of mappings) {
      if (!m.gstProfileId) {
        await this.prisma.gstSectionMapping.deleteMany({
          where: { restaurantId, section: m.section },
        });
      } else {
        await this.prisma.gstSectionMapping.upsert({
          where: { restaurantId_section: { restaurantId, section: m.section } },
          create: { restaurantId, section: m.section, gstProfileId: m.gstProfileId },
          update: { gstProfileId: m.gstProfileId },
        });
      }
    }
    await this.audit.record({
      userId,
      action: 'gst_mapping.updated',
      entity: 'Restaurant',
      entityId: restaurantId,
      metadata: { mappings },
    });
    return this.getGstProfiles(restaurantId);
  }
}
