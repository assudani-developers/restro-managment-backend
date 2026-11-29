"use client";

import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useBranch } from "@/hooks/use-branch";
import { api } from "@/lib/api";

export function IcalLinks() {
  const { branchId } = useBranch();
  const { data } = useQuery({
    queryKey: ["ical-links", branchId],
    queryFn: () => api.get<{ id: string; name: string; path: string }[]>(`/hotel/ical-links?branchId=${branchId}`),
    enabled: !!branchId,
  });
  return (
    <Card className="flex flex-col gap-4 p-6">
      <div>
        <h2 className="text-lg font-semibold">Booking site calendars (iCal)</h2>
        <p className="text-sm text-muted-foreground">
          Paste a link into the matching room type on Airbnb, Booking.com or similar so sold-out nights are blocked there. This is one
          way only: bookings made on those sites must still be entered here.
        </p>
      </div>
      {data?.length === 0 && <p className="text-sm text-muted-foreground">Add room types first.</p>}
      {data?.map((c) => (
        <div key={c.id} className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
          <span className="text-sm font-medium">{c.name}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void navigator.clipboard.writeText(`${window.location.origin}${c.path}`).then(
                () => toast.success("Calendar link copied"),
                () => toast.error("Could not copy the link"),
              )
            }
          >
            Copy link
          </Button>
        </div>
      ))}
    </Card>
  );
}
