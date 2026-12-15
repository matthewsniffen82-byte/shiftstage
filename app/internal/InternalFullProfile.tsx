"use client";

import { useCallback, useEffect, useRef } from "react";
import { createInternalFollowReturn } from "@/src/lib/dancr/internal-profile-auth-return";
import type { DancerScorePeriod } from "@/src/lib/dancr/venue-dancer-scores";
import type { VipProfileImages, VipProfileSummary } from "@/src/lib/dancr/vip-types";

export type TableRequestContext = { id: string; tableLabel: string; state: "pending" | "acknowledged" | "arrived" | "closed"; sample?: boolean };
export type RosterStatus = "Internal only" | "External only" | "Internal + External" | "Affiliated";
export type PerformanceScoreContext = { value: number | null; period: DancerScorePeriod; early: boolean };

export type InternalProfile = {
  summaryOnly?: boolean;
  initialPhotoUrl?: string; id: string; slug?: string; stage_name: string; city: string; venueName: string;
  initialAvatarUrl?: string;
  internalAccent?: string | null;
  labelAccent?: string;
  venueSlug?: string;
  tableRequest?: TableRequestContext;
  rosterStatus?: RosterStatus | null;
  performanceScore?: PerformanceScoreContext;
  workingUntil: string | null; avatarRevision: string;
  avatarPhotoFocalX?: number; avatarPhotoFocalY?: number;
  requestId?: string | null; requestsTonight: number | null; requestStatus: "pending" | "acknowledged" | null;
  photos: { id: string; is_primary?: boolean; is_pinned?: boolean; sort_order?: number; like_count?: number }[];
  videos: { id: string; caption: string | null; duration_seconds?: number; like_count?: number; is_pinned?: boolean; published_at?: string; has_poster?: boolean }[];
  socialLinks: { platform: string; handle: string | null; url: string }[];
};

export type InternalRequestAction = { tableLabel: string; busy: boolean; confirmed?: boolean; message: string };
type VipCard = { stageName: string; city?: string | null; venueName?: string | null; workingNow?: boolean; summary?: VipProfileSummary; avatar?: VipProfileImages["avatar"] };
type DashboardCard = Omit<VipCard, "summary" | "avatar"> & Pick<InternalProfile, "tableRequest" | "rosterStatus" | "performanceScore"> & {
  avatarUrl?: string; avatarSrcSet?: string; avatarPosition?: string;
  primaryPhotoUrl?: string; primaryPhotoSrcSet?: string;
};
export type VipProfileIntent = { id: string; venueId: string; previewPhotoIds?: string[] };
export type ProfileIntent = VipProfileIntent | { id: string; slug: string };
export type PublicProfileActions = { following: boolean; notificationsEnabled: boolean; going: boolean };
export type VipProfileRequestAction = { added: boolean; disabled: boolean; message: string };

