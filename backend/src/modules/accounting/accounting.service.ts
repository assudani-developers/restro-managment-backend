import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { CashClosingDto, ExpenseDto } from '@restrocore/types';
import { zonedRange } from '../../common/time';
import { BranchTimeService } from '../../common/services/branch-time.service';
import { PrismaService } from '../../prisma/prisma.service';
import { expectedCash, gstSummary, round2 } from './accounting.calc';

const dayStart = (d: string) => new Date(`${d}T00:00:00.000Z`);
const dayAfter = (d: string) => new Date(dayStart(d).getTime() + 86_400_000);

@Injectable()
export class AccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly time: BranchTimeService,
  ) {}

  // --- Expenses ------------------------------------------------------------

  listExpenses(branchId: string, from: string, to: string) {
    return this.prisma.expense.findMany({
      where: { branchId, spentOn: { gte: dayStart(from), lte: dayStart(to) } },
      orderBy: [{ spentOn: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
  }

  createExpense(branchId: string, userId: string, dto: ExpenseDto) {
    return this.prisma.expense.create({
      data: {
        branchId,
        createdById: userId,
        spentOn: dayStart(dto.spentOn),
        category: dto.category,
        amount: dto.amount,
        note: dto.note,
        paidFromCash: dto.paidFromCash,
      },
    });
  }

  async deleteExpense(branchId: string, id: string) {
    const expense = await this.prisma.expense.findFirst({
      where: { id, branchId },
    });
    if (!expense) throw new NotFoundException('Expense not found');
    const closed = await this.prisma.cashClosing.findUnique({
      where: {
        branchId_businessDate: { branchId, businessDate: expense.spentOn },
      },
    });
    if (closed && expense.paidFromCash)
      throw new BadRequestException(
        'That day is already closed — the cash count includes this expense',
      );
    await this.prisma.expense.delete({ where: { id } });
    return { ok: true };
  }

  // --- Daily cash closing --------------------------------------------------

  /** What the till should hold for a day, before anyone counts it. */
  async closingPreview(branchId: string, date: string, openingFloat = 0) {
    const from = dayStart(date); // @db.Date column: a plain calendar date
    const range = zonedRange(date, date, await this.time.tzForBranch(branchId));
    const [sales, refunds, expenses] = await Promise.all([
      this.prisma.payment.aggregate({
        where: {
          method: 'CASH',
          createdAt: range,
          order: { branchId },
        },
        _sum: { amount: true },
      }),
      this.prisma.refund.aggregate({
        where: {
          method: 'CASH',
          createdAt: range,
          order: { branchId },
        },
        _sum: { amount: true },
      }),
      this.prisma.expense.aggregate({
        where: { branchId, spentOn: from, paidFromCash: true },
        _sum: { amount: true },
      }),
    ]);
    const cashSales = Number(sales._sum.amount ?? 0);
    const cashRefunds = Number(refunds._sum.amount ?? 0);
    const cashExpenses = Number(expenses._sum.amount ?? 0);
    return {
      businessDate: date,
      openingFloat,
      cashSales: round2(cashSales - cashRefunds),
      cashExpenses: round2(cashExpenses),
      expectedCash: expectedCash(
        openingFloat,
        cashSales,
        cashRefunds,
        cashExpenses,
      ),
    };
  }

  async closeDay(branchId: string, userId: string, dto: CashClosingDto) {
    const existing = await this.prisma.cashClosing.findUnique({
      where: {
        branchId_businessDate: {
          branchId,
          businessDate: dayStart(dto.businessDate),
        },
      },
    });
    if (existing) throw new BadRequestException('This day is already closed');
    const p = await this.closingPreview(
      branchId,
      dto.businessDate,
      dto.openingFloat,
    );
    return this.prisma.cashClosing.create({
      data: {
        branchId,
        businessDate: dayStart(dto.businessDate),
        openingFloat: dto.openingFloat,
        cashSales: p.cashSales,
        cashExpenses: p.cashExpenses,
        expectedCash: p.expectedCash,
        countedCash: dto.countedCash,
        variance: round2(dto.countedCash - p.expectedCash),
        note: dto.note,
        closedById: userId,
      },
    });
  }

  listClosings(branchId: string) {
    return this.prisma.cashClosing.findMany({
      where: { branchId },
      orderBy: { businessDate: 'desc' },
      take: 60,
    });
  }

  // --- Reports -------------------------------------------------------------

  /** Profit & loss for a period (cash-basis on bills paid in the period). */
  async profitAndLoss(branchId: string, from: string, to: string) {
    const f = dayStart(from); // date columns (expenses, payroll periods)
    const t = dayAfter(to);
    const range = zonedRange(from, to, await this.time.tzForBranch(branchId));
    const [orders, refunds, expenses, runs] = await Promise.all([
      this.prisma.order.aggregate({
        where: { branchId, status: 'PAID', billedAt: range },
        _sum: { totalAmount: true, tipAmount: true, taxAmount: true },
        _count: { _all: true },
      }),
      this.prisma.refund.aggregate({
        where: { createdAt: range, order: { branchId } },
        _sum: { amount: true },
      }),
      this.prisma.expense.groupBy({
        by: ['category'],
        where: { branchId, spentOn: { gte: f, lt: t } },
        _sum: { amount: true },
        orderBy: { category: 'asc' },
      }),
      this.prisma.payrollRun.findMany({
        where: {
          branchId,
          status: 'FINALIZED',
          periodEnd: { gte: f, lt: t },
        },
        include: { lines: true },
      }),
    ]);

    // Tips belong to staff, not the restaurant, so they are excluded from
    // revenue (and from payroll cost below).
    const collected =
      Number(orders._sum.totalAmount ?? 0) - Number(orders._sum.tipAmount ?? 0);
    const tax = Number(orders._sum.taxAmount ?? 0);
    const refunded = Number(refunds._sum.amount ?? 0);
    const netSales = round2(collected - tax - refunded);
    const expenseRows = expenses.map((e) => ({
      category: e.category,
      amount: round2(Number(e._sum.amount ?? 0)),
    }));
    const totalExpenses = round2(expenseRows.reduce((s, e) => s + e.amount, 0));
    const payrollCost = round2(
      runs
        .flatMap((r) => r.lines)
        .reduce(
          (s, l) => s + Number(l.basePay) - Number(l.unpaidLeaveDeduction),
          0,
        ),
    );
    return {
      from,
      to,
      orders: orders._count._all,
      grossCollected: round2(collected),
      taxCollected: round2(tax),
      refunds: round2(refunded),
      netSales,
      expenses: expenseRows,
      totalExpenses,
      payrollCost,
      netProfit: round2(netSales - totalExpenses - payrollCost),
    };
  }

  async gstReport(branchId: string, from: string, to: string) {
    const orders = await this.prisma.order.findMany({
      where: {
        branchId,
        status: 'PAID',
        billedAt: zonedRange(from, to, await this.time.tzForBranch(branchId)),
      },
      select: {
        subtotal: true,
        discountAmount: true,
        loyaltyDiscountAmount: true,
        items: { select: { lineTotal: true, taxRateSnapshot: true } },
      },
    });
    const lines = orders.flatMap((o) => {
      const subtotal = Number(o.subtotal);
      const charged =
        subtotal - Number(o.discountAmount) - Number(o.loyaltyDiscountAmount);
      const factor = subtotal > 0 ? Math.max(0, charged) / subtotal : 1;
      return o.items.map((i) => ({
        lineTotal: Number(i.lineTotal),
        taxRatePercent: Number(i.taxRateSnapshot),
        factor,
      }));
    });
    return { from, to, orders: orders.length, ...gstSummary(lines) };
  }

  /** Cross-branch snapshot for the whole restaurant. */
  async branchOverview(restaurantId: string, from: string, to: string) {
    const range = zonedRange(
      from,
      to,
      await this.time.tzForRestaurant(restaurantId),
    );
    const branches = await this.prisma.branch.findMany({
      where: { restaurantId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return Promise.all(
      branches.map(async (b) => {
        const [sales, open, ingredients] = await Promise.all([
          this.prisma.order.aggregate({
            where: {
              branchId: b.id,
              status: 'PAID',
              billedAt: range,
            },
            _sum: { totalAmount: true },
            _count: { _all: true },
          }),
          this.prisma.order.count({
            where: { branchId: b.id, status: 'OPEN' },
          }),
          this.prisma.ingredient.findMany({
            where: { branchId: b.id },
            select: {
              currentStock: true,
              reorderLevel: true,
              costPerUnit: true,
            },
          }),
        ]);
        return {
          branchId: b.id,
          name: b.name,
          orders: sales._count._all,
          sales: round2(Number(sales._sum.totalAmount ?? 0)),
          openOrders: open,
          lowStockItems: ingredients.filter(
            (i) =>
              Number(i.reorderLevel) > 0 &&
              Number(i.currentStock) <= Number(i.reorderLevel),
          ).length,
          inventoryValue: round2(
            ingredients.reduce(
              (s, i) => s + Number(i.currentStock) * Number(i.costPerUnit),
              0,
            ),
          ),
        };
      }),
    );
  }

  async getCompleteFinancialSummary(
    branchId: string,
    fromStr?: string,
    toStr?: string,
  ) {
    const today = new Date().toISOString().slice(0, 10);
    const from = fromStr || today;
    const to = toStr || today;
    const tz = await this.time.tzForBranch(branchId);
    const range = zonedRange(from, to, tz);

    const [bookings, orders] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          branchId,
          deletedAt: null,
          status: { not: 'CANCELLED' },
          OR: [
            { createdAt: range },
            { checkIn: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T23:59:59Z`) } },
          ],
        },
        include: {
          room: { select: { number: true } },
          folio: {
            select: { type: true, amount: true, method: true, createdAt: true },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.order.findMany({
        where: {
          branchId,
          deletedAt: null,
          status: { not: 'CANCELLED' },
          createdAt: range,
        },
        include: {
          payments: { select: { amount: true, method: true } },
          table: { select: { number: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    // A. Room Accounting (single source of truth from booking folios)
    let totalRoomBilling = 0;
    let totalRoomCollection = 0;
    let totalRoomRefunds = 0;
    let advancePayments = 0;
    let partialPayments = 0;
    let roomDiscount = 0;
    let roomTax = 0;
    let roomRoundOff = 0;

    const bookingWiseHistory = bookings.map((b) => {
      let charges = 0;
      let paid = 0;
      let refunds = 0;
      let disc = 0;
      let tax = 0;
      for (const f of b.folio) {
        const amt = Number(f.amount);
        if (f.type === 'PAYMENT') paid += amt;
        else if (f.type === 'REFUND') refunds += amt;
        else if (f.type === 'DISCOUNT') disc += amt;
        else {
          charges += amt;
          if (f.type === 'TAX') tax += amt;
        }
      }
      const netBilled = round2(Math.max(0, charges - disc));
      const netPaid = round2(Math.max(0, paid - refunds));
      const balance = round2(Math.max(0, netBilled - netPaid));

      totalRoomBilling += netBilled;
      totalRoomCollection += netPaid;
      totalRoomRefunds += refunds;
      roomDiscount += disc;
      roomTax += tax;
      roomRoundOff += Number(b.roundOffAmount ?? 0);

      if (b.status === 'CONFIRMED' && netPaid > 0) advancePayments += netPaid;
      else if (balance > 0 && netPaid > 0) partialPayments += netPaid;

      return {
        id: b.id,
        code: b.code,
        roomNumber: b.room?.number ?? 'Unassigned',
        guestName: b.guestName,
        status: b.status,
        checkIn: b.checkIn,
        checkOut: b.checkOut,
        billed: netBilled,
        paid: netPaid,
        refunds: round2(refunds),
        balance,
        tax: round2(tax),
        discount: round2(disc),
      };
    });

    const pendingRoomPayments = round2(
      bookingWiseHistory.reduce((s, r) => s + r.balance, 0),
    );

    // B. Restaurant Accounting (exclude folioPostedAt from combined revenue to avoid double count,
    // while tracking restaurant standalone orders accurately)
    let totalRestaurantSales = 0;
    let totalRestaurantCollection = 0;
    let pendingRestaurantPayments = 0;
    let restaurantDiscount = 0;
    let restaurantTax = 0;
    let restaurantRoundOff = 0;
    let counterOrders = 0;
    let counterSales = 0;

    const billWiseHistory = orders.map((o) => {
      const total = Number(o.totalAmount);
      const disc = Number(o.discountAmount) + Number(o.loyaltyDiscountAmount);
      const tax = Number(o.taxAmount);
      const paid = o.payments.reduce((s, p) => s + Number(p.amount), 0);
      const balance = o.folioPostedAt ? 0 : round2(Math.max(0, total - paid));

      if (!o.folioPostedAt) {
        totalRestaurantSales += total;
        totalRestaurantCollection += paid;
        pendingRestaurantPayments += balance;
        restaurantDiscount += disc;
        restaurantTax += tax;
        restaurantRoundOff += Number(o.roundOffAmount ?? 0);
      }
      if (o.type === 'COUNTER') {
        counterOrders += 1;
        counterSales += total;
      }

      return {
        id: o.id,
        orderNumber: o.orderNumber,
        tokenNumber: o.tokenNumber,
        type: o.type,
        status: o.status,
        place: o.table ? o.table.name ?? `Table ${o.table.number}` : o.type,
        folioPosted: Boolean(o.folioPostedAt),
        total: round2(total),
        paid: round2(paid),
        balance,
        tax: round2(tax),
        discount: round2(disc),
        createdAt: o.createdAt,
      };
    });

    // C. Tax & GST Reports
    const totalTaxAmount = round2(roomTax + restaurantTax);
    const cgst = round2(totalTaxAmount / 2);
    const sgst = round2(totalTaxAmount - cgst);
    const totalDiscount = round2(roomDiscount + restaurantDiscount);
    const grandTotal = round2(totalRoomBilling + totalRestaurantSales);
    const taxableAmount = round2(Math.max(0, grandTotal - totalTaxAmount));
    const receivedAmount = round2(totalRoomCollection + totalRestaurantCollection);
    const balanceAmount = round2(pendingRoomPayments + pendingRestaurantPayments);

    return {
      from,
      to,
      roomAccounting: {
        totalRoomBookings: bookings.length,
        totalRoomBilling: round2(totalRoomBilling),
        totalRoomCollection: round2(totalRoomCollection),
        pendingRoomPayments,
        advancePayments: round2(advancePayments),
        partialPayments: round2(partialPayments),
        refunds: round2(totalRoomRefunds),
        bookingWiseHistory,
      },
      restaurantAccounting: {
        totalRestaurantOrders: orders.length,
        counterOrders,
        counterSales: round2(counterSales),
        totalRestaurantSales: round2(totalRestaurantSales),
        totalRestaurantCollection: round2(totalRestaurantCollection),
        pendingRestaurantPayments: round2(pendingRestaurantPayments),
        billWiseHistory,
      },
      taxAndGst: {
        taxableAmount,
        cgst,
        sgst,
        igst: 0,
        totalTaxAmount,
        discountAmount: totalDiscount,
        roundOffAmount: round2(roomRoundOff + restaurantRoundOff),
        grandTotal,
        receivedAmount,
        balanceAmount,
      },
      combinedFinancial: {
        totalRoomRevenue: round2(totalRoomBilling),
        totalRestaurantRevenue: round2(totalRestaurantSales),
        totalHotelRevenue: grandTotal,
        totalTaxCollection: totalTaxAmount,
        totalDiscount,
        totalReceivedPayments: receivedAmount,
        totalPendingPayments: balanceAmount,
      },
    };
  }

  async getGstProfileReport(
    restaurantId: string,
    branchId: string,
    fromStr?: string,
    toStr?: string,
  ) {
    const today = new Date().toISOString().slice(0, 10);
    const from = fromStr || today;
    const to = toStr || today;
    const tz = await this.time.tzForBranch(branchId);
    const range = zonedRange(from, to, tz);

    const [profiles, orders, bookings, branch] = await Promise.all([
      this.prisma.gstProfile.findMany({ where: { restaurantId } }),
      this.prisma.order.findMany({
        where: {
          branchId,
          deletedAt: null,
          status: 'PAID',
          billedAt: range,
        },
        select: {
          id: true,
          orderNumber: true,
          type: true,
          gstProfileId: true,
          gstinSnapshot: true,
          businessNameSnapshot: true,
          totalAmount: true,
          taxAmount: true,
          billedAt: true,
        },
      }),
      this.prisma.booking.findMany({
        where: {
          branchId,
          deletedAt: null,
          status: { not: 'CANCELLED' },
          createdAt: range,
        },
        include: {
          folio: { select: { type: true, amount: true } },
        },
      }),
      this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { gstNumber: true, taxId: true, name: true },
      }),
    ]);

    const buckets = new Map<
      string,
      {
        profileId: string;
        businessName: string;
        gstin: string;
        totalSales: number;
        taxableAmount: number;
        cgst: number;
        sgst: number;
        igst: number;
        totalGst: number;
        invoiceCount: number;
      }
    >();

    const defaultGstin = branch?.taxId || branch?.gstNumber || 'UNREGISTERED';
    const defaultName = branch?.name || 'Default Branch';

    for (const p of profiles) {
      buckets.set(p.id, {
        profileId: p.id,
        businessName: p.name,
        gstin: p.gstin,
        totalSales: 0,
        taxableAmount: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalGst: 0,
        invoiceCount: 0,
      });
    }

    const addBucket = (
      id: string | null,
      name: string | null,
      gstin: string | null,
      sales: number,
      tax: number,
    ) => {
      const key = id || 'DEFAULT';
      if (!buckets.has(key)) {
        buckets.set(key, {
          profileId: key,
          businessName: name || defaultName,
          gstin: gstin || defaultGstin,
          totalSales: 0,
          taxableAmount: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalGst: 0,
          invoiceCount: 0,
        });
      }
      const b = buckets.get(key)!;
      b.totalSales = round2(b.totalSales + sales);
      b.totalGst = round2(b.totalGst + tax);
      b.taxableAmount = round2(b.taxableAmount + Math.max(0, sales - tax));
      const half = round2(tax / 2);
      b.cgst = round2(b.cgst + half);
      b.sgst = round2(b.sgst + (tax - half));
      b.invoiceCount += 1;
    };

    for (const o of orders) {
      addBucket(
        o.gstProfileId,
        o.businessNameSnapshot,
        o.gstinSnapshot,
        Number(o.totalAmount),
        Number(o.taxAmount),
      );
    }

    for (const bk of bookings) {
      let charges = 0;
      let disc = 0;
      let tax = 0;
      for (const f of bk.folio) {
        const amt = Number(f.amount);
        if (f.type === 'DISCOUNT') disc += amt;
        else if (f.type !== 'PAYMENT' && f.type !== 'REFUND') {
          charges += amt;
          if (f.type === 'TAX') tax += amt;
        }
      }
      const net = Math.max(0, charges - disc);
      if (net > 0 || tax > 0) {
        addBucket(bk.gstProfileId, bk.businessNameSnapshot, bk.gstinSnapshot, net, tax);
      }
    }

    const rows = [...buckets.values()];
    const consolidated = rows.reduce(
      (acc, r) => ({
        totalSales: round2(acc.totalSales + r.totalSales),
        taxableAmount: round2(acc.taxableAmount + r.taxableAmount),
        cgst: round2(acc.cgst + r.cgst),
        sgst: round2(acc.sgst + r.sgst),
        igst: round2(acc.igst + r.igst),
        totalGst: round2(acc.totalGst + r.totalGst),
        invoiceCount: acc.invoiceCount + r.invoiceCount,
      }),
      { totalSales: 0, taxableAmount: 0, cgst: 0, sgst: 0, igst: 0, totalGst: 0, invoiceCount: 0 },
    );

    return { from, to, profiles: rows, consolidated };
  }
}
