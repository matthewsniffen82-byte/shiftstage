import { restrictClubCards, withApprovedClubAffiliations } from "./club-media-permissions";
import { isPublicVenueRow } from "./venue-public-visibility";
import { resolveDancerProfileAlias } from "./profile-link-alias";
import { isAllMyDancrCities } from "./markets";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DancerCard, DancerProfile, ShiftSummary, SocialPlatform, VenueSummary } from "./types";
import { isPublicDancerProfileEligible } from "./profile-approval";
import { responsivePublicImage } from "./responsive-image";
import { safeSocialProfileUrl, socialProfileHandle } from "./social-profile-url";
import { canonicalVenueSlug, verifiedVenueLogoUrl } from "./venue-branding";
import { isActiveNfcPresence } from "./shift-presence";

type DancrClient = SupabaseClient;

const PUBLIC_DANCER_PAGE_SIZE = 100;
const PUBLIC_PROFILE_MEDIA_LIMIT = 50;
const PUBLIC_PROFILE_SHIFT_LIMIT = 50;

function applyPublicApprovalFilters(query: any) {
  return query
    .eq("status", "approved")
    .eq("verification_status", "approved")
    .is("disabled_at", null);
}

export function isApprovedPublicDancerRow(dancer: any) {
  return isPublicDancerProfileEligible(dancer);
}

export async function getApprovedDancersByCity(client: DancrClient, city: string): Promise<DancerCard[]> {
  const { rows } = await getApprovedDancerRowsByCity(client, city);
  return toDancerCards(client, rows);
}

export async function getLiveDancerDiscovery(
  client: DancrClient,
  city: string,
  afterId: string | null = null,
  dancerIds?: string[],
  { includeMetrics = true } = {},
): Promise<{ dancers: DancerCard[]; tonightDancers: DancerCard[]; nextAfterId: string | null }> {
  const { rows, nextAfterId } = await getApprovedDancerRowsByCity(client, city, afterId, dancerIds);
  const candidates = await withApprovedClubAffiliations(client, rows.map((row) => buildDancerCard(client, row).card));
  const now = Date.now();
  const tonightCandidates = rows.map((row) => buildDancerCard(client, row, { checkedInOnly: true }).card);
  // One permission read per club for both representations. Track the group
  // explicitly because filtering may remove different cards from each list.
  const permitted = await restrictClubCards(client, [
    ...candidates.map(card => ({ ...card, discoveryGroup: "all" as const })),
    ...tonightCandidates.map(card => ({ ...card, discoveryGroup: "tonight" as const })),
  ]);
  const stripGroup = ({ discoveryGroup: _group, ...card }: typeof permitted[number]) => card;
  const dancers = permitted.filter(card => card.discoveryGroup === "all").map(stripGroup);
  const tonightDancers = permitted.filter(card => card.discoveryGroup === "tonight").map(stripGroup)
    .filter((card) => {
      return Boolean(
        card.shiftId &&
        card.locationStatus === "club_confirmed" &&
        new Date(card.locationVerificationExpiresAt || "").getTime() > now
      );
    });
  if (!includeMetrics) return { dancers, tonightDancers, nextAfterId };
  const hydratedCards = await hydrateDancerCardMetrics(client, [...dancers, ...tonightDancers]);

  return {
    nextAfterId,
    dancers: hydratedCards.slice(0, dancers.length),
    tonightDancers: hydratedCards.slice(dancers.length),
  };
}

function filterPublicDancerCity(query: any, city: string) {
  return isAllMyDancrCities(city) ? query : query.ilike("city", city);
}

