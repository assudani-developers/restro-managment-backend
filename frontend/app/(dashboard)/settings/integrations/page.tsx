"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { SettingsTabs } from "@/components/settings/settings-tabs";
import { Card } from "@/components/ui/card";
import { useBranch } from "@/hooks/use-branch";
import { useWebhooks } from "@/hooks/use-webhooks";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Integration {
  name: string;
  detail: string;
  status: string;
  on?: boolean;
  /** Omit when there is nothing to set up yet. */
  href?: string;
}

// Only list something as connectable if the code behind it exists. The
// partner platforms below need their approval and API access first.
const PARTNER_REQUIRED: Integration[] = [
  { name: "Swiggy", detail: "Automatic orders need Swiggy partner access. Until then, enter them in POS under Takeaway.", status: "Manual entry" },
  { name: "Zomato", detail: "Automatic orders need Zomato partner access. Until then, enter them in POS under Takeaway.", status: "Manual entry" },
  { name: "Booking.com / MakeMyTrip (two-way)", detail: "Channel manager that imports OTA bookings. Today only the one-way iCal calendar works.", status: "Not available yet" },
  { name: "WhatsApp Business", detail: "Send bills and booking messages automatically.", status: "Not available yet" },
];

function Grid({ title, items }: { title: string; items: Integration[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((i) => (
          <Card key={i.name} className="flex flex-col gap-2 p-5">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-medium text-foreground">{i.name}</h3>
              <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium", i.on ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground")}>
                {i.status}
              </span>
            </div>
            <p className="flex-1 text-sm text-muted-foreground">{i.detail}</p>
            {i.href && (
              <Link href={i.href} className="text-sm font-medium text-primary hover:underline">
                Manage
              </Link>
            )}
          </Card>
        ))}
      </div>
    </section>
  );
}

export default function IntegrationsPage() {
  const { branchId } = useBranch();
  const gateway = useQuery({
    queryKey: ["payment-gateway", branchId],
    queryFn: () => api.get<{ configured: boolean }>(`/payment-gateway?branchId=${branchId}`),
    enabled: !!branchId,
  });
  const hooks = useWebhooks();
  const activeHooks = hooks.data?.filter((h) => h.isActive).length ?? 0;

  const available: Integration[] = [
    {
      name: "Razorpay",
      detail: "Online payment for QR menu guests.",
      status: gateway.data ? (gateway.data.configured ? "Connected" : "Not set up") : "…",
      on: gateway.data?.configured,
      href: "/settings",
    },
    { name: "Booking site calendars (iCal)", detail: "Block sold-out nights on Airbnb, Booking.com and similar. One way only.", status: "Available", href: "/hotel-setup" },
    { name: "Webhooks", detail: "Send order and payment events to another system.", status: hooks.data ? (activeHooks ? `${activeHooks} active` : "Not set up") : "…", on: activeHooks > 0, href: "/settings/webhooks" },
    { name: "API keys", detail: "Let your website or another app read the menu, place orders and book tables.", status: "Available", href: "/settings/api-keys" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[32px] font-semibold tracking-tight text-foreground">Settings</h1>
        <p className="text-sm text-muted-foreground">Connect outside services</p>
      </div>
      <SettingsTabs />
      <Grid title="Ready to use" items={available} />
      <Grid title="Needs partner approval" items={PARTNER_REQUIRED} />
    </div>
  );
}
