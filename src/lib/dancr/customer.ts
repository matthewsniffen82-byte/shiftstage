import { collectionPages } from "./collection-pages";
import { isPublicVenueRow } from "./venue-public-visibility";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatVenueHours, getVerifiedDancerUserIds, isApprovedPublicDancerRow, isShiftPubliclyVisible } from "./public";
import { responsivePublicImage } from "./responsive-image";
import { isActiveNfcPresence } from "./shift-presence";
import { verifiedVenueLogoUrl } from "./venue-branding";
import { getSavedVenueActivity } from "./customer-venue-activity";

type DancrClient = SupabaseClient;

export function isMissingCustomerDealSavesTableError(error: any) {
  const code = String(error?.code || "");
  const message = String(error?.message || "").toLowerCase();
  return (code === "42P01" || code === "PGRST205") && message.includes("customer_deal_saves");
}

function warnCustomerDealSavesUnavailable(operation: "load" | "save" | "remove", error: any) {
  console.warn("CUSTOMER_DEAL_SAVES_TABLE_UNAVAILABLE", {
    operation,
    code: String(error?.code || "unknown"),
  });
}

export async function getCustomerSavedItems(
  client: DancrClient,
  customerId: string,
  publicMediaClient: DancrClient = client,
) {
  const [follows, favorites, venueFollows, goingSignals] = await Promise.all([
    getFollowedDancers(client, customerId),
    getFavoriteDancers(client, customerId),
    getFollowedVenues(client, customerId, publicMediaClient),
    getGoingShifts(client, customerId, publicMediaClient),
  ]);

  const dancerIds = Array.from(new Set([
    ...follows.map((item: any) => item.dancerId),
    ...favorites.map((item: any) => item.dancer?.id),
    ...goingSignals.map((item: any) => item.shift?.dancer?.id),
  ].filter(Boolean)));
  const [schedules, publicImages, venueActivity] = await Promise.all([
    getSavedDancerSchedules(publicMediaClient, dancerIds),
    getSavedDancerImages(publicMediaClient, dancerIds),
    getSavedVenueActivity(publicMediaClient, venueFollows.map((item: any) => String(item.venueId)), new Date(), path => responsivePublicImage(publicMediaClient, "dancer-photos", path, { avatar: true })),
  ]);
  const attachPublicImage = (dancer: any) => dancer
    ? { ...dancer, ...(publicImages.get(String(dancer.id)) || {}) }
    : null;
  const attachSchedule = (item: any) => {
    // The customer's follow is authoritative even when the embedded profile
    // is omitted by a different database visibility policy. Resolve only the
    // same approved public projection used by discovery; never drop the follow.
    const dancer = publicImages.get(String(item.dancerId)) || item.dancer;
    return {
      ...item,
      dancer: dancer ? { ...attachPublicImage(dancer), nextShift: schedules.get(dancer.id) || null } : null,
    };
  };
  const attachGoingImage = (item: any) => ({
    ...item,
    shift: item.shift
      ? { ...item.shift, dancer: attachPublicImage(item.shift.dancer) }
      : null,
  });

  return {
    follows: follows.map(attachSchedule),
    favorites: favorites.map(attachSchedule),
    venueFollows: venueFollows.map((item: any) => ({
      ...item,
      venue: { ...item.venue, activity: venueActivity.get(String(item.venueId)) || null },
    })),
    goingSignals: goingSignals.map(attachGoingImage),
  };
}

