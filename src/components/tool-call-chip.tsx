"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Wrench,
} from "lucide-react";
import { useState } from "react";

interface ToolInvocationProp {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  state: "partial-call" | "call" | "result";
  result?: unknown;
}

function summarizeArgs(args: Record<string, unknown>): string {
  const entries = Object.entries(args).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return "no arguments";
  return entries
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(", ");
}

function summarizeResult(toolName: string, result: unknown): {
  summary: string;
  errorCode: string | null;
} {
  if (!result || typeof result !== "object") {
    return { summary: "Done", errorCode: null };
  }
  const r = result as Record<string, unknown>;
  if ("error" in r && typeof r.error === "object" && r.error !== null) {
    const err = r.error as { code?: string; message?: string };
    return {
      summary: err.message ?? "Blocked by policy",
      errorCode: err.code ?? "ERROR",
    };
  }
  if (toolName === "search_restaurants") {
    return { summary: `${String(r.count ?? 0)} restaurant(s) found`, errorCode: null };
  }
  if (toolName === "get_menu") {
    return {
      summary: `${String(r.dish_count ?? 0)} dishes (${String(r.hidden_unsafe_count ?? 0)} unsafe hidden)`,
      errorCode: null,
    };
  }
  if (toolName === "add_to_cart" || toolName === "view_cart") {
    return {
      summary: `${String(r.item_count ?? 0)} item(s) · ₹${String(r.total ?? 0)}`,
      errorCode: null,
    };
  }
  if (toolName === "preview_order") {
    return {
      summary: `Preview ready · ₹${String(r.total ?? 0)} · ETA ${String(r.eta_minutes ?? "?")} min`,
      errorCode: null,
    };
  }
  if (toolName === "place_order") {
    return {
      summary: `Order ${String(r.order_id ?? "")} · ${String(r.status ?? "PLACED")}`,
      errorCode: null,
    };
  }
  if (toolName === "track_order") {
    return {
      summary: `${String(r.status ?? "")} · ETA ${String(r.remaining_eta_minutes ?? "?")} min`,
      errorCode: null,
    };
  }
  if (toolName === "cancel_order") {
    return { summary: `Cancelled ${String(r.order_id ?? "")}`, errorCode: null };
  }
  return { summary: "Completed", errorCode: null };
}

export function ToolCallChip({ inv }: { inv: ToolInvocationProp }) {
  const [open, setOpen] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  const isDone = inv.state === "result";
  const { summary, errorCode } = isDone
    ? summarizeResult(inv.toolName, inv.result)
    : { summary: "Running...", errorCode: null };

  return (
    <div
      className={`rounded-xl border text-xs transition ${
        errorCode
          ? "border-red-500/40 bg-red-950/40 text-red-200"
          : "border-slate-700/80 bg-slate-900/80 text-slate-200"
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        )}
        <Wrench className="h-3.5 w-3.5 shrink-0 text-orange-400" />
        <span className="font-mono font-semibold text-orange-300">
          {inv.toolName}
        </span>
        {errorCode && (
          <span className="rounded bg-red-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-300">
            {errorCode}
          </span>
        )}
        <span className="truncate text-slate-400">{summary}</span>
        <span className="ml-auto shrink-0">
          {!isDone ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-400" />
          ) : errorCode ? (
            <AlertTriangle className="h-3.5 w-3.5 text-red-400" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          )}
        </span>
      </button>

      {open && (
        <div className="space-y-2 border-t border-slate-800 px-3 py-2">
          <div className="text-[11px] text-slate-300">
            <span className="font-semibold text-slate-400">Args: </span>
            <span className="font-mono">{summarizeArgs(inv.args)}</span>
          </div>
          <div className="text-[11px] text-slate-300">
            <span className="font-semibold text-slate-400">Result: </span>
            {summary}
          </div>
          <button
            type="button"
            onClick={() => setShowRaw((s) => !s)}
            className="text-[11px] font-medium text-orange-400 hover:text-orange-300"
          >
            {showRaw ? "Hide raw JSON" : "Show raw JSON"}
          </button>
          {showRaw && (
            <pre className="max-h-48 overflow-auto rounded-lg bg-slate-950 p-2 text-[10px] leading-snug text-slate-300">
              {JSON.stringify(
                { args: inv.args, ...(isDone ? { result: inv.result } : {}) },
                null,
                2,
              )}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
