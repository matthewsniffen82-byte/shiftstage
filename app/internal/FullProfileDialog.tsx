"use client";

import { useLayoutEffect, useRef, useState } from "react";
import profileActionFeedback from "@/public/profile-action-feedback";
import { InternalFullProfile, type InternalProfile as Profile, type InternalRequestAction, type PublicProfileActions, type VipProfileRequestAction, type ProfileIntent } from "./InternalFullProfile";
import "./internal.css";
import "../../public/profile-media-card-feed.css";
import "../../public/dancer-profile-layout.css";
import "../../public/dancer-profile-details.css";

export type ProfileSelection = {
  id: string; stageName: string; photoUrl?: string; sourceCard?: HTMLElement; sourceRect?: DOMRect;
  city?: string | null; venueName?: string | null; workingNow?: boolean;
  tableRequest?: Profile["tableRequest"]; rosterStatus?: Profile["rosterStatus"]; performanceScore?: Profile["performanceScore"];
};

const scorePeriods = { tonight: "Tonight", "7d": "7 days", "14d": "14 days", "30d": "30 days", all: "All time" };
const tableStates = { pending: "New request", acknowledged: "Seen by staff", arrived: "Arrived at table", closed: "Request closed" };

export function ClubProfileDialog({ prewarm = false, prefetchProfile, publicSlug, vipVenueId, publicActions, vipRequest, onVipRequest, loadingIdentity, profile, profileId = profile?.id || "", token, request, onRequest, onCancel, onReady, onError, onClose }: { prewarm?: boolean; prefetchProfile?: ProfileIntent; publicSlug?: string; vipVenueId?: string; publicActions?: PublicProfileActions; vipRequest?: VipProfileRequestAction; onVipRequest?: () => void; loadingIdentity?: ProfileSelection | null; profile: Profile | null; profileId?: string; token?: string; request?: InternalRequestAction; onRequest?: () => void; onCancel?: () => void; onReady?: () => void; onError?: () => void; onClose: (reason?: "pending") => void }) {
  const profileDialog = useRef<HTMLDialogElement>(null);
  const opening = useRef<Animation | undefined>(undefined);
  const lastDancer = useRef("");
  const [shownId, setShownId] = useState("");
  const [paintedVipId, setPaintedVipId] = useState("");
  const [failedPhoto, setFailedPhoto] = useState("");
  const [viewerAttempt, setViewerAttempt] = useState(0);
  const ready = !!profileId && shownId === profileId;
  const keepCard = !ready || (!!vipVenueId && paintedVipId !== profileId);
  const card = loadingIdentity?.id === profileId ? loadingIdentity : null;
  const selected = profile?.id === profileId ? profile : null;
  const name = selected?.stage_name || card?.stageName || "Dancer";
  const initialPhoto = card?.photoUrl || selected?.initialPhotoUrl;
  const photo = initialPhoto === failedPhoto ? "" : initialPhoto;
  const sourceCard = card?.sourceCard;
  const sourceRect = card?.sourceRect;
  const city = selected?.city || card?.city;
  const venueName = selected?.venueName || card?.venueName;
  const working = selected?.workingUntil !== undefined && !selected.summaryOnly
    ? Date.parse(selected.workingUntil || "") > Date.now() : card?.workingNow;
  const staff = !token && !vipVenueId && !publicSlug;
  const score = staff ? card?.performanceScore : null;
  const table = staff ? card?.tableRequest : null;
  const rosterStatus = staff ? card?.rosterStatus : null;
  const customer = !!publicSlug && !vipVenueId;
  function revealProfile() {
    if (ready || !profileId || lastDancer.current !== profileId) return;
    const dialog = profileDialog.current;
    if (dialog) profileActionFeedback.continueProfileEntrance(dialog, dialog.querySelector("iframe"));
    setShownId(profileId);
    onReady?.();
  }
  useLayoutEffect(() => {
    const dialog = profileDialog.current;
    if (profileId) {
      if (dialog && !dialog.open) {
        // Expand the tapped photo before the first paint. The authorized viewer
        // takes over inside the same animation, even if it is ready mid-flight.
        // A row can be much wider than its portrait. A one-time activation
        // link may also have disappeared in the same click that opened us.
        const portrait = sourceCard?.isConnected ? sourceCard.querySelector?.("img:not([data-club-logo])")?.getBoundingClientRect?.() : null;
        const origin = portrait?.width && portrait.height ? portrait
          : sourceRect || (sourceCard?.isConnected ? sourceCard.getBoundingClientRect() : undefined);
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
  }, [profileId, ready, shownId, sourceCard, sourceRect]);

  useLayoutEffect(() => {
    if (!ready || !vipVenueId) {
      setPaintedVipId("");
      return;
    }
    const dialog = profileDialog.current;
    const view = dialog?.ownerDocument?.defaultView;
    if (!dialog || !view?.requestAnimationFrame) {
      setPaintedVipId(profileId);
      return;
    }
    // The frame's ready message means its DOM is built. Keep the card on
    // top while the newly visible frame gets its first browser paint.
    let exit: Animation | undefined;
    let frame = view.requestAnimationFrame(() => {
      frame = view.requestAnimationFrame(() => {
        const card = dialog.querySelector<HTMLElement>("[data-vip-opening]");
        const release = () => setPaintedVipId(profileId);
        if (!card?.animate || view.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
          release();
          return;
        }
        // Only the temporary card fades. The viewer stays fully opaque.
        exit = card.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 80, fill: "forwards" });
        exit.onfinish = exit.oncancel = release;
      });
    });
    return () => {
      view.cancelAnimationFrame(frame);
      if (exit) {
        exit.onfinish = exit.oncancel = null;
        exit.cancel();
      }
    };
  }, [profileId, ready, vipVenueId]);

  const dismiss = () => onClose(ready ? undefined : "pending");
  return (
    <dialog className="ir-profile-dialog ir-full-profile-dialog" ref={profileDialog} onCancel={event => { event.preventDefault(); dismiss(); }} aria-label={profileId ? `${name}’s full profile` : "Dancer profile"} aria-busy={!!profileId && !ready}>
      {profileId && keepCard && <div key={profileId} className="public-profile-shell profile-split-layout" data-profile-layout="portrait-details"
        data-vip-opening={vipVenueId ? "" : undefined} inert={ready} aria-hidden={ready || undefined}>
        <div className="profile-featured-column">
          {photo && <img className="profile-featured-photo" src={photo} fetchPriority="high" data-image-state="ready" alt="" referrerPolicy="no-referrer" onError={() => setFailedPhoto(photo)} />}
        </div>
        <header className="profile-titlebar"><div className="profile-titlebar-controls">
          <button type="button" className="public-profile-close" aria-label="Back to previous view" onClick={dismiss}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 5-7 7 7 7M5 12h14" /></svg>
          </button>
        </div></header>
        <div className="profile-portrait-info"><div className="profile-portrait-copy">
          <div className="profile-titlebar-person">
            {photo && <span className="profile-titlebar-avatar has-photo" data-working-now={working} aria-hidden="true">
              <img src={photo} alt="" fetchPriority="high" loading="eager" referrerPolicy="no-referrer" />
            </span>}
            <div className="profile-titlebar-identity">
              <h1>{name}</h1>
              <span className="profile-titlebar-city">{city || "\u00a0"}</span>
            </div>
            {(rosterStatus || score || table) && <div className="ir-opening-context">
              {rosterStatus}
              {score && <span>Overall score <strong>{score.value === null ? "—" : `${score.value} /100`}</strong> · {scorePeriods[score.period]}{score.value === null ? " · Not enough data" : score.early ? " · Early data" : ""}</span>}
              {table && <span>{table.tableLabel} · {table.sample && "Sample · "}{tableStates[table.state]}</span>}
            </div>}
          </div>
          <div className="profile-shift-card">
            <div className="profile-working-destination" data-working-now={working}>
              {working === true && <span className="profile-live-state">Working now</span>}
              {working === false && <span className="profile-empty-state">Not working now</span>}
              {venueName && working !== false && <span className="profile-working-copy">
                <svg aria-hidden="true" className="profile-venue-pin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 21s7-6.1 7-12A7 7 0 1 0 5 9c0 5.9 7 12 7 12Z" /><circle cx="12" cy="9" r="2.4" />
                </svg>
                <strong>{venueName}</strong>
              </span>}
            </div>
          </div>
          {vipVenueId && vipRequest && onVipRequest && <div className="profile-tonight-deal vip-profile-request">
            <button type="button" className="action-btn vip-profile-queue-action" disabled={vipRequest.disabled} aria-pressed={vipRequest.added} onClick={onVipRequest} aria-live="polite">
              {vipRequest.added ? "Requested" : "Request"}
            </button>
            {vipRequest.message && <p className="vip-profile-request-hint" role="status">{vipRequest.message}</p>}
          </div>}
        </div></div>
        <dl className={customer || vipVenueId ? "profile-activity-metrics" : "profile-activity-metrics is-internal-roster"} aria-label="Profile activity">
          {(customer || vipVenueId) && <div data-profile-metric="followers"><dd>—</dd><dt>Followers</dt></div>}
          {customer ? <div data-profile-metric="going"><dd>—</dd><dt>Going</dt></div> :
            <div data-profile-metric="requests"><dd>{selected?.requestsTonight?.toLocaleString() ?? "—"}</dd><dt>Requests tonight</dt></div>}
          <div data-profile-metric="views"><dd>—</dd><dt>Views today</dt></div>
        </dl>
        {/* Keep the homepage media row in the same place during the frame handoff.
            Only the already visible card photo is available before authorization. */}
        <div className="profile-media-section profile-opening-media" aria-hidden="true" inert>
          <div className="profile-media-tabs">
            <button type="button" className="active" tabIndex={-1}>
              <svg className="profile-media-tab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8.5" cy="9" r="1.5" /><path d="m5 17 4.5-4.5 3.2 3.2 2.2-2.2L19 17" />
              </svg>
              <span className="profile-media-tab-label">Photos</span><span className="profile-media-tab-count" />
            </button>
            <button type="button" tabIndex={-1}>
              <svg className="profile-media-tab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9 5 3-5 3Z" fill="currentColor" stroke="none" />
              </svg>
              <span className="profile-media-tab-label">Videos</span><span className="profile-media-tab-count" />
            </button>
          </div>
          <div className="profile-media-grid">
            {photo && <img className="profile-media-grid-item" alt="" src={photo} data-image-state="ready" referrerPolicy="no-referrer" />}
          </div>
        </div>
      </div>}
      {prewarm || profileId ? <InternalFullProfile key={viewerAttempt} hidden={!ready} prefetchProfile={prefetchProfile} initialPhotoUrl={card?.photoUrl} profileId={profileId} publicSlug={publicSlug} vipVenueId={vipVenueId} publicActions={publicActions} vipRequest={vipRequest} onVipRequest={onVipRequest} profile={profile} token={token} request={request} onRequest={onRequest} onCancel={onCancel} onReady={revealProfile} onError={() => { setShownId(""); setViewerAttempt(attempt => attempt + 1); (onError || onClose)(); }} onClose={onClose} /> : null}
    </dialog>
  );
}

