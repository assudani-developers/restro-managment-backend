"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { api } from "@/lib/api";

interface GatewayConfig {
  configured: boolean;
  keyId: string | null;
}

export function PaymentGatewayCard({ branchId }: { branchId: string }) {
  const qc = useQueryClient();
  const url = `/payment-gateway?branchId=${branchId}`;
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const { data } = useQuery({ queryKey: ["payment-gateway", branchId], queryFn: () => api.get<GatewayConfig>(url) });
  const done = (text: string) => {
    toast.success(text);
    setKeyId("");
    setKeySecret("");
    void qc.invalidateQueries({ queryKey: ["payment-gateway", branchId] });
  };
  const onError = (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not save");
  const save = useMutation({ mutationFn: () => api.put(url, { keyId, keySecret }), onSuccess: () => done("Online payment saved"), onError });
  const remove = useMutation({ mutationFn: () => api.delete(url), onSuccess: () => done("Online payment turned off"), onError });

  return (
    <Card className="flex flex-col gap-4 p-6">
      <div>
        <h2 className="text-[18px] font-medium text-foreground">Online payment (Razorpay)</h2>
        <p className="text-sm text-muted-foreground">
          {data?.configured
            ? `On, using key ${data.keyId}. Guests can pay after you accept their order.`
            : "Off. Add your Razorpay API keys to let QR menu guests pay online."}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input placeholder="Key ID (rzp_live_…)" value={keyId} onChange={(e) => setKeyId(e.target.value)} autoComplete="off" />
        <PasswordInput placeholder="Key secret" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} autoComplete="new-password" />
      </div>
      <div className="flex gap-2">
        <Button onClick={() => save.mutate()} disabled={!keyId || !keySecret || save.isPending}>
          Save keys
        </Button>
        {data?.configured && (
          <Button variant="outline" onClick={() => remove.mutate()} disabled={remove.isPending}>
            Turn off
          </Button>
        )}
      </div>
    </Card>
  );
}
