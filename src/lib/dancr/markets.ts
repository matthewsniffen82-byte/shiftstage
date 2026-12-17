export const MYDANCR_AVAILABLE_CITIES = [
  "Las Vegas",
  "Miami",
  "Atlanta",
  "New York",
] as const;

export const CLUB_MARKET_STATES = {
  "Las Vegas": "NV", Miami: "FL", Atlanta: "GA", "New York": "NY",
} as const satisfies Record<typeof MYDANCR_AVAILABLE_CITIES[number], string>;

const profileTimeZones = {
  "Las Vegas": "America/Los_Angeles", Miami: "America/New_York",
  Atlanta: "America/New_York", "New York": "America/New_York",
} as const satisfies Record<typeof MYDANCR_AVAILABLE_CITIES[number], string>;

// Profile counters follow the dancer's market across all viewers and venues.
export function profileTimeZone(city?: string | null) {
  return profileTimeZones[findAvailableMyDancrCity(city) ?? "Las Vegas"];
}

export function findAvailableMyDancrCity(value: unknown) {
  if (typeof value !== "string") return null;
  const requestedCity = value.trim().toLocaleLowerCase("en-US");
  return MYDANCR_AVAILABLE_CITIES.find((city) => city.toLocaleLowerCase("en-US") === requestedCity) || null;
}

export function resolveMyDancrCity(value: string | null | undefined) {
  const requestedCity = String(value || "").trim();
  return (
    MYDANCR_AVAILABLE_CITIES.find(
      (city) => city.toLocaleLowerCase() === requestedCity.toLocaleLowerCase(),
    ) || MYDANCR_AVAILABLE_CITIES[0]
  );
}

export const MYDANCR_ALL_CITIES = "All cities";

export function isAllMyDancrCities(value: string | null | undefined) {
  return String(value || "").trim().toLowerCase() === MYDANCR_ALL_CITIES.toLowerCase();
}

export function resolveMyDancrDiscoveryCity(value: string | null | undefined) {
  return isAllMyDancrCities(value) ? MYDANCR_ALL_CITIES : resolveMyDancrCity(value);
}