async function getApprovedDancerRowsByCity(client: DancrClient, city: string, afterId: string | null = null, dancerIds?: string[]) {
  if (dancerIds && !dancerIds.length) return { rows: [], nextAfterId: null };
  if (dancerIds && dancerIds.length > PUBLIC_DANCER_PAGE_SIZE) throw new Error("Directory card page is too large.");
  const cityName = city.trim();
  const now = new Date().toISOString();
  const shiftFields = `id, shift_date, shift_source, starts_at, ends_at, timezone, status, location_status, checked_in_at, checked_out_at, location_verification_expires_at, venue_id, venues!inner(id, name, slug, timezone, is_active, has_active_club_deal)`;
  let query = applyPublicApprovalFilters(filterPublicDancerCity(client
    .from("dancer_profiles")
    .select(
      `
        id,
        user_id,
        slug,
        stage_name,
        city,
        status,
        approved_at,
        disabled_at,
        verification_status,
        venue_approved_at,
        photo_review_status,
        avatar_storage_path,
        avatar_source_photo_id,
        avatar_source_storage_path,
        is_public,
        trending_scores(rank),
        dancer_photos(id, storage_path, is_primary, review_status, sort_order, like_count, is_pinned),
        social_links(id, platform, handle, url, is_active),
        live_shifts:shifts(${shiftFields})
      `,
    ), cityName))
    .eq("is_public", true)
    .eq("dancer_photos.review_status", "approved")
    .order("is_primary", { referencedTable: "dancer_photos", ascending: false, nullsFirst: false })
    .order("is_pinned", { referencedTable: "dancer_photos", ascending: false, nullsFirst: false })
    .order("sort_order", { referencedTable: "dancer_photos", ascending: true, nullsFirst: true })
    .order("id", { referencedTable: "dancer_photos", ascending: true })
    .limit(PUBLIC_PROFILE_MEDIA_LIMIT, { referencedTable: "dancer_photos" })
    .eq("live_shifts.status", "posted")
    .not("live_shifts.checked_in_at", "is", null)
    .is("live_shifts.checked_out_at", null)
    .eq("live_shifts.location_status", "club_confirmed")
    .gt("live_shifts.location_verification_expires_at", now)
    .lt("live_shifts.location_verification_expires_at", "infinity")
    .eq("live_shifts.venues.is_active", true)
    .eq("live_shifts.venues.has_active_club_deal", true)
    .order("id", { ascending: true })
    .order("starts_at", { referencedTable: "live_shifts", ascending: true })
    .order("id", { referencedTable: "live_shifts", ascending: true })
    .limit(PUBLIC_PROFILE_SHIFT_LIMIT, { referencedTable: "live_shifts" })
    .limit(PUBLIC_DANCER_PAGE_SIZE + 1);

  // Immutable keyset ordering avoids offset skips when earlier profiles disappear.
  if (afterId) query = query.gt("id", afterId);
  if (dancerIds) query = query.in("id", dancerIds);
  const current = await query;

  const data: any[] | null = current.data as any[] | null;
  const error: any = current.error;
  if (error) throw error;

  // Presence comes only from a current check-in. Approved affiliations are
  // attached separately and never create a shift or Working Now status.
  const selected = (value: any) => Array.isArray(value) ? value.slice(0, PUBLIC_PROFILE_SHIFT_LIMIT) : value && typeof value === "object" ? [value] : [];
  const page = (data || []).slice(0, PUBLIC_DANCER_PAGE_SIZE);
  const nextAfterId = (data || []).length > PUBLIC_DANCER_PAGE_SIZE ? String(page.at(-1).id) : null;
  const rows = page.filter(isApprovedPublicDancerRow).map(({ live_shifts, ...row }) => ({
    ...row,
    shifts: selected(live_shifts),
  }));
  console.log("PUBLIC_DANCERS_QUERY_RESULT", {
    rawCount: data?.length || 0,
    publicApprovedCount: rows.length,
  });
  return { rows: await withPublicDancerBadges(client, rows), nextAfterId };
}

