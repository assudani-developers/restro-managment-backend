"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { QueryError } from "@/components/ui/query-error";
import { api } from "@/lib/api";
import { formatCurrency } from "@/lib/format";

interface AuditReport {
  date: string;
  rooms: number;
  inHouse: number;
  restaurantReceipts: { method: string; amount: number }[];
  folio: { type: string; amount: number }[];
  warnings: string[];
  closedAt: string | null;
}

const today = () => new Date().toLocaleDateString("en-CA");
const label = (s: string) => s.replace(/_/g, " ").toLowerCase();

function Lines({ title, rows }: { title: string; rows: { name: string; amount: number }[] }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">Nothing recorded</p>}
      {rows.map((r) => (
        <div key={r.name} className="flex justify-between border-b border-border/60 py-1.5 text-sm capitalize">
          <span>{r.name}</span>
          <span className="tabular-nums">{formatCurrency(r.amount)}</span>
        </div>
      ))}
    </div>
  );
}

export function NightAuditTab({ branchId }: { branchId: string | null }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(today());
  const key = ["night-audit", branchId, date];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api.get<AuditReport>(`/accounting/night-audit?branchId=${branchId}&date=${date}`),
    enabled: !!branchId && !!date,
  });
  const close = useMutation({
    mutationFn: (acceptWarnings: boolean) =>
      api.post<AuditReport>(`/accounting/night-audit?branchId=${branchId}`, { date, acceptWarnings }),
    onSuccess: (data) => {
      toast.success("Night audit closed");
      qc.setQueryData(key, data);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not close the day"),
  });
  const report = query.data;

  return (
    <Card className="flex flex-col gap-4 p-6">
      <Input type="date" className="w-44" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
      {query.isError && <QueryError error={query.error} what="the night audit" onRetry={() => void query.refetch()} />}
      {report && (
        <>
          <p className="text-sm text-muted-foreground">
            {report.rooms > 0 ? `${report.inHouse} of ${report.rooms} rooms in house` : "Restaurant day summary"}
          </p>
          <div className="grid gap-6 sm:grid-cols-2">
            <Lines title="Restaurant receipts" rows={report.restaurantReceipts.map((r) => ({ name: label(r.method), amount: r.amount }))} />
            <Lines title="Room folio entries" rows={report.folio.map((f) => ({ name: label(f.type), amount: f.amount }))} />
          </div>
          {report.warnings.length > 0 && (
            <ul className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {report.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {report.closedAt ? (
            <p className="text-sm font-semibold text-emerald-700">Audited on {new Date(report.closedAt).toLocaleString("en-IN")}</p>
          ) : (
            <Button className="w-fit" disabled={close.isPending} onClick={() => close.mutate(report.warnings.length > 0)}>
              {report.warnings.length > 0 ? "Close day despite warnings" : "Close day"}
            </Button>
          )}
        </>
      )}
    </Card>
  );
}

export function TallyTab({ branchId }: { branchId: string | null }) {
  const [range, setRange] = useState({ from: today().slice(0, 8) + "01", to: today() });
  const href = `/api/v1/accounting/tally?branchId=${branchId}&from=${range.from}&to=${range.to}`;
  return (
    <Card className="flex flex-col gap-4 p-6">
      <p className="text-sm text-muted-foreground">
        Restaurant sales (one voucher per day), refunds and expenses as XML. In Tally use Import Data → Vouchers. Room and event
        income is not included. Try it on a test company first.
      </p>
      <div className="flex flex-wrap gap-2">
        <Input type="date" className="w-44" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        <Input type="date" className="w-44" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
      </div>
      <Button className="w-fit" nativeButton={false} render={<a href={href} download />}>
        <Download data-icon="inline-start" />
        Download Tally XML
      </Button>
    </Card>
  );
}
