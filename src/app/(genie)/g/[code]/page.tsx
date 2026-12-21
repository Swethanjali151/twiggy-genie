"use client";

import { ArrowLeft, Clock, Loader2, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

interface GroupItem {
  id: string;
  member_name: string;
  allergens: string[];
  dish_id: string;
  dish_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

interface GroupView {
  code: string;
  restaurant_id: string | null;
  expired: boolean;
  expires_at: string;
  items: GroupItem[];
  subtotal: number;
  total: number;
}

const ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
];

export default function GroupOrderPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;

  const [group, setGroup] = useState<GroupView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [memberName, setMemberName] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [dishId, setDishId] = useState("D0001");
  const [quantity, setQuantity] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  const loadGroup = useCallback(async () => {
    const res = await fetch(`/api/group/${code}`);
    if (!res.ok) {
      const data = (await res.json()) as { error?: { message: string } };
      setError(data.error?.message ?? "Group order not found");
      return;
    }
    setGroup((await res.json()) as GroupView);
  }, [code]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  const toggleAllergen = (a: string) =>
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/group/${code}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          member_name: memberName,
          diet,
          allergens,
          dish_id: dishId.trim().toUpperCase(),
          quantity,
        }),
      });
      const data = (await res.json()) as {
        error?: { code?: string; message?: string; hint?: string };
      };
      if (!res.ok) {
        throw new Error(
          `${data.error?.code ?? "ERROR"}: ${data.error?.message ?? "Rejected"}`,
        );
      }
      await loadGroup();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add item");
    } finally {
      setSubmitting(false);
    }
  };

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
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-orange-400" />
              <h1 className="text-lg font-semibold">Group Order: {code}</h1>
            </div>
            {group && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300">
                <Clock className="h-3 w-3 text-orange-400" />
                {group.expired
                  ? "Expired"
                  : `Expires ${new Date(group.expires_at).toLocaleTimeString()}`}
              </span>
            )}
          </div>

          <form onSubmit={addItem} className="mt-4 space-y-3 text-xs">
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                required
                placeholder="Your name"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              >
                <option value="veg">veg</option>
                <option value="jain">jain</option>
                <option value="eggetarian">eggetarian</option>
                <option value="nonveg">nonveg</option>
              </select>
              <div className="flex gap-2">
                <input
                  required
                  placeholder="Dish ID (e.g. D0001)"
                  value={dishId}
                  onChange={(e) => setDishId(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-white"
                />
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value) || 1)}
                  className="w-16 rounded-xl border border-slate-700 bg-slate-950 px-2 py-2 text-center text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-400">Your allergens:</span>
              {ALLERGENS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`rounded-full px-2 py-0.5 ${
                    allergens.includes(a)
                      ? "bg-red-500/20 text-red-300 ring-1 ring-red-500/40"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>

            {error && (
              <p className="rounded-lg bg-red-950/60 px-3 py-2 text-red-300">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || group?.expired}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-2 font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              Add to Group Cart
            </button>
          </form>

          {group && (
            <div className="mt-5 border-t border-slate-800 pt-4 text-xs">
              <h2 className="font-semibold text-white">
                Combined Cart ({group.items.length} line(s))
              </h2>
              {group.items.length === 0 ? (
                <p className="mt-2 text-slate-400">No items added yet.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-800">
                  {group.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between py-2"
                    >
                      <div>
                        <span className="font-medium text-white">
                          {item.dish_name}
                        </span>{" "}
                        <span className="text-slate-400">
                          × {item.quantity} · added by {item.member_name}
                        </span>
                      </div>
                      <span className="font-semibold text-white">
                        ₹{item.line_total}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex justify-between border-t border-slate-800 pt-2 text-sm font-semibold text-white">
                <span>Total (no fees)</span>
                <span>₹{group.total}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
