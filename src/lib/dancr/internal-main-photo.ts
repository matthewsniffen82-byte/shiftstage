import { clubMediaPermissions, type ClubMedia } from "./club-media-permissions";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

type ApprovedPhoto = { id: string; storage_path: string };
type MainPhoto = ApprovedPhoto & { previewPhotos?: ApprovedPhoto[]; mediaCounts?: { photoCount: number; videoCount: number } };

type GalleryPhoto = { id: string; is_primary: boolean; is_pinned: boolean; sort_order: number };

// The preloaded row and the authorized gallery must agree on the exact
// portrait, including when the club uses a different approved main photo.
export function internalGalleryPhotos<T extends GalleryPhoto>(photos: T[], mainId?: string, media?: ClubMedia) {
  return photos.map(photo => ({
    ...photo, is_primary: mainId ? photo.id === mainId : photo.is_primary,
    is_pinned: media?.pins?.get(photo.id) ?? photo.is_pinned,
  })).sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
    || Number(b.is_pinned) - Number(a.is_pinned) || a.sort_order - b.sort_order || a.id.localeCompare(b.id));
}

/** Only approved photos belonging to the currently authorized roster can be selected. */
export async function internalMainPhotos(client: SupabaseClient, dancerIds: string[], venueId?: string, approvedMedia?: Map<string, ClubMedia> | Promise<Map<string, ClubMedia>>, includeFirstRow = false) {
  const result = new Map<string, MainPhoto>();
  if (!dancerIds.length) return result;
  // The main photo is shared with public cards; legacy roster-only choices are ignored.
  const [photos, permissions] = await Promise.all([
    client.from("dancer_photos").select("id,dancer_id,storage_path,is_primary,is_pinned,sort_order")
      .in("dancer_id", dancerIds).eq("review_status", "approved"),
    approvedMedia ?? (venueId ? clubMediaPermissions(client, venueId, dancerIds) : null),
  ]);
  if (photos.error) throw photos.error;
  // Stable fallback using only media permitted at this club.
  const ordered = (photos.data || []).filter(photo => photo.storage_path && (!permissions || permissions.get(photo.dancer_id)?.photoIds.has(photo.id))).sort((a, b) =>
    Number(permissions?.get(b.dancer_id)?.mainPhotoId === b.id) - Number(permissions?.get(a.dancer_id)?.mainPhotoId === a.id)
    || Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order || a.id.localeCompare(b.id));
  for (const photo of ordered) {
    if (!result.has(photo.dancer_id)) result.set(photo.dancer_id, { id: photo.id, storage_path: photo.storage_path });
  }
  if (includeFirstRow) {
    const groups = new Map<string, typeof ordered>();
    for (const photo of ordered) {
      const main = result.get(photo.dancer_id);
      if (!main) continue;
      const group = groups.get(photo.dancer_id) || [];
      group.push(photo);
      groups.set(photo.dancer_id, group);
    }
    for (const [id, photos] of groups) {
      const main = result.get(id)!;
      const media = permissions?.get(id);
      main.mediaCounts = { photoCount: Math.min(50, photos.length), videoCount: Math.min(12, media?.videoIds.size || 0) };
      main.previewPhotos = internalGalleryPhotos(photos, main.id, media).slice(0, 3)
        .map(({ id, storage_path }) => ({ id, storage_path }));
    }
  }
  return result;
}

/** A saved crop is eligible only when its exact source is the club's approved main photo. */
export function internalAvatarPath(main: MainPhoto | undefined, profile: {
  avatar_storage_path: string | null; avatar_source_photo_id: string | null; avatar_source_storage_path: string | null;
}) {
  if (main && profile.avatar_storage_path && profile.avatar_source_photo_id === main.id
    && profile.avatar_source_storage_path === main.storage_path) return profile.avatar_storage_path;
  return main?.storage_path || "";
}

export async function internalAvatarPaths(client: SupabaseClient, mainPhotos: Map<string, MainPhoto>) {
  const paths = new Map([...mainPhotos].map(([id, photo]) => [id, photo.storage_path]));
  if (!mainPhotos.size) return paths;
  const { data, error } = await client.from("dancer_profiles")
    .select("id,avatar_storage_path,avatar_source_photo_id,avatar_source_storage_path").in("id", [...mainPhotos.keys()]);
  if (error) throw error;
  for (const profile of data || []) {
    const main = mainPhotos.get(profile.id);
    if (main) paths.set(profile.id, internalAvatarPath(main, profile));
  }
  return paths;
}
