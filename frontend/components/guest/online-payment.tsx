"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { formatCurrency } from "@/lib/format";

interface PayState {
  status: string;
  acceptance: string;
  balanceDue: number;
  canPayOnline: boolean;
}

interface Checkout {
  keyId: string;
  razorpayOrderId: string;
  amount: number;
  currency: string;
  name: string;
}

interface RazorpayResult {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadCheckout() {
  return new Promise<void>((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load the payment window"));
    document.body.appendChild(script);
  });
}

const message = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Payment failed");

/** Live order state after ordering, with online payment once staff accept. */
export function OnlinePayment({
  orderId,
  token,
  currency,
  onAcceptance,
}: {
  orderId: string;
  token: string;
  currency: string;
  onAcceptance: (acceptance: string) => void;
}) {
  const state = useQuery({
    queryKey: ["public-pay", orderId],
    queryFn: () => api.get<PayState>(`/public/pay/${orderId}?token=${token}`),
    refetchInterval: 8000,
  });

  // Keep the surrounding "waiting for confirmation" screen in step.
  const acceptance = state.data?.acceptance;
  useEffect(() => {
    if (acceptance) onAcceptance(acceptance);
  }, [acceptance, onAcceptance]);

  const confirm = useMutation({
    mutationFn: (r: RazorpayResult) =>
      api.post(`/public/pay/${orderId}/confirm`, {
        token,
        razorpayOrderId: r.razorpay_order_id,
        paymentId: r.razorpay_payment_id,
        signature: r.razorpay_signature,
      }),
    retry: 2,
    onSuccess: () => {
      toast.success("Payment received. Thank you!");
      void state.refetch();
    },
    onError: (e) => toast.error(message(e)),
  });

  const pay = useMutation({
    mutationFn: async () => {
      const checkout = await api.post<Checkout>(`/public/pay/${orderId}/start`, { token });
      await loadCheckout();
      new window.Razorpay!({
        key: checkout.keyId,
        order_id: checkout.razorpayOrderId,
        amount: checkout.amount,
        currency: checkout.currency,
        name: checkout.name,
        handler: (result: RazorpayResult) => confirm.mutate(result),
      }).open();
    },
    onError: (e) => toast.error(message(e)),
  });

  const data = state.data;
  if (!data) return null;
  if (data.acceptance === "REJECTED" || data.status === "CANCELLED") {
    return <p className="mt-4 text-sm font-semibold text-rose-600">Sorry, this order could not be accepted.</p>;
  }
  if (data.status === "PAID") {
    return <p className="mt-4 text-sm font-semibold text-emerald-700">Paid in full.</p>;
  }
  if (!data.canPayOnline) return null;
  return (
    <button
      type="button"
      onClick={() => pay.mutate()}
      disabled={pay.isPending || confirm.isPending}
      className="mt-4 h-12 w-full rounded-xl bg-emerald-600 text-sm font-bold text-white disabled:opacity-60"
    >
      {confirm.isPending ? "Confirming payment…" : `Pay ${formatCurrency(data.balanceDue, currency)} online`}
    </button>
  );
}
