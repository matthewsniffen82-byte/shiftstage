import { readBoundedJsonObject } from "@/src/lib/bounded-json-body";
import { CLUB_MARKET_STATES, findAvailableMyDancrCity } from "@/src/lib/dancr/markets";
import { enforcePublicRequestRateLimit, PublicRequestRateLimitError } from "@/src/lib/dancr/public-request-rate-limit";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";

const reply = (matches: string[], status = 200) =>
  Response.json({ matches }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  try {
    const input = await readBoundedJsonObject(request, {
      maxBytes: 2048, invalidMessage: "Check the address.", tooLargeMessage: "Check the address.",
    });
    const city = findAvailableMyDancrCity(input.city);
    const street = typeof input.street === "string" ? input.street.trim() : "";
    if (!city || street.length < 5 || street.length > 240 || !/\d/.test(street)) return reply([], 400);
    await enforcePublicRequestRateLimit(createAdminSupabaseClient(), {
      namespace: "club_address", request, subject: city + " " + street, ipLimit: 20, subjectLimit: 10, windowSeconds: 300,
    });
    // Only the public street and selected market are sent on an explicit lookup.
    const state = CLUB_MARKET_STATES[city];
    const params = new URLSearchParams({ street, city, state, benchmark: "Public_AR_Current", format: "json" });
    const response = await fetch("https://geocoding.geo.census.gov/geocoder/locations/address?" + params, {
      cache: "no-store", signal: AbortSignal.any([request.signal, AbortSignal.timeout(4500)]),
    });
    if (!response.ok) return reply([], 503);
    const matches = (await response.json())?.result?.addressMatches;
    if (!Array.isArray(matches)) return reply([], 503);
    const suffix = new RegExp(", " + city + ", " + state + ",? [0-9]{5}$", "i");
    return reply(matches.map(row => row?.matchedAddress).filter(address =>
      typeof address === "string" && address.length <= 280 && suffix.test(address)).slice(0, 3));
  } catch (error) {
    return reply([], error instanceof PublicRequestRateLimitError ? 429 : 503);
  }
}
