"use client";
import { formatEventTime } from "@/src/lib/dancr/display-time";
import { confirmDashboardAction } from "../components/dashboard-dialog";
import DancerCheckInHelp from "../components/DancerCheckInHelp";
import RefreshButton from "../components/RefreshButton";

import { useEffect, useRef, useState } from "react";
import NfcIcon from "../components/NfcIcon";
import { requestDancerVenueVerificationJson } from "./dashboard-session";
import { VISIBILITY_OPTIONS } from "@/src/lib/dancr/visibility-mode";
import { dancerCheckInState, type DancerCheckInSnapshot } from "@/src/lib/dancr/dancer-check-in-state";
import type { ClubCooldown } from "./DancerShiftManager";

type VenueSummary = { id?: string; name?: string; slug?: string; city?: string; state?: string | null };
type Affiliation = {
  id?: string;
  status?: string;
  approvedAt?: string | null;
  venue?: VenueSummary | null;
};
type NfcState = {
  clubApprovals?: Array<{ status: string; expiresAt?: string | null; venue?: VenueSummary | null }>;
  profileAuthorization?: {
    authorized?: boolean;
    profileStatus?: string | null;
    authorizedAt?: string | null;
    mediaReviewStatus?: string | null;
    isPublic?: boolean;
    visibility?: string | null;
  };
  enrollment?: {
    status?: string;
    tappedAt?: string;
    expiresAt?: string;
    checkInStatus?: string | null;
    venue?: VenueSummary | null;
  } | null;
  presence?: DancerCheckInSnapshot["presence"];
};

const EMPTY_AFFILIATIONS: Array<Record<string, unknown>> = [];