export async function getTonightShifts(client: DancrClient, city: string, now = new Date()): Promise<DancerCard[]> {
  const cityName = city.trim();
  const current = await applyPublicApprovalFilters(client
    .from("dancer_profiles")
    .select(
      `
        id,
        user_id,
        slug,
        stage_name,
        city,
        status,
        approved_at,
        disabled_at,
        verification_status,
        venue_approved_at,
        photo_review_status,
        avatar_storage_path,
        avatar_source_photo_id,
        avatar_source_storage_path,
        is_public,
        trending_scores(rank),
        dancer_photos(id, storage_path, is_primary, review_status, sort_order, like_count, is_pinned),
        social_links(id, platform, handle, url, is_active),
        shifts!inner(id, shift_date, shift_source, starts_at, ends_at, timezone, status, location_status, checked_in_at, checked_out_at, location_verification_expires_at, venue_id, venues!inner(id, name, slug, timezone, is_active, has_active_club_deal))
      `,
    )
    .ilike("city", cityName))
    .eq("is_public", true)
    .eq("dancer_photos.review_status", "approved")
    .order("is_primary", { referencedTable: "dancer_photos", ascending: false, nullsFirst: false })
    .order("is_pinned", { referencedTable: "dancer_photos", ascending: false, nullsFirst: false })
    .order("sort_order", { referencedTable: "dancer_photos", ascending: true, nullsFirst: true })
    .order("id", { referencedTable: "dancer_photos", ascending: true })
    .limit(PUBLIC_PROFILE_MEDIA_LIMIT, { referencedTable: "dancer_photos" })
    .eq("shifts.status", "posted")
    .not("shifts.checked_in_at", "is", null)
    .is("shifts.checked_out_at", null)
    .eq("shifts.location_status", "club_confirmed")
    .gt("shifts.location_verification_expires_at", now.toISOString())
    .lt("shifts.location_verification_expires_at", "infinity")
    .eq("shifts.venues.is_active", true)
    .eq("shifts.venues.has_active_club_deal", true)
    .order("starts_at", { referencedTable: "shifts", ascending: true })
    .order("id", { referencedTable: "shifts", ascending: true })
    .limit(PUBLIC_PROFILE_SHIFT_LIMIT, { referencedTable: "shifts" })
    .limit(PUBLIC_DANCER_PAGE_SIZE);

  const data: any[] | null = current.data as any[] | null;
  const error: any = current.error;

  if (error) throw error;

  const rows = await withPublicDancerBadges(client, (data || []).filter(isApprovedPublicDancerRow));
  const cards = await toDancerCards(client, rows, { checkedInOnly: true });
  return cards.filter((card) => card.shiftId && card.locationStatus !== "self_reported");
}

export async function getDancerProfile(client: DancrClient, slug: string, resolveAlias = true): Promise<DancerProfile | null> {
  const now = new Date().toISOString();
  // Filter visible dates before the window so historical rows cannot hide them.
  // Active NFC presence remains valid independently of a scheduled end time.
  const visibleShiftWindow = `and(checked_in_at.not.is.null,location_status.eq.club_confirmed,location_verification_expires_at.gt.${now})`;
  const current = await applyPublicApprovalFilters(client
    .from("dancer_profiles")
    .select(
      `
        id,
        user_id,
        slug,
        stage_name,
        city,
        status,
        approved_at,
        disabled_at,
        verification_status,
        venue_approved_at,
        photo_review_status,
        avatar_storage_path,
        avatar_source_photo_id,
        avatar_source_storage_path,
        is_public,
        trending_scores(rank),
        social_links(id, platform, handle, url, is_active),
        shifts(id, shift_date, shift_source, starts_at, ends_at, timezone, status, location_status, checked_in_at, checked_out_at, location_verification_expires_at, venues!inner(id, name, slug, timezone, is_active, has_active_club_deal))
      `,
    )
    .eq("slug", slug))
    .eq("is_public", true)
    .eq("shifts.status", "posted")
    .is("shifts.checked_out_at", null)
    .or(visibleShiftWindow, { referencedTable: "shifts" })
    .eq("shifts.venues.is_active", true)
    .eq("shifts.venues.has_active_club_deal", true)
    .order("starts_at", { referencedTable: "shifts", ascending: true })
    .order("id", { referencedTable: "shifts", ascending: true })
    .limit(PUBLIC_PROFILE_SHIFT_LIMIT, { referencedTable: "shifts" })
    .maybeSingle();

  const data: any = current.data;
  const error: any = current.error;

  if (error) throw error;
  if (!data) {
    const canonical = resolveAlias ? await resolveDancerProfileAlias(client, slug) : null;
    return canonical ? getDancerProfile(client, canonical, false) : null;
  }

  if (!isApprovedPublicDancerRow(data)) return null;
  const [row] = await withPublicDancerBadges(client, [data]);
  let metricsUnavailable = false;
  const unavailableMetric = () => {
    if (!metricsUnavailable) console.warn("PUBLIC_PROFILE_METRICS_UNAVAILABLE");
    metricsUnavailable = true;
    return 0;
  };
  const [
    approvedPhotos,
    followerCount,
    notificationCount,
    profileViewsToday,
    goingCount,
  ] = await Promise.all([
    getApprovedDancerPhotos(client, row.id),
    countDancerFollowers(client, row.id).catch(unavailableMetric),
    countDancerNotificationSubscribers(client, row.id).catch(unavailableMetric),
    countDancerProfileViewsToday(client, row.id).catch(unavailableMetric),
    countDancerGoingSignals(client, row.id).catch(unavailableMetric),
  ]);
  const [card] = await withApprovedClubAffiliations(client, [{
    ...buildDancerCard(client, { ...row, dancer_photos: approvedPhotos }).card,
    followerCount,
    notificationCount,
    profileViewsToday,
    goingCount,
  }]);

  return {
    ...card,
    ...(metricsUnavailable ? { metricsUnavailable: true } : {}),
    followerCount: card.followerCount || 0,
    goingCount,
    photos: approvedPhotos.map((photo: any) => {
      const image = responsivePublicImage(
        client,
        "dancer-photos",
        photo.storage_path,
      );
      return {
        id: photo.id,
        likeCount: safeMetricCount(photo.like_count),
        focalX: image?.imageFocalX ?? 50,
        focalY: image?.imageFocalY ?? 50,
        imageUrl: image?.imageUrl || "",
        imageSrcSet: image?.imageSrcSet || null,
        imageWidth: image?.imageWidth || null,
        imageHeight: image?.imageHeight || null,
        isPrimary: photo.is_primary,
        isPinned: photo.is_pinned === true,
        sortOrder: photo.sort_order,
      };
    }),
    socialLinks: (row.social_links || [])
      .filter((link: any) => link.is_active !== false)
      .flatMap(safePublicSocialLink),
    upcomingShifts: (row.shifts || [])
      .filter((shift: any) => shift.status === "posted" && isShiftPubliclyVisible(shift))
      .map(toShiftSummary),
  };
}

