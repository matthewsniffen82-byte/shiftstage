"use client";

import { useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { ClubProfileDialog, type ProfileSelection } from "../internal/FullProfileDialog";
import type { PublicProfileActions } from "../internal/InternalFullProfile";
import type { CustomerSavedState } from "./dashboard-types";
import { captureBrowserAuthSessionGuard } from "@/src/lib/dancr/browser-session";
import { requestDashboardJson } from "./dashboard-session";

function profileLink(event: MouseEvent<HTMLDivElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[data-profile-id]") : null;
  if (!link || link.target || link.hasAttribute("download")) return;
  const url = new URL(link.href, window.location.origin);
  const slug = url.pathname === "/" ? url.searchParams.get("profile") : url.pathname.match(/^\/dancers\/([a-z0-9-]+)$/)?.[1];
  const id = link.dataset.profileId || "";
  if (url.origin !== window.location.origin || !slug || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return;
  return { link, slug, id };
}

/** Keep each dashboard and its scroll position mounted while viewing a public dancer. */
export function DashboardProfileViewer({ children, owner, saved, onSavedChange }: { children: ReactNode; owner?: ProfileSelection | null; saved?: CustomerSavedState | null; onSavedChange?: (update: (current: CustomerSavedState) => CustomerSavedState) => void }) {
  const [selection, setSelection] = useState<(ProfileSelection & { slug: string; actions: PublicProfileActions }) | null>(null);
  const [intent, setIntent] = useState<{ id: string; slug: string }>();
  const [error, setError] = useState("");
  const close = (reason?: "pending") => {
    setSelection(null);
    if (reason === "pending" || !onSavedChange) return;
    // Reconcile actions made inside the viewer without navigating or replacing
    // a newer dashboard edit that finished while this read was pending.
    const sameSession = captureBrowserAuthSessionGuard();
    void requestDashboardJson("/api/customer/saved", { expectedRole: "customer", timeoutMs: 15000 }).then(data => {
      if (data.saved && sameSession()) onSavedChange(current => current === saved ? { ...current, follows: data.saved.follows, goingSignals: data.saved.goingSignals, planEntryDeals: data.saved.planEntryDeals, dealRedemptions: data.saved.dealRedemptions } : current);
    }).catch(() => { if (sameSession()) setError("Your saved activity could not refresh. Please reload to see the latest changes."); });
  };
  const prepare = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.isPrimary && profileLink(event);
    if (target) setIntent({ id: target.id, slug: target.slug });
  };
  const openProfile = (event: MouseEvent<HTMLDivElement>) => {
    const target = profileLink(event);
    if (!target) return;
    const { link, slug, id } = target;
    const preview = owner?.id === id ? owner : null;
    const image = link.querySelector<HTMLImageElement>("img:not([data-club-logo])") || link.closest(`article[data-public-dancer-id="${id}"]`)?.querySelector("img");
    const sourceCard = image?.closest<HTMLAnchorElement>(`a[data-profile-id="${id}"]`) || link;
    event.preventDefault();
    setIntent(undefined);
    setError("");
    const follow = saved?.follows?.find(item => (item.dancerId || item.dancer?.id) === id);
    const savedProfile = (follow?.dancer?.id === id ? follow.dancer : null)
      || saved?.favorites?.find(item => item.dancer?.id === id)?.dancer
      || saved?.goingSignals?.find(item => item.shift?.dancer?.id === id)?.shift?.dancer;
    const dancer = savedProfile || saved?.venueFollows?.flatMap(item => item.venue?.activity?.workingDancers || []).find(item => item.id === id);
    const avatar = dancer?.avatar || dancer;
    setSelection({ id, slug, sourceCard, sourceRect: !image ? sourceCard.getBoundingClientRect?.() : undefined,
      avatarUrl: saved ? avatar?.imageUrl || "" : preview?.avatarUrl,
      avatarSrcSet: saved ? avatar?.imageSrcSet || undefined : preview?.avatarSrcSet,
      avatarPosition: avatar ? `${avatar.imageFocalX ?? 50}% ${avatar.imageFocalY ?? 50}%` : preview?.avatarPosition,
      stageName: preview?.stageName || link.dataset.profileName || dancer?.stageName || "Dancer",
      // A club lineup supplies a circle only. Keep its crop out of the gallery.
      photoUrl: preview?.photoUrl || (dancer && !savedProfile ? "" : image?.currentSrc || image?.src || savedProfile?.imageUrl || ""),
      primaryPhotoUrl: savedProfile?.imageUrl || undefined,
      primaryPhotoSrcSet: savedProfile?.imageSrcSet || undefined,
      city: preview?.city || link.dataset.profileCity || dancer?.city, venueName: link.dataset.profileVenue,
      workingNow: link.dataset.profileWorking === undefined ? undefined : link.dataset.profileWorking === "true",
      actions: { following: !!follow, notificationsEnabled: follow?.notificationsEnabled === true,
        goingShiftIds: (saved?.goingSignals || [])
          .filter(item => item.shift?.dancer?.id === id && item.shift.status === "posted" && Date.parse(item.shift.endsAt) > Date.now())
          .map(item => item.shiftId) } });
  };
  return <>
    <div style={{ display: "contents" }} onPointerDownCapture={prepare} onPointerCancelCapture={() => setIntent(undefined)} onClickCapture={openProfile}>{children}</div>
    {error ? <p className="customer-action-status" role="status">{error}</p> : null}
    <ClubProfileDialog prewarm={owner !== null} prefetchProfile={intent} profile={null} profileId={selection?.id || ""} publicSlug={selection?.slug}
      publicActions={selection?.actions} loadingIdentity={selection} onClose={close}
      onError={() => { setSelection(null); setError("That profile is unavailable right now. Please try again."); }} />
  </>;
}

export { DashboardProfileViewer as CustomerProfileViewer };
