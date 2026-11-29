import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { localDate, zonedRange } from '../../common/time';
import { BranchTimeService } from '../../common/services/branch-time.service';
import { PrismaService } from '../../prisma/prisma.service';
import { round2 } from './accounting.calc';
import { tallyXml, type TallyLine, type TallyVoucher } from './tally';

const MONEY_LEDGERS: Record<string, [string, string]> = {
  CASH: ['Cash', 'Cash-in-Hand'],
  CARD: ['Card Receipts', 'Bank Accounts'],
  UPI: ['UPI Receipts', 'Bank Accounts'],
  BANK_TRANSFER: ['Bank Transfer', 'Bank Accounts'],
  WALLET: ['Wallet Receipts', 'Bank Accounts'],
  GIFT_CARD: ['Gift Card Redemptions', 'Current Liabilities'],
  STORE_CREDIT: ['Store Credit', 'Current Liabilities'],
  OTHER: ['Other Receipts', 'Bank Accounts'],
};

const dateColumn = (d: string) => new Date(`${d}T00:00:00.000Z`);

function assertDate(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') || Number.isNaN(Date.parse(d))) {
    throw new BadRequestException('Dates must be YYYY-MM-DD');
  }
}

/** Night audit and accounting export. */
@Injectable()
export class DayEndService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly time: BranchTimeService,
  ) {}

  // --- Tally export (restaurant sales, refunds and expenses) ---------------

  async tally(branchId: string, from: string, to: string): Promise<string> {
    assertDate(from);
    assertDate(to);
    const tz = await this.time.tzForBranch(branchId);
    const range = zonedRange(from, to, tz);
    const branch = await this.prisma.branch.findUniqueOrThrow({
      where: { id: branchId },
      select: { taxRegime: true },
    });
    const [orders, refunds, expenses] = await Promise.all([
      this.prisma.order.findMany({
        where: { branchId, status: 'PAID', billedAt: range },
        include: { payments: true },
        orderBy: { billedAt: 'asc' },
      }),
      this.prisma.refund.findMany({ where: { order: { branchId }, createdAt: range } }),
      this.prisma.expense.findMany({
        where: { branchId, spentOn: { gte: dateColumn(from), lte: dateColumn(to) } },
      }),
    ]);

    const ledgers = new Map<string, string>();
    const ledger = (name: string, parent: string) => {
      ledgers.set(name, parent);
      return name;
    };
    const money = (method: string) => ledger(...(MONEY_LEDGERS[method] ?? MONEY_LEDGERS.OTHER));

    const days = new Map<string, Map<string, TallyLine>>();
    const counts = new Map<string, number>();
    const post = (day: string, name: string, side: 'Dr' | 'Cr', amount: number) => {
      const lines = days.get(day) ?? new Map<string, TallyLine>();
      days.set(day, lines);
      const line = lines.get(`${side}|${name}`) ?? { ledger: name, side, amount: 0 };
      line.amount = round2(line.amount + amount);
      lines.set(`${side}|${name}`, line);
    };

    for (const o of orders) {
      const day = localDate(o.billedAt!, tz);
      counts.set(day, (counts.get(day) ?? 0) + 1);
      let received = 0;
      for (const p of o.payments) {
        post(day, money(p.method), 'Dr', Number(p.amount));
        received = round2(received + Number(p.amount));
      }
      const total = Number(o.totalAmount);
      const tax = Number(o.taxAmount);
      const tip = Number(o.tipAmount);
      const delivery = Number(o.deliveryFee);
      post(day, ledger('Food and Beverage Sales', 'Sales Accounts'), 'Cr', total - tax - tip - delivery);
      if (branch.taxRegime === 'INDIA_GST') {
        const half = round2(tax / 2);
        post(day, ledger('Output CGST', 'Duties & Taxes'), 'Cr', half);
        post(day, ledger('Output SGST', 'Duties & Taxes'), 'Cr', round2(tax - half));
      } else {
        post(day, ledger('Output Tax', 'Duties & Taxes'), 'Cr', tax);
      }
      if (tip) post(day, ledger('Tips Payable', 'Current Liabilities'), 'Cr', tip);
      if (delivery) post(day, ledger('Delivery Charges', 'Indirect Incomes'), 'Cr', delivery);
      const difference = round2(received - total);
      if (difference) post(day, ledger('Round Off', 'Indirect Expenses'), 'Cr', difference);
    }

    const vouchers: TallyVoucher[] = [...days].map(([date, lines]) => ({
      type: 'Sales',
      date,
      narration: `Day sales, ${counts.get(date)} bills`,
      lines: [...lines.values()],
    }));
    for (const r of refunds) {
      vouchers.push({
        type: 'Journal',
        date: localDate(r.createdAt, tz),
        narration: r.reason ?? 'Refund',
        lines: [
          { ledger: ledger('Sales Returns', 'Sales Accounts'), side: 'Dr', amount: Number(r.amount) },
          { ledger: money(r.method), side: 'Cr', amount: Number(r.amount) },
        ],
      });
    }
    for (const e of expenses) {
      vouchers.push({
        type: 'Payment',
        date: e.spentOn.toISOString().slice(0, 10),
        narration: e.note ?? e.category,
        lines: [
          { ledger: ledger(e.category, 'Indirect Expenses'), side: 'Dr', amount: Number(e.amount) },
          {
            ledger: e.paidFromCash ? money('CASH') : money('BANK_TRANSFER'),
            side: 'Cr',
            amount: Number(e.amount),
          },
        ],
      });
    }
    return tallyXml(ledgers, vouchers);
  }

  // --- Night audit ---------------------------------------------------------

  async preview(branchId: string, date: string) {
    assertDate(date);
    const tz = await this.time.tzForBranch(branchId);
    const range = zonedRange(date, date, tz);
    const day = dateColumn(date);
    const [pendingArrivals, overdueDepartures, inHouse, rooms, openOrders, orderPayments, folio, cashClosing, closed] =
      await Promise.all([
        this.prisma.booking.findMany({
          where: { branchId, status: 'CONFIRMED', checkIn: { lte: day } },
          select: { code: true, guestName: true },
        }),
        this.prisma.booking.findMany({
          where: { branchId, status: 'CHECKED_IN', checkOut: { lte: day } },
          select: { code: true, guestName: true },
        }),
        this.prisma.booking.count({ where: { branchId, status: 'CHECKED_IN' } }),
        this.prisma.room.count({ where: { branchId, isActive: true } }),
        this.prisma.order.count({
          where: { branchId, status: 'OPEN', createdAt: { lt: range.lt } },
        }),
        this.prisma.payment.groupBy({
          by: ['method'],
          where: { order: { branchId }, createdAt: range },
          _sum: { amount: true },
        }),
        this.prisma.folioEntry.groupBy({
          by: ['type'],
          where: { booking: { branchId }, createdAt: range },
          _sum: { amount: true },
        }),
        this.prisma.cashClosing.findUnique({
          where: { branchId_businessDate: { branchId, businessDate: day } },
        }),
        this.prisma.nightAudit.findUnique({
          where: { branchId_businessDate: { branchId, businessDate: day } },
        }),
      ]);

    const warnings: string[] = [];
    const names = (list: { code: string; guestName: string }[]) =>
      list.map((b) => `${b.guestName} (${b.code})`).join(', ');
    if (pendingArrivals.length) warnings.push(`Not checked in: ${names(pendingArrivals)}`);
    if (overdueDepartures.length) warnings.push(`Not checked out: ${names(overdueDepartures)}`);
    if (openOrders) warnings.push(`${openOrders} restaurant order(s) still unpaid`);
    if (!cashClosing) warnings.push('Cash drawer is not closed for this day');

    return {
      date,
      rooms,
      inHouse,
      restaurantReceipts: orderPayments.map((p) => ({
        method: p.method as string,
        amount: Number(p._sum.amount ?? 0),
      })),
      folio: folio.map((f) => ({ type: f.type as string, amount: Number(f._sum.amount ?? 0) })),
      warnings,
      closedAt: closed?.closedAt ?? null,
    };
  }

  async close(branchId: string, userId: string, date: string, acceptWarnings: boolean) {
    const report = await this.preview(branchId, date);
    const today = localDate(new Date(), await this.time.tzForBranch(branchId));
    if (date > today) throw new BadRequestException('You cannot audit a future date');
    if (report.closedAt) throw new ConflictException('This day is already audited');
    if (report.warnings.length && !acceptWarnings) {
      throw new ConflictException('Resolve the warnings or confirm closing with them');
    }
    await this.prisma.nightAudit.create({
      data: {
        branchId,
        businessDate: dateColumn(date),
        closedById: userId,
        snapshot: { ...report },
      },
    });
    return this.preview(branchId, date);
  }
}