async function getApprovedDancerPhotos(client: DancrClient, dancerId: string) {
  const { data, error } = await client
    .from("dancer_photos")
    .select("id, storage_path, is_primary, sort_order, review_status, created_at, like_count, is_pinned")
    .eq("dancer_id", dancerId)
    .eq("review_status", "approved")
    .order("is_pinned", { ascending: false })
    .order("is_primary", { ascending: false })
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(PUBLIC_PROFILE_MEDIA_LIMIT);

  if (error) throw error;
  return data || [];
}

export async function getVenueProfile(client: DancrClient, slug: string): Promise<VenueSummary | null> {
  slug = canonicalVenueSlug(slug);
  const { data, error } = await client
    .from("venues")
    .select("id, slug, name, city, state, address, latitude, longitude, opens_at, closes_at, open_days, weekly_hours, cover_image_storage_path, logo_storage_path")
    .eq("slug", slug)
    .eq("is_active", true)
    .eq("has_active_club_deal", true)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const logoImage = responsivePublicImage(client, "venue-logo-images", data.logo_storage_path);
  return {
    id: data.id,
    slug: data.slug,
    name: data.name,
    city: data.city,
    state: data.state,
    address: data.address,
    latitude: data.latitude,
    longitude: data.longitude,
    openDays: data.open_days,
    weeklyHours: data.weekly_hours,
    hoursLabel: formatVenueHours(data.opens_at, data.closes_at),
    ...venueCoverImageFields(client, data.cover_image_storage_path),
    logoImageUrl: logoImage?.imageUrl || verifiedVenueLogoUrl(data.slug),
    logoImageSrcSet: logoImage?.imageSrcSet || null,
    logoImageWidth: logoImage?.imageWidth || null,
    logoImageHeight: logoImage?.imageHeight || null,
  };
}

export async function getUpcomingShiftsForDancer(_client: DancrClient, _dancerId: string): Promise<ShiftSummary[]> {
  return [];
}

async function countDancerFollowers(client: DancrClient, dancerId: string): Promise<number> {
  const { count, error } = await client
    .from("follows")
    .select("*", { count: "exact", head: true })
    .eq("dancer_id", dancerId);

  if (error) throw error;
  return count || 0;
}

async function countDancerNotificationSubscribers(client: DancrClient, dancerId: string): Promise<number> {
  const { count, error } = await client
    .from("follows")
    .select("*", { count: "exact", head: true })
    .eq("dancer_id", dancerId)
    .eq("notifications_enabled", true);

  if (error) throw error;
  return count || 0;
}

async function countDancerProfileViewsToday(client: DancrClient, dancerId: string): Promise<number> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const { count, error } = await client
    .from("profile_views")
    .select("*", { count: "exact", head: true })
    .eq("dancer_id", dancerId)
    .gte("viewed_at", today.toISOString());

  if (error) throw error;
  return count || 0;
}

async function countDancerGoingSignals(client: DancrClient, dancerId: string): Promise<number> {
  const { count, error } = await client
    .from("going_signals")
    .select("shift_id, shifts!inner(dancer_id, status, ends_at)", { count: "exact", head: true })
    .eq("shifts.dancer_id", dancerId)
    .eq("shifts.status", "posted")
    .gt("shifts.ends_at", new Date().toISOString());

  if (error) throw error;
  return count || 0;
}