export async function getCustomerSavedClubDeals(client: DancrClient, customerId: string) {
  const data: any[] = [];
  let cursor: { created_at: string; club_deal_id: string } | undefined;
  for (;;) {
    let query = (client as any)
      .from("customer_deal_saves")
      .select(
        "club_deal_id, source_type, dancer_id, created_at, club_deals(id, venue_id, deal_title, deal_description, deal_terms, is_active, valid_days, valid_start_time, valid_end_time, offer_type, venues(id, slug, name, city, state, address, latitude, longitude, is_active, has_active_club_deal, cover_image_storage_path))",
      )
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .order("club_deal_id").limit(100);
    if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},club_deal_id.gt.${cursor.club_deal_id})`);
    const { data: rows, error } = await query;

    if (error) {
      if (isMissingCustomerDealSavesTableError(error)) {
        warnCustomerDealSavesUnavailable("load", error);
        return [];
      }
      throw error;
    }
    data.push(...(rows || []));
    if (!rows || rows.length < 100) break;
    cursor = rows[rows.length - 1];
  }

  return (data || []).map((row: any) => {
    const deal = single(row.club_deals);
    const venue = toVenueSummary(client, deal?.venues);
    if (!deal || !venue) return null;

    return {
      dealId: String(row.club_deal_id),
      sourceType: row.source_type === "dancer_profile" ? "dancer_profile" : "club_page",
      dancerId: row.dancer_id ? String(row.dancer_id) : null,
      savedAt: String(row.created_at),
      deal: {
        id: String(deal.id),
        title: String(deal.deal_title || "Club Deal"),
        description: String(deal.deal_description || ""),
        terms: deal.deal_terms ? String(deal.deal_terms) : null,
        isActive: deal.is_active === true,
        validDays: Array.isArray(deal.valid_days) ? deal.valid_days.map(String) : null,
        validStartTime: deal.valid_start_time ? String(deal.valid_start_time) : null,
        validEndTime: deal.valid_end_time ? String(deal.valid_end_time) : null,
        offerType: deal.offer_type === "other" ? "other" : "admission",
      },
      venue,
    };
  }).filter(Boolean);
}

export async function saveCustomerClubDeal(
  client: DancrClient,
  customerId: string,
  input: { dealId: string; sourceType: "club_page" | "dancer_profile"; dancerId?: string | null },
) {
  const { error } = await (client as any).from("customer_deal_saves").insert({
    customer_id: customerId,
    club_deal_id: input.dealId,
    source_type: input.sourceType,
    dancer_id: input.sourceType === "dancer_profile" ? input.dancerId || null : null,
  });

  if (error?.code === "23505") return true;
  if (error) {
    if (isMissingCustomerDealSavesTableError(error)) {
      warnCustomerDealSavesUnavailable("save", error);
      return false;
    }
    throw error;
  }
  return true;
}

export async function removeCustomerClubDeal(client: DancrClient, customerId: string, dealId: string) {
  const { error } = await (client as any).from("customer_deal_saves").delete().match({
    customer_id: customerId,
    club_deal_id: dealId,
  });

  if (error) {
    if (isMissingCustomerDealSavesTableError(error)) {
      warnCustomerDealSavesUnavailable("remove", error);
      return false;
    }
    throw error;
  }
  return true;
}

export async function followDancer(client: DancrClient, customerId: string, dancerId: string) {
  const { error } = await client.from("follows").upsert({
    customer_id: customerId,
    dancer_id: dancerId,
    notifications_enabled: true,
  });

  if (error) throw error;
}

export async function unfollowDancer(client: DancrClient, customerId: string, dancerId: string) {
  const { error } = await client.from("follows").delete().match({
    customer_id: customerId,
    dancer_id: dancerId,
  });

  if (error) throw error;
}

export async function setDancerNotifications(
  client: DancrClient,
  customerId: string,
  dancerId: string,
  enabled: boolean,
) {
  const { error } = await client.from("follows").upsert({
    customer_id: customerId,
    dancer_id: dancerId,
    notifications_enabled: enabled,
  });

  if (error) throw error;
}

export async function followVenue(client: DancrClient, customerId: string, venueId: string) {
  const { error } = await client.from("venue_follows").upsert({
    customer_id: customerId,
    venue_id: venueId,
    notifications_enabled: true,
  });

  if (error) throw error;
}

export async function unfollowVenue(client: DancrClient, customerId: string, venueId: string) {
  const { error } = await client.from("venue_follows").delete().match({
    customer_id: customerId,
    venue_id: venueId,
  });

  if (error) throw error;
}

export async function markGoing(client: DancrClient, customerId: string, shiftId: string) {
  const { error } = await client.from("going_signals").insert({
    customer_id: customerId,
    shift_id: shiftId,
  });

  if (error && error.code !== "23505") throw error;
}

export async function cancelGoing(client: DancrClient, customerId: string, shiftId: string) {
  const { error } = await client.from("going_signals").delete().match({
    customer_id: customerId,
    shift_id: shiftId,
  });

  if (error) throw error;
}

export async function markAnonymousGoing(client: DancrClient, visitorTokenHash: string, shiftId: string) {
  const { error } = await client.from("going_signals").insert({
    visitor_token_hash: visitorTokenHash,
    shift_id: shiftId,
  });

  if (error && error.code !== "23505") throw error;
}

export async function cancelAnonymousGoing(client: DancrClient, visitorTokenHash: string, shiftId: string) {
  const { error } = await client.from("going_signals").delete().match({
    visitor_token_hash: visitorTokenHash,
    shift_id: shiftId,
  });

  if (error) throw error;
}

export async function favoriteDancer(client: DancrClient, customerId: string, dancerId: string) {
  const { error } = await client.from("favorites").upsert({
    customer_id: customerId,
    dancer_id: dancerId,
  });

  if (error) throw error;
}

export async function unfavoriteDancer(client: DancrClient, customerId: string, dancerId: string) {
  const { error } = await client.from("favorites").delete().match({
    customer_id: customerId,
    dancer_id: dancerId,
  });

  if (error) throw error;
}

export async function recordDirectionRequest(
  client: DancrClient,
  customerId: string,
  input: { venueId: string; dancerIds?: string[]; sessionId?: string | null },
) {
  const dancerIds = Array.from(new Set((input.dancerIds || []).filter(Boolean)));
  const rows = dancerIds.length
    ? dancerIds.map((dancerId) => ({
        dancer_id: dancerId,
        venue_id: input.venueId,
        requester_id: customerId,
        session_id: input.sessionId || null,
      }))
    : [{
        venue_id: input.venueId,
        requester_id: customerId,
        session_id: input.sessionId || null,
      }];

  const { error } = await client.from("direction_requests").insert(rows);

  if (error) throw error;

  return rows.length;
}

async function getFollowedDancers(client: DancrClient, customerId: string) {
  const data = await collectionPages((from, to, options) => client
    .from("follows")
    .select("dancer_id, notifications_enabled, created_at, dancer_profiles(id, slug, stage_name, city, status, verification_status, venue_approved_at, disabled_at, is_public, avatar_storage_path, dancer_photos(storage_path, is_primary, review_status, sort_order))", options)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .order("dancer_id", { ascending: true }).range(from, to),
    row => row.dancer_id);

  return (data || []).map((row: any) => ({
    dancerId: row.dancer_id,
    notificationsEnabled: row.notifications_enabled,
    createdAt: row.created_at,
    dancer: toDancerSummary(client, row.dancer_profiles),
  }));
}

async function getFavoriteDancers(client: DancrClient, customerId: string) {
  const data = await collectionPages((from, to, options) => client
    .from("favorites")
    .select("dancer_id, created_at, dancer_profiles(id, slug, stage_name, city, status, verification_status, venue_approved_at, disabled_at, is_public, avatar_storage_path, dancer_photos(storage_path, is_primary, review_status, sort_order))", options)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .order("dancer_id", { ascending: true }).range(from, to),
    row => row.dancer_id);

  return (data || []).map((row: any) => ({
    dancerId: row.dancer_id,
    createdAt: row.created_at,
    dancer: toDancerSummary(client, row.dancer_profiles),
  })).filter((item: any) => item.dancer);
}

async function getFollowedVenues(client: DancrClient, customerId: string, publicClient: DancrClient = client) {
  const data = await collectionPages((from, to, options) => client
    .from("venue_follows")
    .select("venue_id, notifications_enabled, created_at, venues(id, slug, name, city, state, address, latitude, longitude, opens_at, closes_at, open_days, weekly_hours, timezone, is_active, cover_image_storage_path, logo_storage_path)", options)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .order("venue_id", { ascending: true }).range(from, to),
    row => row.venue_id);

  const listedVenueIds = await getListedSavedVenueIds(publicClient, (data || []).map((row: any) => single(row.venues)?.id));
  return (data || []).map((row: any) => ({
    venueId: row.venue_id,
    notificationsEnabled: row.notifications_enabled,
    createdAt: row.created_at,
    venue: toVenueSummary(client, { ...single(row.venues), has_active_club_deal: listedVenueIds.has(single(row.venues)?.id) }),
  })).filter((item: any) => item.venue);
}

async function getGoingShifts(client: DancrClient, customerId: string, publicClient: DancrClient = client) {
  const data = await collectionPages((from, to, options) => client
    .from("going_signals")
    .select(
      "shift_id, created_at, shifts(id, starts_at, ends_at, timezone, status, dancer_profiles(id, slug, stage_name, city, status, verification_status, venue_approved_at, disabled_at, is_public, avatar_storage_path, dancer_photos(storage_path, is_primary, review_status, sort_order)), venues(id, slug, name, city, state, address, latitude, longitude, is_active, cover_image_storage_path))", options)
    .eq("customer_id", customerId)
    .order("created_at", { ascending: false })
    .order("shift_id", { ascending: true }).range(from, to),
    row => row.shift_id);

  const listedVenueIds = await getListedSavedVenueIds(publicClient, (data || []).map((row: any) => single(single(row.shifts)?.venues)?.id));
  return (data || []).map((row: any) => {
    const shift = single(row.shifts);

    return {
      shiftId: row.shift_id,
      createdAt: row.created_at,
      shift: shift
        ? {
            id: shift.id,
            startsAt: shift.starts_at,
            endsAt: shift.ends_at,
            timezone: shift.timezone,
            status: shift.status,
            dancer: toDancerSummary(client, shift.dancer_profiles),
            venue: toVenueSummary(client, { ...single(shift.venues), has_active_club_deal: listedVenueIds.has(single(shift.venues)?.id) }),
          }
        : null,
    };
  }).filter((item: any) => item.shift?.dancer && item.shift?.venue);
}

async function getListedSavedVenueIds(publicClient: DancrClient, venueIds: unknown[]) {
  const ids = Array.from(new Set(venueIds.filter((id): id is string => typeof id === "string" && Boolean(id))));
  const listed = new Set<string>();
  // Keep private follows/going reads under the customer's RLS. Only the already
  // referenced public venue IDs are checked using the server's computed field.
  for (let offset = 0; offset < ids.length; offset += 200) {
    const batch = ids.slice(offset, offset + 200);
    const { data, error } = await publicClient.from("venues").select("id")
      .in("id", batch).eq("is_active", true).eq("has_active_club_deal", true).limit(batch.length);
    if (error) throw error;
    for (const row of data || []) if (batch.includes(row.id)) listed.add(row.id);
  }
  return listed;
}

async function getSavedDancerImages(client: DancrClient, dancerIds: string[]) {
  const images = new Map<string, NonNullable<ReturnType<typeof toDancerSummary>>>();
  if (!dancerIds.length) return images;
  if (dancerIds.length > 100) {
    for (let offset = 0; offset < dancerIds.length; offset += 100) {
      const page = await getSavedDancerImages(client, dancerIds.slice(offset, offset + 100));
      for (const [id, value] of page) images.set(id, value);
    }
    return images;
  }

  const current = await client
    .from("dancer_profiles")
    .select("id, user_id, slug, stage_name, city, status, verification_status, venue_approved_at, disabled_at, is_public, avatar_storage_path, dancer_photos(storage_path, is_primary, review_status, sort_order)")
    .in("id", dancerIds)
    .eq("status", "approved")
    .eq("verification_status", "approved")
    .eq("is_public", true)
    .is("disabled_at", null);

  const data: any[] | null = current.data as any[] | null;
  const error: any = current.error;

  if (error) throw error;

  const eligible = (data || []).filter(isApprovedPublicDancerRow);
  if (!eligible.length) return images;
  const verified = await getVerifiedDancerUserIds(client, eligible.map(dancer => dancer.user_id));
  for (const dancer of eligible) {
    const summary = toDancerSummary(client, dancer, verified.has(dancer.user_id));
    if (summary) images.set(String(dancer.id), summary);
  }
  return images;
}

async function getSavedDancerSchedules(client: DancrClient, dancerIds: string[]) {
  const schedules = new Map<string, any>();
  if (!dancerIds.length) return schedules;
  if (dancerIds.length > 100) {
    for (let offset = 0; offset < dancerIds.length; offset += 100) {
      const page = await getSavedDancerSchedules(client, dancerIds.slice(offset, offset + 100));
      for (const [id, value] of page) schedules.set(id, value);
    }
    return schedules;
  }

  const now = new Date().toISOString();
  const data = await collectionPages((from, to, options) => client
    .from("shifts")
    .select("id, dancer_id, shift_date, shift_source, starts_at, ends_at, timezone, status, location_status, checked_in_at, checked_out_at, location_verification_expires_at, venues(id, slug, name, city, state, address, latitude, longitude, is_active, has_active_club_deal, cover_image_storage_path)", options)
    .in("dancer_id", dancerIds)
    .eq("status", "posted")
    .gt("ends_at", now)
    .order("starts_at", { ascending: true })
    .order("id", { ascending: true }).range(from, to),
    row => row.id);

  for (const shift of data || []) {
    if (!isShiftPubliclyVisible(shift)) continue;
    if (schedules.has(shift.dancer_id)) continue;
    const venue = toVenueSummary(client, shift.venues);
    if (!venue) continue;
    schedules.set(shift.dancer_id, {
      id: shift.id,
      startsAt: shift.starts_at,
      endsAt: shift.ends_at,
      shiftDate: shift.shift_date,
      shiftSource: shift.shift_source,
      timezone: shift.timezone,
      status: shift.status,
      locationStatus: isActiveNfcPresence(shift) ? "club_confirmed" : "self_reported",
      checkedInAt: shift.checked_in_at,
      checkedOutAt: shift.checked_out_at,
      venue,
    });
  }

  return schedules;
}

function toDancerSummary(client: DancrClient, value: any, identityVerified = false) {
  const dancer = single(value);
  if (!isApprovedPublicDancerRow(dancer)) return null;
  const image = savedDancerImageSummary(client, dancer);

  return {
    id: dancer.id,
    slug: dancer.slug,
    stageName: dancer.stage_name,
    identityVerified,
    city: dancer.city,
    status: dancer.status,
    ...image,
  };
}

function savedDancerImageSummary(client: DancrClient, dancer: any) {
  const primaryPhoto = (dancer.dancer_photos || [])
    .filter((photo: any) => photo.review_status === "approved")
    .sort((left: any, right: any) => {
      if (Boolean(left.is_primary) !== Boolean(right.is_primary)) return left.is_primary ? -1 : 1;
      return Number(left.sort_order || 0) - Number(right.sort_order || 0);
    })[0];
  // Older saved portraits may not have stored variants. Offer the same
  // thumbnail widths as the club lineup, using the original approved path.
  const primary = responsivePublicImage(client, "dancer-photos", primaryPhoto?.storage_path, { avatar: true });
  const avatar = responsivePublicImage(client, "dancer-photos", dancer.avatar_storage_path, { avatar: true });
  const image = primary || avatar;

  return {
    // The card uses the portrait. The profile circle can have its own crop.
    // Only include a second set of image sources when they differ.
    avatar: avatar && avatar.imageUrl !== image?.imageUrl ? {
      imageUrl: avatar.imageUrl,
      imageSrcSet: avatar.imageSrcSet,
      imageFocalX: avatar.imageFocalX,
      imageFocalY: avatar.imageFocalY,
    } : null,
    imageFocalX: image?.imageFocalX ?? 50,
    imageFocalY: image?.imageFocalY ?? 50,
    imageUrl: image?.imageUrl || null,
    imageSrcSet: image?.imageSrcSet || null,
    imageWidth: image?.imageWidth || null,
    imageHeight: image?.imageHeight || null,
  };
}

function optionalCoordinate(value: number | string | null | undefined) {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  const coordinate = Number(value);
  return Number.isFinite(coordinate) ? coordinate : null;
}

function toVenueSummary(client: DancrClient, value: any) {
  const venue = single(value);
  if (!isPublicVenueRow(venue)) return null;
  const image = responsivePublicImage(client, "venue-cover-images", venue.cover_image_storage_path);
  const logo = responsivePublicImage(client, "venue-logo-images", venue.logo_storage_path);

  return {
    id: venue.id,
    slug: venue.slug,
    name: venue.name,
    city: venue.city,
    state: venue.state,
    address: venue.address || null,
    openDays: venue.open_days,
    weeklyHours: venue.weekly_hours,
    opensAt: venue.opens_at || null,
    closesAt: venue.closes_at || null,
    timezone: venue.timezone || null,
    hoursLabel: formatVenueHours(venue.opens_at, venue.closes_at, venue.open_days),
    latitude: optionalCoordinate(venue.latitude),
    longitude: optionalCoordinate(venue.longitude),
    imageUrl: image?.imageUrl || null,
    imageSrcSet: image?.imageSrcSet || null,
    imageWidth: image?.imageWidth || null,
    imageHeight: image?.imageHeight || null,
    logoImageUrl: logo?.imageUrl || verifiedVenueLogoUrl(venue.slug),
    logoImageSrcSet: logo?.imageSrcSet || null,
    logoImageWidth: logo?.imageWidth || null,
    logoImageHeight: logo?.imageHeight || null,
  };
}

function single(value: any) {
  return Array.isArray(value) ? value[0] : value;
}
