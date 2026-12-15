"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { VipProfileImages, VipProfileSummary } from "@/src/lib/dancr/vip-types";
import profileActionFeedback from "@/public/profile-action-feedback";
import { InternalFullProfile, type InternalProfile as Profile, type InternalRequestAction, type PublicProfileActions, type VipProfileRequestAction, type ProfileIntent } from "./InternalFullProfile";
import "./internal.css";
import "../../public/profile-media-card-feed.css";
import "../../public/dancer-profile-layout.css";
import "../../public/dancer-profile-details.css";

export type ProfileSelection = {
  id: string; stageName: string; photoUrl?: string; avatarUrl?: string; avatarSrcSet?: string; avatarPosition?: string; sourceCard?: HTMLElement; sourceRect?: DOMRect;
  city?: string | null; venueName?: string | null; workingNow?: boolean;
  primaryPhotoUrl?: string; primaryPhotoSrcSet?: string;
  vipSummary?: VipProfileSummary;
  vipAvatar?: VipProfileImages["avatar"];
  tableRequest?: Profile["tableRequest"]; rosterStatus?: Profile["rosterStatus"]; performanceScore?: Profile["performanceScore"];
};

function profileOrigin(card?: HTMLElement, fallback?: DOMRect) {
  if (!card?.isConnected) return fallback;
  const portrait = card.querySelector?.("img:not([data-club-logo])")?.getBoundingClientRect?.();
  if (portrait?.width && portrait.height) return portrait;
  const bounds = card.getBoundingClientRect();
  return bounds.width && bounds.height ? bounds : fallback;
}

export function ClubProfileDialog({ prewarm = false, prefetchProfile, publicSlug, vipVenueId, publicActions, vipRequest, onVipRequest, loadingIdentity, profile, profileId = profile?.id || "", token, request, onRequest, onCancel, onReady, onError, onClose }: { prewarm?: boolean; prefetchProfile?: ProfileIntent; publicSlug?: string; vipVenueId?: string; publicActions?: PublicProfileActions; vipRequest?: VipProfileRequestAction; onVipRequest?: () => void; loadingIdentity?: ProfileSelection | null; profile: Profile | null; profileId?: string; token?: string; request?: InternalRequestAction; onRequest?: () => void; onCancel?: () => void; onReady?: () => void; onError?: () => void; onClose: (reason?: "pending") => void }) {
  const profileDialog = useRef<HTMLDialogElement>(null);
  const opening = useRef<Animation | undefined>(undefined);
  const closing = useRef<Animation | undefined>(undefined);
  const originRect = useRef<DOMRect | undefined>(undefined);
  const lastDancer = useRef("");
  const [shownId, setShownId] = useState("");
  const [viewerAttempt, setViewerAttempt] = useState(0);
  const ready = !!profileId && shownId === profileId;
  const card = loadingIdentity?.id === profileId ? loadingIdentity : null;
  const name = (profile?.id === profileId && profile.stage_name) || card?.stageName || "Dancer";
  const sourceCard = card?.sourceCard;
  const sourceRect = card?.sourceRect;
  const dashboardCard = !token && !vipVenueId && (sourceCard || sourceRect) ? card : null;

  function revealProfile() {
    if (ready || !profileId || lastDancer.current !== profileId || closing.current) return;
    setShownId(profileId);
    onReady?.();
  }

  // Keep the source in place while the shared viewer prepares the profile.
  // A transparent modal preserves Back, Escape and focus trapping during the read.
  useLayoutEffect(() => {
    const dialog = profileDialog.current;
    if (lastDancer.current !== profileId) {
      const exit = closing.current;
      closing.current = undefined;
      exit?.cancel();
      opening.current?.cancel();
      opening.current = undefined;
      originRect.current = profileOrigin(sourceCard, sourceRect);
      if (dialog) dialog.inert = false;
      lastDancer.current = profileId;
      setShownId("");
    }
    if (profileId) {
      if (dialog && !dialog.open) dialog.showModal();
    } else if (dialog?.open) dialog.close();
  }, [profileId, sourceCard, sourceRect]);

  useLayoutEffect(() => {
    const dialog = profileDialog.current;
    if (!ready || !dialog?.open || closing.current) return;
    const origin = originRect.current;
    if (origin) opening.current = profileActionFeedback.profileTransition(dialog, origin);
    dialog.querySelector("iframe")?.focus({ preventScroll: true });
  }, [profileId, ready]);

  const dismiss = () => {
    if (closing.current || !profileId || lastDancer.current !== profileId) return;
    const dialog = profileDialog.current;
    const finish = () => onClose(ready ? undefined : "pending");
    const target = profileOrigin(sourceCard, originRect.current);
    if (!ready || !dialog?.open || !target) return finish();
    const exit = profileActionFeedback.profileTransition(dialog, target, true, { opening: opening.current });
    opening.current = undefined;
    if (!exit) return finish();
    closing.current = exit;
    dialog.inert = true;
    exit.onfinish = exit.oncancel = () => {
      if (closing.current !== exit) return;
      // Leave the final frame in place until the selection change releases it.
      exit.onfinish = exit.oncancel = null;
      finish();
    };
  };
  return (
    <dialog className="ir-profile-dialog ir-full-profile-dialog" ref={profileDialog} onCancel={event => { event.preventDefault(); dismiss(); }} aria-label={profileId ? `${name}’s full profile` : "Dancer profile"} aria-busy={!!profileId && !ready}>
      {profileId && !ready && <div className="ir-profile-opening" key={profileId}>
        <button type="button" className="public-profile-close" aria-label="Back to previous view" onClick={dismiss}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 5-7 7 7 7M5 12h14" /></svg>
        </button>
        <span role="status">Opening {name}…</span>
      </div>}
      {prewarm || profileId ? <InternalFullProfile key={viewerAttempt} hidden={!ready}
        vipCard={vipVenueId && card ? { stageName: card.stageName, city: card.city, venueName: card.venueName, workingNow: card.workingNow,
          ...(card.vipSummary && { summary: card.vipSummary }), ...(card.vipAvatar && { avatar: card.vipAvatar }) } : undefined}
        dashboardCard={dashboardCard ? {
          stageName: dashboardCard.stageName, city: dashboardCard.city, workingNow: dashboardCard.workingNow,
          venueName: dashboardCard.venueName, avatarUrl: dashboardCard.avatarUrl,
          primaryPhotoUrl: dashboardCard.primaryPhotoUrl, primaryPhotoSrcSet: dashboardCard.primaryPhotoSrcSet,
          avatarSrcSet: dashboardCard.avatarSrcSet, avatarPosition: dashboardCard.avatarPosition,
          tableRequest: dashboardCard.tableRequest, rosterStatus: dashboardCard.rosterStatus, performanceScore: dashboardCard.performanceScore,
        } : undefined}
        prefetchProfile={prefetchProfile} initialPhotoUrl={card?.photoUrl} profileId={profileId} publicSlug={publicSlug}
        vipVenueId={vipVenueId} publicActions={publicActions} vipRequest={vipRequest} onVipRequest={onVipRequest}
        profile={profile} token={token} request={request} onRequest={onRequest} onCancel={onCancel} onReady={revealProfile}
        onError={() => { setShownId(""); setViewerAttempt(attempt => attempt + 1); (onError || onClose)(); }}
        onClose={dismiss} /> : null}
    </dialog>
  );
}