type DancerCardOptions = { checkedInOnly?: boolean };

async function withPublicDancerBadges(client: DancrClient, rows: any[]) {
  const [verified, requestable] = await Promise.all([
    withIdentityVerification(client, rows),
    requestablePublicShifts(client, rows),
  ]);
  return verified.map(row => ({ ...row, requestable_shift_id: requestable.get(row.id) }));
}

// Only check shifts already selected for public display. Neither a venue
// affiliation nor Working Now alone establishes table-request eligibility.
async function requestablePublicShifts(client: DancrClient, rows: any[]) {
  const candidates = new Map<string, { dancer: string; venue: string }>();
  const requestable = new Map<string, string>();
  const now = Date.now();
  for (const row of rows) {
    const shifts = Array.isArray(row.shifts) ? row.shifts : [row.shifts];
    const shift = shifts.find((item: any) => item && isShiftPubliclyVisible(item, now));
    const venue = Array.isArray(shift?.venues) ? shift.venues[0] : shift?.venues;
    if (row.is_public === true && shift?.id && venue?.id) {
      candidates.set(shift.id, { dancer: row.id, venue: venue.id });
    }
  }
  if (!candidates.size) return requestable;

  try {
    // One batch checks Both on the exact shift and at least one usable
    // customer sticker. Never read table tokens, labels or tag credentials.
    const signal = AbortSignal.timeout(2500);
    const { data, error } = await client.from("venues").select(`
      id, channels:dancer_shift_channels!inner(shift_id,dancer_id),
      tables:internal_roster_links!internal_roster_links_venue_id_fkey!inner(
        tag:internal_nfc_tags!internal_nfc_tags_link_id_fkey!inner(status))
    `).in("id", [...new Set([...candidates.values()].map(row => row.venue))])
      .in("channels.shift_id", [...candidates.keys()]).eq("channels.visibility", "both")
      .eq("tables.kind", "table").eq("tables.active", true).eq("tables.tag.status", "active")
      .limit(1, { referencedTable: "tables" }).abortSignal(signal);
    if (error) throw error;
    // Reuse the actual guest roster rules, including incognito, account
    // status, club approval, verification and checkout. One read per club.
    await Promise.all((data || []).map(async venue => {
      const channels = venue.channels.filter(channel => {
        const candidate = candidates.get(channel.shift_id);
        return candidate?.venue === venue.id && candidate?.dancer === channel.dancer_id;
      });
      if (!channels.length || !venue.tables.length) return;
      const members = await client.rpc("internal_roster_members", { p_venue_id: venue.id })
        .select("id").in("id", channels.map(channel => channel.dancer_id)).abortSignal(signal);
      if (members.error || !Array.isArray(members.data)) {
        console.warn("PUBLIC_TABLE_ROSTER_UNAVAILABLE");
        return;
      }
      const ids = new Set(members.data.map(member => member.id));
      for (const channel of channels) {
        if (ids.has(channel.dancer_id)) requestable.set(channel.dancer_id, channel.shift_id);
      }
    }));
  } catch {
    // A failed badge check must never remove an otherwise public profile.
    console.warn("PUBLIC_TABLE_REQUESTS_UNAVAILABLE");
  }
  return requestable;
}

// Called only after the existing visibility checks. Private verification records
// stay server-side; the card serializer below exposes just the derived boolean.
async function withIdentityVerification(client: DancrClient, rows: any[]) {
  const userIds = [...new Set(rows.map(row => row.user_id).filter((id): id is string => typeof id === "string" && Boolean(id)))];
  const verifiedUsers = new Set<string>();
  if (userIds.length) {
    try {
      const { data, error } = await client.from("dancer_age_verifications")
        .select("user_id").in("user_id", userIds)
        .eq("provider", "ondato").eq("status", "verified")
        .not("verified_at", "is", null);
      if (error) throw error;
      for (const row of data || []) verifiedUsers.add(row.user_id);
    } catch {
      // A lookup outage must never grant a badge or hide the dancer's profile.
      console.warn("PUBLIC_IDENTITY_VERIFICATION_UNAVAILABLE");
    }
  }
  return rows.map(row => ({ ...row, identity_verified: verifiedUsers.has(row.user_id) }));
}

