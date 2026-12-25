const SPEED_KMH = 25;

export function distanceKm(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function travelMinutes(km) {
  return Math.max(5, Math.ceil((km / SPEED_KMH) * 60));
}

// ETA = preparation time + travel time
export function etaMinutes(prepMinutes, km) {
  return prepMinutes + travelMinutes(km);
}