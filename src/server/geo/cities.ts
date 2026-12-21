import { readFileSync } from "node:fs";
import path from "node:path";

export interface Coordinates {
  lat: number;
  lng: number;
}

interface RestaurantCoordRow {
  city: string;
  lat: number;
  lng: number;
}

/**
 * Computes each city's geographic centroid from an array of restaurant rows.
 */
export function computeCityCentroidsFromRestaurants(
  rows: RestaurantCoordRow[],
): Record<string, Coordinates> {
  const acc = new Map<string, { latSum: number; lngSum: number; count: number }>();

  for (const row of rows) {
    const entry = acc.get(row.city) ?? { latSum: 0, lngSum: 0, count: 0 };
    entry.latSum += row.lat;
    entry.lngSum += row.lng;
    entry.count += 1;
    acc.set(row.city, entry);
  }

  const centroids: Record<string, Coordinates> = {};
  for (const [city, entry] of acc.entries()) {
    centroids[city] = {
      lat: Number((entry.latSum / entry.count).toFixed(6)),
      lng: Number((entry.lngSum / entry.count).toFixed(6)),
    };
  }
  return centroids;
}

let cachedCentroids: Record<string, Coordinates> | null = null;

export function getCityCentroids(): Record<string, Coordinates> {
  if (!cachedCentroids) {
    const filePath = path.resolve(process.cwd(), "data/restaurants.json");
    const rows = JSON.parse(readFileSync(filePath, "utf8")) as RestaurantCoordRow[];
    cachedCentroids = computeCityCentroidsFromRestaurants(rows);
  }
  return cachedCentroids;
}

export function getCityCentroid(city: string): Coordinates {
  const centroids = getCityCentroids();
  const match = Object.entries(centroids).find(
    ([name]) => name.toLowerCase() === city.trim().toLowerCase(),
  );
  if (match) return match[1];
  return centroids.Bengaluru ?? { lat: 12.9716, lng: 77.5946 };
}

export function getDefaultAddressForCity(city: string): {
  addressText: string;
  lat: number;
  lng: number;
} {
  const coords = getCityCentroid(city);
  return {
    addressText: `Central ${city} (City Centroid)`,
    lat: coords.lat,
    lng: coords.lng,
  };
}
