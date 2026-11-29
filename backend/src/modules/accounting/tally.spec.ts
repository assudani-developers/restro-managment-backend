import { tallyXml } from './tally';

describe('tallyXml', () => {
  const xml = tallyXml(new Map([['A & B', 'Sales Accounts']]), [
    {
      type: 'Sales',
      date: '2026-04-01',
      narration: 'Day sales',
      lines: [
        { ledger: 'Cash', amount: 105, side: 'Dr' },
        { ledger: 'A & B', amount: 100, side: 'Cr' },
        { ledger: 'CGST', amount: 5.01, side: 'Cr' },
        { ledger: 'Round Off', amount: -0.01, side: 'Cr' },
      ],
    },
  ]);

  it('balances debits against credits', () => {
    const total = [...xml.matchAll(/<AMOUNT>(-?[\d.]+)<\/AMOUNT>/g)].reduce((a, m) => a + Number(m[1]), 0);
    expect(total).toBeCloseTo(0, 2);
  });

  it('escapes names and formats the date', () => {
    expect(xml).toContain('A &#38; B');
    expect(xml).toContain('<DATE>20260401</DATE>');
  });
});
