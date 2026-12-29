import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DISCOVERY_UUID, directoryStatusCounts, discoveryContext, discoverySnapshot, type DiscoveryPlacement } from "./discovery-service";
import { discoveryCursor } from "./discovery-pagination";
import { getLiveDancerDiscovery } from "./public";
import type { DancerCard } from "./types";

type DirectoryCard = DancerCard & { discovery: DiscoveryPlacement };
type DirectoryOptions = {
  city: string;
  cursor?: string;
  filter?: "all" | "now" | "not_now";
  venueId?: string;
  venueEmbed?: boolean;
  loadOpeningVenues?: (ids: string[]) => Promise<void>;
};

export async function getRankedDirectoryPage(admin: SupabaseClient, request: Request, options: DirectoryOptions) {
  const cookieSession = request.headers.get("cookie")?.match(/(?:^|;\s*)md_directory_placement=([^;]+)/)?.[1];
  const anonymousSession = cookieSession && DISCOVERY_UUID.test(cookieSession) ? cookieSession : randomUUID();
  const context = (await discoveryContext(admin, request, anonymousSession))!;
  const { snapshot, offset, directoryCandidates } = await discoverySnapshot(admin, context, {
    surface: "grid", directory: true, city: options.city, filter: options.filter || "all", venueId: options.venueId,
    venueEmbed: options.venueEmbed,
  }, options.cursor);
  const dancers: DirectoryCard[] = [], tonightDancers: DirectoryCard[] = [];
  const checkedCards = new Map<string, { venueId: string | null; availableUntil: string | null } | null>();
  // Fill the opening screen sooner, then load the remaining ranked cards in
  // larger pages. The snapshot still ranks every eligible dancer up front.
  const pageSize = offset === 0 ? 24 : 100;
  let next = offset;
  // Recheck visibility and presence now. Backfill removed profiles without
  // changing the saved score order or skipping another eligible dancer.
  while (dancers.length < pageSize && next < snapshot.ordered_ids.length) {
    const ids = snapshot.ordered_ids.slice(next, next + pageSize - dancers.length);
    // Only the opening Working Now page has fresh ranked venue hints. Public
    // deals can load alongside the live check-in and media permission checks.
    let venueWork: Promise<void> | undefined;
    if (next === 0 && options.filter === "now" && directoryCandidates && options.loadOpeningVenues) {
      const selected = new Set(ids);
      const venues = new Set<string>();
      for (const row of directoryCandidates) {
        if (row.venueId && selected.has(row.id)) venues.add(row.venueId);
      }
      if (venues.size) venueWork = options.loadOpeningVenues([...venues]);
    }
    const [page] = await Promise.all([getLiveDancerDiscovery(admin, options.city, null, ids), venueWork]);
    const byId = new Map(page.dancers.map(row => [row.id, row]));
    const tonightById = new Map(page.tonightDancers.map(row => [row.id, row]));
    for (const id of ids) {
      const discovery = { session: snapshot.id, position: next++ };
      const row = byId.get(id), tonight = tonightById.get(id);
      if (directoryCandidates) checkedCards.set(id, row ? {
        venueId: row.venueId ?? null, availableUntil: tonight?.locationVerificationExpiresAt ?? null,
      } : null);
      if (!row || options.venueId && row.venueId !== options.venueId
        || options.filter === "now" && !tonight || options.filter === "not_now" && tonight) continue;
      dancers.push({ ...row, discovery });
      if (tonight) tonightDancers.push({ ...tonight, discovery });
    }
  }
  const cookie = !request.headers.has("x-discovery-session") && !request.headers.has("x-discovery-visit")
    ? `md_directory_placement=${anonymousSession}; Path=/api/public; Max-Age=7200; HttpOnly; SameSite=Lax; Secure` : null;
  const statusCounts = directoryCandidates ? directoryStatusCounts(directoryCandidates.flatMap(candidate => {
    const checked = checkedCards.get(candidate.id);
    return checked === null ? [] : [checked || candidate];
  }), options.venueId) : undefined;
  return { dancers, tonightDancers, cookie, statusCounts,
    nextCursor: next < snapshot.ordered_ids.length ? discoveryCursor(options.city, snapshot.id, next) : null };
}
