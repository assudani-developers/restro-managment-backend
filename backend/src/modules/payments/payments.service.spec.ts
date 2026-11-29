import type { PrismaService } from '../../prisma/prisma.service';
import type { OrdersService } from '../orders/orders.service';
import { encryptSecret, payToken, sign } from './payment-crypto';
import { PaymentsService } from './payments.service';

describe('PaymentsService.confirm', () => {
  const secret = 'rzp_test_secret';
  let checkout: jest.Mock;
  let service: PaymentsService;
  let receipt: string;

  beforeEach(() => {
    process.env.JWT_SECRET = 'unit-test-secret';
    receipt = 'order-1';
    checkout = jest.fn();
    const prisma = {
      order: { findUnique: jest.fn().mockResolvedValue({ id: 'order-1', branchId: 'b', status: 'OPEN', createdById: 'u', orderNumber: '1' }) },
      paymentGateway: { findUnique: jest.fn().mockResolvedValue({ keyId: 'rzp_test_x', secretEnc: encryptSecret(secret, 'unit-test-secret') }) },
      payment: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const orders = { checkout, previewBill: jest.fn().mockResolvedValue({ balanceDue: 400 }) } as unknown as OrdersService;
    service = new PaymentsService(prisma, orders);
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes('/orders/')
          ? { receipt }
          : { order_id: 'rzp_order_1', status: 'captured', amount: 50000, currency: 'INR', method: 'card' },
    })) as unknown as typeof fetch;
  });

  const confirm = (signature = sign('rzp_order_1|pay_0000001', secret), token = payToken('order-1')) =>
    service.confirm('order-1', token, 'rzp_order_1', 'pay_0000001', signature);

  it('records no more than the balance due', async () => {
    await confirm();
    expect(checkout).toHaveBeenCalledWith('b', 'order-1', 'u', expect.objectContaining({
      payments: [{ method: 'CARD', amount: 400, reference: 'pay_0000001' }],
      requestId: 'pay_0000001',
    }));
  });

  it('rejects a forged signature', async () => {
    await expect(confirm('0'.repeat(64))).rejects.toThrow('could not be verified');
    expect(checkout).not.toHaveBeenCalled();
  });

  it('rejects a payment made for another order', async () => {
    receipt = 'order-2';
    await expect(confirm()).rejects.toThrow('different order');
  });

  it('rejects a wrong guest token', async () => {
    await expect(confirm(undefined, '0'.repeat(64))).rejects.toThrow('Order not found');
  });
});
