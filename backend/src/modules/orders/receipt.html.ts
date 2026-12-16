// Self-printing HTML receipt — ported from retail-pos's
// backend/src/lib/receipt.js (same 80mm-thermal-safe layout rules: @page
// margin 0, left-aligned body, box-sizing border-box so 80mm stays 80mm
// after padding). Loaded into a hidden iframe by the frontend
// (lib/print.ts), which calls window.print() itself; the inline script here
// is only a fallback for engines that block that cross-frame call.
//
// Multi-region tax (2026-09-27): which tax rows get shown, and whether the
// top line reads as a tax-inclusive subtotal or a pre-tax one, now follows
// the branch's taxRegime/taxMode — see resolveTaxLabel/resolveTaxIdLabel
// in @restrocore/types. This file only changes labels and which
// rows are shown; order.subtotal/taxAmount/totalAmount are unchanged
// (computed once, correctly, in pricing.ts — see its own multi-region
// note) and are never recomputed here.

import { qrSvg } from '../verifactu/verifactu.qr';
import type { ReceiptVerifactu } from './escpos-receipt';
import {
  resolveTaxIdLabel,
  resolveTaxLabel,
  TAX_REGIME_PRESETS,
  type TaxMode,
  type TaxRegime,
} from '@restrocore/types';

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

function esc(value: string | number | null | undefined): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );
}

interface ReceiptOrder {
  /** Spain VERI*FACTU invoice QR, printed on a paid receipt. */
  verifactu?: ReceiptVerifactu | null;
  orderNumber: string;
  type: string;
  tokenNumber?: number | null;
  gstinSnapshot?: string | null;
  businessNameSnapshot?: string | null;
  billingAddressSnapshot?: string | null;
  createdAt: Date;
  table: { label: string } | null;
  customer: { name: string; phone: string | null } | null;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  tipAmount: number;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountAmount: number;
  totalAmount: number;
  /** Discount as a percentage of the subtotal, printed next to the amount. */
  discountPercent?: number;
  /** A bill handed over before payment: no "paid in full" wording. */
  isProvisional?: boolean;
  /** Applied so far / still owed; printed when set. */
  amountPaid?: number;
  balanceDue?: number;
  items: {
    nameSnapshot: string;
    quantity: number;
    unitPriceSnapshot: number;
    lineTotal: number;
    taxRateSnapshot: number;
    modifiers: { nameSnapshot: string; priceAdjSnapshot: number }[];
  }[];
  payments: {
    method: string;
    amount: number;
    tendered?: number | null;
    changeGiven?: number | null;
  }[];
}

