import { isAllowedOrigin } from './cors';
import { TtlCache } from './cache/ttl-cache';
import { buildKotHtml } from '../modules/orders/kot.html';

describe('Adversarial QA, Security & Scalability', () => {
  const allowed = new Set(['https://hms.morix.com', 'http://localhost:1995']);

  it('allows legitimate tenant subdomains and blocks lookalike/malicious origins', () => {
    expect(isAllowedOrigin('https://hms.morix.com', allowed)).toBe(true);
    expect(isAllowedOrigin('https://tharhotel.hms.morix.com', allowed)).toBe(true);
    expect(isAllowedOrigin('https://cafe.hms.morihix.com', allowed)).toBe(true);
    expect(isAllowedOrigin('http://localhost:1995', allowed)).toBe(true);

    expect(isAllowedOrigin('https://evil-morix.com', allowed)).toBe(false);
    expect(isAllowedOrigin('https://hms.morix.com.attacker.io', allowed)).toBe(false);
    expect(isAllowedOrigin('javascript:alert(1)', allowed)).toBe(false);
    expect(isAllowedOrigin('', allowed)).toBe(false);
  });

  it('escapes XSS and SQLi payloads in KOT thermal print HTML', () => {
    const html = buildKotHtml({
      branchName: '<script>alert("xss")</script>',
      order: {
        orderNumber: "ORD-1' OR '1'='1",
        type: 'DINE_IN',
        createdAt: new Date('2026-12-03T10:00:00Z'),
        table: { label: 'T1' },
        customer: { name: '"><img src=x onerror=alert(1)>' },
        items: [
          {
            nameSnapshot: 'Paneer Tikka <script>steal()</script>',
            quantity: 2,
            kitchenNote: 'No onion & <svg onload=alert(1)>',
            modifiers: [{ nameSnapshot: 'Extra <b>Cheese</b>' }],
          },
        ],
      },
    });

    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<script>steal');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<svg onload');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  });

  it('bounds TtlCache memory under high-load stress and expires entries', async () => {
    const cache = new TtlCache<number>(50, 100);
    for (let i = 0; i < 2000; i++) {
      cache.set(`tenant:${i % 5}:key:${i}`, i);
    }
    // At most 100 entries retained; oldest evicted cleanly.
    expect(cache.get('tenant:0:key:0')).toBeUndefined();
    expect(cache.get('tenant:4:key:1999')).toBe(1999);

    cache.invalidatePrefix('tenant:4:');
    expect(cache.get('tenant:4:key:1999')).toBeUndefined();

    cache.set('short', 42, 10);
    await new Promise((r) => setTimeout(r, 25));
    expect(cache.get('short')).toBeUndefined();
  });
});
