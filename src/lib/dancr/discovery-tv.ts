import type { SupabaseClient } from "@supabase/supabase-js";
import { discoverySnapshot, followingVersion, getFollowingDancers, getFollowingTvPublications, type DiscoveryContext } from "./discovery-service";
import { getPublicMyDancrTvFeed } from "./tv";

export async function getRankedTvPage(admin: SupabaseClient, context: DiscoveryContext, options: {
  city: string; venueId?: string; filter: string; selectedVideoId?: string; cursor?: string; limit: number;
}) {
  const following = options.filter === "following";
  const { snapshot, offset, followed } = await discoverySnapshot(admin, context, {
    surface: "tv", city: options.city, venueId: options.venueId, filter: options.filter,
    selectedVideoId: options.selectedVideoId,
  }, options.cursor);
  const limit = Math.min(24, Math.max(1, options.limit));
  const ids = snapshot.ordered_ids.slice(offset, offset + limit);
  const videos = ids.length ? await getPublicMyDancrTvFeed(admin, {
    city: options.city, venueId: options.venueId, candidateVideoIds: ids, limit: ids.length,
    // A follow may have been removed since this cursor was issued.
    ...(following && { filter: "following", followingDancerIds: followed }),
  }) : [];
  const byId = new Map(videos.map(video => [video.id, video]));
  const end = offset + ids.length;
  return {
    ...(following && { followingVersion: followingVersion(followed) }),
    videos: ids.flatMap((id,index) => {
      const video = byId.get(id);
      return video
        ? [{ ...video, discovery: { session: snapshot.id, position: offset + index } }] : [];
    }),
    nextCursor: end < snapshot.ordered_ids.length ? `rank1:${snapshot.id}:${end}` : null,
  };
}

// Only read the latest eligible publication for the indicator. Do not build a
// ranking, sign media URLs or start a player in the background.
export async function getFollowingTvStatus(admin: SupabaseClient, userId: string) {
  const ids = await getFollowingDancers(admin, userId);
  const [latest] = await getFollowingTvPublications(admin, ids, true);
  return { publishedAt: latest?.published_at || "", followingVersion: followingVersion(ids) };
}
