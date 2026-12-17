"use client";
import RefreshButton from "../components/RefreshButton";
import { subscribeDancerMediaStatus } from "./dancer-media-status";
import { dancerAvatarPreview } from "./dancer-avatar-preview";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { effectiveDancerProfileStatus } from "@/src/lib/dancr/profile-approval";
import { publishDancerVisibility } from "@/src/lib/dancr/publish-dancer-visibility";
import { safeErrorMetadata } from "@/src/lib/security/safe-error-metadata";
import { DancerDashboardIcon } from "./DancerDashboardIdentity";
import { readSession, requestDancerProfileJson, requestDancerProfileVisibilityJson } from "./dashboard-session";
import type { LoadState, DancerPhotoItem, DancerIdentityDraft, DancerProfileEditorSaveRequest } from "./dashboard-types";
import { persistedDancerStageName, DashboardSection, DANCER_PROFILE_EDITOR_SAVE_EVENT } from "./DashboardShared";
import { dancerPhotoItemsFromProfile, rejectedPhotoItemsFromProfile, DancerPhotoPanel } from "./DancerPhotoPanel";
import { DancerAvatarPanel } from "./DancerAvatarPanel";
import { DancerMainPhotoPanel } from "./DancerMainPhotoPanel";
import DancerAgeVerificationGate, { type DancerAgeVerification } from "./DancerAgeVerificationGate";
import { DancerAnalyticsPanel } from "./DancerAnalyticsPanel";
import { DancerOnboardingCommand } from "./DancerProfileEditor";
import DancerProfileWorkspace from "./DancerProfileWorkspace";
import { DashboardProfileViewer } from "./CustomerProfileViewer";
import { dancerDashboardProfileHref } from "@/src/lib/dancr/safe-return-path";
import { useDancerClubMedia } from "./useDancerClubMedia";
import { useDancerMediaClubSelection } from "./useDancerMediaClubSelection";
import { useDancerProfileVideos } from "./useDancerProfileVideos";
import { dancerMediaNotices, DancerOverviewAttention } from "./DancerOverviewAttention";
import { DancerRequestAttention } from "./DancerRequestAttention";
import DancerVisibilityNotice from "./DancerVisibilityNotice";
import type { DancerWorkingPresence } from "./dancer-visibility-notice";
import { selectedClubMediaRows } from "@/src/lib/dancr/club-media-status";
import DancerDashboardWorkspace, { type Destination } from "./DancerDashboardWorkspace";
import "./dancer-visibility-sharing.css";
import "./dancer-overview.css";
import "./dancer-dashboard-refinements.css";
import type { ClubCooldown } from "./DancerShiftManager";
// Keep role-specific tools out of every customer's initial JavaScript. Editors
// load when mounted; the visible role's core tools warm while its data loads.
const DancerNfcPanel = dynamic(() => import("./DancerNfcPanel"));

const DancerTvStudio = dynamic(() => import("./DancerTvStudio"));

const DancerShiftManager = dynamic(() => import("./DancerShiftManager"));


