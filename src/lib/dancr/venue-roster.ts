export type VenueDancerAffiliation = {
  id: string;
  dancerId?: string;
  status: string;
  reentryBlocked?: boolean;
  approvedAt?: string | null;
  canViewProfile?: boolean;
  profileAvatar?: { useMainPhoto: boolean; focalX: number; focalY: number };
  workingUntil?: string | null;
  internalVisible?: boolean;
  externalVisible?: boolean;
  dancer?: {
    id?: string;
    stageName?: string;
    slug?: string;
    city?: string;
    mainPhotoUrl?: string | null;
    avatarUrl?: string | null;
    avatarSrcSet?: string | null;
  } | null;
};

export function isAffiliatedDancerWorkingNow(
  affiliation: VenueDancerAffiliation,
  workingNow: Array<Record<string, unknown>>,
) {
  return Boolean(findAffiliatedDancerCheckIn(affiliation, workingNow));
}

export function findAffiliatedDancerCheckIn(
  affiliation: VenueDancerAffiliation,
  workingNow: Array<Record<string, unknown>>,
) {
  const dancerId = affiliation.dancerId || affiliation.dancer?.id;
  return workingNow.find((shift) => {
    if (dancerId && shift.dancerId) return shift.dancerId === dancerId;
    return Boolean(affiliation.dancer?.slug && shift.dancerSlug === affiliation.dancer.slug);
  }) || null;
}

// Match in input order in both directions. A slug is a valid fallback only
// when one side lacks an id, including older check-ins before an exact match.
function indexRoster<T>(rows: T[], identity: (row: T) => { id: unknown; slug: unknown }) {
  const byId = new Map<unknown, number>();
  const bySlug = new Map<unknown, number>();
  const noIdBySlug = new Map<unknown, number>();
  rows.forEach((row, i) => {
    const { id, slug } = identity(row);
    if (id && !byId.has(id)) byId.set(id, i);
    if (slug && !bySlug.has(slug)) bySlug.set(slug, i);
    if (!id && slug && !noIdBySlug.has(slug)) noIdBySlug.set(slug, i);
  });
  return ({ id, slug }: { id: unknown; slug: unknown }): T | null => {
    const index = Math.min(byId.get(id) ?? Infinity, (id ? noIdBySlug : bySlug).get(slug) ?? Infinity);
    return index === Infinity ? null : rows[index];
  };
}

function affiliationIdentity(row: VenueDancerAffiliation) {
  return { id: row.dancerId || row.dancer?.id, slug: row.dancer?.slug };
}

function checkInIdentity(row: Record<string, unknown>) {
  return { id: row.dancerId, slug: row.dancerSlug };
}

export function filterVenueAffiliations(
  affiliations: VenueDancerAffiliation[],
  workingNow: Array<Record<string, unknown>>,
  search: string,
  workingOnly: boolean,
) {
  const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const match = workingOnly ? indexRoster(workingNow, checkInIdentity) : null;
  return affiliations.filter((affiliation) => {
    if (affiliation.status !== "active") return false;
    if (match && !match(affiliationIdentity(affiliation))) return false;
    const stageName = (affiliation.dancer?.stageName || "").toLocaleLowerCase();
    return terms.every((term) => stageName.includes(term));
  });
}

export type VenueRosterEntry = {
  id: string;
  affiliation: VenueDancerAffiliation | null;
  dancer: VenueDancerAffiliation["dancer"];
  checkIn: Record<string, unknown> | null;
};

export type VenueRosterSort = "asc" | "desc";
const stageNameOrder = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function sortVenueRosterEntries(entries: VenueRosterEntry[], direction: VenueRosterSort) {
  return [...entries].sort((a, b) => {
    const byName = stageNameOrder.compare(a.dancer?.stageName?.trim() || "Dancer", b.dancer?.stageName?.trim() || "Dancer");
    return (direction === "desc" ? -byName : byName) || a.id.localeCompare(b.id);
  });
}

export type VenueRosterChannel = "all" | "internal" | "external";
export function rosterChannelVisibility(affiliation: VenueDancerAffiliation | null, now = Date.now()) {
  const active = affiliation?.status === "active" && Date.parse(affiliation.workingUntil || "") > now;
  return { internal: Boolean(active && affiliation?.internalVisible), external: Boolean(active && affiliation?.externalVisible) };
}

export function filterRosterChannel(entries: VenueRosterEntry[], channel: VenueRosterChannel) {
  return channel === "all" ? entries : entries.filter(entry => rosterChannelVisibility(entry.affiliation)[channel]);
}

export function getVenueRosterEntries(
  affiliations: VenueDancerAffiliation[],
  workingNow: Array<Record<string, unknown>>,
  search: string,
  workingOnly: boolean,
): VenueRosterEntry[] {
  if (!workingOnly) {
    const checkInFor = indexRoster(workingNow, checkInIdentity);
    return filterVenueAffiliations(affiliations, workingNow, search, false).map((affiliation) => ({
      id: affiliation.id,
      affiliation,
      dancer: affiliation.dancer,
      checkIn: checkInFor(affiliationIdentity(affiliation)),
    }));
  }

  // Presence and affiliation are separate records. Demo and older check-ins
  // can be present without an affiliation; never drop them from Working Now
  // or manufacture access-management permissions for them.
  const activeAffiliations = affiliations.filter((affiliation) => affiliation.status === "active");
  const affiliationFor = indexRoster(activeAffiliations, affiliationIdentity);
  const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return workingNow.map((checkIn, index): VenueRosterEntry => {
    const affiliation = affiliationFor(checkInIdentity(checkIn));
    return {
      id: `check-in:${checkIn.shiftId || index}`,
      affiliation,
      dancer: affiliation?.dancer || {
        id: String(checkIn.dancerId || ""),
        stageName: String(checkIn.stageName || "Dancer"),
        slug: String(checkIn.dancerSlug || ""),
        mainPhotoUrl: typeof checkIn.mainPhotoUrl === "string" ? checkIn.mainPhotoUrl : null,
        avatarUrl: typeof checkIn.avatarUrl === "string" ? checkIn.avatarUrl : null,
        avatarSrcSet: typeof checkIn.avatarSrcSet === "string" ? checkIn.avatarSrcSet : null,
      },
      checkIn,
    };
  }).filter(({ dancer }) => terms.every((term) => (dancer?.stageName || "").toLocaleLowerCase().includes(term)));
}