function buildDancerCard(
  client: DancrClient,
  row: any,
  options: DancerCardOptions = {},
): { card: DancerCard; shift: any | null } {
  const shifts = Array.isArray(row.shifts) ? row.shifts : row.shifts ? [row.shifts] : [];
  const now = Date.now();
  const postedShifts = shifts.filter((item: any) => item.status === "posted");
  const visibleShifts = postedShifts
    .filter((item: any) => isShiftPubliclyVisible(item, now))
    .filter(
      (item: any) =>
        !options.checkedInOnly ||
        isActiveNfcPresence(item, now),
    )
    .sort((left: any, right: any) => new Date(left.starts_at).getTime() - new Date(right.starts_at).getTime());
  const liveShift = visibleShifts.find((item: any) => isActiveNfcPresence(item, now));
  const shift = liveShift || null;
  const venue = Array.isArray(shift?.venues) ? shift.venues[0] : shift?.venues;
  const score = Array.isArray(row.trending_scores) ? row.trending_scores[0] : row.trending_scores;
  const approvedPhotos = approvedDancerPhotoSources(client, row);
  // Gallery pins affect gallery order, never the shared public/club main photo.
  const primaryPhoto = [...approvedPhotos].sort((left, right) =>
    Number(right.isPrimary) - Number(left.isPrimary) || left.sortOrder - right.sortOrder || left.id.localeCompare(right.id))[0] || null;
  const dedicatedAvatar = responsivePublicImage(
    client,
    "dancer-photos",
    row.avatar_storage_path,
    { avatar: true },
  );
  const avatarPhoto = dedicatedAvatar || primaryPhoto;
  // A club may reuse this crop only while its exact approved source is current.
  const avatarSource = dedicatedAvatar && (row.dancer_photos || []).find((photo: any) =>
    photo.id === row.avatar_source_photo_id && photo.id === primaryPhoto?.id
    && photo.review_status === "approved" && photo.storage_path
    && photo.storage_path === row.avatar_source_storage_path);

  return {
    shift,
    card: {
      id: row.id,
      slug: row.slug,
      stageName: row.stage_name,
      city: row.city,
      verified: true,
      identityVerified: row.identity_verified === true,
      inClubRequests: Boolean(shift?.id && row.requestable_shift_id === shift.id),
      primaryPhotoUrl: primaryPhoto?.imageUrl || null,
      primaryPhotoFocalX: primaryPhoto?.imageFocalX ?? 50,
      primaryPhotoFocalY: primaryPhoto?.imageFocalY ?? 50,
      primaryPhotoSrcSet: primaryPhoto?.imageSrcSet || null,
      primaryPhotoWidth: primaryPhoto?.imageWidth || null,
      primaryPhotoHeight: primaryPhoto?.imageHeight || null,
      avatarPhotoUrl: avatarPhoto?.imageUrl || null,
      avatarSourcePhotoId: avatarSource?.id || null,
      avatarPhotoFocalX: avatarPhoto?.imageFocalX ?? 50,
      avatarPhotoFocalY: avatarPhoto?.imageFocalY ?? 50,
      avatarPhotoSrcSet: avatarPhoto?.imageSrcSet || null,
      avatarPhotoWidth: avatarPhoto?.imageWidth || null,
      avatarPhotoHeight: avatarPhoto?.imageHeight || null,
      galleryPhotoUrls: approvedPhotos.map((photo) => photo.imageUrl),
      galleryPhotoSrcSets: approvedPhotos.map(
        (photo) => photo.imageSrcSet || null,
      ),
      galleryPhotoIds: approvedPhotos.map((photo) => photo.id),
      galleryPhotoLikeCounts: approvedPhotos.map((photo) => photo.likeCount),
      galleryPhotoPins: approvedPhotos.map((photo) => photo.isPinned),
      socialLinks: approvedSocialLinks(row),
      currentRank: score?.rank || null,
      venueName: venue?.name || null,
      venueSlug: venue?.slug || null,
      venueId: shift?.venue_id || venue?.id || null,
      shiftId: shift?.id || null,
      shiftSource: shift?.shift_source || null,
      shiftLabel: shift ? formatShiftLabel(shift) : null,
      shiftStartsAt: shift?.starts_at || null,
      shiftEndsAt: shift?.ends_at || null,
      shiftTimeZone: shift?.timezone || venue?.timezone || null,
      locationStatus: publicLocationStatus(shift),
      checkedInAt: shift?.checked_in_at || null,
      checkedOutAt: shift?.checked_out_at || null,
      locationVerificationExpiresAt: shift?.location_verification_expires_at || null,
      followerCount: 0,
      notificationCount: 0,
      profileViewsToday: 0,
      goingCount: 0,
    },
  };
}

