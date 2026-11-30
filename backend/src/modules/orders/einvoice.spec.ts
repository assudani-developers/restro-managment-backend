import { buildEinvoice } from './einvoice';

const party = { gstin: '08ABCDE1234F1Z5', legalName: 'Test', address: '1 Road', location: 'Jaipur', pincode: '302001' };
const bill = {
  number: '20261130-0001',
  date: new Date('2026-11-29T20:00:00Z'),
  subtotal: 236,
  discount: 0,
  otherCharges: 0,
  items: [{ name: 'Thali', quantity: 2, lineTotal: 236, taxRate: 18 }],
};

describe('buildEinvoice', () => {
  it('backs the tax out of the inclusive price and splits it', () => {
    const doc = buildEinvoice(party, party, bill);
    expect(doc.ValDtls).toMatchObject({ AssVal: 200, CgstVal: 18, SgstVal: 18, IgstVal: 0, TotInvVal: 236 });
    expect(doc.ItemList[0]).toMatchObject({ UnitPrice: 100, Discount: 0 });
    expect(doc.DocDtls.Dt).toBe('30/11/2026');
    expect(doc.BuyerDtls.Pos).toBe('08');
  });

  it('applies the bill discount before tax and adds other charges after', () => {
    const doc = buildEinvoice(party, party, { ...bill, discount: 23.6, otherCharges: 10 });
    expect(doc.ValDtls).toMatchObject({ AssVal: 180, CgstVal: 16.2, SgstVal: 16.2, TotInvVal: 222.4 });
  });

  it('totals exactly what was paid, declaring the rounding', () => {
    const items = [1, 2, 3].map((i) => ({ name: `Dish ${i}`, quantity: 1, lineTotal: 100, taxRate: 5 }));
    const { ValDtls, ItemList } = buildEinvoice(party, party, { ...bill, subtotal: 300, items });
    expect(ValDtls.TotInvVal).toBe(300);
    const lines = ItemList.reduce((total, item) => total + item.TotItemVal, 0);
    expect(lines + ValDtls.RndOffAmt).toBeCloseTo(300, 2);
    expect(Math.abs(ValDtls.RndOffAmt)).toBeLessThan(0.1);
  });

  it('rejects a bad GSTIN', () => {
    expect(() => buildEinvoice(party, { ...party, gstin: 'ABC' }, bill)).toThrow('GSTIN');
  });
});