export function DancerPanel({
  unreadCount = 0,
  agreement,
  accountContent,
  accountState,
  affiliations,
  analytics,
  nfc,
  onProfileChange,
  onWorkingNowChange,
  profile,
  refreshKey = 0,
}: {
  agreement?: LoadState["agreement"];
  accountContent?: ReactNode;
  unreadCount?: number;
  accountState?: string;
  affiliations: Array<Record<string, unknown>>;
  analytics?: LoadState["analytics"];
  nfc?: LoadState["nfc"];
  onProfileChange?: (profile: Record<string, unknown>, agreement?: LoadState["agreement"]) => void;
  onWorkingNowChange?: (workingNow: boolean) => void;
  profile?: LoadState["profile"];
  refreshKey?: number;
}) {
  const effectiveStatus = effectiveDancerProfileStatus(profile, accountState);
  const isApproved = effectiveStatus === "approved";
  const agreementReviewRequired = agreement?.required === true && !agreement.accepted;
  const isPublic = isApproved && profile?.is_public !== false && profile?.isPublic !== false;
  const [editorBusy, setEditorBusy] = useState(false);
  const [mainBusy, setMainBusy] = useState(false);
  const [photosBusy, setPhotosBusy] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const [identityVerification, setIdentityVerification] = useState<{ profileId: unknown; value: DancerAgeVerification } | null>(null);
  const reportIdentityVerification = useCallback((value: DancerAgeVerification) => {
    setIdentityVerification({ profileId: profile?.id, value });
  }, [profile?.id]);
  const [clubSummary, setClubSummary] = useState("");
  const [cooldowns, setCooldowns] = useState<ClubCooldown[]>();
  const [presenceKey, setPresenceKey] = useState<string>();
  const [workingPresence, setWorkingPresence] = useState<{ profileId: unknown; value: DancerWorkingPresence | undefined; error: boolean }>();
  const reportWorkingPresence = useCallback((value: DancerWorkingPresence | undefined, error = false) => {
    setWorkingPresence({ profileId: profile?.id, value, error });
  }, [profile?.id]);
  const presence = workingPresence?.profileId === profile?.id ? workingPresence?.value : undefined;
  const presenceError = workingPresence?.profileId === profile?.id && workingPresence?.error;
  const [requests, setRequests] = useState<{ id: unknown; count: number }>();
  const reportRequestCount = useCallback((count: number) => {
    setRequests(previous => previous && previous.id === profile?.id && previous.count === count ? previous : { id: profile?.id, count });
  }, [profile?.id]);
  const [destination, setDestination] = useState<Destination>("overview");
  const onboarding = !isApproved || agreementReviewRequired;
  const profileActive = onboarding || destination === "profile";
  const overviewActive = !onboarding && destination === "overview";
  const clubMedia = useDancerMediaClubSelection(useDancerClubMedia(profile?.id, presence === null ? null : presence?.venueId, profileActive || overviewActive, overviewActive), profile?.id);
  const sharedVideos = useDancerProfileVideos(profile?.id, profileActive);
  const overviewVideos = useDancerProfileVideos(profile?.id, overviewActive, true);
  const [resultsRefreshKey, setResultsRefreshKey] = useState(0);
  const refreshResults = useCallback(() => setResultsRefreshKey(value => value + 1), []);
  const handlePresenceChange = useCallback((key: string) => {
    setPresenceKey(key);
    onWorkingNowChange?.(key !== "off");
  }, [onWorkingNowChange]);
  const [deletedPhotoIds, setDeletedPhotoIds] = useState<string[]>([]);
  const [deletedPhotoStoragePaths, setDeletedPhotoStoragePaths] = useState<string[]>([]);
  const [draftIdentity, setDraftIdentity] = useState(() => ({
    stageName: persistedDancerStageName(profile),
    city: String(profile?.city || ""),
  }));
  const hasRejectedAvatar = !profile?.avatar_source_photo_id && (profile?.avatar_review as Record<string, unknown> | undefined)?.decision === "rejected";
  const isIncognito = profile?.is_incognito === true;
  const photos = dancerPhotoItemsFromProfile(profile);
  const attentionPhotos = [...photos, ...rejectedPhotoItemsFromProfile(profile).filter(photo => !photos.some(item => item.id === photo.id))];
  const hasPendingAvatar = !profile?.avatar_source_photo_id && Boolean(profile?.pending_avatar_review);
  const hasPendingPhotos = dancerPhotoItemsFromProfile(profile).some((photo) => photo.status === "pending");
  const hasProcessingPhotos = dancerPhotoItemsFromProfile(profile).some(photo => photo.status === "pending"
    && ["moderating", "pending"].includes(photo.moderationStatus || "pending"));
  const hasProcessingAvatar = hasPendingAvatar && ["moderating", "pending"].includes(String((profile?.pending_avatar_review as Record<string, unknown>)?.status || "pending"));
  const needsAvatarRefresh = dancerAvatarPreview(profile).needsAvatarRefresh;

  useEffect(() => {
    if (!hasPendingAvatar && !hasPendingPhotos && (isApproved || effectiveStatus !== "pending_review")) return;
    let cancelled = false;
    let refreshInFlight = false;
    const controller = new AbortController();
    const refreshProfile = async () => {
      if (cancelled || controller.signal.aborted || document.visibilityState !== "visible" || refreshInFlight) return false;
      refreshInFlight = true;
      const session = readSession();
      if (!session?.accessToken) {
        refreshInFlight = false;
        return false;
      }
      try {
        const data = await requestDancerProfileJson({
          cache: "no-store",
          fallbackMessage: "Unable to refresh dancer profile.",
          signal: controller.signal,
          timeoutMs: 15000,
        });
        if (cancelled || controller.signal.aborted || !data.profile) return false;
        onProfileChange?.(data.profile);
        // A transient preview-signing failure can recover without changing the
        // media revision. Keep refreshing until the generated avatar is present.
        return !dancerAvatarPreview(data.profile).needsAvatarRefresh;
      } catch {
        // The visible dashboard remains usable and the next interval retries quietly.
        return false;
      } finally {
        refreshInFlight = false;
      }
    };
    const unsubscribe = subscribeDancerMediaStatus("profile", refreshProfile, hasProcessingPhotos || hasProcessingAvatar || needsAvatarRefresh);
    return () => {
      cancelled = true;
      controller.abort();
      unsubscribe();
    };
  }, [effectiveStatus, hasPendingAvatar, hasPendingPhotos, hasProcessingPhotos, hasProcessingAvatar, needsAvatarRefresh, isApproved, onProfileChange]);

  const refreshDancerProfile = useCallback(async () => {
    const session = readSession();
    if (!session?.accessToken) return;
    const data = await requestDancerProfileJson({
      cache: "no-store",
      fallbackMessage: "Unable to refresh dancer profile.",
    });
    if (!data.profile) throw new Error("Unable to refresh dancer profile.");
    onProfileChange?.(data.profile);
  }, [onProfileChange]);

  const identityContent = (field?: keyof DancerIdentityDraft) => (
    <DancerSetupPanel
      field={field}
      deletedPhotoIds={deletedPhotoIds}
      deletedPhotoStoragePaths={deletedPhotoStoragePaths}
      onDeletedPhotoIdsSaved={() => {
        setDeletedPhotoIds([]);
        setDeletedPhotoStoragePaths([]);
      }}
      profile={profile}
      onProfileChange={onProfileChange}
      onDraftChange={setDraftIdentity}
      unifiedSave
      autosave={onboarding}
      active={profileActive}
    />
  );
  const identityClubMedia = isApproved && !agreementReviewRequired ? clubMedia : undefined;
  const identityMediaKey = JSON.stringify([profile?.id, identityClubMedia?.selectedClub?.id]);
  const avatarContent = <DancerAvatarPanel key={identityMediaKey} compact profile={profile} clubMedia={identityClubMedia} clubStatuses={selectedClubMediaRows(clubMedia)} onProfileChange={onProfileChange} />;
  const mainPhotoContent = <DancerMainPhotoPanel inline onboarding={onboarding} key={identityMediaKey} clubMedia={identityClubMedia} clubStatuses={selectedClubMediaRows(clubMedia)} showRules={false} onBusyChange={setMainBusy} profile={profile} onProfileChange={onProfileChange} />;
  const photoContent = (
    <DancerPhotoPanel
      uploadOnly
      automaticMain={onboarding}
      onBusyChange={setPhotosBusy}
      deletedPhotoIds={deletedPhotoIds}
      deletedPhotoStoragePaths={deletedPhotoStoragePaths}
      onDeletedPhotoIdsChange={setDeletedPhotoIds}
      onDeletedPhotoStoragePathsChange={setDeletedPhotoStoragePaths}
      profile={profile}
      onProfileChange={onProfileChange}
    />
  );
  const videoContent = <DancerTvStudio embedded uploadOnly onboarding={onboarding} onBusyChange={setVideoBusy} />;
  const visibilityNoticeProps = {
    clubMedia, photos: attentionPhotos, presence, presenceError, isPublic, isIncognito,
    profileApproved: isApproved && profile?.status === "approved" && profile?.verification_status === "approved",
    verificationRequired: identityVerification?.profileId === profile?.id && identityVerification?.value.required && identityVerification.value.status !== "verified",
    onSelectClub: clubMedia.onSelectClub, disabled: editorBusy,
  };
  const workspaceProps = { identityContent: identityContent(), avatarContent, mainPhotoContent, photoContent, videoContent,
    visibilityNoticeContent: <DancerVisibilityNotice {...visibilityNoticeProps} />,
    identityVerification: identityVerification?.profileId === profile?.id ? identityVerification?.value : undefined,
    draftIdentity, profile, clubMedia, sharedVideos, onProfileChange, isPublic, uploadBusy: mainBusy || photosBusy || videoBusy, onBusyChange: setEditorBusy };
  const visibilityAndSharing = <section className="dancer-workspace-card" id="dancer-visibility-sharing" aria-label="Visibility and sharing">
    <h3>Visibility & sharing</h3>
    <DashboardSection id="dancer-visibility" title="Profile visibility" description={isIncognito ? "Incognito · Hidden from guests" : isPublic ? "Public · Listed on MyDancr" : "Club roster only · Hidden from public search"} icon={<DancerDashboardIcon section="status" />} toggleAffordance="chevron"><DancerVisibilityPanel profile={profile} onProfileChange={onProfileChange} /></DashboardSection>
    <DashboardSection id="dancer-share" title="Share profile" description={isIncognito || !isPublic ? "Sharing requires a public profile" : "Link and QR code"} icon={<DancerDashboardIcon section="profile" />} toggleAffordance="chevron"><DancerSharePanel profile={profile} /></DashboardSection>
  </section>;
  const mediaNotices = onboarding ? [] : dancerMediaNotices({
    photos: attentionPhotos, videos: overviewVideos.uploadedVideos, avatarPending: hasPendingAvatar,
    avatarRejected: hasRejectedAvatar, videoError: overviewVideos.mediaError, videosLoading: overviewVideos.isMediaLoading, clubMedia,
  });
  const mediaTasks = mediaNotices.filter(notice => notice.attention);
  const verificationStatus = workspaceProps.identityVerification?.status;
  const verified = verificationStatus === "verified";
  const verificationSummary = verified ? "ID verified"
    : !verificationStatus ? "Check your verification status"
    : ["pending", "creating", "in_review"].includes(verificationStatus) ? "Verification in progress"
    : verificationStatus === "expired" ? "Verification expired" : "Verification required";
  const mediaUpdates = mediaNotices.filter(notice => !notice.attention);
  const accountTools = <>
    <DashboardSection id="dancer-connected-clubs" title="Connected clubs" description={clubSummary || "Check your club access"} icon={<DancerDashboardIcon section="schedule" />} toggleAffordance="chevron">
      <DancerNfcPanel compactAuthorized onClubSummaryChange={setClubSummary} cooldowns={cooldowns} initialAffiliations={affiliations} initialNfcState={nfc || null} onAuthorizationChange={refreshDancerProfile} />
    </DashboardSection>
    <DashboardSection id="dancer-verification" title="Verification" description={verificationSummary} icon={<DancerDashboardIcon section="status" />} toggleAffordance="chevron"><DancerAgeVerificationGate onVerificationChange={reportIdentityVerification}><p>Age verification complete. No further action needed.</p></DancerAgeVerificationGate></DashboardSection>
    {accountContent}
  </>;
  const publicPreview = isPublic && !isIncognito && profile?.id && profile.slug ? {
    id: String(profile.id), stageName: persistedDancerStageName(profile), city: String(profile.city || ""),
    photoUrl: photos.find(photo => photo.isPrimary && photo.status === "approved")?.imageUrl,
    // The editor can show a pending replacement. Only carry the published crop into the public viewer.
    avatarUrl: String(profile.avatarPhotoUrl || ""),
    avatarSrcSet: String(profile.avatarPhotoSrcSet || ""),
    avatarPosition: `${profile.avatarPhotoFocalX ?? 50}% ${profile.avatarPhotoFocalY ?? 50}%`,
  } : null;
  return <DashboardProfileViewer owner={publicPreview}>
    <DancerActivationConfirmation affiliations={affiliations} isLive={isPublic && !isIncognito} nfc={nfc} profile={profile} />
    {!isApproved || agreementReviewRequired ? <>
      <DancerOnboardingCommand key={String(profile?.id)} agreementReviewRequired={agreementReviewRequired} effectiveStatus={effectiveStatus} onProfileChange={onProfileChange} profile={profile}
        profileMediaContent={controls => <DancerProfileWorkspace {...workspaceProps} onboarding {...controls} />}
        venueVerificationContent={<DancerNfcPanel onboarding initialAffiliations={affiliations} initialNfcState={nfc || null} onAuthorizationChange={refreshDancerProfile} />} />
      {accountContent}
    </> : <DancerDashboardWorkspace unreadCount={unreadCount} requestCount={verified && requests?.id === profile?.id ? requests?.count : 0}
      profileCount={mediaTasks.length} onDestinationChange={setDestination} busy={editorBusy} onResultsOpen={refreshResults}
      overview={<>
        <DancerAgeVerificationGate onVerificationChange={reportIdentityVerification}>
          <DancerRequestAttention key={String(profile?.id)} onCount={reportRequestCount} refreshKey={refreshKey}
            mediaActions={verified && mediaTasks.length ? mediaTasks.map(notice => (
              <a key={notice.id} href={notice.href} onClick={() => { if (notice.venueId) clubMedia.onSelectClub?.(notice.venueId); }}>
                <span>{notice.text}</span><strong>{notice.action} →</strong>
              </a>
            )) : null} />
          <section className="dancer-daily-card" id="dancer-schedule" data-working={Boolean(presence && !presenceError) || undefined}><header><h2 id="dancer-overview">{presence && !presenceError ? "Working Now" : "Check-in"}</h2><DancerDashboardIcon section="schedule" /></header><DancerShiftManager onCooldownsChange={setCooldowns} refreshKey={refreshKey} key={String(profile?.id)} isPublic={isPublic} isIncognito={isIncognito} onPresenceChange={handlePresenceChange} onPresenceStateChange={reportWorkingPresence} visibilityNotice={presence || presenceError ? <DancerVisibilityNotice {...visibilityNoticeProps} inline /> : null} onVisibilityChange={refreshDancerProfile} /></section>
        </DancerAgeVerificationGate>
        <DancerAgeVerificationGate loadingLabel="Loading results…"><DancerAnalyticsPanel compact initialAnalytics={analytics} presenceKey={presenceKey} refreshKey={refreshKey} active={overviewActive} /></DancerAgeVerificationGate>
        {!verified && <DancerOverviewAttention notices={mediaTasks} clubMedia={clubMedia} />}
        <DancerOverviewAttention notices={mediaUpdates} clubMedia={clubMedia} />
      </>}
      profile={active => <DancerProfileWorkspace key={String(profile?.id || "profile")} {...workspaceProps} active={active} visibilityContent={visibilityAndSharing} />}
      results={<DancerAgeVerificationGate loadingLabel="Loading results…"><section className="dancer-daily-card" id="dancer-performance"><DancerAnalyticsPanel initialAnalytics={analytics} presenceKey={presenceKey} refreshKey={resultsRefreshKey + refreshKey} active={destination === "results"} /></section></DancerAgeVerificationGate>}
      account={accountTools}
    />}
  </DashboardProfileViewer>;

}


