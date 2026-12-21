"use client";

import { useChat } from "ai/react";
import {
  AlertTriangle,
  Bot,
  ChefHat,
  Clock,
  KeyRound,
  Loader2,
  LogIn,
  Mic,
  MicOff,
  Minus,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  User,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ToolCallChip } from "./tool-call-chip";
import { OrderTrackerCard } from "./order-tracker-card";

interface UserProfile {
  id: string;
  name: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  addressText: string;
  budget: number;
}

interface CartItem {
  dish_id: string;
  name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

interface CartView {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  } | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  total: number;
  eta_minutes: number | null;
  requires_high_value_confirm: boolean;
  address_text: string;
  warnings: string[];
}

const EXAMPLE_PROMPTS = [
  "Order spicy veg under ₹300 that arrives in 30 minutes",
  "Koi spicy veg biryani ₹300 ke andar, peanut bilkul nahi",
  "Get me a light Jain lunch",
  "Order 10 paneer biryanis for the office",
];

const ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;

const CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

export function GenieApp() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [diet, setDiet] = useState<UserProfile["diet"]>("veg");
  const [city, setCity] = useState("Bengaluru");
  const [budget, setBudget] = useState(500);
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>(["peanut"]);

  // Bonus B: Voice (Web Speech API)
  const [voiceLang, setVoiceLang] = useState<"en-IN" | "hi-IN">("en-IN");
  const [listening, setListening] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  // Bonus C: Contextual IST + weather suggestions
  const [weatherChips, setWeatherChips] = useState<
    Array<{ label: string; prompt: string; reason: string }>
  >([]);

  // Bonus D: Group order share link
  const [groupSharePath, setGroupSharePath] = useState<string | null>(null);

  const authHeaders = useCallback(
    (authToken?: string | null): HeadersInit =>
      authToken ? { Authorization: `Bearer ${authToken}` } : {},
    [],
  );

  const fetchProfile = useCallback(
    async (authToken?: string | null) => {
      const res = await fetch("/api/auth/me", {
        headers: authHeaders(authToken),
      });
      if (res.ok) {
        const data = (await res.json()) as { user: UserProfile };
        setProfile(data.user);
        return true;
      }
      return false;
    },
    [authHeaders],
  );

  const fetchCart = useCallback(
    async (authToken?: string | null) => {
      const res = await fetch("/api/cart", {
        headers: authHeaders(authToken),
      });
      if (res.ok) {
        setCart((await res.json()) as CartView);
      }
    },
    [authHeaders],
  );

  // Auto-resume logged-in cookie session if present
  useEffect(() => {
    void (async () => {
      const ok = await fetchProfile(null);
      if (ok) {
        setToken("cookie");
        await fetchCart(null);
      }
    })();
  }, [fetchProfile, fetchCart]);

  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    append,
    reload,
    isLoading,
    setInput,
    error: chatError,
    setMessages,
  } = useChat({
    api: "/api/chat",
    headers: token && token !== "cookie" ? { Authorization: `Bearer ${token}` } : undefined,
    onFinish: (msg) => {
      void fetchCart(token && token !== "cookie" ? token : null);
      if (
        readAloud &&
        typeof window !== "undefined" &&
        "speechSynthesis" in window &&
        msg.content
      ) {
        const utter = new SpeechSynthesisUtterance(msg.content);
        utter.lang = voiceLang;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utter);
      }
    },
  });

  useEffect(() => {
    const activeCity = profile?.city ?? city;
    void (async () => {
      try {
        const res = await fetch(
          `/api/suggestions?city=${encodeURIComponent(activeCity)}`,
        );
        if (res.ok) {
          const data = (await res.json()) as {
            suggestions?: Array<{ label: string; prompt: string; reason: string }>;
          };
          setWeatherChips(data.suggestions ?? []);
        }
      } catch {
        // Non-blocking fallback
      }
    })();
  }, [profile?.city, city]);

  const startVoiceInput = () => {
    setVoiceNotice(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Rec) {
      setVoiceNotice(
        "Voice input is not supported in this browser. Please use Chrome or Edge.",
      );
      return;
    }
    const recognition = new Rec();
    recognition.lang = voiceLang;
    recognition.interimResults = false;
    recognition.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript ?? "";
      if (transcript) setInput(transcript);
    };
    recognition.onerror = () => {
      setListening(false);
      setVoiceNotice("Microphone capture failed or permission was denied.");
    };
    recognition.onend = () => setListening(false);
    setListening(true);
    recognition.start();
  };

  const createGroupOrder = async () => {
    const res = await fetch("/api/group", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(token && token !== "cookie" ? token : null),
      },
      body: JSON.stringify({
        restaurant_id: cart?.restaurant?.id,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { share_path: string };
      setGroupSharePath(data.share_path);
    }
  };

  const startDemoSession = async () => {
    setSessionLoading(true);
    setSessionError(null);
    try {
      const res = await fetch("/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet,
          allergens: selectedAllergens,
          city,
          budget,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        error?: { message: string };
      };
      if (!res.ok || !data.token) {
        throw new Error(data.error?.message ?? "Failed to create session");
      }
      setMessages([]);
      setToken(data.token);
      await fetchProfile(data.token);
      await fetchCart(data.token);
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : "Session error");
    } finally {
      setSessionLoading(false);
    }
  };

  const updateCartQty = async (dishId: string, nextQty: number) => {
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(token && token !== "cookie" ? token : null),
      },
      body: JSON.stringify({
        dish_id: dishId,
        quantity: Math.max(0, Math.min(20, nextQty)),
        mode: "set",
      }),
    });
    if (res.ok) {
      setCart((await res.json()) as CartView);
    }
  };

  const clearCart = async () => {
    const res = await fetch("/api/cart", {
      method: "DELETE",
      headers: authHeaders(token && token !== "cookie" ? token : null),
    });
    if (res.ok) {
      setCart((await res.json()) as CartView);
    }
  };

  const toggleAllergen = (a: string) => {
    setSelectedAllergens((prev) =>
      prev.includes(a) ? prev.filter((item) => item !== a) : [...prev, a],
    );
  };

  const latestPreview = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const invs = messages[i]?.toolInvocations ?? [];
      for (let j = invs.length - 1; j >= 0; j--) {
        const inv = invs[j]!;
        if (inv.toolName === "place_order" && inv.state === "result") return null;
        if (
          inv.toolName === "preview_order" &&
          inv.state === "result" &&
          typeof inv.result === "object" &&
          inv.result !== null &&
          !("error" in inv.result)
        ) {
          return inv.result as {
            confirmation_id: string;
            total: number;
            eta_minutes: number;
            address_text: string;
            high_value?: boolean;
          };
        }
      }
    }
    return null;
  })();

  const activeOrderId = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const invs = messages[i]?.toolInvocations ?? [];
      for (let j = invs.length - 1; j >= 0; j--) {
        const inv = invs[j]!;
        if (
          inv.toolName === "place_order" &&
          inv.state === "result" &&
          typeof inv.result === "object" &&
          inv.result !== null &&
          "order_id" in inv.result
        ) {
          return String((inv.result as { order_id: string }).order_id);
        }
      }
    }
    return null;
  })();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500 text-white">
              <ChefHat className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold leading-tight text-white">
                Twiggy Genie
              </h1>
              <p className="text-[11px] text-slate-400">
                MCP-powered food ordering
              </p>
            </div>
          </Link>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {profile && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                {profile.diet} ·{" "}
                {profile.allergens.length > 0
                  ? `no ${profile.allergens.join(", ")}`
                  : "no allergens"}{" "}
                · {profile.city} · ₹{profile.budget}
              </span>
            )}
            <Link
              href="/profile"
              className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-slate-300 hover:bg-slate-800"
            >
              Profile
            </Link>
            <Link
              href="/tokens"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-slate-300 hover:bg-slate-800"
            >
              <KeyRound className="h-3.5 w-3.5" />
              MCP Tokens
            </Link>
            {!profile && (
              <Link
                href="/login"
                className="inline-flex items-center gap-1 rounded-lg bg-orange-500 px-2.5 py-1.5 font-medium text-white hover:bg-orange-600"
              >
                <LogIn className="h-3.5 w-3.5" />
                Log in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-4 px-4 py-4 lg:grid-cols-[1fr_360px]">
        {/* Chat Column */}
        <section className="flex min-h-[78vh] flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
          {!token ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-500/20 text-orange-400">
                <Bot className="h-6 w-6" />
              </div>
              <h2 className="text-lg font-semibold text-white">
                Order safely with Genie
              </h2>
              <p className="mt-1 max-w-md text-sm text-slate-400">
                Start an instant profile session or{" "}
                <Link href="/signup" className="text-orange-400 underline">
                  sign up
                </Link>{" "}
                for saved MCP tokens and order history.
              </p>

              <div className="mt-6 grid w-full max-w-md gap-3 text-left">
                <div className="grid grid-cols-3 gap-2">
                  <label className="text-xs text-slate-400">
                    City
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">
                    Diet
                    <select
                      value={diet}
                      onChange={(e) =>
                        setDiet(e.target.value as UserProfile["diet"])
                      }
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
                    >
                      <option value="veg">veg</option>
                      <option value="jain">jain</option>
                      <option value="eggetarian">eggetarian</option>
                      <option value="nonveg">nonveg</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">
                    Budget (₹)
                    <input
                      type="number"
                      min={100}
                      max={10000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value) || 500)}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
                    />
                  </label>
                </div>

                <div>
                  <span className="text-xs text-slate-400">
                    Allergens blocked in code
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => {
                      const active = selectedAllergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                            active
                              ? "bg-red-500/20 text-red-300 ring-1 ring-red-500/40"
                              : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                          }`}
                        >
                          {a}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {sessionError && (
                  <p className="rounded-lg bg-red-950/60 px-3 py-2 text-xs text-red-300">
                    {sessionError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={startDemoSession}
                  disabled={sessionLoading}
                  className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
                >
                  {sessionLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                  Start Ordering with Genie
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {messages.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/40 p-5 text-sm">
                    <p className="font-medium text-slate-200">
                      Try one of these:
                    </p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {EXAMPLE_PROMPTS.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setInput(q)}
                          className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-left text-xs text-slate-300 transition hover:border-orange-500/60 hover:text-white"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                    {weatherChips.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {weatherChips.map((chip) => (
                          <button
                            key={chip.label}
                            type="button"
                            onClick={() => setInput(chip.prompt)}
                            title={chip.reason}
                            className="rounded-full border border-orange-500/30 bg-orange-500/10 px-3 py-1 text-[11px] font-medium text-orange-300 hover:bg-orange-500/20"
                          >
                            {chip.label} · {chip.reason}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex gap-2.5 ${
                      m.role === "user" ? "justify-end" : "justify-start"
                    }`}
                  >
                    {m.role !== "user" && (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-500/20 text-orange-400">
                        <Bot className="h-4 w-4" />
                      </div>
                    )}

                    <div
                      className={`max-w-[85%] space-y-2 rounded-2xl px-3.5 py-2.5 text-sm ${
                        m.role === "user"
                          ? "bg-orange-500 text-white"
                          : "border border-slate-800 bg-slate-950/70 text-slate-100"
                      }`}
                    >
                      {m.toolInvocations && m.toolInvocations.length > 0 && (
                        <div className="space-y-1.5">
                          {m.toolInvocations.map((inv) => (
                            <ToolCallChip
                              key={inv.toolCallId}
                              inv={inv as never}
                            />
                          ))}
                        </div>
                      )}

                      {m.content && (
                        <div className="whitespace-pre-wrap leading-relaxed">
                          {m.content}
                        </div>
                      )}
                    </div>

                    {m.role === "user" && (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-300">
                        <User className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                ))}

                {latestPreview && (
                  <div className="rounded-2xl border border-orange-500/40 bg-orange-950/20 p-4 text-xs">
                    <div className="font-semibold text-orange-300">
                      Ready to place? Confirm Order Preview
                    </div>
                    <div className="mt-1.5 text-slate-300">
                      Total: <strong>₹{latestPreview.total}</strong> · ETA:{" "}
                      <strong>{latestPreview.eta_minutes} min</strong> · Deliver
                      to: {latestPreview.address_text}
                    </div>
                    {latestPreview.high_value && (
                      <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1.5 text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Total exceeds ₹2,000 — confirming again authorizes this
                        high-value order.
                      </div>
                    )}
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void append({ role: "user", content: "yes" })}
                        disabled={isLoading}
                        className="rounded-xl bg-emerald-500 px-3.5 py-2 font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setInput("Change my order: ")
                        }
                        className="rounded-xl border border-slate-700 px-3.5 py-2 font-medium text-slate-300 hover:bg-slate-800"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )}

                {activeOrderId && (
                  <OrderTrackerCard
                    orderId={activeOrderId}
                    token={token === "cookie" ? "" : token}
                  />
                )}

                {chatError && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                    <span>{chatError.message || "Rate limit or LLM error."}</span>
                    <button
                      type="button"
                      onClick={() => void reload()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-red-500/20 px-2.5 py-1 font-medium text-red-200 hover:bg-red-500/30"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry
                    </button>
                  </div>
                )}
              </div>

              {voiceNotice && (
                <div className="border-t border-slate-800 bg-amber-950/40 px-3 py-1.5 text-[11px] text-amber-200">
                  {voiceNotice}
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                className="flex items-center gap-2 border-t border-slate-800 bg-slate-950/60 p-3"
              >
                <button
                  type="button"
                  onClick={() =>
                    setVoiceLang((l) => (l === "en-IN" ? "hi-IN" : "en-IN"))
                  }
                  className="rounded-lg border border-slate-700 px-2 py-2 font-mono text-[10px] text-slate-300 hover:bg-slate-800"
                  title="Toggle speech language"
                >
                  {voiceLang}
                </button>
                <button
                  type="button"
                  onClick={startVoiceInput}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                    listening
                      ? "border-red-500 bg-red-500/20 text-red-300"
                      : "border-slate-700 text-slate-300 hover:bg-slate-800"
                  }`}
                  aria-label="Push to talk"
                >
                  {listening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setReadAloud((r) => !r)}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                    readAloud
                      ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                      : "border-slate-700 text-slate-400 hover:bg-slate-800"
                  }`}
                  aria-label="Toggle read aloud"
                >
                  {readAloud ? (
                    <Volume2 className="h-4 w-4" />
                  ) : (
                    <VolumeX className="h-4 w-4" />
                  )}
                </button>
                <input
                  value={input}
                  onChange={handleInputChange}
                  placeholder="Ask Genie in English or Hinglish..."
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-orange-500"
                />
                <button
                  type="submit"
                  disabled={isLoading || !input.trim()}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"
                  aria-label="Send message"
                >
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </form>
            </>
          )}
        </section>

        {/* Live Cart Panel */}
        <aside className="flex flex-col gap-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShoppingBag className="h-4 w-4 text-orange-400" />
                Live Cart
              </h2>
              {cart && cart.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearCart()}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}
            </div>

            {!cart || cart.items.length === 0 ? (
              <p className="mt-4 text-xs text-slate-400">
                Empty cart. Items added by Genie or MCP appear here live with
                server-computed totals and ETA.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {cart.restaurant && (
                  <div className="rounded-xl bg-slate-950/70 px-3 py-2 text-xs">
                    <div className="font-semibold text-white">
                      {cart.restaurant.name}
                    </div>
                    <div className="text-slate-400">
                      {cart.restaurant.cuisine} · {cart.restaurant.city}
                    </div>
                  </div>
                )}

                <ul className="divide-y divide-slate-800 text-xs">
                  {cart.items.map((item) => (
                    <li
                      key={item.dish_id}
                      className="flex items-center justify-between gap-2 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-100">
                          {item.name}
                        </div>
                        <div className="text-slate-400">
                          ₹{item.unit_price} ·{" "}
                          <span className="font-mono text-[10px]">
                            {item.dish_id}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void updateCartQty(item.dish_id, item.quantity - 1)
                          }
                          className="rounded-md border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center font-mono text-white">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void updateCartQty(item.dish_id, item.quantity + 1)
                          }
                          className="rounded-md border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="space-y-1 border-t border-slate-800 pt-2.5 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Subtotal</span>
                    <span>₹{cart.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold text-white">
                    <span>Total (no fees)</span>
                    <span>₹{cart.total}</span>
                  </div>
                  {cart.eta_minutes !== null && (
                    <div className="flex items-center gap-1 pt-1 text-slate-400">
                      <Clock className="h-3.5 w-3.5 text-orange-400" />
                      ETA: {cart.eta_minutes} min
                    </div>
                  )}
                </div>

                {cart.warnings.map((w) => (
                  <div
                    key={w}
                    className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/30 p-2.5 text-xs text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <button
              type="button"
              onClick={() => void createGroupOrder()}
              disabled={!token}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 hover:border-orange-500/60 disabled:opacity-40"
            >
              <Users className="h-3.5 w-3.5 text-orange-400" />
              Create Group Order Link
            </button>
            {groupSharePath && (
              <div className="mt-2 rounded-lg bg-slate-950 px-2.5 py-2 text-[11px] text-orange-300">
                Share:{" "}
                <Link href={groupSharePath} className="underline">
                  {groupSharePath}
                </Link>{" "}
                (expires in 2h)
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