export default function DancerNfcPanel({
  compactAuthorized = false,
  onboarding = false,
  initialAffiliations = EMPTY_AFFILIATIONS,
  initialNfcState,
  onAuthorizationChange,
  onCheckInChange,
  onClubSummaryChange,
  cooldowns,
}: {
  onClubSummaryChange?: (summary: string) => void;
  cooldowns?: ClubCooldown[];
  compactAuthorized?: boolean;
  onboarding?: boolean;
  initialAffiliations?: Array<Record<string, unknown>>;
  initialNfcState?: Record<string, unknown> | null;
  onAuthorizationChange?: () => void | Promise<void>;
  onCheckInChange?: (snapshot: DancerCheckInSnapshot) => void;
}) {
  const [affiliations, setAffiliations] = useState<Affiliation[]>(initialAffiliations as Affiliation[]);
  const [nfcState, setNfcState] = useState<NfcState>((initialNfcState || {}) as NfcState);
  const [status, setStatus] = useState("");
  const [pendingId, setPendingId] = useState("");
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const activeAffiliations = affiliations.filter((item) => item.status === "active");
  const venueCount = activeAffiliations.length;
  const requests = (nfcState.clubApprovals || []).filter(request => !activeAffiliations.some(item => item.venue?.id === request.venue?.id));
  const pendingCount = requests.filter(request => request.status === "pending" &&
    (!request.expiresAt || Date.parse(request.expiresAt) > Date.now())).length;
  useEffect(() => {
    onClubSummaryChange?.(`${venueCount} approved club${venueCount === 1 ? "" : "s"}${pendingCount ? ` · ${pendingCount} pending` : ""}`);
  }, [venueCount, pendingCount, onClubSummaryChange]);
  const authorized = nfcState.profileAuthorization?.authorized === true && nfcState.profileAuthorization.profileStatus === "approved";
  const checkIn = dancerCheckInState({ ...nfcState, affiliations });
  const showFirstTapInstructions = onboarding && checkIn.stage === "no_tap";
  const awaitingClubApproval = onboarding && checkIn.stage === "club_pending";
  const visibility = VISIBILITY_OPTIONS.find(option => option.value === nfcState.profileAuthorization?.visibility);
  const visibilitySummary = visibility ? <p className="dancer-nfc-status">{compactAuthorized ? "Last check-in choice" : "Last NFC choice"} · <strong>{visibility.label}</strong>{!compactAuthorized && `. ${visibility.description}`}</p> : null;

  useEffect(() => {
    if (initialNfcState) setNfcState(initialNfcState as NfcState);
    setAffiliations(initialAffiliations as Affiliation[]);
  }, [initialNfcState, initialAffiliations]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
    };
  }, []);

  async function refresh() {
    if (!mountedRef.current) return;
    const requestId = ++actionSequenceRef.current;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    setPendingId("refresh");
    setStatus("");
    try {
      const data = await requestDancerVenueVerificationJson({
        cache: "no-store",
        signal: controller.signal,
        fallbackMessage: "Unable to refresh club access.",
      });
      if (!mountedRef.current || requestId !== actionSequenceRef.current) return;
      const refreshedAffiliations: Affiliation[] = data.affiliations || [];
      const refreshedNfcState: NfcState = { profileAuthorization: data.profileAuthorization, enrollment: data.enrollment, clubApprovals: data.clubApprovals, presence: data.presence };
      setAffiliations(refreshedAffiliations);
      setNfcState(refreshedNfcState);
      onCheckInChange?.({ ...refreshedNfcState, affiliations: refreshedAffiliations });
      await onAuthorizationChange?.();
      if (!mountedRef.current || requestId !== actionSequenceRef.current) return;
      const refreshedCheckIn = dancerCheckInState({ ...refreshedNfcState, affiliations: refreshedAffiliations });
      if (onboarding && refreshedCheckIn.stage === "no_tap") return;
      setStatus(compactAuthorized || (onboarding && refreshedCheckIn.stage === "club_pending")
        ? "Checked just now"
        : `${refreshedCheckIn.title}. ${refreshedCheckIn.description}`);
    } catch (error) {
      if (!mountedRef.current || requestId !== actionSequenceRef.current || (error instanceof DOMException && error.name === "AbortError")) return;
      setStatus(error instanceof Error ? error.message : "Unable to refresh club access.");
    } finally {
      if (requestId === actionSequenceRef.current) {
        actionAbortRef.current = null;
        if (mountedRef.current) setPendingId("");
      }
    }
  }

  async function removeAffiliation(affiliation: Affiliation) {
    if (!affiliation.id) return;
    const venueName = affiliation.venue?.name || "this club";
    if (!await confirmDashboardAction(`Remove club access for ${venueName}? You will need to tap its dancer check-in tag again before going Working Now there.`, "Remove club access", true)) return;
    if (!mountedRef.current) return;
    const requestId = ++actionSequenceRef.current;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    setPendingId(affiliation.id);
    setStatus("");
    try {
      const data = await requestDancerVenueVerificationJson({
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ affiliationId: affiliation.id }),
        signal: controller.signal,
        fallbackMessage: "Unable to remove club access.",
      });
      if (!mountedRef.current || requestId !== actionSequenceRef.current) return;
      setAffiliations((current) => current.map((item) => item.id === affiliation.id ? { ...item, status: "revoked" } : item));
      setNfcState(current => ({ ...current, clubApprovals: current.clubApprovals?.filter(request => request.venue?.id !== affiliation.venue?.id) }));
      setStatus(data.message || "Club access removed.");
    } catch (error) {
      if (!mountedRef.current || requestId !== actionSequenceRef.current || (error instanceof DOMException && error.name === "AbortError")) return;
      setStatus(error instanceof Error ? error.message : "Unable to remove club access.");
    } finally {
      if (requestId === actionSequenceRef.current) {
        actionAbortRef.current = null;
        if (mountedRef.current) setPendingId("");
      }
    }
  }

  const affiliationRoster = activeAffiliations.length ? (
    <div className="dancer-nfc-roster" aria-label="Tap-authorized clubs">
      {activeAffiliations.map((affiliation) => {
        const venueId = affiliation.venue?.id;
        const presence = venueId && venueId === nfcState.presence?.venue?.id ? nfcState.presence : null;
        const cooldown = cooldowns?.find(item => item.id === venueId);
        const nextTap = cooldown?.until ||
          (!cooldowns && !(Date.parse(presence?.workingUntil || "") > Date.now()) ? presence?.nextTapAllowedAt : null);
        const remove = <button data-dancr-action="danger" aria-busy={pendingId === affiliation.id} type="button" disabled={Boolean(pendingId)} onClick={event => {
          const menu = compactAuthorized && event.currentTarget.closest<HTMLDetailsElement>("details.dancer-club-menu");
          if (menu) {
            menu.open = false;
            menu.querySelector("summary")?.focus();
          }
          void removeAffiliation(affiliation);
        }}>{compactAuthorized ? "Remove club access" : "Remove"}</button>;
        return (
          <section key={affiliation.id || affiliation.venue?.id}>
            <span>
              <strong>{affiliation.venue?.name || "Club"}</strong>
              {compactAuthorized ? <small>{affiliation.venue?.city && `${affiliation.venue.city} · `}<b>Approved</b></small>
                : affiliation.venue?.city ? <small>{affiliation.venue.city}</small> : null}
              {compactAuthorized && nextTap && Date.parse(nextTap) > Date.now() && <small>Next check-in · <time dateTime={nextTap}>
                {formatEventTime(nextTap, cooldown?.timezone)}
              </time></small>}
            </span>
            {compactAuthorized ? <details className="dancer-club-menu"
              onKeyDown={event => {
                if (event.key !== "Escape" || !event.currentTarget.open) return;
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }}>
              <summary aria-label={`Options for ${affiliation.venue?.name || "club"}`}><span aria-hidden="true">•••</span></summary>
              {remove}
            </details> : remove}
          </section>
        );
      })}
    </div>
  ) : null;

  const enrollment = nfcState.enrollment;
  if (awaitingClubApproval && enrollment?.status === "pending" && Number.isFinite(Date.parse(enrollment.tappedAt || "")) &&
      enrollment.venue?.id && !requests.some(request => request.venue?.id === enrollment.venue?.id)) {
    requests.unshift({ status: "pending", venue: enrollment.venue, expiresAt: enrollment.expiresAt });
  }
  const clubRequests = requests.length ? <div className="dancer-nfc-roster" aria-label="Club approval requests">
    {requests.map(request => {
      const expired = Date.parse(request.expiresAt || "") <= Date.now();
      const pendingReview = awaitingClubApproval && request.status === "pending" && !expired;
      const detail = request.status === "approved" ? "Club confirmed. Required media approval must finish before you can check in."
        : request.status === "rejected" ? "Request declined — contact this club’s manager."
        : expired ? "Request expired — tap this club’s sticker again to renew it."
        : pendingReview ? "We’ll email you the result. If approved within 6 hours of your tap, you’ll check in automatically for the time left. If approved later, tap again."
        : "Awaiting this club’s approval. You are not checked in there.";
      return (
        <section key={request.venue?.id}>
          <span>
            <strong>{request.venue?.name || "Club"}{pendingReview && " · Awaiting approval"}</strong>
            <small>{detail}</small>
          </span>
        </section>
      );
    })}
  </div> : null;

  const checkInDetails = showFirstTapInstructions ? (
    <details className="dancer-nfc-details">
      <summary>When will I show as Working Now?</summary>
      <p>If you’re approved within 6 hours of your tap, you’ll show as <strong>Working Now</strong> for the rest of that 6-hour window. If approval comes later, tap again to check in.</p>
    </details>
  ) : awaitingClubApproval ? (
    <DancerCheckInHelp className="dancer-nfc-details" />
  ) : (
    <details className="dancer-nfc-details">
      <summary>How check-ins work</summary>
      <div>
        <ul>
          <li>At the start of each shift, tap the club’s tag and sign in if prompted. Choose your visibility, then confirm.</li>
          <li>Each new club reviews your profile and media. When your profile, required media and club approval are ready, your saved tap checks you in for the time left in its six-hour window. After that, tap again. Media permissions are separate at each club.</li>
          <li>Working Now lasts <strong>6 hours</strong>. You can check in again at the same club <strong>12 hours after your original tap</strong>, even if you check out early. Tapping again won&apos;t extend the current session.</li>
          <li><strong>Switching clubs?</strong> Check out of your current club, then tap the dancer check-in tag when you arrive at your next approved club. You can check in there right away unless that club has its own cooldown from an earlier visit.</li>
          <li>Choose Club roster only, Public MyDancr only, or Both at each tap. The club roster includes this club’s invited VIP guests, who may be viewing remotely.</li>
        </ul>
        {checkIn.stage === "no_tap" ? <p>Your first tap will request access and send pending media to the club for review.</p> : null}
      </div>
    </details>
  );

  if (compactAuthorized) {
    return (
      <article className="info-panel dancer-club-access" id="dancer-venue-verification">
        <header>
          <h3>Club access</h3>
          {(!venueCount || pendingCount > 0 || !authorized || pendingId === "refresh") && <RefreshButton label="Refresh check-in access" busy={pendingId === "refresh"} className="dancer-nfc-refresh" type="button" disabled={Boolean(pendingId)} onClick={refresh} />}
        </header>
        {status && <p className="dancer-nfc-status" role="status">{status}</p>}
        {!venueCount && !requests.length && <p>{checkIn.description}</p>}
        {affiliationRoster}
        {clubRequests}
        {visibilitySummary}
        <DancerCheckInHelp className="dancer-club-questions" questions />
        <style>{DANCER_NFC_STYLE}</style>
      </article>
    );
  }

  return (
    <article className={`info-panel dancer-nfc-panel ${authorized ? "is-authorized" : ""}`} id="dancer-venue-verification" data-first-tap={showFirstTapInstructions || undefined} data-awaiting-approval={awaitingClubApproval || undefined}>
      <div className="dancer-nfc-content">
        {!onboarding && <div className="dancer-nfc-heading">
          <div className="dancer-nfc-icon"><NfcIcon /></div>
          <div>
            <span className="eyebrow">Dancer check-in tap</span>
            <h2>{checkIn.title}</h2>
          </div>
        </div>}
        {showFirstTapInstructions ? (
          <div className="dancer-nfc-next-step">
            <svg className="dancer-nfc-next-step-icon" aria-hidden="true" focusable="false" viewBox="0 0 48 44"
              fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="25" y="9" width="21" height="26" rx="4" />
              <path className="dancer-nfc-wave" d="M31 18a5 5 0 0 1 0 8" />
              <path className="dancer-nfc-wave dancer-nfc-wave-outer" d="M35 15a9 9 0 0 1 0 14" />
              <g className="dancer-nfc-phone">
                <rect x="2" y="5" width="19" height="34" rx="3.5" fill="var(--dancr-color-surface-raised)" />
                <path d="M9 34.5h5" />
              </g>
            </svg>
            <h3>Ready for your first check-in</h3>
            <p>Tap your phone against the dancer check-in tag at your club. Choose who can see your profile, then tap <strong>Request approval</strong>.</p>
            <p>Your profile stays private until club and media approval are complete.</p>
          </div>
        ) : !(awaitingClubApproval && clubRequests) && <p className="dancer-nfc-intro">{onboarding && checkIn.stage !== "no_tap" ? <><strong>{checkIn.title}</strong><br /></> : null}{checkIn.stage === "no_tap" ? "Tap the club’s tag, choose your visibility, and confirm." : checkIn.description}</p>}

        {!onboarding ? <ol className="dancer-nfc-guide">
          {!authorized ? <li><strong>Activate once</strong><span>Your first tap requests club approval. Your profile and required media must be approved within six hours of that tap to complete its saved check-in. Otherwise, tap again once approved.</span></li> : null}
          <li><strong>Check in at any club</strong><span>Each club approves you separately. Once approved, tap its dancer check-in tag to show Working Now there.</span></li>
          <li><strong>Choose where you appear</strong><span>Select Club roster only, Public MyDancr only, or Both. Your full profile is required for every choice.</span></li>
        </ol> : null}
        {visibilitySummary}
        {affiliationRoster}
        {clubRequests}
        {checkInDetails}
        {!showFirstTapInstructions && <>
          <RefreshButton label="Check status" busy={pendingId === "refresh"} className="dancer-nfc-refresh" type="button" disabled={Boolean(pendingId)} onClick={refresh}>
            {pendingId === "refresh" ? "Checking…" : "Check status"}
          </RefreshButton>
          {status ? <p className="dancer-nfc-status" role="status">{status}</p> : null}
        </>}
      </div>
      <style>{DANCER_NFC_STYLE}</style>
    </article>
  );
}

