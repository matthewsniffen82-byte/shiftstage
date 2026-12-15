"use client";

import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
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

const scorePeriods = { tonight: "Tonight", "7d": "7 days", "14d": "14 days", "30d": "30 days", all: "All time" };
const tableStates = { pending: "New request", acknowledged: "Seen by staff", arrived: "Arrived at table", closed: "Request closed" };

// Carry the already painted crop into the same-origin viewer. Its bridge
// removes this copy when the authorized avatar decodes or its revision changes.
function carryOpeningAvatar(dialog: HTMLDialogElement, frame: HTMLIFrameElement | null) {
  const image = dialog.querySelector<HTMLImageElement>(".profile-titlebar-avatar img");
  const avatar = frame?.contentDocument?.querySelector<HTMLElement>("#modalProfileAvatar[data-opening-crop]");
  if (!image?.complete || !image.naturalWidth || !avatar || avatar.dataset.openingCrop !== image.src) return;
  image.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:var(--custom-photo-position,50% 50%)";
  image.dataset.openingAvatar = "";
  avatar.append(image);
}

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
  const [paintedCardId, setPaintedCardId] = useState("");
  const [failedPhoto, setFailedPhoto] = useState("");
  const [viewerAttempt, setViewerAttempt] = useState(0);
  const ready = !!profileId && shownId === profileId;
  const visible = ready || Boolean(profileId && paintedCardId === profileId);
  const card = loadingIdentity?.id === profileId ? loadingIdentity : null;
  const selected = profile?.id === profileId ? profile : null;
  const labelAccent = selected?.internalAccent || selected?.labelAccent;
  const labelStyle = labelAccent && /^#[0-9a-f]{6}$/i.test(labelAccent)
    ? { "--profile-label-accent": labelAccent } as CSSProperties : undefined;
  const name = selected?.stage_name || card?.stageName || "Dancer";
  const initialPhoto = card?.photoUrl || selected?.initialPhotoUrl;
  const photo = initialPhoto === failedPhoto ? "" : initialPhoto;
  const sourceCard = card?.sourceCard;
  const sourceRect = card?.sourceRect;
  // Dashboard cards paint in the discovery viewer itself. Standalone links and
  // table guests can still arrive without a source card or an initialized viewer.
  const dashboardCard = !token && !vipVenueId && card && (sourceCard || sourceRect) ? card : null;
  const direct = Boolean(vipVenueId || dashboardCard);
  function showCard() {
    if (profileId && lastDancer.current === profileId && !closing.current) setPaintedCardId(profileId);
  }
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
    if (ready || !profileId || lastDancer.current !== profileId || closing.current) return;
    const dialog = profileDialog.current;
    if (dialog && !direct) {
      const frame = dialog.querySelector("iframe");
      profileActionFeedback.continueProfileEntrance(dialog, frame);
      if (staff) carryOpeningAvatar(dialog, frame);
    }
    setShownId(profileId);
    onReady?.();
  }
  useLayoutEffect(() => {
    const dialog = profileDialog.current;
    if (lastDancer.current !== profileId) {
      const exit = closing.current;
      closing.current = undefined;
      exit?.cancel();
      originRect.current = profileOrigin(sourceCard, sourceRect);
      if (dialog) dialog.inert = false;
    }
    if (profileId && (!direct || visible)) {
      if (dialog && !dialog.open) {
        // Expand the homepage viewer as soon as its card is painted.
        // The authorization response only fills in that same mounted view.
        // A row can be much wider than its portrait. A one-time activation
        // link may also have disappeared in the same click that opened us.
        const origin = originRect.current || profileOrigin(sourceCard, sourceRect);
        originRect.current = origin;
        dialog.showModal();
        if (origin) opening.current = profileActionFeedback.profileTransition(dialog, origin);
      } else if (lastDancer.current && lastDancer.current !== profileId) {
        profileActionFeedback.switchDancer(dialog?.querySelector("iframe, .public-profile-shell") || null);
      }
    } else {
      opening.current?.cancel();
      opening.current = undefined;
      if (dialog?.open) dialog.close();
      setFailedPhoto("");
    }
    lastDancer.current = profileId;
    if (shownId && !ready) setShownId("");
    if (paintedCardId && paintedCardId !== profileId) setPaintedCardId("");
  }, [profileId, ready, shownId, sourceCard, sourceRect, paintedCardId, direct, visible]);

  useLayoutEffect(() => {
    if (visible) profileDialog.current?.querySelector("iframe")?.focus({ preventScroll: true });
  }, [profileId, visible]);

  const dismiss = () => {
    if (closing.current || !profileId || lastDancer.current !== profileId) return;
    const dialog = profileDialog.current;
    const finish = () => onClose(ready ? undefined : "pending");
    const target = profileOrigin(sourceCard, originRect.current);
    if (!dialog?.open || !target) return finish();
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
  // Start the saved crop alongside the portrait. A club card can show a different photo.
  const avatarUrl = card?.avatarUrl || (staff ? selected?.initialAvatarUrl : undefined);
  // Keep the same image mounted in the status row while availability resolves.
  const avatarInStatus = working !== undefined || !!avatarUrl;
  const avatar = avatarUrl ? <span className="profile-titlebar-avatar has-photo" data-working-now={working} aria-hidden="true">
    <img src={avatarUrl} alt="" fetchPriority="high" loading="eager" referrerPolicy="no-referrer" style={{ objectPosition: card?.avatarPosition }} />
  </span> : <span className="profile-titlebar-avatar" aria-hidden="true" style={{ visibility: "hidden" }} />;
  return (
    <dialog className="ir-profile-dialog ir-full-profile-dialog" ref={profileDialog} onCancel={event => { event.preventDefault(); dismiss(); }} aria-label={profileId ? `${name}’s full profile` : "Dancer profile"} aria-busy={!!profileId && !ready}>
      {profileId && !ready && !direct && <div key={profileId} className="public-profile-shell profile-split-layout" data-profile-layout="portrait-details">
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
            {!avatarInStatus && avatar}
            <div className="profile-titlebar-identity" style={labelStyle}>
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
              {avatarInStatus && <span className={working ? "profile-live-state" : "profile-empty-state"}>
                {avatar}{working === undefined ? null : working ? "Working now" : "Not working now"}
              </span>}
              {venueName && working !== false && <span className="profile-working-copy">
                <svg aria-hidden="true" className="profile-venue-pin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 21s7-6.1 7-12A7 7 0 1 0 5 9c0 5.9 7 12 7 12Z" /><circle cx="12" cy="9" r="2.4" />
                </svg>
                <strong>{venueName}</strong>
              </span>}
            </div>
          </div>
        </div></div>
        <dl className={customer ? "profile-activity-metrics" : "profile-activity-metrics is-internal-roster"} aria-label="Profile activity">
          {customer && <div data-profile-metric="followers"><dd /><dt>Followers</dt></div>}
          {customer ? <div data-profile-metric="going"><dd /><dt>Going</dt></div> :
            <div data-profile-metric="requests"><dd>{selected?.requestsTonight?.toLocaleString()}</dd><dt>Requests tonight</dt></div>}
          <div data-profile-metric="views"><dd /><dt>Views today</dt></div>
        </dl>
        {/* Keep the homepage media row in the same place during the frame handoff.
            Only the already visible card photo is available before authorization. */}
        <div className="profile-media-section profile-opening-media" aria-hidden="true" inert>
          <div className="profile-media-tabs">
            <button type="button" className="active" tabIndex={-1}>
              <svg className="profile-media-tab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8.5" cy="9" r="1.5" /><path d="m5 17 4.5-4.5 3.2 3.2 2.2-2.2L19 17" />
              </svg>
              <span className="profile-media-tab-label">Photos</span><span className="profile-media-tab-count">…</span>
            </button>
            <button type="button" tabIndex={-1}>
              <svg className="profile-media-tab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9 5 3-5 3Z" fill="currentColor" stroke="none" />
              </svg>
              <span className="profile-media-tab-label">Videos</span><span className="profile-media-tab-count">…</span>
            </button>
          </div>
          <div className="profile-media-grid">
            {photo && <img className="profile-media-grid-item" alt="" src={photo} fetchPriority="high" decoding="async" data-image-state="ready" referrerPolicy="no-referrer" />}
          </div>
        </div>
      </div>}
      {prewarm || profileId ? <InternalFullProfile key={viewerAttempt} hidden={!visible}
        vipCard={vipVenueId && card ? { stageName: card.stageName, city: card.city, venueName: card.venueName, workingNow: card.workingNow,
          ...(card.vipSummary && { summary: card.vipSummary }), ...(card.vipAvatar && { avatar: card.vipAvatar }) } : undefined}
        onVipCard={showCard}
        dashboardCard={dashboardCard ? {
          stageName: dashboardCard.stageName, city: dashboardCard.city, workingNow: dashboardCard.workingNow,
          venueName: dashboardCard.venueName, avatarUrl: dashboardCard.avatarUrl,
          primaryPhotoUrl: dashboardCard.primaryPhotoUrl, primaryPhotoSrcSet: dashboardCard.primaryPhotoSrcSet,
          avatarSrcSet: dashboardCard.avatarSrcSet, avatarPosition: dashboardCard.avatarPosition,
          tableRequest: dashboardCard.tableRequest, rosterStatus: dashboardCard.rosterStatus, performanceScore: dashboardCard.performanceScore,
        } : undefined}
        onDashboardCard={showCard}
        prefetchProfile={prefetchProfile} initialPhotoUrl={card?.photoUrl} profileId={profileId} publicSlug={publicSlug}
        vipVenueId={vipVenueId} publicActions={publicActions} vipRequest={vipRequest} onVipRequest={onVipRequest}
        profile={profile} token={token} request={request} onRequest={onRequest} onCancel={onCancel} onReady={revealProfile}
        onError={() => { setShownId(""); setPaintedCardId(""); setViewerAttempt(attempt => attempt + 1); (onError || onClose)(); }}
        onClose={dismiss} /> : null}
    </dialog>
  );
}

