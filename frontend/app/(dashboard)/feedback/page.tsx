"use client";

import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { QueryError } from "@/components/ui/query-error";
import { useBranch } from "@/hooks/use-branch";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

interface FeedbackSummary {
  total: number;
  average: number;
  counts: number[];
  items: { id: string; rating: number; comment: string | null; name: string | null; phone: string | null; createdAt: string }[];
}

const noSubscribe = () => () => {};

export default function FeedbackPage() {
  const { branchId } = useBranch();
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const { data, isError, error, refetch } = useQuery({
    queryKey: ["feedback", branchId],
    queryFn: () => api.get<FeedbackSummary>(`/feedback?branchId=${branchId}`),
    enabled: !!branchId,
    refetchInterval: 30_000,
  });
  const link = branchId && origin ? `${origin}/feedback/${branchId}` : "";

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <h1 className="text-[32px] font-semibold tracking-tight text-foreground">Feedback</h1>
        <p className="text-sm text-muted-foreground">Ratings and comments from your guests</p>
      </div>
      {isError && <QueryError error={error} what="feedback" onRetry={() => void refetch()} />}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col gap-3 p-5">
          <p className="text-4xl font-semibold text-foreground">{data?.total ? data.average.toFixed(1) : "–"}</p>
          <p className="text-sm text-muted-foreground">Average of {data?.total ?? 0} ratings</p>
          {[5, 4, 3, 2, 1].map((n) => (
            <div key={n} className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="w-8">{n} ★</span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                <span className="block h-full bg-amber-400" style={{ width: `${data?.total ? (data.counts[n - 1] / data.total) * 100 : 0}%` }} />
              </span>
              <span className="w-8 text-right tabular-nums">{data?.counts[n - 1] ?? 0}</span>
            </div>
          ))}
        </Card>
        <Card className="flex flex-col items-center gap-3 p-5 text-center">
          <h2 className="font-medium text-foreground">Guest feedback QR</h2>
          {link && <QRCodeSVG value={link} size={160} />}
          <p className="text-xs text-muted-foreground">Print it on the bill counter or tables.</p>
          <Button
            size="sm"
            variant="outline"
            disabled={!link}
            onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("Could not copy the link"))}
          >
            Copy link
          </Button>
        </Card>
      </div>
      {data?.total === 0 && <p className="text-center text-sm text-muted-foreground">No feedback yet.</p>}
      {data?.items.map((f) => (
        <Card key={f.id} className="flex flex-col gap-1.5 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="flex" aria-label={`${f.rating} out of 5`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} className={cn("h-4 w-4", n <= f.rating ? "fill-amber-400 text-amber-500" : "text-muted-foreground")} />
              ))}
            </span>
            <span className="text-xs text-muted-foreground">{new Date(f.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
          </div>
          {f.comment && <p className="text-sm text-foreground">{f.comment}</p>}
          {(f.name || f.phone) && <p className="text-xs text-muted-foreground">{[f.name, f.phone].filter(Boolean).join(" · ")}</p>}
        </Card>
      ))}
    </div>
  );
}