async function toDancerCards(
  client: DancrClient,
  rows: any[],
  options: DancerCardOptions = {},
): Promise<DancerCard[]> {
  const cards = rows.map((row) => buildDancerCard(client, row, options).card);
  return hydrateDancerCardMetrics(client, await restrictClubCards(client,
    options.checkedInOnly ? cards : await withApprovedClubAffiliations(client, cards)));
}

async function hydrateDancerCardMetrics(client: DancrClient, cards: DancerCard[]): Promise<DancerCard[]> {
  if (!cards.length) return [];

  const dancerIds = [...new Set(cards.map((card) => card.id))];
  const shiftIds = [...new Set(cards.map((card) => card.shiftId).filter((shiftId): shiftId is string => Boolean(shiftId)))];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const { data, error } = await (client as any).rpc("get_public_dancer_metric_counts", {
    p_dancer_ids: dancerIds,
    p_shift_ids: shiftIds,
    p_profile_views_since: today.toISOString(),
  });
  if (error) {
    console.warn("PUBLIC_DISCOVERY_METRICS_UNAVAILABLE");
    return cards.map(card => ({ ...card, metricsUnavailable: true }));
  }

  const followerCounts = new Map<string, number>();
  const notificationCounts = new Map<string, number>();
  const profileViewCounts = new Map<string, number>();
  const goingCounts = new Map<string, number>();

  for (const row of data || []) {
    const total = safeMetricCount(row.total);
    if (row.metric === "followers") followerCounts.set(row.entity_id, total);
    if (row.metric === "notifications") notificationCounts.set(row.entity_id, total);
    if (row.metric === "profile_views") profileViewCounts.set(row.entity_id, total);
    if (row.metric === "going") goingCounts.set(row.entity_id, total);
  }

  return cards.map((card) => ({
    ...card,
    followerCount: followerCounts.get(card.id) || 0,
    notificationCount: notificationCounts.get(card.id) || 0,
    profileViewsToday: profileViewCounts.get(card.id) || 0,
    goingCount: card.shiftId ? goingCounts.get(card.shiftId) || 0 : 0,
  }));
}

