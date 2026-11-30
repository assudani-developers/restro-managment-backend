"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export default function GuestFeedbackPage() {
  const { branchId } = useParams<{ branchId: string }>();
  const url = `/public/branch/${branchId}/feedback`;
  const place = useQuery({ queryKey: ["feedback-place", branchId], queryFn: () => api.get<{ restaurant: string; branch: string }>(url) });
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const send = useMutation({
    mutationFn: () =>
      api.post(url, {
        rating,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      }),
  });

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4">
      <Card className="flex w-full max-w-md flex-col gap-4 p-6">
        {place.isError ? (
          <p className="text-center text-sm text-muted-foreground">This feedback link is not valid.</p>
        ) : send.isSuccess ? (
          <p role="status" className="py-8 text-center text-lg font-medium text-foreground">Thank you for your feedback.</p>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              send.mutate();
            }}
          >
            <div className="text-center">
              <h1 className="text-xl font-semibold text-foreground">{place.data?.restaurant ?? " "}</h1>
              <p className="text-sm text-muted-foreground">How was your visit?</p>
            </div>
            <div className="flex justify-center gap-1" role="radiogroup" aria-label="Rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => setRating(n)} className="p-1.5">
                  <Star className={cn("h-9 w-9", n <= rating ? "fill-amber-400 text-amber-500" : "text-muted-foreground")} />
                </button>
              ))}
            </div>
            <Textarea aria-label="Comment" placeholder="Tell us more (optional)" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
            <Input aria-label="Your name" placeholder="Your name (optional)" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            <Input aria-label="Phone number" placeholder="Phone (optional)" inputMode="numeric" maxLength={15} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} />
            {send.isError && <p role="alert" className="text-sm text-destructive">{send.error.message}</p>}
            <Button type="submit" disabled={!rating || send.isPending}>Send feedback</Button>
          </form>
        )}
      </Card>
    </main>
  );
}
