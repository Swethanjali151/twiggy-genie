import { NextResponse } from "next/server";
import { getCityCentroid } from "@/server/geo/cities";
import {
  buildContextualSuggestions,
  getIstHour,
} from "@/server/services/suggestions";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const city = searchParams.get("city") || "Bengaluru";
  const coords = getCityCentroid(city);

  let temperatureC: number | null = null;
  let weatherCode: number | null = null;

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,weather_code`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(url, {
      signal: controller.signal,
      next: { revalidate: 300 },
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
      };
      temperatureC = json.current?.temperature_2m ?? null;
      weatherCode = json.current?.weather_code ?? null;
    }
  } catch {
    // Graceful fallback to time-of-day suggestions if Open-Meteo is unreachable.
  }

  const istHour = getIstHour();
  const suggestions = buildContextualSuggestions({
    istHour,
    temperatureC,
    weatherCode,
    city,
  });

  return NextResponse.json({
    city,
    ist_hour: istHour,
    temperature_c: temperatureC,
    weather_code: weatherCode,
    suggestions,
  });
}
