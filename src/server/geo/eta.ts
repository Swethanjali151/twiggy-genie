import type { Coordinates } from "./cities";

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}

/**
 * Contract ETA formula:
 * eta_minutes = max(prep_minutes of items) + ceil(haversine_km(restaurant, user_address) * 60 / 25)
 */
export function computeEtaMinutes(
  prepMinutesList: number | number[],
  restaurant: Coordinates,
  userAddress: Coordinates,
): number {
  const maxPrep = Array.isArray(prepMinutesList)
    ? prepMinutesList.length > 0
      ? Math.max(...prepMinutesList)
      : 0
    : prepMinutesList;
  const travelMinutes = Math.ceil((haversineKm(restaurant, userAddress) * 60) / 25);
  return maxPrep + travelMinutes;
}
