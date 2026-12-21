export interface SuggestionChip {
  label: string;
  prompt: string;
  reason: string;
}

export function getIstHour(now: Date = new Date()): number {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).getUTCHours();
}

export function isRainWeatherCode(code: number | null): boolean {
  if (code === null) return false;
  // WMO weather codes for drizzle, rain, showers, thunderstorm
  return (
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    (code >= 95 && code <= 99)
  );
}

/**
 * Maps IST hour and Open-Meteo weather into dataset-aligned prompt suggestions.
 * Chips only populate the input box — they never place orders.
 */
export function buildContextualSuggestions(params: {
  istHour: number;
  temperatureC: number | null;
  weatherCode: number | null;
  city: string;
}): SuggestionChip[] {
  const chips: SuggestionChip[] = [];
  const raining = isRainWeatherCode(params.weatherCode);

  if (raining) {
    chips.push({
      label: "Rainy-day hot biryani",
      prompt: `Hot spicy biryani in ${params.city} under ₹350`,
      reason: "It's raining right now",
    });
    chips.push({
      label: "Crispy hot dosa",
      prompt: "Hot South Indian dosa that arrives in 30 minutes",
      reason: "Warm comfort food for rainy weather",
    });
  } else if (params.istHour >= 6 && params.istHour < 11) {
    chips.push({
      label: "Morning South Indian",
      prompt: "Light South Indian breakfast under ₹250",
      reason: "IST morning",
    });
    chips.push({
      label: "Quick idli or vada",
      prompt: "Fastest delivery breakfast under 25 minutes",
      reason: "Quick morning bite",
    });
  } else if (params.istHour >= 11 && params.istHour < 16) {
    chips.push({
      label: "Healthy lunch bowl",
      prompt: "Healthy lunch under ₹350 that arrives in 30 minutes",
      reason: "IST lunch hour",
    });
    chips.push({
      label: "Spicy biryani lunch",
      prompt: "Spicy biryani under ₹350",
      reason: "Lunch favourite",
    });
  } else if (params.istHour >= 21 || params.istHour < 2) {
    chips.push({
      label: "Post-dinner dessert",
      prompt: "Sweet dessert under ₹200",
      reason: "After-dinner craving",
    });
    chips.push({
      label: "Late-night street food",
      prompt: "Quick street food snack under ₹250",
      reason: "Late evening IST",
    });
  } else {
    chips.push({
      label: "Evening spicy snack",
      prompt: "Koi spicy veg dish ₹300 ke andar",
      reason: "IST evening",
    });
    chips.push({
      label: "North Indian dinner",
      prompt: "Top-rated North Indian dinner under ₹400",
      reason: "Dinner time",
    });
  }

  if (params.temperatureC !== null && params.temperatureC >= 32) {
    chips.push({
      label: "Light & cool meal",
      prompt: "Mild healthy meal under ₹300",
      reason: `Warm (${Math.round(params.temperatureC)}°C)`,
    });
  }

  return chips.slice(0, 3);
}