function DancerActivationConfirmation({
  affiliations,
  isLive,
  nfc,
  profile,
}: {
  affiliations: Array<Record<string, unknown>>;
  isLive: boolean;
  nfc?: LoadState["nfc"];
  profile?: LoadState["profile"];
}) {
  const [completionRequested, setCompletionRequested] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setCompletionRequested(params.get("nfc") === "complete");
  }, []);

  if (!completionRequested || !isLive) return null;

  const enrollment = nfc?.enrollment && typeof nfc.enrollment === "object"
    ? nfc.enrollment as Record<string, unknown>
    : null;
  const enrollmentVenue = enrollment?.venue && typeof enrollment.venue === "object"
    ? enrollment.venue as Record<string, unknown>
    : null;
  const activeAffiliation = affiliations.find((item) => item.status === "active");
  const affiliatedVenue = activeAffiliation?.venue && typeof activeAffiliation.venue === "object"
    ? activeAffiliation.venue as Record<string, unknown>
    : null;
  const venueName = String(enrollmentVenue?.name || affiliatedVenue?.name || "").trim();
  const slug = String(profile?.slug || "").trim();

  function acknowledgeCompletion() {
    const url = new URL(window.location.href);
    url.searchParams.delete("nfc");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    setCompletionRequested(false);
  }

  function goToDashboard(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const sectionId = "dancer-overview";
    const url = new URL(window.location.href);
    url.searchParams.delete("nfc");
    url.hash = sectionId;
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    setCompletionRequested(false);
    window.dispatchEvent(new Event("hashchange"));
    window.requestAnimationFrame(() => document.querySelector(".dancer-dashboard-nav")?.scrollIntoView({ block: "start" }));
  }

  return (
    <section className="dancer-activation-confirmation" role="status" aria-live="polite" aria-labelledby="dancer-activation-title">
      <span className="dancer-activation-check" aria-hidden="true">✓</span>
      <div className="dancer-activation-copy">
        <h2 id="dancer-activation-title">Your profile is live</h2>
        {venueName && <p>Approved through {venueName}.</p>}
        <div className="dancer-activation-actions">
          {slug ? <Link prefetch={false} data-profile-id={String(profile?.id || "")} href={dancerDashboardProfileHref(slug, "overview")} onClick={acknowledgeCompletion}>View my profile</Link> : null}
          <a href="#dancer-overview" onClick={goToDashboard}>Go to dashboard</a>
        </div>
      </div>
      <button type="button" onClick={acknowledgeCompletion} data-close-control="" aria-label="Dismiss profile live confirmation">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </section>
  );
}


