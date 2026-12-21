export interface RestaurantMatchCandidate {
  id: string;
  name: string;
  city: string;
  isOpen: boolean;
}

export interface FuzzyMatchResult {
  matches: RestaurantMatchCandidate[];
  matchStrategy: "exact_name" | "partial_name" | "trailing_number" | "none";
}

/**
 * Resolves a restaurant name fuzzily in order:
 * 1. Exact name (case-insensitive)
 * 2. Partial name substring within the user's city
 * 3. Trailing number (e.g. "Spice House 7" -> R007 "Dosa Junction 7" in user's city)
 */
export function resolveRestaurantFuzzy(
  query: string,
  userCity: string,
  restaurants: RestaurantMatchCandidate[],
): FuzzyMatchResult {
  const q = query.trim().toLowerCase();
  const inCity = restaurants.filter(
    (r) => r.city.toLowerCase() === userCity.trim().toLowerCase(),
  );

  const exact = inCity.filter((r) => r.name.toLowerCase() === q);
  if (exact.length > 0) {
    return { matches: exact, matchStrategy: "exact_name" };
  }

  const partial = inCity.filter((r) => r.name.toLowerCase().includes(q));
  if (partial.length > 0) {
    return { matches: partial, matchStrategy: "partial_name" };
  }

  const trailingMatch = /(\d+)\s*$/.exec(q);
  if (trailingMatch?.[1]) {
    const num = Number(trailingMatch[1]);
    const padded = `R${String(num).padStart(3, "0")}`;
    const byNum = inCity.filter(
      (r) =>
        r.id === padded || new RegExp(`\\b${num}$`).test(r.name.trim()),
    );
    if (byNum.length > 0) {
      return { matches: byNum, matchStrategy: "trailing_number" };
    }
  }

  return { matches: [], matchStrategy: "none" };
}
