import type { PrismaService } from '../../prisma/prisma.service';
import { encryptSecret } from '../payments/payment-crypto';
import { WhatsappService } from './whatsapp.service';

const secret = 'unit-test-secret';
const row = { phoneNumberId: '12345', tokenEnc: encryptSecret('test-token', secret), language: 'en' };
const service = (found: unknown) =>
  new WhatsappService({
    whatsappSettings: { findUnique: jest.fn().mockResolvedValue(found) },
  } as unknown as PrismaService);

describe('WhatsappService.send', () => {
  const realFetch = global.fetch;
  beforeAll(() => (process.env.JWT_SECRET = secret));
  afterAll(() => (global.fetch = realFetch));

  it('posts the template to the branch phone number', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock;
    const result = await service(row).send('b', '9876543210', 'morihix_bill', ['A', 'B']);
    expect(result).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('/12345/messages');
    expect(init.headers.Authorization).toBe('Bearer test-token');
    expect(JSON.parse(init.body)).toMatchObject({ to: '919876543210', template: { name: 'morihix_bill' } });
  });

  it('reports failures instead of throwing', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
    expect((await service(row).send('b', '9876543210', 't', [])).ok).toBe(false);
    expect((await service(null).send('b', '9876543210', 't', [])).error).toBe('WhatsApp is not set up');
  });
});