function safeMetricCount(value: unknown) {
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

export type PublicVenuePopularity = {
  metricsUnavailable?: boolean;
  followerCount: number;
  directionRequests30d: number;
  profileViews30d: number;
};

export async function getPublicVenuePopularity(
  client: DancrClient,
  venueIds: string[],
): Promise<Map<string, PublicVenuePopularity>> {
  const uniqueVenueIds = [...new Set(venueIds.filter(Boolean))];
  const popularityByVenue = new Map<string, PublicVenuePopularity>(
    uniqueVenueIds.map((venueId) => [
      venueId,
      { followerCount: 0, directionRequests30d: 0, profileViews30d: 0 },
    ]),
  );
  if (!uniqueVenueIds.length) return popularityByVenue;

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await (client as any).rpc("get_public_venue_metric_counts", {
    p_venue_ids: uniqueVenueIds,
    p_activity_since: since,
  });
  if (error) {
    console.warn("PUBLIC_VENUE_METRICS_UNAVAILABLE");
    for (const popularity of popularityByVenue.values()) popularity.metricsUnavailable = true;
    return popularityByVenue;
  }

  for (const row of data || []) {
    const popularity = popularityByVenue.get(row.entity_id);
    if (!popularity) continue;
    const total = safeMetricCount(row.total);
    if (row.metric === "followers") popularity.followerCount = total;
    if (row.metric === "directions") popularity.directionRequests30d = total;
    if (row.metric === "profile_views") popularity.profileViews30d = total;
  }

  return popularityByVenue;
}

function approvedDancerPhotoSources(client: DancrClient, row: any) {
  const photos = (row.dancer_photos || []).filter((photo: any) => photo.review_status === "approved");
  const ordered = [...photos].sort((left: any, right: any) => {
    if (Boolean(left.is_pinned) !== Boolean(right.is_pinned)) return left.is_pinned ? -1 : 1;
    if (left.is_primary !== right.is_primary) return left.is_primary ? -1 : 1;
    return Number(left.sort_order || 0) - Number(right.sort_order || 0);
  });
  return ordered.flatMap((photo: any) => {
    const image = responsivePublicImage(client, "dancer-photos", photo.storage_path);
    return image ? [{
      ...image,
      id: String(photo.id || ""),
      likeCount: safeMetricCount(photo.like_count),
      isPinned: photo.is_pinned === true,
      isPrimary: photo.is_primary === true,
      sortOrder: Number(photo.sort_order || 0),
    }] : [];
  });
}

function approvedSocialLinks(row: any) {
  return (row.social_links || [])
    .filter((link: any) => link.is_active !== false && link.url)
    .flatMap(safePublicSocialLink);
}

function safePublicSocialLink(link: any) {
  const platform = link.platform as SocialPlatform;
  const url = safeSocialProfileUrl(platform, link.url);
  if (!url) return [];
  return [{
    id: String(link.id || ""),
    platform,
    handle: socialProfileHandle(platform, url),
    url,
  }];
}

function toDancerPhotoUrl(client: DancrClient, storagePath: string) {
  return (
    responsivePublicImage(client, "dancer-photos", storagePath)?.imageUrl || ""
  );
}

function toShiftSummary(row: any): ShiftSummary {
  const venue = Array.isArray(row.venues) ? row.venues[0] : row.venues;

  return {
    id: row.id,
    venueId: row.venue_id || venue?.id,
    venueName: venue?.name,
    venueSlug: venue?.slug,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    shiftDate: row.shift_date || null,
    shiftSource: row.shift_source || "scheduled",
    timezone: row.timezone || venue?.timezone || null,
    status: row.status,
    locationStatus: publicLocationStatus(row),
    checkedInAt: row.checked_in_at || null,
    checkedOutAt: row.checked_out_at || null,
    locationVerificationExpiresAt: row.location_verification_expires_at || null,
  };
}

function venueCoverImageFields(
  client: DancrClient,
  storagePath?: string | null,
) {
  const image = responsivePublicImage(
    client,
    "venue-cover-images",
    storagePath,
  );
  return {
    coverImageHeight: image?.imageHeight || null,
    coverImageSrcSet: image?.imageSrcSet || null,
    coverImageUrl: image?.imageUrl || null,
    coverImageWidth: image?.imageWidth || null,
  };
}

export function isShiftPubliclyVisible(shift: any, now = Date.now()) {
  if (shift.status !== "posted") return false;
  if (!isPublicVenueRow(shift.venues)) return false;
  if (shift.checked_out_at) return false;
  return isActiveNfcPresence(shift, now);
}

function publicLocationStatus(shift: any): "self_reported" | "location_confirmed" | "club_confirmed" {
  if (!shift) return "self_reported";
  if (isActiveNfcPresence(shift)) return "club_confirmed";
  return "self_reported";
}

async function getCityTimeZone(client: DancrClient, city: string) {
  const { data, error } = await client
    .from("venues")
    .select("timezone")
    .ilike("city", city.trim())
    .eq("is_active", true)
    .order("name", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data?.timezone || "America/Los_Angeles";
}

function formatShiftLabel(shift: any): string {
  if (isActiveNfcPresence(shift)) return "Working Now";
  return `Upcoming · ${formatPublicShiftStartDate(shift.shift_date || shift.starts_at)}`;
}

function formatPublicShiftStartDate(startsAt: string): string {
  const start = new Date(startsAt);
  const dateFormatter = new Intl.DateTimeFormat("en-US", {
    month: "numeric",
    day: "numeric",
  });

  return dateFormatter.format(start);
}

export function formatVenueHours(opensAt: string | null, closesAt: string | null, openDays?: number[]): string | null {
  if (!opensAt || !closesAt) return null;
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const days = openDays && openDays.length < 7
    ? `${[1, 2, 3, 4, 5, 6, 0].filter(day => openDays.includes(day)).map(day => names[day]).join(", ")} · ` : "";

  const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/;
  if (clockPattern.test(opensAt) && clockPattern.test(closesAt) && opensAt.slice(0, 5) === closesAt.slice(0, 5)) {
    return `${days}24 hours`;
  }

  return `${days}${formatTimeOnly(opensAt)} - ${formatTimeOnly(closesAt)}`;
}

function formatTimeOnly(value: string): string {
  const [hourRaw, minuteRaw = "0"] = value.split(":");
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  const suffix = hour >= 12 ? "p" : "a";
  const hour12 = hour % 12 || 12;

  return `${hour12}:${String(minute).padStart(2, "0")}${suffix}`;
}