const DANCER_NFC_STYLE = [
  ".dancer-nfc-panel{--dancr-color-text-primary:#f5f5f5;--dancr-color-text-muted:#b8b8b8;--dancr-color-text-secondary:#b8b8b8}",
  "@layer dancr-palette{html body.dancr-button-system #dancer-venue-verification :is(p,small,li){color:var(--dancr-color-text-muted)!important}}",
  ".dancer-nfc-panel{display:block;border-color:var(--dancr-color-border);background:var(--dancr-color-surface-card)}",
  ".dancer-nfc-panel.is-authorized{border-color:var(--dancr-color-success-medium);background:radial-gradient(circle at 0 0,var(--dancr-color-success-soft),transparent 22rem),rgba(9,15,14,.9)}",
  ".dancer-nfc-icon{width:44px;height:44px;flex:0 0 44px;display:grid;place-items:center;border-radius:12px;color:#fff;background:var(--dancr-color-surface-card)}",
  ".is-authorized .dancer-nfc-icon{color:var(--dancr-color-success);background:var(--dancr-color-success-soft);box-shadow:0 0 28px var(--dancr-color-success-medium)}",
  ".dancer-nfc-icon svg{width:28px;height:28px;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}",
  ".dancer-nfc-content{min-width:0}.dancer-nfc-heading{display:flex;align-items:center;gap:12px}.dashboard-shell .dancer-nfc-heading h2{margin:3px 0 0;font-size:21px;line-height:1.2}.dashboard-shell .dancer-nfc-heading .eyebrow{font-size:10px;letter-spacing:.12em;color:var(--dancr-color-text-muted)}.dashboard-shell .dancer-nfc-panel p.dancer-nfc-intro{margin:16px 0;font-size:14px;line-height:1.5;color:var(--dancr-color-text-muted)}",
  `@layer dancr-palette {
    html body.dancr-button-system #dancer-venue-verification .dancer-nfc-next-step {
      display:grid; grid-template-columns:44px minmax(0,1fr); align-items:center; gap:10px; margin:0 0 14px;
      padding:14px; border-left:3px solid var(--dancr-color-brand-primary); border-radius:0 12px 12px 0;
      background:var(--dancr-color-surface-raised);
    }
    html body.dancr-button-system #dancer-venue-verification .dancer-nfc-next-step-icon {
      display:block; width:44px; height:44px; color:var(--dancr-color-brand-primary)!important;
    }
    html body.dancr-button-system #dancer-venue-verification .dancer-nfc-next-step h3 {
      margin:0; font-size:18px!important; line-height:1.25; font-weight:700; color:var(--dancr-color-text-primary)!important;
    }
    html body.dancr-button-system #dancer-venue-verification .dancer-nfc-next-step p {
      grid-column:1/-1; margin:0; font-size:14px!important; line-height:1.5; color:var(--dancr-color-text-primary)!important;
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .dancer-nfc-next-step-icon .dancer-nfc-phone {
      transform-origin:11.5px 22px; animation:dancer-nfc-tap 4.8s ease-in-out infinite;
    }
    .dancer-nfc-next-step-icon .dancer-nfc-wave {
      transform-origin:30px 22px; animation:dancer-nfc-signal 4.8s ease-out infinite both;
    }
    .dancer-nfc-next-step-icon .dancer-nfc-wave-outer { animation-delay:160ms; }
    /* Rest for three seconds after the 1.8-second tap. */
    @keyframes dancer-nfc-tap {
      0%, 37.5%, 100% { transform:none; }
      13%, 22% { transform:translateX(4px) rotate(6deg); }
    }
    @keyframes dancer-nfc-signal {
      0%, 12%, 32%, 100% { opacity:.55; transform:scale(.85); }
      19%, 23% { opacity:1; transform:scale(1); }
    }
  }`,
  ".dashboard-shell .dancer-nfc-guide{display:grid;gap:15px;margin:18px 0;padding:0;list-style:none;counter-reset:tap-step}.dashboard-shell .dancer-nfc-guide>li{position:relative;display:grid;gap:3px;padding:0 0 0 34px;border:0;background:none;box-shadow:none;counter-increment:tap-step}.dancer-nfc-guide>li:before{content:counter(tap-step);position:absolute;left:0;top:0;width:23px;height:23px;display:grid;place-items:center;border:1px solid var(--dancr-color-border);border-radius:50%;color:var(--dancr-color-text-primary);font-size:11px;font-weight:700}.dancer-nfc-guide strong{font-size:14px;line-height:1.4;color:#fff}.dancer-nfc-guide span{font-size:13px;line-height:1.5;color:var(--dancr-color-text-muted)}",
  ".dashboard-shell details.dancer-nfc-details{margin:16px 0;padding:0;border:0;border-top:1px solid #ffffff14;border-radius:0;background:none;box-shadow:none}.dancer-nfc-details>summary{display:flex;align-items:center;gap:8px;min-height:44px;padding:8px 0;color:var(--dancr-color-text-primary);font-size:12px;font-weight:600;cursor:pointer;list-style:none}.dancer-nfc-details>summary::-webkit-details-marker{display:none}.dancer-nfc-details>summary:after{content:'+';margin-left:auto;font-size:18px}.dancer-nfc-details[open]>summary:after{content:'−'}.dancer-nfc-details>summary:focus-visible{outline:2px solid var(--dancr-color-brand-primary);outline-offset:2px}.dashboard-shell .dancer-nfc-details ul{margin:0;padding-left:18px}.dashboard-shell .dancer-nfc-details li,.dashboard-shell .dancer-nfc-details p{margin:0 0 10px;font-size:12px;line-height:1.5;color:var(--dancr-color-text-muted)}",
  ".dancer-nfc-panel p,.dancer-nfc-panel small,.dancer-nfc-notes{color:var(--dancr-color-text-muted);line-height:1.45}.dancer-nfc-roster{display:grid;gap:7px;margin:14px 0}.dancer-nfc-roster section{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 12px;border:1px solid rgba(69,255,165,.18);border-radius:11px;background:rgba(34,201,129,.06)}",
  ".dancer-nfc-roster span{display:grid;gap:2px}.dancer-nfc-roster small{font-size:11px}.dancer-nfc-roster button,.dancer-nfc-refresh{min-height:38px;padding:0 12px;border:1px solid rgba(255,255,255,.15);border-radius:9px;color:#fff;background:rgba(255,255,255,.06);font:inherit;font-weight:700;cursor:pointer}",
  ".dancer-nfc-status{font-size:12px}.dancer-nfc-refresh{margin:0 0 10px}.dancer-nfc-panel small{display:block}.dashboard-shell .dancer-nfc-panel .dancer-nfc-refresh{width:100%;min-height:44px;margin:0;font-size:13px}",
  "@media(max-width:620px){.dancer-nfc-roster section{align-items:flex-start}}",
].join("");