function DancerVisibilityPanel({
  onProfileChange,
  profile,
}: {
  onProfileChange?: (profile: Record<string, unknown>) => void;
  profile?: LoadState["profile"];
}) {
  const initialVisible = profile?.is_public !== false && profile?.isPublic !== false;
  const [isPublic, setIsPublic] = useState(initialVisible);
  const [isIncognito, setIsIncognito] = useState(profile?.is_incognito === true);
  const [status, setStatus] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [hasSaved, setHasSaved] = useState(false);
  const mountedRef = useRef(false);
  const visibilitySequenceRef = useRef(0);
  const visibilityAbortRef = useRef<AbortController | null>(null);
  const visibilityInFlightRef = useRef(false);

  useEffect(() => {
    setIsIncognito(profile?.is_incognito === true);
    setIsPublic(profile?.is_public !== false && profile?.isPublic !== false);
  }, [profile]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      visibilitySequenceRef.current += 1;
      visibilityAbortRef.current?.abort();
      visibilityAbortRef.current = null;
      visibilityInFlightRef.current = false;
    };
  }, []);

  async function toggleVisibility() {
    const session = readSession();
    if (!session?.accessToken) {
      setStatus("Sign in required.");
      return;
    }

    if (!mountedRef.current || visibilityInFlightRef.current) return;
    visibilityInFlightRef.current = true;
    const requestId = ++visibilitySequenceRef.current;
    visibilityAbortRef.current?.abort();
    const controller = new AbortController();
    visibilityAbortRef.current = controller;
    const nextIncognito = !isIncognito;
    setIsSaving(true);
    setHasSaved(false);
    setStatus("Saving visibility…");
    try {
      const data = await requestDancerProfileVisibilityJson({
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isIncognito: nextIncognito }),
        fallbackMessage: "Unable to update profile visibility.",
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted || requestId !== visibilitySequenceRef.current) return;
      const savedPublic = data.profile?.is_public === true || data.profile?.isPublic === true;
      if (data.profile?.is_incognito !== nextIncognito) throw new Error("Profile visibility did not save. Try again.");
      if (data.visibility?.verified !== true || data.visibility?.publicProfileVisible !== savedPublic) {
        throw new Error("Public profile visibility could not be verified. Try again.");
      }
      publishDancerVisibility(String(data.profile.id), savedPublic);
      if (data.profile) onProfileChange?.({ ...(profile || {}), ...data.profile });
      setIsPublic(savedPublic);
      setIsIncognito(nextIncognito);
      setHasSaved(true);
      setStatus(
        nextIncognito ? "Saved. Hidden from guests, including invited VIPs." : savedPublic ? "Saved. Profile is public." : "Saved. Visible inside the club and to its invited VIP guests.",
      );
    } catch (error) {
      if (mountedRef.current && !controller.signal.aborted && requestId === visibilitySequenceRef.current) {
        setStatus(error instanceof Error ? error.message : "Unable to update profile visibility.");
      }
    } finally {
      if (requestId === visibilitySequenceRef.current) {
        visibilityAbortRef.current = null;
        visibilityInFlightRef.current = false;
        if (mountedRef.current) setIsSaving(false);
      }
    }
  }

  return (
    <article className={`info-panel visibility-panel ${isIncognito ? "is-incognito" : ""}`} aria-label="Profile visibility controls">
      <div className="visibility-controls">
        <div className="visibility-state" aria-label={`Profile visibility: ${isIncognito ? "Incognito, hidden" : isPublic ? "Public, visible" : "Club roster only"}`}>
          <strong>{isIncognito ? "Incognito" : isPublic ? "Public" : "Club roster only"}</strong>
          <span aria-hidden="true">·</span>
          <b>{isIncognito ? "Hidden" : "Visible"}</b>
        </div>
        <button className="visibility-toggle" data-action-state={isSaving ? "saving" : hasSaved ? "success" : "idle"} type="button" onClick={toggleVisibility} disabled={isSaving} aria-busy={isSaving}>
          <span>{isSaving ? "Saving…" : isIncognito ? "Restore visibility" : "Go incognito"}</span>
        </button>
      </div>
      <p>Incognito hides you from guests, including invited VIPs, and blocks their requests. Everything stays saved.</p>
      <p className="visibility-status" role="status" aria-live="polite">{status}</p>
    </article>
  );
}


