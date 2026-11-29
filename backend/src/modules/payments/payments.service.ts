import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { decryptSecret, encryptSecret, payToken, safeEqual, sign } from './payment-crypto';

const RAZORPAY = 'https://api.razorpay.com/v1';
const METHODS: Record<string, 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'WALLET'> = {
  upi: 'UPI',
  card: 'CARD',
  emi: 'CARD',
  netbanking: 'BANK_TRANSFER',
  wallet: 'WALLET',
};

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
  ) {}

  // --- Owner settings ------------------------------------------------------

  async getConfig(branchId: string) {
    const row = await this.prisma.paymentGateway.findUnique({ where: { branchId } });
    return { configured: !!row, keyId: row?.keyId ?? null };
  }

  async saveConfig(branchId: string, keyId: string, keySecret: string) {
    const data = { keyId, secretEnc: encryptSecret(keySecret, process.env.JWT_SECRET!) };
    await this.prisma.paymentGateway.upsert({
      where: { branchId },
      create: { branchId, ...data },
      update: data,
    });
    return this.getConfig(branchId);
  }

  async removeConfig(branchId: string) {
    await this.prisma.paymentGateway.deleteMany({ where: { branchId } });
    return this.getConfig(branchId);
  }

  // --- Guest payment -------------------------------------------------------

  async status(orderId: string, token: string) {
    const order = await this.guestOrder(orderId, token);
    const gateway = await this.prisma.paymentGateway.findUnique({
      where: { branchId: order.branchId },
    });
    const bill =
      order.status === 'CANCELLED'
        ? null
        : await this.orders.previewBill(order.branchId, orderId, {} as never);
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      acceptance: order.acceptance,
      balanceDue: bill?.balanceDue ?? 0,
      // Pay only after staff accept, so a declined order is never charged.
      canPayOnline:
        !!gateway &&
        order.status === 'OPEN' &&
        order.acceptance !== 'PENDING' &&
        order.acceptance !== 'REJECTED' &&
        (bill?.balanceDue ?? 0) > 0,
    };
  }

  async start(orderId: string, token: string) {
    const state = await this.status(orderId, token);
    if (!state.canPayOnline) {
      throw new BadRequestException('This order cannot be paid online right now');
    }
    const order = await this.guestOrder(orderId, token);
    const gateway = await this.gateway(order.branchId);
    const branch = await this.prisma.branch.findUniqueOrThrow({
      where: { id: order.branchId },
      include: { restaurant: true },
    });
    const amount = Math.round(state.balanceDue * 100);
    const created = await this.razorpay<{ id: string }>(gateway, '/orders', {
      amount,
      currency: branch.restaurant.currency,
      receipt: orderId,
    });
    return {
      keyId: gateway.keyId,
      razorpayOrderId: created.id,
      amount,
      currency: branch.restaurant.currency,
      name: branch.restaurant.name,
    };
  }

  async confirm(
    orderId: string,
    token: string,
    razorpayOrderId: string,
    paymentId: string,
    signature: string,
  ) {
    const order = await this.guestOrder(orderId, token);
    const gateway = await this.gateway(order.branchId);
    if (!safeEqual(sign(`${razorpayOrderId}|${paymentId}`, gateway.secret), signature)) {
      throw new BadRequestException('Payment could not be verified');
    }
    // The signature only proves the pair is genuine; check it was for THIS order.
    const remoteOrder = await this.razorpay<{ receipt: string }>(
      gateway,
      `/orders/${encodeURIComponent(razorpayOrderId)}`,
    );
    if (remoteOrder.receipt !== orderId) {
      throw new BadRequestException('Payment belongs to a different order');
    }
    let payment = await this.razorpay<{
      order_id: string;
      status: string;
      amount: number;
      currency: string;
      method: string;
    }>(gateway, `/payments/${encodeURIComponent(paymentId)}`);
    if (payment.order_id !== razorpayOrderId) {
      throw new BadRequestException('Payment could not be verified');
    }
    if (payment.status === 'authorized') {
      payment = await this.razorpay(gateway, `/payments/${encodeURIComponent(paymentId)}/capture`, {
        amount: payment.amount,
        currency: payment.currency,
      });
    }
    if (payment.status !== 'captured') {
      throw new BadRequestException('Payment is not complete yet');
    }

    const recorded = await this.prisma.payment.findFirst({
      where: { orderId, reference: paymentId },
    });
    if (recorded) return { ok: true };

    const bill = await this.orders.previewBill(order.branchId, orderId, {} as never);
    const amount = Math.min(payment.amount / 100, bill.balanceDue);
    if (order.status !== 'OPEN' || amount <= 0) {
      this.logger.error(
        `Online payment ${paymentId} received for settled order ${order.orderNumber}; refund needed`,
      );
      throw new ConflictException('This bill is already settled. Please ask staff for a refund.');
    }
    await this.orders.checkout(order.branchId, orderId, order.createdById, {
      payments: [{ method: METHODS[payment.method] ?? 'UPI', amount, reference: paymentId }],
      allowPartial: true,
      requestId: paymentId,
    } as never);
    return { ok: true };
  }

  private async guestOrder(orderId: string, token: string) {
    if (!safeEqual(payToken(orderId), token)) {
      throw new NotFoundException('Order not found');
    }
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  private async gateway(branchId: string) {
    const row = await this.prisma.paymentGateway.findUnique({ where: { branchId } });
    if (!row) throw new BadRequestException('Online payment is not set up');
    return { keyId: row.keyId, secret: decryptSecret(row.secretEnc, process.env.JWT_SECRET!) };
  }

  private async razorpay<T>(
    gateway: { keyId: string; secret: string },
    path: string,
    body?: unknown,
  ): Promise<T> {
    const res = await fetch(`${RAZORPAY}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Basic ${Buffer.from(`${gateway.keyId}:${gateway.secret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!res?.ok) {
      this.logger.warn(`Razorpay ${path} failed: ${res?.status ?? 'network error'}`);
      throw new BadGatewayException('Payment service is unavailable. Please pay at the counter.');
    }
    return (await res.json()) as T;
  }
}
