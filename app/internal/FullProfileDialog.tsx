"use client";

import { useLayoutEffect, useRef, useState } from "react";
import profileActionFeedback from "@/public/profile-action-feedback";
import { InternalFullProfile, type InternalProfile as Profile, type InternalRequestAction, type PublicProfileActions, type VipProfileRequestAction, type VipProfileIntent } from "./InternalFullProfile";
import "./internal.css";
import "../../public/profile-media-card-feed.css";
import "../../public/dancer-profile-layout.css";
import "../../public/dancer-profile-details.css";

export type ProfileSelection = { id: string; stageName: string; photoUrl?: string; sourceCard?: HTMLElement; tableRequest?: Profile["tableRequest"]; rosterStatus?: Profile["rosterStatus"]; performanceScore?: Profile["performanceScore"] };

export function ClubProfileDialog({ prewarm = false, prefetchProfile, publicSlug, vipVenueId, publicActions, vipRequest, onVipRequest, loadingIdentity, profile, profileId = profile?.id || "", token, request, onRequest, onCancel, onReady, onError, onClose }: { prewarm?: boolean; prefetchProfile?: VipProfileIntent; publicSlug?: string; vipVenueId?: string; publicActions?: PublicProfileActions; vipRequest?: VipProfileRequestAction; onVipRequest?: () => void; loadingIdentity?: ProfileSelection | null; profile: Profile | null; profileId?: string; token?: string; request?: InternalRequestAction; onRequest?: () => void; onCancel?: () => void; onReady?: () => void; onError?: () => void; onClose: (reason?: "pending") => void }) {
  const profileDialog = useRef<HTMLDialogElement>(null);
  const opening = useRef<Animation | undefined>(undefined);
  const lastDancer = useRef("");
  const [shownId, setShownId] = useState("");
  const [failedPhoto, setFailedPhoto] = useState("");
  const [viewerAttempt, setViewerAttempt] = useState(0);
  const ready = !!profileId && shownId === profileId;
  const card = loadingIdentity?.id === profileId ? loadingIdentity : null;
  const selected = profile?.id === profileId ? profile : null;
  const name = card?.stageName || selected?.stage_name || "Dancer";
  const initialPhoto = card?.photoUrl || selected?.initialPhotoUrl;
  const photo = initialPhoto === failedPhoto ? "" : initialPhoto;
  const sourceCard = card?.sourceCard;
  function revealProfile() {
    if (ready || !profileId || lastDancer.current !== profileId) return;
    setShownId(profileId);
    onReady?.();
  }
  useLayoutEffect(() => {
    const dialog = profileDialog.current;
    if (profileId) {
      if (dialog && !dialog.open) {
        // Expand the tapped photo before the first paint. The authorized viewer
        // takes over inside the same animation, even if it is ready mid-flight.
        const origin = sourceCard?.isConnected ? sourceCard.getBoundingClientRect() : undefined;
        dialog.showModal();
        if (origin) opening.current = profileActionFeedback.profileTransition(dialog, origin);
      } else if (lastDancer.current && lastDancer.current !== profileId) {
        profileActionFeedback.switchDancer(dialog?.querySelector("iframe, .public-profile-shell") || null);
      }
      if (ready) dialog?.querySelector("iframe")?.focus({ preventScroll: true });
    } else {
      opening.current?.cancel();
      opening.current = undefined;
      if (dialog?.open) dialog.close();
      setFailedPhoto("");
    }
    lastDancer.current = profileId;
    if (shownId && !ready) setShownId("");
  }, [profileId, ready, shownId, sourceCard]);

  const dismiss = () => onClose(ready ? undefined : "pending");
  return (
    <dialog className="ir-profile-dialog ir-full-profile-dialog" ref={profileDialog} onCancel={event => { event.preventDefault(); dismiss(); }} aria-label={profileId ? `${name}’s full profile` : "Dancer profile"}>
      {profileId && !ready && <div key={profileId} className="public-profile-shell profile-split-layout" data-profile-layout="portrait-details" aria-busy="true">
        <div className="profile-featured-column">
          {photo && <img className="profile-featured-photo" src={photo} fetchPriority="high" data-image-state="ready" alt="" referrerPolicy="no-referrer" onError={() => setFailedPhoto(photo)} />}
        </div>
        <header className="profile-titlebar"><div className="profile-titlebar-controls">
          <button type="button" className="public-profile-close" aria-label="Back to previous view" onClick={dismiss}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 5-7 7 7 7M5 12h14" /></svg>
          </button>
        </div></header>
        {(!sourceCard || !photo) && <div className="profile-portrait-info"><div className="profile-portrait-copy">
          <div className="profile-titlebar-person">
            <div className="profile-titlebar-identity"><h1>{name}</h1></div>
          </div>
        </div></div>}
      </div>}
      {prewarm || profileId ? <InternalFullProfile key={viewerAttempt} hidden={!ready} prefetchProfile={prefetchProfile} initialPhotoUrl={card?.photoUrl} profileId={profileId} publicSlug={publicSlug} vipVenueId={vipVenueId} publicActions={publicActions} vipRequest={vipRequest} onVipRequest={onVipRequest} profile={profile} token={token} request={request} onRequest={onRequest} onCancel={onCancel} onReady={revealProfile} onError={() => { setShownId(""); setViewerAttempt(attempt => attempt + 1); (onError || onClose)(); }} onClose={onClose} /> : null}
    </dialog>
  );
}