function DancerSetupPanel({
  deletedPhotoIds = [],
  deletedPhotoStoragePaths = [],
  field,
  onDeletedPhotoIdsSaved,
  onDraftChange,
  onProfileChange,
  profile,
  unifiedSave = false,
  autosave = false,
  active = true,
}: {
  deletedPhotoIds?: string[];
  deletedPhotoStoragePaths?: string[];
  field?: keyof DancerIdentityDraft;
  onDeletedPhotoIdsSaved?: () => void;
  onDraftChange?: (draft: DancerIdentityDraft) => void;
  onProfileChange?: (profile: Record<string, unknown>) => void;
  profile?: LoadState["profile"];
  unifiedSave?: boolean;
  autosave?: boolean;
  active?: boolean;
}) {
  // The returning Profile tab has an explicit Save changes action. Only setup
  // and the individual field editors should recover unfinished drafts.
  const manualEdit = unifiedSave && !autosave && !field;
  const [stageName, setStageName] = useState(() => persistedDancerStageName(profile));
  const [city, setCity] = useState(() => String(profile?.city || "").trim());
  const [cityOptions, setCityOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [cityOptionsStatus, setCityOptionsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [status, setStatus] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [isResetting, setIsResetting] = useState(false);
  const deletedPhotoIdsRef = useRef<string[]>(deletedPhotoIds);
  const deletedPhotoStoragePathsRef = useRef<string[]>(deletedPhotoStoragePaths);
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  function cacheDraft(key: string, value: DancerIdentityDraft | null) {
    try {
      if (value) window.localStorage.setItem(key, JSON.stringify(value));
      else window.localStorage.removeItem(key);
    } catch {
      // The local copy is optional. The server save must still complete.
    }
  }
  const draftHydratedRef = useRef(false);
  const draftDirtyRef = useRef(false);
  const draftRevision = useRef(0);
  const latestDraft = useRef({ stageName, city });
  latestDraft.current = { stageName, city };
  const latestProfile = useRef(profile);
  latestProfile.current = profile;
  const savePromise = useRef<Promise<boolean> | null>(null);
  const draftKey = `mydancr:dancer-profile-draft:${String(profile?.id || "profile")}`;
  const editorSaveRef = useRef<() => Promise<boolean>>(async () => true);
  editorSaveRef.current = () => saveProfile();

  useEffect(() => {
    if (!autosave || !draftHydratedRef.current || !draftDirtyRef.current || saveStatus === "saving" || saveStatus === "error") return;
    if (stageName.trim().length < 2 || stageName.trim().length > 40 || cityOptionsStatus !== "ready" || !cityOptions.some(option => option.value === city)) return;
    const timer = window.setTimeout(() => { void editorSaveRef.current(); }, 800);
    return () => window.clearTimeout(timer);
  }, [autosave, stageName, city, cityOptions, cityOptionsStatus, saveStatus]);

  useEffect(() => {
    console.log("ACTIVE_EDIT_PROFILE_VERSION", "canonical-profile-approval-v14");
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionAbortRef.current = null;
      actionInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!unifiedSave || !active) return;
    const addSaveTask = (event: Event) => {
      const detail = (event as CustomEvent<DancerProfileEditorSaveRequest>).detail;
      detail?.tasks.push(() => editorSaveRef.current());
    };
    window.addEventListener(DANCER_PROFILE_EDITOR_SAVE_EVENT, addSaveTask);
    return () => window.removeEventListener(DANCER_PROFILE_EDITOR_SAVE_EVENT, addSaveTask);
  }, [unifiedSave, active]);

  useEffect(() => {
    const savedStageName = persistedDancerStageName(profile);
    const profileCity = String(profile?.city || "").trim();
    const matchingCity = cityOptions.find((option) => option.value.toLocaleLowerCase("en-US") === profileCity.toLocaleLowerCase("en-US"));
    const savedCity = cityOptionsStatus === "ready" ? matchingCity?.value || "" : profileCity;
    const savedIdentity = { stageName: savedStageName, city: savedCity };
    if (manualEdit) {
      // Old dashboard versions cached even a blank or partially erased name.
      if (!draftHydratedRef.current) cacheDraft(draftKey, null);
      draftHydratedRef.current = true;
      const restoreSaved = () => {
        draftDirtyRef.current = false;
        latestDraft.current = savedIdentity;
        setStageName(savedStageName);
        setCity(savedCity);
        setSaveStatus(savedStageName && savedCity ? "saved" : "idle");
        setStatus("");
        onDraftChange?.(savedIdentity);
      };
      // Dashboard tabs stay mounted. Browser Back can also restore the whole page.
      if (!active || !draftDirtyRef.current) restoreSaved();
      const onPageShow = (event: PageTransitionEvent) => {
        if (event.persisted) restoreSaved();
      };
      window.addEventListener("pageshow", onPageShow);
      return () => window.removeEventListener("pageshow", onPageShow);
    }
    if (draftDirtyRef.current) return;
    let nextDraft = savedIdentity;
    if (!draftHydratedRef.current) {
      try {
        const stored = JSON.parse(window.localStorage.getItem(draftKey) || "null");
        if (stored && typeof stored === "object") {
          nextDraft = {
            stageName: typeof stored.stageName === "string" ? stored.stageName : savedStageName,
            city: typeof stored.city === "string" ? stored.city : savedCity,
          };
          draftDirtyRef.current = nextDraft.stageName !== savedStageName || nextDraft.city !== savedCity;
        }
      } catch {
        // Private browsing can block even reads. Keep the server values.
      }
      draftHydratedRef.current = true;
    }
    setStageName(nextDraft.stageName);
    setCity(nextDraft.city);
    onDraftChange?.(nextDraft);
  }, [active, cityOptions, cityOptionsStatus, draftKey, manualEdit, onDraftChange, profile]);

  useEffect(() => {
    if (!draftHydratedRef.current) return;
    const draft = { stageName, city };
    onDraftChange?.(draft);
    if (!manualEdit && draftDirtyRef.current) cacheDraft(draftKey, draft);
  }, [city, draftKey, manualEdit, onDraftChange, stageName]);

  useEffect(() => {
    const controller = new AbortController();

    async function loadCityOptions() {
      try {
        const response = await fetch("/api/public/cities", {
          headers: { accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || !data.ok) throw new Error(data.error || "Unable to load available cities.");
        const options = Array.isArray(data.cities)
          ? data.cities.filter((option: any) => Boolean(option?.value && option?.label))
          : [];
        if (!options.length) throw new Error("No dancer signup cities are available.");
        setCityOptions(options);
        setCityOptionsStatus("ready");
      } catch {
        if (controller.signal.aborted) return;
        setCityOptions([]);
        setCityOptionsStatus("error");
      }
    }

    void loadCityOptions();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    deletedPhotoIdsRef.current = [...deletedPhotoIds];
    deletedPhotoStoragePathsRef.current = [...deletedPhotoStoragePaths];
    if ((deletedPhotoIds.length || deletedPhotoStoragePaths.length) && saveStatus === "saved" && !actionInFlightRef.current) {
      setSaveStatus("idle");
    }
  }, [deletedPhotoIds, deletedPhotoStoragePaths, saveStatus]);

  function beginProfileAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = ++actionSequenceRef.current;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { requestId, controller };
  }

  function isCurrentProfileAction(requestId: number, controller: AbortController) {
    return mountedRef.current && !controller.signal.aborted && requestId === actionSequenceRef.current;
  }

  function finishProfileAction(requestId: number) {
    if (requestId !== actionSequenceRef.current) return false;
    actionAbortRef.current = null;
    actionInFlightRef.current = false;
    return mountedRef.current;
  }

  async function hardResetProfile() {
    const session = readSession();
    if (!session?.accessToken) {
      setStatus("Sign in required.");
      return;
    }

    const action = beginProfileAction();
    if (!action) return;
    const { requestId, controller } = action;
    console.log("PROFILE_RELOAD_REQUESTED");
    setIsResetting(true);
    setStatus("Reloading the latest saved profile...");
    try {
      const data = await requestDancerProfileJson({
        method: "GET",
        cache: "no-store",
        fallbackMessage: "Unable to reload the saved profile.",
        signal: controller.signal,
      });
      if (!isCurrentProfileAction(requestId, controller)) return;
      if (!data.profile) throw new Error("Unable to reload the saved profile.");

      deletedPhotoIdsRef.current = [];
      deletedPhotoStoragePathsRef.current = [];
      onDeletedPhotoIdsSaved?.();
      onProfileChange?.(data.profile);
      draftDirtyRef.current = false;
      cacheDraft(draftKey, null);
      setSaveStatus("idle");
      setStatus("Latest saved profile reloaded.");
    } catch (error) {
      if (isCurrentProfileAction(requestId, controller)) {
        console.error("DANCER_PROFILE_HARD_RESET_FAILED", safeErrorMetadata(error));
        setStatus(error instanceof Error ? error.message : "Unable to reload the saved profile.");
      }
    } finally {
      if (finishProfileAction(requestId)) setIsResetting(false);
    }
  }

  async function saveProfile(event?: React.FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (savePromise.current) {
      const saved = await savePromise.current;
      if (!saved || !mountedRef.current) return false;
      return draftDirtyRef.current ? editorSaveRef.current() : true;
    }
    if (autosave && !draftDirtyRef.current && !deletedPhotoIdsRef.current.length && !deletedPhotoStoragePathsRef.current.length) return true;
    const task = persistProfile();
    savePromise.current = task;
    try { return await task; }
    finally { if (savePromise.current === task) savePromise.current = null; }
  }

  async function persistProfile() {
    const revision = draftRevision.current;
    const { stageName, city } = latestDraft.current;
    if (field !== "city" && [...stageName.trim()].length < 2) {
      setSaveStatus("error");
      setStatus("Enter a stage name with at least 2 characters.");
      return false;
    }

    const session = readSession();
    if (!session?.accessToken) {
      setSaveStatus("error");
      setStatus("Sign in required.");
      return false;
    }

    const action = beginProfileAction();
    if (!action) return false;
    const { requestId, controller } = action;
    setSaveStatus("saving");
    setStatus("Saving...");
    const idsToDelete = [...deletedPhotoIdsRef.current];
    const storagePathsToDelete = [...deletedPhotoStoragePathsRef.current];

    try {
      const payload = {
        ...(field !== "city" ? { stageName } : {}),
        ...(field !== "stageName" ? { city } : {}),
        deletedPhotoIds: idsToDelete,
        deletedPhotoStoragePaths: storagePathsToDelete,
      };
      console.log("EDIT_PROFILE_BEFORE_SAVE", {
        deletedPhotoCount: idsToDelete.length,
        profilePhotoCount: Array.isArray(profile?.dancer_photos) ? profile.dancer_photos.length : 0,
      });
      console.log("EDIT_PROFILE_SAVE_PAYLOAD", {
        hasStageName: Boolean(stageName),
        hasCity: Boolean(city),
        deletedPhotoCount: idsToDelete.length,
        deletedPhotoStoragePathCount: storagePathsToDelete.length,
      });
      const data = await requestDancerProfileJson({
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        fallbackMessage: "Unable to save profile.",
        signal: controller.signal,
      });
      if (!isCurrentProfileAction(requestId, controller)) return false;

      const refreshedPhotoRows = [
        ...(Array.isArray(data.profile?.dancer_photos) ? data.profile.dancer_photos : []),
        ...(Array.isArray(data.profile?.pending_photo_reviews) ? data.profile.pending_photo_reviews : []),
      ];
      const refreshedPhotoIds = new Set(refreshedPhotoRows.map((photo: any) => String(photo?.id || "")).filter(Boolean));
      const incorrectlyRestoredIds = idsToDelete.filter((id) => refreshedPhotoIds.has(id));
      const confirmedDeletedIds = new Set((Array.isArray(data.deletedPhotoIds) ? data.deletedPhotoIds : []).map((id: unknown) => String(id)));
      const unconfirmedDeletedIds = idsToDelete.filter((id) => !confirmedDeletedIds.has(id));
      console.log("EDIT_PROFILE_REFETCHED_PHOTOS", {
        photoCount: refreshedPhotoIds.size,
        requestedDeletedCount: idsToDelete.length,
        confirmedDeletedCount: confirmedDeletedIds.size,
      });
      if (incorrectlyRestoredIds.length) throw new Error("DELETED_PHOTO_RETURNED_AFTER_SAVE");
      if (unconfirmedDeletedIds.length) throw new Error("PROFILE_PHOTO_DELETE_COUNT_MISMATCH");

      if (!data.profile) throw new Error("Unable to confirm your saved details. Try again.");
      // Identity saves must not restore a media snapshot from before a newer upload.
      const nextProfile: Record<string, unknown> = (autosave || manualEdit) && !idsToDelete.length && !storagePathsToDelete.length
        ? { ...latestProfile.current } : data.profile;
      if (nextProfile !== data.profile) {
        for (const key of ["stage_name", "stageName", "city", "identity_saved_at", "identitySavedAt", "slug"]) {
          if (key in data.profile) nextProfile[key] = data.profile[key];
        }
      }
      onProfileChange?.(nextProfile);
      const savedIdentity = {
        stageName: persistedDancerStageName(data.profile),
        city: String(data.profile?.city || "").trim(),
      };
      // Saving one field must not discard an unfinished draft in the other.
      const nextDraft = {
        stageName: draftRevision.current !== revision || field === "city" ? latestDraft.current.stageName : savedIdentity.stageName,
        city: draftRevision.current !== revision || field === "stageName" ? latestDraft.current.city : savedIdentity.city,
      };
      draftDirtyRef.current = nextDraft.stageName !== savedIdentity.stageName || nextDraft.city !== savedIdentity.city;
      if (!manualEdit) cacheDraft(draftKey, draftDirtyRef.current ? nextDraft : null);
      setStageName(nextDraft.stageName);
      setCity(nextDraft.city);
      onDraftChange?.(nextDraft);
      deletedPhotoIdsRef.current = [];
      deletedPhotoStoragePathsRef.current = [];
      onDeletedPhotoIdsSaved?.();
      setSaveStatus(draftDirtyRef.current ? "idle" : "saved");
      const hasPendingPhotos = Array.isArray(data.profile?.pending_photo_reviews) && data.profile.pending_photo_reviews.length > 0;
      setStatus(hasPendingPhotos
        ? "Saved Profile. Photos awaiting review will appear on your live profile after approval."
        : "Saved Profile");
      return true;
    } catch (error) {
      if (isCurrentProfileAction(requestId, controller)) {
        console.error("EDIT_PROFILE_SAVE_FAILED", safeErrorMetadata(error));
        setSaveStatus("error");
        setStatus(error instanceof Error ? error.message : "Profile could not be saved.");
      }
      return false;
    } finally {
      finishProfileAction(requestId);
    }
  }

  function editIdentity(change: Partial<DancerIdentityDraft>) {
    const next = { ...latestDraft.current, ...change };
    latestDraft.current = next;
    draftRevision.current += 1;
    draftDirtyRef.current = !manualEdit || next.stageName.trim() !== persistedDancerStageName(profile)
      || next.city.trim() !== String(profile?.city || "").trim();
  }

  const needsStageName = autosave && [...stageName.trim()].length < 2;
  const needsCity = autosave && cityOptionsStatus === "ready" && !city.trim();
  const visibleStatus = autosave || manualEdit
    ? saveStatus === "error" ? `Not saved. ${status}`
      : saveStatus === "saving" ? "Saving…"
      : draftDirtyRef.current ? "Unsaved changes"
      : persistedDancerStageName(profile) && city ? "Saved" : ""
    : unifiedSave ? saveStatus === "error" ? status : ""
      : status || (saveStatus === "saving" ? "Saving changes..." : draftDirtyRef.current ? "Unsaved changes" : saveStatus === "saved" ? "Saved" : "");

  return (
    <article className="info-panel setup-panel dancer-profile-identity-editor">
      {unifiedSave ? null : <h2>Setup</h2>}
      <form className="dancer-profile-identity-form" onSubmit={saveProfile}>
        {field !== "city" ? <label>
          Stage name
          <input className="dancer-stage-name-input" type="text" value={stageName} minLength={2} maxLength={40} autoComplete="nickname" placeholder="Enter stage name" aria-describedby={needsStageName ? "setup-stage-name-hint" : undefined} onChange={(event) => {
            editIdentity({ stageName: event.target.value });
            setStageName(event.target.value);
            if (!actionInFlightRef.current) setSaveStatus("idle");
            setStatus("");
          }} required />
          {needsStageName && <small className="dancer-setup-identity-hint" id="setup-stage-name-hint" role="status">Enter a stage name with at least 2 characters.</small>}
        </label> : null}
        {field !== "stageName" ? <label>
          City
          <select value={city} aria-describedby={cityOptionsStatus === "error" || needsCity ? "setup-city-hint" : undefined} disabled={cityOptionsStatus !== "ready"} onChange={(event) => {
            editIdentity({ city: event.target.value });
            setCity(event.target.value);
            if (!actionInFlightRef.current) setSaveStatus("idle");
            setStatus("");
          }} required>
            <option value="" disabled>
              {cityOptionsStatus === "loading" ? "Loading available cities..." : cityOptionsStatus === "error" ? "Cities temporarily unavailable" : "Select a city"}
            </option>
            {cityOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          {cityOptionsStatus === "error" ? <small id="setup-city-hint" role="alert">The live city list could not be loaded. Try again before saving.</small>
            : needsCity ? <small className="dancer-setup-identity-hint" id="setup-city-hint" role="status">Choose your city.</small>
            : !unifiedSave ? <small>Choose from active MyDancr club markets.</small> : null}
        </label> : null}
        {unifiedSave ? null : (
          <div className="dancer-profile-form-actions">
            <button className="dancer-profile-save-action primary-action" data-action-state={saveStatus === "saved" ? "success" : saveStatus} aria-busy={saveStatus === "saving"} type="submit" disabled={saveStatus === "saving" || (field !== "stageName" && cityOptionsStatus !== "ready")}>
              {saveStatus === "saving" ? "Saving…" : saveStatus === "saved" ? "✓ Saved" : "Save profile"}
            </button>
            <RefreshButton label="Reload saved profile" busy={isResetting} className="dancer-profile-reload-action" type="button" onClick={hardResetProfile} disabled={isResetting || saveStatus === "saving"}>
              {isResetting ? "Reloading..." : "Reload saved"}
            </RefreshButton>
          </div>
        )}
        {visibleStatus ? (
          <p className="dancer-form-save-state" data-save-state={saveStatus === "idle" && draftDirtyRef.current ? "unsaved" : saveStatus} role="status" aria-live="polite">
            {visibleStatus}
            {autosave && saveStatus === "error" ? <button type="button" onClick={() => void saveProfile()}>Retry save</button> : null}
          </p>
        ) : null}
      </form>
    </article>
  );
}


function DancerSharePanel({ profile }: { profile?: LoadState["profile"] }) {
  const [status, setStatus] = useState("");
  const [showQr, setShowQr] = useState(false);
  const slug = String(profile?.slug || "").trim();
  const shareUrl = slug ? `https://mydancr.com/dancers/${encodeURIComponent(slug)}` : "";
  const hidden = profile?.is_incognito === true || profile?.is_public === false || profile?.isPublic === false;

  async function shareProfile() {
    if (!navigator.share) return copyLink();
    setStatus("");
    try {
      await navigator.share({ title: "MyDancr profile", url: shareUrl });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setStatus("Sharing unavailable. Try copying the link.");
    }
  }

  async function copyLink() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setStatus("Profile link copied.");
    } catch {
      setStatus("Copy failed. Select the link manually.");
    }
  }

  return (
    <article className="info-panel share-panel" aria-label="Profile sharing">
      {hidden ? <p>Your profile is hidden from public view. <a href="#dancer-visibility">Manage visibility</a></p> : slug ? (
        <div className="share-grid">
          <div className="share-link-row">
            <span>
              <strong>{shareUrl}</strong>
            </span>
          </div>
          <div className="share-actions">
            <button type="button" onClick={shareProfile}>Share profile</button>
            <button type="button" onClick={copyLink}>
              {status === "Profile link copied." ? "Copied" : "Copy link"}
            </button>
            <button type="button" aria-expanded={showQr} aria-controls="dancer-share-qr" onClick={() => {
              setStatus("");
              setShowQr(!showQr);
            }}>{showQr ? "Hide QR code" : "Show QR code"}</button>
            <Link className="share-open-profile-button secondary-action" prefetch={false} data-profile-id={String(profile?.id || "")} href={dancerDashboardProfileHref(slug, "sharing")}>
              Open profile
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
            </Link>
          </div>
          <div id="dancer-share-qr" hidden={!showQr}>
            {showQr && <img width={216} height={216} alt="QR code for your public MyDancr profile"
              src={`/api/public/share-qr?url=${encodeURIComponent(shareUrl)}`} onError={() => {
                setShowQr(false);
                setStatus("QR code unavailable. Try again or copy the link.");
              }} />}
          </div>
          {status ? <p className="share-status" role="status" aria-live="polite">{status}</p> : null}
        </div>
      ) : (
        <p>Save your stage name first to create a public profile link.</p>
      )}
    </article>
  );
}


function checkInErrorMessage(data: any) {
  const message = String(data?.error || "Unable to check in.");
  if (data?.code === "outside_geofence") {
    const requiredRadiusFeet = Number.isFinite(Number(data?.requiredRadiusFeet))
      ? Math.round(Number(data.requiredRadiusFeet))
      : 300;
    return `You can't check in yet. You're outside the club's ${requiredRadiusFeet.toLocaleString()} ft check-in area. Move closer to the club and try again.`;
  }
  if (Number.isFinite(Number(data?.distanceFeet)) && Number.isFinite(Number(data?.requiredRadiusFeet))) {
    return `${message} Your location was about ${Math.round(Number(data.distanceFeet)).toLocaleString()} ft away; check-in requires ${Math.round(Number(data.requiredRadiusFeet)).toLocaleString()} ft or less.`;
  }
  return message;
}
