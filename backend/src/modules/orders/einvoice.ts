// Builds the GST e-invoice JSON (NIC schema 1.1) for a B2B restaurant bill, to
// be uploaded on the e-invoice portal, which then issues the IRN. Restaurant
// service is supplied where it is served, so tax is always CGST + SGST.
import { round2 } from './pricing';

const GSTIN = /^\d{2}[A-Z0-9]{13}$/;
const SAC_RESTAURANT = '996331';

export interface EinvoiceParty {
  gstin: string;
  legalName: string;
  address: string;
  location: string;
  pincode: string;
}

export interface EinvoiceBill {
  number: string;
  date: Date;
  /** Sum of the lines before discount, tax included. */
  subtotal: number;
  /** Bill discount plus loyalty discount. */
  discount: number;
  /** Tip and delivery fee: charged, but outside the taxed lines. */
  otherCharges: number;
  items: { name: string; quantity: number; lineTotal: number; taxRate: number }[];
}

function party(p: EinvoiceParty) {
  const gstin = p.gstin.trim().toUpperCase();
  if (!GSTIN.test(gstin)) throw new Error(`"${p.gstin}" is not a valid GSTIN`);
  if (!/^\d{6}$/.test(p.pincode)) throw new Error('Pincode must be 6 digits');
  return {
    Gstin: gstin,
    LglNm: p.legalName,
    Addr1: p.address.slice(0, 100),
    Loc: p.location,
    Pin: Number(p.pincode),
    Stcd: gstin.slice(0, 2),
  };
}

export function buildEinvoice(seller: EinvoiceParty, buyer: EinvoiceParty, bill: EinvoiceBill) {
  const sellerDtls = party(seller);
  const buyerDtls = party(buyer);
  // Document numbers are limited to 16 characters.
  const number = bill.number.length > 16 ? bill.number.slice(-16) : bill.number;
  const keep = bill.subtotal > 0 ? 1 - bill.discount / bill.subtotal : 1;

  const ItemList = bill.items.map((item, i) => {
    const divisor = 1 + item.taxRate / 100;
    const TotAmt = round2(item.lineTotal / divisor);
    const AssAmt = round2((item.lineTotal * keep) / divisor);
    const half = round2((item.lineTotal * keep - AssAmt) / 2);
    return {
      SlNo: String(i + 1),
      PrdDesc: item.name,
      IsServc: 'Y',
      HsnCd: SAC_RESTAURANT,
      Qty: item.quantity,
      UnitPrice: Math.round((TotAmt / item.quantity) * 1000) / 1000,
      TotAmt,
      Discount: round2(TotAmt - AssAmt),
      AssAmt,
      GstRt: item.taxRate,
      CgstAmt: half,
      SgstAmt: half,
      IgstAmt: 0,
      TotItemVal: round2(AssAmt + half * 2),
    };
  });
  const sum = (key: 'AssAmt' | 'CgstAmt' | 'SgstAmt' | 'TotItemVal') =>
    round2(ItemList.reduce((total, item) => total + item[key], 0));

  const dd = (n: number) => String(n).padStart(2, '0');
  // The invoice date is the Indian calendar date, whatever the server's zone.
  const ist = new Date(bill.date.getTime() + 330 * 60_000);

  // The invoice must total what the guest actually paid; the paisa lost to
  // rounding line by line is declared as round-off.
  const billed = round2(bill.subtotal - bill.discount + bill.otherCharges);
  const roundOff = round2(billed - sum('TotItemVal') - bill.otherCharges);

  return {
    Version: '1.1',
    TranDtls: { TaxSch: 'GST', SupTyp: 'B2B' },
    DocDtls: {
      Typ: 'INV',
      No: number,
      Dt: `${dd(ist.getUTCDate())}/${dd(ist.getUTCMonth() + 1)}/${ist.getUTCFullYear()}`,
    },
    SellerDtls: sellerDtls,
    BuyerDtls: { ...buyerDtls, Pos: sellerDtls.Stcd },
    ItemList,
    ValDtls: {
      AssVal: sum('AssAmt'),
      CgstVal: sum('CgstAmt'),
      SgstVal: sum('SgstAmt'),
      IgstVal: 0,
      OthChrg: round2(bill.otherCharges),
      RndOffAmt: roundOff,
      TotInvVal: billed,
    },
  };
}
