"use client";

import { useQuery } from "@tanstack/react-query";
import { CloudOff, RefreshCw } from "lucide-react";
import { useSyncExternalStore } from "react";
import type { SyncStatus } from "@/hooks/use-sync";
import { api } from "@/lib/api";
import { useRealtimeState } from "@/lib/realtime-status";

const subscribe = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

/**
 * Says when this screen has lost its server, and (for admins on a local
 * install) when changes are still waiting to reach the central server.
 */
export function ConnectionStatus({ canSeeSync }: { canSeeSync: boolean }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const realtime = useRealtimeState();
  const { data } = useQuery({
    queryKey: ["sync", "status"],
    queryFn: () => api.get<SyncStatus>("/sync/status"),
    enabled: canSeeSync,
    refetchInterval: 10_000,
  });
  const cut = !online || realtime === "offline";
  const syncing = data?.enabled && data.role === "client";

  if (cut) {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800">
        <CloudOff className="h-3.5 w-3.5" /> No connection
      </span>
    );
  }
  if (syncing && (data.lastError || data.pendingChanges > 0)) {
    return (
      <span role="status" title={data.lastError ?? undefined} className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
        <RefreshCw className="h-3.5 w-3.5" />
        {data.lastError ? "Sync waiting" : "Syncing"}
        {data.pendingChanges > 0 && ` · ${data.pendingChanges}`}
      </span>
    );
  }
  return null;
}
