import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Online = guest ordered via website/QR; Offline = entered by staff.
export function ChannelBadge({ channel, platform }: { channel: "STAFF" | "ONLINE"; platform?: string | null }) {
  if (platform) {
    return (
      <Badge variant="secondary" className={cn("font-medium", platform === "SWIGGY" ? "bg-orange-100 text-orange-800" : "bg-rose-100 text-rose-800")}>
        {platform === "SWIGGY" ? "Swiggy" : "Zomato"}
      </Badge>
    );
  }
  const online = channel === "ONLINE";
  return (
    <Badge
      variant="secondary"
      className={cn(
        "font-normal",
        online ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground",
      )}
    >
      {online ? "Online" : "Offline"}
    </Badge>
  );
}

export const ORDER_TYPE_LABEL: Record<string, string> = {
  DINE_IN: "Dine-in",
  TAKEAWAY: "Takeaway",
  DELIVERY: "Delivery",
  DRIVE_THRU: "Drive-thru",
  QR_ORDER: "QR order",
  KIOSK: "Kiosk",
  PHONE: "Phone",
};

export function TypeBadge({ type }: { type: string }) {
  return (
    <Badge variant="secondary" className="font-normal">
      {ORDER_TYPE_LABEL[type] ?? type.replace("_", " ")}
    </Badge>
  );
}