/** Host the actual discovery profile viewer; the parent retains roster authorization/polling. */
export function InternalFullProfile({ hidden = false, vipCard, onVipCard, dashboardCard, onDashboardCard, initialPhotoUrl, prefetchProfile, publicSlug, vipVenueId, publicActions, vipRequest, onVipRequest, profile, profileId = profile?.id || "", token, request, onRequest, onCancel, onReady, onError, onClose }: { hidden?: boolean; dashboardCard?: DashboardCard; onDashboardCard?: () => void; vipCard?: VipCard; onVipCard?: () => void; initialPhotoUrl?: string; prefetchProfile?: ProfileIntent; publicSlug?: string; vipVenueId?: string; publicActions?: PublicProfileActions; vipRequest?: VipProfileRequestAction; onVipRequest?: () => void; profile: InternalProfile | null; profileId?: string; token?: string; request?: InternalRequestAction; onRequest?: () => void; onCancel?: () => void; onReady?: () => void; onError?: () => void; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const sentVip = useRef<{ id: string; venue: string; request?: VipProfileRequestAction } | null>(null);
  const latest = useRef({ profileId, profile, vipCard, onVipCard, dashboardCard, onDashboardCard, initialPhotoUrl, prefetchProfile, token, request, vipRequest, onVipRequest, onRequest, onCancel, onReady, onError, onClose });
  latest.current = { profileId, profile, vipCard, onVipCard, dashboardCard, onDashboardCard, initialPhotoUrl, prefetchProfile, token, request, vipRequest, onVipRequest, onRequest, onCancel, onReady, onError, onClose };
  const send = useCallback(() => {
    if (!profileId || !vipVenueId) sentVip.current = null;
    if (!profileId) {
      frame.current?.contentWindow?.postMessage({ type: "mydancr:internal-profile-clear" }, window.location.origin);
      return;
    }
    const card = !vipVenueId && !latest.current.token ? latest.current.dashboardCard : undefined;
    if (publicSlug || vipVenueId) {
      // A queue change only updates the existing control, even if the profile
      // is still authorizing or one of its media downloads failed.
      if (vipVenueId) {
        const last = sentVip.current;
        const request = latest.current.vipRequest;
        sentVip.current = { id: profileId, venue: vipVenueId, request };
        if (last?.id === profileId && last.venue === vipVenueId) {
          if (last.request?.added !== request?.added || last.request?.disabled !== request?.disabled || last.request?.message !== request?.message) {
            frame.current?.contentWindow?.postMessage({ type: "mydancr:vip-profile-state", profileId, vipVenueId, vipRequest: request }, window.location.origin);
          }
          return;
        }
      }
      const intent = latest.current.prefetchProfile;
      const previewPhotoIds = intent?.id === profileId && "venueId" in intent && intent.venueId === vipVenueId ? intent.previewPhotoIds : undefined;
      frame.current?.contentWindow?.postMessage({ type: "mydancr:public-profile-open", profileId, slug: publicSlug, dashboardCard: card, vipVenueId, vipCard: vipVenueId ? latest.current.vipCard : undefined, previewPhotoIds, initialPhotoUrl: latest.current.initialPhotoUrl, actions: publicActions, vipRequest: latest.current.vipRequest }, window.location.origin);
      return;
    }
    if (latest.current.profile?.id !== profileId) {
      if (card) frame.current?.contentWindow?.postMessage({
        type: "mydancr:dashboard-profile-card", profileId, card, initialPhotoUrl: latest.current.initialPhotoUrl,
      }, window.location.origin);
      return;
    }
    frame.current?.contentWindow?.postMessage({
      type: "mydancr:internal-profile-open", profile: latest.current.profile, token: latest.current.token || "", request: latest.current.request,
    }, window.location.origin);
  }, [profileId, publicSlug, vipVenueId, publicActions]);
  const prefetch = useCallback(() => {
    const intent = latest.current.prefetchProfile;
    if (!intent) return;
    if ("slug" in intent) {
      frame.current?.contentWindow?.postMessage({ type: "mydancr:public-profile-prefetch", profileId: intent.id, slug: intent.slug }, window.location.origin);
      return;
    }
    frame.current?.contentWindow?.postMessage({ type: "mydancr:vip-profile-prefetch", profileId: intent.id, vipVenueId: intent.venueId, previewPhotoIds: intent.previewPhotoIds }, window.location.origin);
  }, []);
  useEffect(() => {
    prefetch();
    if (!prefetchProfile || !("slug" in prefetchProfile)) return;
    const viewer = frame.current?.contentWindow;
    return () => {
      if (!latest.current.profileId) viewer?.postMessage({ type: "mydancr:public-profile-cancel" }, window.location.origin);
    };
  }, [prefetchProfile, prefetch]);
  useEffect(() => {
    const timer = profileId ? window.setTimeout(() => { if (latest.current.profileId === profileId) latest.current.onError?.(); }, 20000) : undefined;
    const receive = (event: MessageEvent) => {
      if (latest.current.profileId !== profileId || event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "mydancr:internal-profile-ready") {
        // A new frame has no selection, including when a tap beat initialization.
        sentVip.current = null;
        send(); prefetch();
      }
      if (!profileId || event.data?.profileId !== profileId) return;
      if (!vipVenueId && latest.current.dashboardCard && event.data?.type === "mydancr:dashboard-profile-card") latest.current.onDashboardCard?.();
      if (vipVenueId && event.data?.type === "mydancr:vip-profile-card" && event.data.vipVenueId === vipVenueId) latest.current.onVipCard?.();
      if (event.data?.type === "mydancr:internal-profile-shown" && (publicSlug || vipVenueId || latest.current.profile?.id === profileId)) {
        window.clearTimeout(timer); latest.current.onReady?.();
      }
      if (event.data?.type === "mydancr:internal-profile-error") { window.clearTimeout(timer); latest.current.onError?.(); }
      if (event.data?.type === "mydancr:internal-profile-close") latest.current.onClose();
      // Ignore a duplicate tap from the frame while its label catches up.
      if (publicSlug && event.data?.type === "mydancr:vip-profile-request" && latest.current.vipRequest
        && !latest.current.vipRequest.disabled && event.data.selected === !latest.current.vipRequest.added) latest.current.onVipRequest?.();
      if ((publicSlug || vipVenueId) && event.data?.type === "mydancr:internal-profile-auth" && ["signup", "login"].includes(event.data.mode)) {
        const returnTo = publicSlug ? `/?profile=${encodeURIComponent(publicSlug)}` : "/vip#vip-requests";
        window.location.assign(`/account?role=customer&mode=${event.data.mode}&return_to=${encodeURIComponent(returnTo)}`);
      }
      if (event.data?.type === "mydancr:internal-profile-auth" && latest.current.profile && event.data.profileId === latest.current.profile.id
        && ["signup", "login"].includes(event.data.mode)) {
        try {
          const returnTo = createInternalFollowReturn(latest.current.profile.id, latest.current.token || "");
          const signupVenue = latest.current.profile.venueSlug;
          window.location.assign(`/account?role=customer&mode=${event.data.mode}&return_to=${encodeURIComponent(returnTo)}${signupVenue ? `&signup_venue=${encodeURIComponent(signupVenue)}` : ""}`);
        } catch {
          frame.current?.contentWindow?.postMessage({ type: "mydancr:internal-profile-auth-error", message: "Sign-in could not open. Use the club's guest link and allow browser storage, then try again." }, window.location.origin);
        }
      }
      if (event.data?.type === "mydancr:internal-table-request" && latest.current.profile && event.data.profileId === latest.current.profile.id
        && latest.current.token && latest.current.request && !latest.current.request.busy
        && !latest.current.profile.requestStatus) latest.current.onRequest?.();
      if (event.data?.type === "mydancr:internal-table-cancel" && latest.current.profile && event.data.profileId === latest.current.profile.id
        && event.data.requestId === latest.current.profile.requestId && latest.current.profile.requestId
        && latest.current.token && latest.current.request && !latest.current.request.busy && !latest.current.request.confirmed
        && ["pending", "acknowledged"].includes(latest.current.profile.requestStatus || "")) latest.current.onCancel?.();
    };
    window.addEventListener("message", receive);
    return () => { window.clearTimeout(timer); window.removeEventListener("message", receive); };
  }, [profileId, publicSlug, vipVenueId, send, prefetch]);
  // Polling and clock ticks can recreate action objects while a portrait is opening.
  // Only post a new viewer message when the displayed action actually changes.
  useEffect(() => { send(); }, [profile, token, request?.tableLabel, request?.busy, request?.confirmed, request?.message,
    vipRequest?.added, vipRequest?.disabled, vipRequest?.message, send]);
  return <iframe style={hidden ? { visibility: "hidden" } : undefined} ref={frame} className="ir-full-profile-frame" title={profile ? `${profile.stage_name}’s full profile` : "Dancer profile"}
    src="/internal/profile-viewer?internal_profile=viewer" referrerPolicy="no-referrer" allow="autoplay; fullscreen" />;
}