export function buildReceiptHtml({
  restaurantName,
  branch,
  currency,
  order,
}: {
  restaurantName: string;
  branch: {
    name: string;
    address: string | null;
    phone: string | null;
    gstNumber: string | null;
    taxRegime: TaxRegime;
    taxMode: TaxMode;
    taxLabel: string | null;
    taxId: string | null;
    upiVpa?: string | null;
    upiPayeeName?: string | null;
  };
  currency: string;
  order: ReceiptOrder;
}): string {
  const sym = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const money = (n: number) => `${sym}${Number(n).toFixed(2)}`;
  const dateStr = new Date(order.createdAt).toLocaleString();
  const taxLabel = resolveTaxLabel(branch.taxRegime, branch.taxLabel);
  // gstNumber is the pre-multi-region field every India install already
  // has populated; taxId is the new generic one. India falls back to the
  // old field so nothing already printed on file goes blank.
  const taxIdValue =
    branch.taxId ||
    (branch.taxRegime === 'INDIA_GST' ? branch.gstNumber : null);
  const taxIdLabel = resolveTaxIdLabel(branch.taxRegime);

  const itemRows = order.items
    .map((item) => {
      const modifierLines = item.modifiers
        .map((m) => `<div class="sub">+ ${esc(m.nameSnapshot)}</div>`)
        .join('');
      return `
        <tr>
          <td>${esc(item.nameSnapshot)}${modifierLines}</td>
          <td class="num">${item.quantity}</td>
          <td class="num">${money(item.unitPriceSnapshot)}</td>
          <td class="num">${money(item.lineTotal)}</td>
        </tr>`;
    })
    .join('');

  const totalRows: [string, string][] = [];
  const pushTaxRows = () => {
    if (order.taxAmount <= 0) return;
    if (TAX_REGIME_PRESETS[branch.taxRegime].splitCgstSgst) {
      const rates = [...new Set(order.items.map((i) => Number(i.taxRateSnapshot)).filter((r) => r > 0))];
      const halfRate = rates.length === 1 ? rates[0] / 2 : null;
      const half = Math.round((order.taxAmount / 2 + Number.EPSILON) * 100) / 100;
      totalRows.push([halfRate !== null ? `CGST (${halfRate}%)` : 'CGST', money(half)]);
      totalRows.push([halfRate !== null ? `SGST (${halfRate}%)` : 'SGST', money(order.taxAmount - half)]);
    } else {
      totalRows.push([branch.taxMode === 'EXCLUSIVE' ? taxLabel : `${taxLabel} (incl.)`, money(order.taxAmount)]);
    }
  };

  if (branch.taxMode === 'EXCLUSIVE') {
    totalRows.push(['Subtotal', money(order.subtotal - order.taxAmount)]);
    if (order.discountAmount > 0) {
      totalRows.push([
        order.discountPercent && order.discountPercent > 0
          ? `Discount (${Number(order.discountPercent)}%)`
          : 'Discount',
        `- ${money(order.discountAmount)}`,
      ]);
    }
    pushTaxRows();
  } else {
    totalRows.push(['Subtotal', money(order.subtotal)]);
    if (order.discountAmount > 0) {
      totalRows.push([
        order.discountPercent && order.discountPercent > 0
          ? `Discount (${Number(order.discountPercent)}%)`
          : 'Discount',
        `- ${money(order.discountAmount)}`,
      ]);
    }
    pushTaxRows();
  }
  if (order.loyaltyDiscountAmount > 0) {
    totalRows.push([
      `Loyalty (${order.loyaltyPointsRedeemed} pts)`,
      `- ${money(order.loyaltyDiscountAmount)}`,
    ]);
  }
  if (order.tipAmount > 0) {
    totalRows.push(['Tip', money(order.tipAmount)]);
  }

  const paymentRows = order.payments.flatMap((p) => {
    const rows = [
      `<tr><td>Paid (${esc(p.method)})</td><td class="num">${money(p.amount)}</td></tr>`,
    ];
    if (p.tendered != null && p.changeGiven != null && p.changeGiven > 0) {
      rows.push(
        `<tr><td class="sub">&nbsp;&nbsp;Received</td><td class="num sub">${money(p.tendered)}</td></tr>`,
        `<tr><td class="sub">&nbsp;&nbsp;Change</td><td class="num sub">${money(p.changeGiven)}</td></tr>`,
      );
    }
    return rows;
  });
  const settlementRows =
    order.amountPaid !== undefined && order.balanceDue !== undefined
      ? `<hr class="rule"><table class="totals">
          <tr><td>Amount paid</td><td class="num">${money(order.amountPaid)}</td></tr>
          <tr class="grand"><td>Balance due</td><td class="num">${money(order.balanceDue)}</td></tr>
        </table>`
      : '';

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${esc(order.orderNumber)}</title>
<style>
  * { box-sizing: border-box; }
  html { margin: 0; }
  body { font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; margin: 0; padding: 4mm; color: #000; width: 80mm; font-weight: 600; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  p { margin: 0 0 3px; }
  .receipt { width: 100%; margin: 0; }
  h1 { font-size: 16px; font-weight: 800; text-align: center; margin: 0 0 2px; color: #000; }
  .center { text-align: center; }
  .muted { color: #000; font-size: 12px; font-weight: 600; line-height: 1.4; }
  .highlight { color: #000; font-size: 13px; font-weight: 800; }
  .rule { border: none; border-top: 1px dashed #000; margin: 5px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; font-weight: 600; color: #000; }
  th { text-align: left; font-size: 11px; font-weight: 800; text-transform: uppercase; color: #000; padding-bottom: 3px; border-bottom: 1px solid #000; }
  td { padding: 2px 0; vertical-align: top; word-break: break-word; color: #000; }
  .num { text-align: right; white-space: nowrap; padding-left: 6px; font-weight: 700; }
  .sub { font-size: 11px; font-weight: 600; color: #000; }
  .totals td { padding: 2px 0; font-weight: 700; color: #000; }
  .grand td { font-weight: 800; font-size: 14px; border-top: 1.5px solid #000; padding-top: 4px; color: #000; }
  .vf { text-align: center; font-size: 11px; }
  .vf svg { display: block; margin: 4px auto; }
  .upi { text-align: center; font-size: 11px; margin: 4px 0; }
  .upi svg { display: block; margin: 4px auto; }
  .footer { text-align: center; margin-top: 6px; font-size: 11px; }
  @page { size: 80mm auto; margin: 0; }
  @media print {
    html, body { width: 80mm; }
    .no-print { display: none; }
  }
</style>
</head>
<body>
  <script>
    window.addEventListener('message', function (e) { if (e.data === 'print') window.print(); });
  </script>
  <div class="receipt">
    <h1>${esc(order.businessNameSnapshot || restaurantName)}</h1>
    <p class="center muted">
      ${esc(branch.name)}${(order.billingAddressSnapshot || branch.address) ? `<br>${esc(order.billingAddressSnapshot || branch.address)}` : ''}
      ${branch.phone ? `<br>Ph: ${esc(branch.phone)}` : ''}
      ${(order.gstinSnapshot || taxIdValue) ? `<br><span class="highlight">${esc(taxIdLabel)}: ${esc(order.gstinSnapshot || taxIdValue)}</span>` : ''}
    </p>
    <hr class="rule">
    <p class="muted">
      ${esc(dateStr)}<br>
      <span class="highlight">Order: #${esc(order.orderNumber)} · ${esc(order.type.replace('_', ' '))}${order.tokenNumber ? ` · TOKEN #${order.tokenNumber}` : ''}</span>
      ${order.table ? `<br><span class="highlight">Table: ${esc(order.table.label)}</span>` : ''}
      ${order.customer ? `<br><strong>Guest: ${esc(order.customer.name)}${order.customer.phone ? ` · ${esc(order.customer.phone)}` : ''}</strong>` : ''}
    </p>
    <hr class="rule">
    <table>
      <thead>
        <tr><th>Item</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr>
      </thead>
      <tbody>${itemRows}</tbody>
    </table>
    <hr class="rule">
    <table class="totals">
      ${totalRows.map(([l, v]) => `<tr><td>${esc(l)}</td><td class="num">${esc(v)}</td></tr>`).join('')}
      <tr class="grand"><td>${order.isProvisional ? 'TOTAL DUE' : 'GRAND TOTAL'}</td><td class="num">${money(order.totalAmount)}</td></tr>
    </table>
    ${
      paymentRows.length > 0
        ? `<hr class="rule"><table class="totals">${paymentRows.join('')}</table>`
        : ''
    }
    ${settlementRows}
    ${
      order.verifactu && !order.isProvisional
        ? `<hr class="rule"><div class="vf"><strong>Factura simplificada ${esc(order.verifactu.invoiceNumber)}</strong><div>${esc(order.verifactu.heading)}</div>${qrSvg(order.verifactu.url, '35mm')}<div>${esc(order.verifactu.legend)}</div><strong>${esc(order.verifactu.short)}</strong></div>`
        : ''
    }
    ${
      branch.upiVpa && order.totalAmount > 0
        ? (() => {
            const qrAmount =
              order.balanceDue !== undefined && order.balanceDue > 0
                ? order.balanceDue
                : order.totalAmount;
            const upiParams = new URLSearchParams({
              pa: branch.upiVpa.trim(),
              pn: (branch.upiPayeeName || restaurantName).trim(),
              am: Number(qrAmount).toFixed(2),
              cu: 'INR',
              tn: `Bill #${order.orderNumber}`,
            });
            const upiUri = `upi://pay?${upiParams.toString()}`;
            return `<hr class="rule"><div class="upi"><strong>Scan &amp; Pay ${esc(money(qrAmount))}</strong>${qrSvg(upiUri, '32mm')}<div class="muted">UPI: ${esc(branch.upiVpa)}</div></div>`;
          })()
        : ''
    }
    <hr class="rule">
    <p class="footer">${
      order.isProvisional
        ? 'Bill only &mdash; not a receipt. Payment pending.'
        : 'Thank you! Visit again.'
    }</p>
  </div>
</body>
</html>`;
}
