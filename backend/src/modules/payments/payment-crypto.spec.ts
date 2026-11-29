import { decryptSecret, encryptSecret, safeEqual, sign } from './payment-crypto';

describe('payment crypto', () => {
  it('round-trips an encrypted gateway secret', () => {
    const stored = encryptSecret('rzp_secret_value', 'app');
    expect(stored).not.toContain('rzp_secret_value');
    expect(decryptSecret(stored, 'app')).toBe('rzp_secret_value');
    expect(() => decryptSecret(stored, 'other')).toThrow();
  });

  it('compares signatures exactly', () => {
    const good = sign('order_1|pay_1', 's');
    expect(safeEqual(good, sign('order_1|pay_1', 's'))).toBe(true);
    expect(safeEqual(good, sign('order_1|pay_2', 's'))).toBe(false);
    expect(safeEqual(good, 'short')).toBe(false);
  });
});
