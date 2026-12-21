"use client";

import { ChefHat, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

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

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState("veg");
  const [budget, setBudget] = useState(500);
  const [allergens, setAllergens] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) =>
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
    );

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          password,
          city,
          address: address || undefined,
          diet,
          allergens,
          budget,
        }),
      });
      const data = (await res.json()) as { error?: { message: string } };
      if (!res.ok) throw new Error(data.error?.message ?? "Signup failed");
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Signup failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="mb-5 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500 text-white">
            <ChefHat className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold">Create your Twiggy account</h1>
            <p className="text-xs text-slate-400">
              Diet &amp; allergens are enforced server-side in code
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-3 text-sm">
          <input
            required
            placeholder="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />
          <input
            required
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />
          <input
            required
            type="password"
            minLength={8}
            placeholder="Password (min 8 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />
          <div className="grid grid-cols-3 gap-2">
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            >
              <option value="veg">veg</option>
              <option value="jain">jain</option>
              <option value="eggetarian">eggetarian</option>
              <option value="nonveg">nonveg</option>
            </select>
            <input
              type="number"
              min={100}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value) || 500)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            />
          </div>
          <input
            placeholder="Delivery address (optional — defaults to city centroid)"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          />
          <div className="flex flex-wrap gap-1.5">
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

          {error && (
            <p className="rounded-lg bg-red-950/60 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-500 px-4 py-2.5 font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Sign up
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-slate-400">
          Already have an account?{" "}
          <Link href="/login" className="text-orange-400 hover:underline">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
