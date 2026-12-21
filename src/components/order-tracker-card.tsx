"use client";

import { CheckCircle2, Clock, PackageCheck, Truck, XCircle } from "lucide-react";
import { useEffect, useState } from "react";

const STAGES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

interface TrackPayload {
  order_id: string;
  status: string;
  restaurant?: { name: string };
  total?: number;
  eta_minutes?: number;
  remaining_eta_minutes?: number;
}

export function OrderTrackerCard({
  orderId,
  token,
}: {
  orderId: string;
  token: string;
}) {
  const [data, setData] = useState<TrackPayload>({
    order_id: orderId,
    status: "PLACED",
  });

  useEffect(() => {
    const controller = new AbortController();

    async function connect() {
      try {
        const res = await fetch(`/api/orders/${orderId}/stream`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame
              .split("\n")
              .find((l) => l.startsWith("data: "));
            if (!line) continue;
            try {
              const parsed = JSON.parse(line.slice(6)) as TrackPayload;
              setData(parsed);
            } catch {
              // Ignore malformed SSE chunk
            }
          }
        }
      } catch {
        // Stream aborted on unmount
      }
    }

    void connect();
    return () => controller.abort();
  }, [orderId, token]);

  const cancelled = data.status === "CANCELLED";
  const currentIdx = STAGES.indexOf(data.status as (typeof STAGES)[number]);

  return (
    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-4 text-xs text-slate-100">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-emerald-300">
          {cancelled ? (
            <XCircle className="h-4 w-4 text-red-400" />
          ) : data.status === "DELIVERED" ? (
            <PackageCheck className="h-4 w-4 text-emerald-400" />
          ) : (
            <Truck className="h-4 w-4 text-orange-400" />
          )}
          <span>Order {data.order_id.slice(0, 12)}…</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-200">
          <Clock className="h-3 w-3 text-orange-400" />
          {data.status === "DELIVERED"
            ? "Delivered"
            : cancelled
              ? "Cancelled"
              : `${data.remaining_eta_minutes ?? data.eta_minutes ?? "?"} min left`}
        </span>
      </div>

      {!cancelled && (
        <div className="mt-3 grid grid-cols-5 gap-1.5">
          {STAGES.map((stage, i) => {
            const done = currentIdx >= i;
            return (
              <div key={stage} className="space-y-1">
                <div
                  className={`h-1.5 rounded-full transition-all ${
                    done ? "bg-emerald-400" : "bg-slate-700"
                  }`}
                />
                <div
                  className={`flex items-center gap-0.5 text-[9px] font-medium leading-tight ${
                    done ? "text-emerald-300" : "text-slate-500"
                  }`}
                >
                  {done && <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />}
                  <span className="truncate">{stage.replaceAll("_", " ")}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
