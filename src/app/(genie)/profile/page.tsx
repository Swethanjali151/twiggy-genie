"use client";

import { ArrowLeft, Loader2, Save } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
];

export default function ProfilePage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("Bengaluru");
  const [addressText, setAddressText] = useState("");
  const [budget, setBudget] = useState(500);
  const [allergens, setAllergens] = useState<string[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/auth/me");
        if (!res.ok) {
          setError("Please log in to edit your profile.");
          return;
        }
        const { user } = (await res.json()) as {
          user: {
            name: string;
            diet: string;
            city: string;
            addressText: string;
            budget: number;
            allergens: string[];
          };
        };
        setName(user.name);
        setDiet(user.diet);
        setCity(user.city);
        setAddressText(user.addressText);
        setBudget(user.budget);
        setAllergens(user.allergens);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const toggleAllergen = (a: string) =>
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    setError(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          diet,
          city,
          addressText,
          budget,
          allergens,
        }),
      });
      const data = (await res.json()) as { error?: { message: string } };
      if (!res.ok) throw new Error(data.error?.message ?? "Save failed");
      setStatus("Profile saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 p-4 text-slate-100">
      <div className="mx-auto max-w-xl space-y-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Genie
        </Link>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <h1 className="text-lg font-semibold">Profile Settings</h1>
          <p className="mt-1 text-xs text-slate-400">
            Changes apply immediately to all REST, Genie, and MCP requests.
          </p>

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-400">
              Loading profile...
            </div>
          ) : (
            <form onSubmit={onSave} className="mt-5 space-y-3 text-sm">
              <label className="block text-xs text-slate-400">
                Name
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                />
              </label>

              <div className="grid grid-cols-3 gap-2">
                <label className="block text-xs text-slate-400">
                  Diet
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-white"
                  >
                    <option value="veg">veg</option>
                    <option value="jain">jain</option>
                    <option value="eggetarian">eggetarian</option>
                    <option value="nonveg">nonveg</option>
                  </select>
                </label>
                <label className="block text-xs text-slate-400">
                  City
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-white"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-slate-400">
                  Budget (₹)
                  <input
                    type="number"
                    min={100}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value) || 500)}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-white"
                  />
                </label>
              </div>

              <label className="block text-xs text-slate-400">
                Delivery address
                <input
                  value={addressText}
                  onChange={(e) => setAddressText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                />
              </label>

              <div>
                <span className="text-xs text-slate-400">Allergens</span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {ALLERGENS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => toggleAllergen(a)}
                      className={`rounded-full px-2.5 py-1 text-xs ${
                        allergens.includes(a)
                          ? "bg-red-500/20 text-red-300 ring-1 ring-red-500/40"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </div>

              {status && (
                <p className="rounded-lg bg-emerald-950/60 px-3 py-2 text-xs text-emerald-300">
                  {status}
                </p>
              )}
              {error && (
                <p className="rounded-lg bg-red-950/60 px-3 py-2 text-xs text-red-300">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Profile
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
