"use client";

import { ArrowLeft, Check, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

interface TokenRow {
  id: string;
  label: string;
  createdAt: string;
  revokedAt: string | null;
}

export default function TokensPage() {
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [label, setLabel] = useState("Cursor MCP");
  const [newToken, setNewToken] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTokens = useCallback(async () => {
    const res = await fetch("/api/tokens");
    if (!res.ok) {
      setError("Please log in to manage MCP tokens.");
      return;
    }
    const data = (await res.json()) as { tokens: TokenRow[] };
    setTokens(data.tokens);
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  const createToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label }),
    });
    const data = (await res.json()) as {
      token?: string;
      error?: { message: string };
    };
    if (!res.ok || !data.token) {
      setError(data.error?.message ?? "Could not create token");
      return;
    }
    setNewToken(data.token);
    await loadTokens();
  };

  const revokeToken = async (id: string) => {
    const res = await fetch(`/api/tokens/${id}`, { method: "DELETE" });
    if (res.ok) await loadTokens();
  };

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  };

  const mcpUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/mcp`
      : "http://localhost:3000/mcp";
  const tokenPlaceholder = newToken ?? "<YOUR_MCP_TOKEN>";

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: mcpUrl,
          headers: { Authorization: `Bearer ${tokenPlaceholder}` },
        },
      },
    },
    null,
    2,
  );

  const mcpRemoteConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          command: "npx",
          args: [
            "mcp-remote",
            mcpUrl,
            "--header",
            `Authorization: Bearer ${tokenPlaceholder}`,
          ],
        },
      },
    },
    null,
    2,
  );

  const inspectorCmd = `npx @modelcontextprotocol/inspector`;

  return (
    <div className="min-h-screen bg-slate-950 p-4 text-slate-100">
      <div className="mx-auto max-w-2xl space-y-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Genie
        </Link>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-orange-400" />
            <h1 className="text-lg font-semibold">MCP Bearer Tokens</h1>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Tokens are stored as SHA-256 hashes only. Copy the plaintext when
            created — it will not be shown again.
          </p>

          <form onSubmit={createToken} className="mt-4 flex gap-2">
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Token label"
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-600"
            >
              <Plus className="h-4 w-4" />
              Create Token
            </button>
          </form>

          {newToken && (
            <div className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs">
              <div className="font-semibold text-emerald-300">
                Copy this token now (shown once):
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <code className="flex-1 truncate rounded bg-slate-950 px-2 py-1 font-mono text-emerald-200">
                  {newToken}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText("raw", newToken)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-emerald-200"
                >
                  {copied === "raw" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  Copy
                </button>
              </div>
            </div>
          )}

          {error && (
            <p className="mt-3 rounded-lg bg-red-950/60 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void copyText("cursor", cursorConfig)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs hover:border-orange-500/60"
            >
              {copied === "cursor" ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-orange-400" />
              )}
              Copy Cursor MCP Config
            </button>
            <button
              type="button"
              onClick={() => void copyText("remote", mcpRemoteConfig)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs hover:border-orange-500/60"
            >
              {copied === "remote" ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-orange-400" />
              )}
              Copy mcp-remote Config
            </button>
            <button
              type="button"
              onClick={() => void copyText("inspector", inspectorCmd)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs hover:border-orange-500/60"
            >
              {copied === "inspector" ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-orange-400" />
              )}
              Copy Inspector Cmd
            </button>
          </div>

          <ul className="mt-5 divide-y divide-slate-800 text-xs">
            {tokens.map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between py-2.5"
              >
                <div>
                  <div className="font-medium text-white">{t.label}</div>
                  <div className="text-slate-400">
                    {t.revokedAt ? "Revoked" : "Active"} ·{" "}
                    {new Date(t.createdAt).toLocaleDateString()}
                  </div>
                </div>
                {!t.revokedAt && (
                  <button
                    type="button"
                    onClick={() => void revokeToken(t.id)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-red-400 hover:bg-red-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
