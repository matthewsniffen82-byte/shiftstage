"use client";
import { DashboardHelpArea, useDashboardHelpArea } from "../components/dashboard-help-scope";
import SamsungBrandFill from "../components/SamsungBrandFill";
import { dancerSetupHelpContext } from "../../src/lib/dancr/dashboard-help-context";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { DancerPhotoCarousel } from "@/app/dancers/[slug]/DancerPhotoCarousel";
import { effectiveDancerProfileStatus } from "@/src/lib/dancr/profile-approval";
import { DANCER_PROFILE_VIDEOS_CHANGED_EVENT } from "./dancer-profile-media-sync";
import { readSession, requestDashboardJson, requestDancerProfileJson, requestDancerTvVideosJson } from "./dashboard-session";
import type { DancerProfileBuilderRequirement, DancerProfileEditorSections, LoadState, DancerProfileEditorSectionId, DancerPreviewVideo, DancerStepOneItemState, DancerIdentityDraft } from "./dashboard-types";
import { persistedDancerStageName, DANCER_PROFILE_EDITOR_SECTION_LABELS, DANCER_PHOTOS_KEEP_OPEN_EVENT, saveDancerProfileEditor, AvatarUploadBusyContext } from "./DashboardShared";
import { relabelPhotoItems, dancerPhotoItemsFromProfile } from "./DancerPhotoPanel";
import DancerAgeVerificationGate, { type DancerAgeVerification } from "./DancerAgeVerificationGate";
import DancerProfileAgreementReview, { type DancerProfileAgreementInput } from "./DancerProfileAgreementReview";
import { DANCER_AGREEMENT_VERSION } from "@/src/lib/dancr/dancer-agreement-version";
import { dancerSubmissionMedia } from "@/src/lib/dancr/dancer-submission-media";
import { MIN_DANCER_ONBOARDING_PHOTOS, MIN_DANCER_ONBOARDING_VIDEOS } from "@/src/lib/dancr/media-limits";
import DancerIdentityEditor from "./DancerIdentityEditor";
const DancerProfileMediaUploads = dynamic(() => import("./DancerProfileMediaUploads"));


export function DancerProfilePreview({
  builderRequirements,
  buttonClassName,
  buttonLabel,
  editorSections,
  initialEditorSection,
  isApproved = false,
  isPublic = false,
  name,
  city,
  onClose,
  onEditorSave,
  onProfileChange,
  profile,
  saveLabel = "Save profile",
}: {
  builderRequirements?: DancerProfileBuilderRequirement[];
  buttonClassName: string;
  buttonLabel: string;
  editorSections?: DancerProfileEditorSections;
  initialEditorSection?: DancerProfileEditorSectionId;
  isApproved?: boolean;
  isPublic?: boolean;
  name?: string;
  city?: string;
  onClose?: () => void;
  onEditorSave?: () => Promise<boolean>;
  onProfileChange?: (profile: Record<string, unknown>) => void;
  profile?: LoadState["profile"];
  saveLabel?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeEditorSection, setActiveEditorSection] = useState<DancerProfileEditorSectionId | null>(null);
  const [isEditorSaving, setIsEditorSaving] = useState(false);
  const [isSectionSaving, setIsSectionSaving] = useState(false);
  const [sectionStatus, setSectionStatus] = useState("");
  const [editorStatus, setEditorStatus] = useState("");
  const [isMediaLoading, setIsMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [uploadedVideos, setUploadedVideos] = useState<DancerPreviewVideo[]>([]);
  const [isAvatarUploading, setIsAvatarUploading] = useState(false);
  const [isPhotoDeleting, setIsPhotoDeleting] = useState(false);
  const photoDeletingRef = useRef(false);
  const reportPhotoDeleteBusy = useCallback((busy: boolean) => {
    photoDeletingRef.current = busy;
    setIsPhotoDeleting(busy);
  }, []);
  const avatarUploadingRef = useRef(false);
  const reportAvatarBusy = useCallback((busy: boolean) => {
    avatarUploadingRef.current = busy;
    setIsAvatarUploading(busy);
  }, []);
  const videos = uploadedVideos.filter((video) => video.status === "approved" && video.videoUrl).map(video => ({ ...video, publishedAt: video.createdAt }));
  const closeRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef(0);
  const onCloseRef = useRef(onClose);
  const activeEditorSectionRef = useRef<DancerProfileEditorSectionId | null>(null);
  const persistedName = persistedDancerStageName(profile);
  const persistedCity = String(profile?.city || "").trim();
  const avatarUrl = String(profile?.avatarPhotoUrl || "").trim();
  const profilePhotoItems = relabelPhotoItems(dancerPhotoItemsFromProfile(profile));
  const approvedPhotos = profilePhotoItems.filter((photo) => photo.status === "approved");
  const previewImage = avatarUrl || approvedPhotos[0]?.imageUrl || "";
  const previewName = name?.trim() || persistedName || "Your stage name";
  const previewCity = city?.trim() || persistedCity || "Choose your city";
  const photos = approvedPhotos.map((photo) => ({ id: photo.id, imageUrl: photo.imageUrl, isPinned: photo.isPinned, isPrimary: photo.isPrimary, sortOrder: photo.sortOrder }));
  const handleMediaPinned = (mediaType: "photo" | "video", mediaId: string, isPinned: boolean) => {
    if (mediaType === "video") setUploadedVideos((current) => current.map((video) => video.id === mediaId ? { ...video, isPinned } : video).sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)) || String(b.createdAt || "").localeCompare(String(a.createdAt || ""))));
    else onProfileChange?.({ ...profile, dancer_photos: (Array.isArray(profile?.dancer_photos) ? profile.dancer_photos : []).map((photo: any) => photo.id === mediaId ? { ...photo, is_pinned: isPinned } : photo) });
  };
  const isEditor = Boolean(editorSections);
  const headerImage = isEditor ? avatarUrl : previewImage;
  const completedRequirements = builderRequirements?.filter((requirement) => requirement.complete).length || 0;
  const requirementsComplete = !builderRequirements?.length || completedRequirements === builderRequirements.length;
  const isIdentityEditor = activeEditorSection === "identity" || activeEditorSection === "stageName" || activeEditorSection === "city";
  const closeActiveEditor = useCallback(() => {
    if (avatarUploadingRef.current) return;
    const section = activeEditorSectionRef.current;
    setActiveEditorSection(null);
    setSectionStatus("");
    if (section) {
      window.requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(`[data-profile-editor-trigger="${section}"]`)?.focus({ preventScroll: true });
      });
    }
  }, []);
  const activeEditorContent = activeEditorSection
    ? editorSections?.[activeEditorSection]
    : null;
  const activeEditorLabel = activeEditorSection
    ? DANCER_PROFILE_EDITOR_SECTION_LABELS[activeEditorSection]
    : "";
  onCloseRef.current = onClose;
  activeEditorSectionRef.current = activeEditorSection;

  const closePreview = useCallback(() => {
    if (avatarUploadingRef.current || photoDeletingRef.current) return;
    setActiveEditorSection(null);
    setIsOpen(false);
    onCloseRef.current?.();
  }, []);

  function openEditorSection(section: DancerProfileEditorSectionId) {
    if (photoDeletingRef.current) return;
    if (!editorSections?.[section]) return;
    setSectionStatus("");
    setActiveEditorSection(section);
  }

  useEffect(() => {
    if (!isOpen || !activeEditorSection) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("dancer-profile-builder-panel")?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeEditorSection, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const scrollY = scrollRef.current;
    const body = document.body;
    const trigger = triggerRef.current;
    const previous = {
      left: body.style.left,
      overflow: body.style.overflow,
      position: body.style.position,
      right: body.style.right,
      top: body.style.top,
      width: body.style.width,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      if (activeEditorSectionRef.current) document.getElementById("dancer-profile-builder-panel")?.focus();
      else closeRef.current?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector("dialog.dancr-photo-crop[open]")) return;
      if (overlayRef.current?.querySelector("dialog.dancer-media-viewer[open]")) return;
      if (event.key === "Escape") {
        if (activeEditorSectionRef.current) {
          closeActiveEditor();
          return;
        }
        closePreview();
        return;
      }
      if (event.key !== "Tab") return;
      const focusRoot = activeEditorSectionRef.current
        ? document.getElementById("dancer-profile-builder-panel")
        : overlayRef.current;
      const focusable = Array.from(
        focusRoot?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) || [],
      ).filter((element) => !element.closest("[hidden]") && element.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.left = previous.left;
      body.style.right = previous.right;
      body.style.width = previous.width;
      body.style.overflow = previous.overflow;
      window.scrollTo({ top: scrollY, behavior: "auto" });
      window.requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) {
          trigger?.focus({ preventScroll: true });
        }
      });
    };
  }, [closeActiveEditor, closePreview, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (!readSession()?.accessToken) {
      setIsMediaLoading(false);
      setUploadedVideos([]);
      setMediaError("Sign in again to load your saved profile videos.");
      return;
    }

    let cancelled = false;
    let refreshTimer = 0;
    let requestSequence = 0;
    let requestController: AbortController | null = null;
    const loadVideos = async (showLoading = false) => {
      const requestId = ++requestSequence;
      requestController?.abort();
      const controller = new AbortController();
      requestController = controller;
      if (showLoading) setIsMediaLoading(true);
      setMediaError("");
      try {
        const data = await requestDancerTvVideosJson({
          cache: "no-store",
          fallbackMessage: "Unable to load your saved profile videos.",
          signal: controller.signal,
        });
        if (cancelled || controller.signal.aborted || requestId !== requestSequence) return;
        const savedVideos = Array.isArray(data?.videos) ? data.videos : [];
        setUploadedVideos(savedVideos.flatMap((video: Record<string, unknown>) => {
          const id = String(video?.id || "").trim();
          const videoUrl = String(video?.videoUrl || "").trim();
          const posterUrl = String(video?.posterUrl || "").trim();
          const status = String(video?.status || "").toLowerCase();
          if (!id || status === "hidden" || status === "removed" || status === "expired") return [];
          return [{
            id,
            status,
            videoUrl,
            posterUrl: posterUrl || null,
            isPinned: video.isPinned === true,
            createdAt: String(video.createdAt || ""),
            durationSeconds: Math.max(0, Number(video?.durationSeconds || 0)),
          }];
        }));
        const hasProcessingVideo = savedVideos.some((video: Record<string, unknown>) => {
          const status = String(video?.status || "").toLowerCase();
          return status === "uploading" || status === "moderating";
        });
        const hasReviewVideo = savedVideos.some((video: Record<string, unknown>) => video.status === "submitted");
        window.clearTimeout(refreshTimer);
        if (hasProcessingVideo || hasReviewVideo) {
          refreshTimer = window.setTimeout(() => void loadVideos(), hasProcessingVideo ? 1_800 : 8_000);
        }
      } catch (error) {
        if (cancelled || controller.signal.aborted || requestId !== requestSequence) return;
        setMediaError(error instanceof Error ? error.message : "Unable to load your saved profile videos.");
      } finally {
        if (requestController === controller) requestController = null;
        if (!cancelled && !controller.signal.aborted && requestId === requestSequence) setIsMediaLoading(false);
      }
    };
    const refreshAfterVideoChange = () => {
      window.clearTimeout(refreshTimer);
      void loadVideos();
    };

    setUploadedVideos([]);
    void loadVideos(true);
    window.addEventListener(DANCER_PROFILE_VIDEOS_CHANGED_EVENT, refreshAfterVideoChange);

    return () => {
      cancelled = true;
      requestSequence += 1;
      requestController?.abort();
      requestController = null;
      window.clearTimeout(refreshTimer);
      window.removeEventListener(DANCER_PROFILE_VIDEOS_CHANGED_EVENT, refreshAfterVideoChange);
    };
  }, [isOpen, profile?.id]);

  useEffect(() => {
    if (!isOpen || !editorSections?.photos) return;
    const keepPhotosOpen = () => setActiveEditorSection("photos");
    window.addEventListener(DANCER_PHOTOS_KEEP_OPEN_EVENT, keepPhotosOpen);
    return () => window.removeEventListener(DANCER_PHOTOS_KEEP_OPEN_EVENT, keepPhotosOpen);
  }, [editorSections?.photos, isOpen]);

  function openPreview() {
    scrollRef.current = window.scrollY;
    setActiveEditorSection(initialEditorSection || null);
    setEditorStatus("");
    setIsOpen(true);
  }

  async function saveEditor() {
    if (!onEditorSave || isEditorSaving || photoDeletingRef.current) return;
    setIsEditorSaving(true);
    setEditorStatus("Saving your profile...");
    try {
      const saved = await onEditorSave();
      if (!saved) {
        setEditorStatus("A profile section could not be saved. Reopen the section you changed and review its message.");
        return;
      }
      setEditorStatus("Profile saved.");
      closePreview();
    } catch (error) {
      setEditorStatus(error instanceof Error ? error.message : "Unable to save your profile.");
    } finally {
      setIsEditorSaving(false);
    }
  }

  async function finishActiveEditor() {
    if (!activeEditorSection || isSectionSaving || isAvatarUploading) return;
    if (!isIdentityEditor) {
      closeActiveEditor();
      return;
    }

    setIsSectionSaving(true);
    setSectionStatus("Saving...");
    try {
      const saved = await saveDancerProfileEditor();
      if (!saved) {
        setSectionStatus("Check the fields above and try again.");
        return;
      }
      closeActiveEditor();
    } catch (error) {
      setSectionStatus(error instanceof Error ? error.message : "Unable to save your profile details.");
    } finally {
      setIsSectionSaving(false);
    }
  }

  const closeControl = (
    <button
      data-close-control="" aria-label={isEditor ? "Close profile editor" : "Close profile preview"}
      className="public-profile-close"
      disabled={isPhotoDeleting}
      onClick={closePreview}
      ref={closeRef}
      type="button"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg>
    </button>
  );

  const mediaUploads = (
    <DancerProfileMediaUploads
      onProfileChange={onProfileChange}
      photos={profilePhotoItems}
      videos={uploadedVideos.map((video) => ({ id: video.id, imageUrl: video.posterUrl, status: video.status, videoUrl: video.videoUrl, isPinned: video.isPinned }))}
      onMediaPinned={handleMediaPinned}
      isApproved={isApproved}
      isPublic={isPublic}
      isVideoLoading={isMediaLoading}
      videoError={mediaError}
      onOpen={(section) => {
        if (!isOpen) openPreview();
        openEditorSection(section);
      }}
      onDeleteBusyChange={reportPhotoDeleteBusy}
      onVideoDeleted={(videoId) => setUploadedVideos((current) => current.filter((video) => video.id !== videoId))}
      onPhotoDeleted={(photoId) => onProfileChange?.({
        ...profile,
        dancer_photos: (Array.isArray(profile?.dancer_photos) ? profile.dancer_photos : []).filter((photo: any) => photo.id !== photoId),
        pending_photo_reviews: (Array.isArray(profile?.pending_photo_reviews) ? profile.pending_photo_reviews : []).filter((photo: any) => photo.id !== photoId),
      })}
    />
  );

  return (
    <>
      <button className={buttonClassName} data-action-state={editorStatus === "Profile saved." ? "success" : "idle"} disabled={isPhotoDeleting} onClick={openPreview} ref={triggerRef} type="button">
        {editorStatus === "Profile saved." ? "✓ Profile saved" : buttonLabel}
      </button>
      {isOpen ? (
        <div
          aria-label={isEditor ? "Edit dancer profile" : undefined}
          aria-labelledby={isEditor ? undefined : "dancer-profile-preview-heading"}
          aria-modal="true"
          className={`dancer-profile-preview-overlay${isEditor ? " is-editor" : ""}`}
          data-photo-deleting={isPhotoDeleting}
          ref={overlayRef}
          role="dialog"
        >
          <div
            className={isEditor ? "public-profile-shell dancer-profile-preview-shell" : "public-profile-shell profile-split-layout"}
            data-profile-layout={isEditor ? undefined : "portrait-details"}
          >
            {isEditor ? (
              <header className="profile-titlebar">
                <button
                  aria-label="Adjust avatar crop"
                  disabled={!headerImage}
                  className="dancer-profile-builder-avatar-control"
                  data-profile-editor-trigger="avatar"
                  onClick={() => openEditorSection("avatar")}
                  type="button"
                >
                  <span className={`profile-titlebar-avatar dancer-profile-builder-avatar${headerImage ? " has-photo" : " is-empty"}`}>
                    {headerImage ? <img alt="" src={headerImage} /> : (
                      <svg aria-hidden="true" className="dancer-profile-builder-avatar-camera" viewBox="0 0 24 24">
                        <path d="M4 7h4l2-3h4l2 3h4v13H4z" /><circle cx="12" cy="13" r="3.5" />
                      </svg>
                    )}
                  </span>
                  <small>{headerImage ? "Adjust crop" : "Automatic avatar"}</small>
                </button>
                <div className="profile-titlebar-identity">
                  <div>
                    <button aria-label={name?.trim() || persistedName ? `Edit stage name: ${name?.trim() || persistedName}` : "Add stage name"} className="dancer-profile-builder-identity" data-profile-editor-trigger="stageName" onClick={() => openEditorSection("stageName")} type="button">
                      <span className="dancer-profile-builder-field-copy"><small>Stage name</small><span className="dancer-profile-builder-name" id="dancer-profile-preview-heading">{name?.trim() || persistedName || "Tap to add"}</span></span>
                      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
                    </button>
                  </div>
                  <div className="profile-titlebar-context">
                    <button aria-label={city?.trim() || persistedCity ? `Edit city: ${city?.trim() || persistedCity}` : "Add city"} className="dancer-profile-builder-city" data-profile-editor-trigger="city" onClick={() => openEditorSection("city")} type="button">
                      <span className="dancer-profile-builder-field-copy"><small>City</small><span>{city?.trim() || persistedCity || "Choose city"}</span></span>
                      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>
                    </button>
                  </div>
                </div>
                {closeControl}
              </header>
            ) : (
              <>
                <header className="profile-titlebar">
                  <div className="profile-titlebar-controls">{closeControl}</div>
                </header>
                <div className="profile-portrait-info">
                  <div className="profile-portrait-copy">
                    <div className="profile-titlebar-person">
                      <span className={`profile-titlebar-avatar${headerImage ? " has-photo" : ""}`}>
                        {headerImage ? <img alt="" src={headerImage} /> : previewName.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="profile-titlebar-identity">
                        <h1 id="dancer-profile-preview-heading">{previewName}</h1>
                        <span className="profile-titlebar-city">{previewCity}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
            {isEditor ? mediaUploads : (
              <DancerPhotoCarousel featured prioritizeInitialPhotos trackVideoViews={false} dancerId={typeof profile?.id === "string" ? profile.id : undefined} photos={photos} stageName={previewName} videos={videos} />
            )}
            {!isEditor ? (
              <section className="profile-schedule-section dancer-profile-preview-status" aria-labelledby="dancer-profile-preview-status-heading">
                <div className="profile-section-heading"><div><span className="eyebrow">{isApproved ? "Guest view" : "Private preview"}</span><h2 id="dancer-profile-preview-status-heading">{isApproved ? "Public profile preview" : "Guest profile preview"}</h2></div><span>{approvedPhotos.length} photos · {videos.length} videos</span></div>
                <p>{isMediaLoading ? "Loading your approved profile videos. " : mediaError ? `${mediaError} ` : "Approved photos and videos appear in the media switcher above. "}{isApproved ? isPublic ? "This is how your approved profile appears to guests." : "Your approved profile is currently hidden from guests while you are incognito." : "Your profile stays private until every setup step is complete."}</p>
              </section>
            ) : null}
            {isEditor && activeEditorSection && activeEditorContent ? (
              <div
                className="dancer-profile-editor-modal-backdrop"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget && !isSectionSaving) closeActiveEditor();
                }}
              >
                <section
                  aria-labelledby="dancer-profile-builder-panel-heading"
                  aria-modal="true"
                  className="dancer-profile-builder-panel dancer-profile-editor-modal"
                  data-section={activeEditorSection}
                  id="dancer-profile-builder-panel"
                  role="dialog"
                  tabIndex={-1}
                >
                  <header>
                    <h2 id="dancer-profile-builder-panel-heading">{activeEditorLabel}</h2>
                    <button data-close-control="" aria-label={`Close ${activeEditorLabel} editor`} disabled={isSectionSaving || isAvatarUploading} onClick={closeActiveEditor} type="button"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
                  </header>
                  <div className="dancer-profile-editor-modal-body"><AvatarUploadBusyContext.Provider value={reportAvatarBusy}>{activeEditorContent}</AvatarUploadBusyContext.Provider></div>
                  {(["identity", "stageName", "city", "avatar", "photos", "videos"] as DancerProfileEditorSectionId[]).includes(activeEditorSection) ? (
                    <footer className="dancer-profile-editor-modal-actions">
                      {sectionStatus ? <p role="status" aria-live="polite">{sectionStatus}</p> : <span />}
                      <button aria-busy={isSectionSaving || isAvatarUploading} disabled={isSectionSaving || isAvatarUploading} onClick={() => void finishActiveEditor()} type="button">
                        {isAvatarUploading ? "Please wait..." : isSectionSaving ? "Saving..." : isIdentityEditor ? "Save" : "Done"}
                      </button>
                    </footer>
                  ) : null}
                </section>
              </div>
            ) : null}
            {isEditor && onEditorSave ? (
              <footer className="dancer-profile-editor-footer">
                <p role="status" aria-live="polite">{editorStatus || (builderRequirements?.length ? `Profile essentials: ${completedRequirements}/${builderRequirements.length} complete` : "Save changes when finished")}</p>
                <button aria-busy={isEditorSaving} disabled={isEditorSaving || isPhotoDeleting || !requirementsComplete} onClick={() => void saveEditor()} type="button">
                  {isPhotoDeleting ? "Deleting photo..." : isEditorSaving ? "Saving..." : saveLabel}
                </button>
              </footer>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}


export function DancerOnboardingCommand({
  agreementReviewRequired = false,
  effectiveStatus,
  onProfileChange,
  profile,
  profileMediaContent,
  venueVerificationContent,
}: {
  agreementReviewRequired?: boolean;
  effectiveStatus: string;
  onProfileChange?: (profile: Record<string, unknown>, agreement?: LoadState["agreement"]) => void;
  profile?: LoadState["profile"];
  profileMediaContent: (controls: {
    active: boolean;
    submissionRevision: number;
    onMediaSubmissionChange: (submitted: boolean | null, ready: boolean, venueId?: string) => void;
  }) => ReactNode;
  venueVerificationContent: ReactNode;
}) {
  const [status, setStatus] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [submissionRevision, setSubmissionRevision] = useState(0);
  const [ageVerification, setAgeVerification] = useState<DancerAgeVerification | null>(null);
  const [media, setMedia] = useState<{ submitted: boolean | null; ready: boolean; venueId?: string } | null>(null);
  const onMediaSubmissionChange = useCallback((submitted: boolean | null, ready: boolean, venueId?: string) => {
    setMedia(current => current && current.submitted === submitted && current.ready === ready && current.venueId === venueId
      ? current : { submitted, ready, venueId });
  }, []);
  const previouslySubmitted = effectiveStatus === "pending_review" || effectiveStatus === "approved";
  const renewingAgreement = previouslySubmitted && agreementReviewRequired;
  const mountedRef = useRef(false);
  const profileSubmissionSequenceRef = useRef(0);
  const profileSubmissionAbortRef = useRef<AbortController | null>(null);
  const profileSubmissionInFlightRef = useRef(false);
  const saved = dancerSubmissionMedia(profile);
  const savedRequirements = Boolean(persistedDancerStageName(profile) && String(profile?.city || "").trim()
    && saved.hasMain && saved.count >= MIN_DANCER_ONBOARDING_PHOTOS && saved.videoCount >= MIN_DANCER_ONBOARDING_VIDEOS);
  // Resume from server receipts only. A stored tab or URL cannot unlock verification.
  const submitted = previouslySubmitted && !agreementReviewRequired && savedRequirements && media?.submitted === true;
  const checking = previouslySubmitted && savedRequirements && media?.submitted == null && !editing && !renewingAgreement;
  const ageVerified = ageVerification?.status === "verified";
  const showProfile = !renewingAgreement && !checking && (editing || !submitted);
  const showClub = submitted && !editing && ageVerified;
  const currentStep = showProfile ? 2 : 3;
  const helpContext = showProfile ? "setup-profile" : dancerSetupHelpContext(showClub ? "dancer-onboarding-nfc" : renewingAgreement ? "dancer-profile-media" : "dancer-onboarding-age", renewingAgreement);
  useDashboardHelpArea(helpContext);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      profileSubmissionSequenceRef.current += 1;
      profileSubmissionAbortRef.current?.abort();
      profileSubmissionAbortRef.current = null;
      profileSubmissionInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    const revealProfile = () => {
      if (/^#dancer-.*(?:photo|video|media|details|share|visibility)/.test(window.location.hash)) setEditing(true);
      else if (["#dancer-onboarding-age", "#dancer-onboarding-nfc"].includes(window.location.hash)) setEditing(false);
    };
    revealProfile();
    window.addEventListener("hashchange", revealProfile);
    return () => window.removeEventListener("hashchange", revealProfile);
  }, []);

  useEffect(() => {
    if (!submitted || editing) setAgeVerification(null);
  }, [submitted, editing]);

  function focusSetup() {
    window.requestAnimationFrame(() => {
      if (!mountedRef.current) return;
      const title = document.getElementById("dancer-onboarding-heading");
      title?.scrollIntoView({ behavior: "smooth", block: "start" });
      title?.focus({ preventScroll: true });
    });
  }

  function beginProfileSubmissionAction() {
    if (!mountedRef.current || profileSubmissionInFlightRef.current) return null;
    profileSubmissionInFlightRef.current = true;
    const requestId = ++profileSubmissionSequenceRef.current;
    profileSubmissionAbortRef.current?.abort();
    const controller = new AbortController();
    profileSubmissionAbortRef.current = controller;
    return { requestId, controller };
  }

  function isCurrentProfileSubmissionAction(requestId: number, controller: AbortController) {
    return mountedRef.current && !controller.signal.aborted && requestId === profileSubmissionSequenceRef.current;
  }

  function finishProfileSubmissionAction(requestId: number) {
    if (requestId !== profileSubmissionSequenceRef.current) return false;
    profileSubmissionAbortRef.current = null;
    profileSubmissionInFlightRef.current = false;
    return mountedRef.current;
  }

  async function submitProfile(agreement: DancerProfileAgreementInput) {
    if (!renewingAgreement && (!showProfile || !media?.ready)) return;
    const session = readSession();
    if (!session?.accessToken || !session.account?.id || session.account.role !== "dancer") {
      setStatus("Sign in again before submitting your profile.");
      return;
    }
    const action = beginProfileSubmissionAction();
    if (!action) return;
    const { requestId, controller } = action;
    setIsSubmitting(true);
    const owner = session.account.id;
    function assertCurrent() {
      const account = readSession()?.account;
      if (!isCurrentProfileSubmissionAction(requestId, controller) || account?.id !== owner || account.role !== "dancer") {
        throw new Error("Your account changed. Sign in again to continue.");
      }
    }
    setStatus("");
    try {
      if (renewingAgreement) {
        const data = await requestDashboardJson("/api/dancer/agreement", {
          method: "POST", expectedRole: "dancer", timeoutMs: 15000,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(agreement), signal: controller.signal,
        });
        if (!isCurrentProfileSubmissionAction(requestId, controller)) return;
        assertCurrent();
        if (data.agreement?.accepted !== true || data.agreement.version !== DANCER_AGREEMENT_VERSION) {
          throw new Error("Your agreement acceptance was not confirmed. Please try again.");
        }
        setStatus("Agreement saved.");
        window.dispatchEvent(new Event("mydancr:dancer-agreement-saved"));
        return;
      }
      if (!await saveDancerProfileEditor()) throw new Error("Check your stage name and city, then try again.");
      assertCurrent();
      // A partial save can be retried without sending the same media twice.
      const batchOptions = {
        expectedRole: "dancer" as const, signal: controller.signal, timeoutMs: 25000,
        headers: { "content-type": "application/json", ...(media?.venueId ? { "x-dancer-media-venue": media.venueId } : {}) },
      };
      const readMedia = () => requestDashboardJson("/api/media-batches", { ...batchOptions, cache: "no-store" });
      let batch = await readMedia();
      assertCurrent();
      if (!batch.onboardingMedia?.ready || batch.processingCount > 0) {
        throw new Error("Check your required uploads and wait for processing to finish.");
      }
      if (batch.draftCount > 0) {
        await requestDashboardJson("/api/media-batches", { ...batchOptions, method: "POST", body: JSON.stringify({ action: "submit" }) });
        assertCurrent();
        batch = await readMedia();
        assertCurrent();
        window.dispatchEvent(new Event("mydancr:dancer-media-changed"));
      }
      if (batch.onboardingMedia?.submitted !== true || batch.processingCount > 0 || batch.draftCount > 0) {
        throw new Error("We couldn’t confirm all your uploads. Check your media and try again.");
      }
      const data = await requestDancerProfileJson({
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ submitForReview: true, ...agreement }),
        fallbackMessage: "Unable to submit profile.",
        signal: controller.signal,
      });
      if (!isCurrentProfileSubmissionAction(requestId, controller)) return;
      assertCurrent();
      if (!data.profile || data.profile.id !== profile?.id) throw new Error("Unable to submit profile.");
      const confirmedStatus = effectiveDancerProfileStatus(data.profile);
      if (confirmedStatus !== "pending_review" && confirmedStatus !== "approved") {
        throw new Error("Your profile submission was not confirmed. Please try again.");
      }
      // Keep the dashboard mounted when the save already returned the current receipt.
      const receipt = data.agreement;
      if (receipt?.accepted === true && receipt.version === DANCER_AGREEMENT_VERSION && confirmedStatus === "pending_review") {
        onProfileChange?.(data.profile, receipt);
      } else {
        window.dispatchEvent(new Event("mydancr:dancer-agreement-saved"));
      }
      setMedia(null);
      setSubmissionRevision(value => value + 1);
      setEditing(false);
      if (/^#dancer-.*(?:photo|video|media|details|share|visibility)/.test(window.location.hash)) {
        window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      }
      setStatus("");
      focusSetup();
    } catch (error) {
      if (isCurrentProfileSubmissionAction(requestId, controller)) {
        setStatus(error instanceof Error ? error.message : "Unable to submit profile.");
      }
    } finally {
      if (finishProfileSubmissionAction(requestId)) setIsSubmitting(false);
    }
  }

  const heading = renewingAgreement ? "Dancer Agreement" : checking ? "Checking your profile…"
    : showClub ? "Profile setup complete" : showProfile ? "Build your profile" : "Verify your identity";
  const agreementForm = <div className="dancer-onboarding-agreement" id="dancer-onboarding-agreement">
    <DancerProfileAgreementReview key={String(profile?.id)} profileId={String(profile?.id)} busy={isSubmitting}
      disabled={!renewingAgreement && !media?.ready} onSubmit={submitProfile}
      submitLabel={renewingAgreement ? "Save agreement" : "Save & continue"} />
    <p className="dancer-onboarding-announcement" id="dancer-onboarding-agreement-status" role="status" aria-live="polite">{status}</p>
  </div>;
  return (
    <section className="dancer-onboarding-command" aria-labelledby="dancer-onboarding-heading" data-guided-signup="">
      <div className="dancer-onboarding-command-head">
        {!renewingAgreement && !checking && !showClub && <span className="eyebrow">Step {currentStep} of 3</span>}
        <h2 id="dancer-onboarding-heading" tabIndex={-1}>{heading}</h2>
        {!renewingAgreement && !checking && <div className="dancer-onboarding-progress-track" role="progressbar" aria-label="Dancer signup"
          aria-valuemin={1} aria-valuemax={3} aria-valuenow={currentStep} aria-valuetext={showClub ? "Setup complete" : `Step ${currentStep} of 3 · ${heading}`}>
          {[1, 2, 3].map(step => <span key={step} className={showClub || step < currentStep ? "is-complete" : step === currentStep ? "is-current" : ""}>
            {!showClub && step === currentStep ? <SamsungBrandFill /> : null}
          </span>)}
        </div>}
      </div>
      <DashboardHelpArea context={helpContext} active>
        {renewingAgreement ? <>
          <p>Review the updated agreement. Your saved profile and verification stay in place.</p>
          {agreementForm}
        </> : <>
          <div id="dancer-profile-media" hidden={!showProfile}>
            <fieldset className="dancer-setup-fields" disabled={isSubmitting} id="dancer-profile-media-panel">
              {profileMediaContent({ active: showProfile, submissionRevision, onMediaSubmissionChange })}
            </fieldset>
            {showProfile && agreementForm}
          </div>
          {submitted && !editing && <>
            <div id="dancer-onboarding-age" hidden={showClub}>
              <DancerAgeVerificationGate profileSubmitted={submitted} onVerificationChange={setAgeVerification} helpContext="setup-age">
                {null}
              </DancerAgeVerificationGate>
            </div>
            {showClub && <div id="dancer-onboarding-nfc">{venueVerificationContent}</div>}
            <button type="button" className="dancer-setup-edit" onClick={() => { setEditing(true); setStatus(""); focusSetup(); }}>Edit profile</button>
          </>}
        </>}
      </DashboardHelpArea>
    </section>
  );
}


function persistedStageNameAndCity(profile?: LoadState["profile"]) {
  return Boolean(persistedDancerStageName(profile) && String(profile?.city || "").trim());
}


export function DancerOnboardingProfileMediaWorkspace({
  avatarContent,
  draftIdentity,
  identityContent,
  photoContent,
  mainPhotoContent,
  profile,
  profileReady,
  videoContent,
}: {
  avatarContent: ReactNode;
  draftIdentity: DancerIdentityDraft;
  identityContent: (field?: keyof DancerIdentityDraft) => ReactNode;
  photoContent: ReactNode;
  mainPhotoContent?: ReactNode;
  profile?: LoadState["profile"];
  profileReady: boolean;
  videoContent: ReactNode;
}) {
  const persistedStageName = persistedDancerStageName(profile);
  const persistedCity = String(profile?.city || "").trim();
  const pendingAvatar = profile?.pending_avatar_review as Record<string, unknown> | undefined;
  const avatarUrl = String(profile?.avatarPhotoUrl || "").trim();
  const draftChanged = draftIdentity.stageName.trim() !== persistedStageName
    || draftIdentity.city.trim() !== persistedCity;
  const avatarState: DancerStepOneItemState = pendingAvatar
    ? "checking"
    : avatarUrl
      ? "complete"
      : "missing";
  const [videosOpened, setVideosOpened] = useState(false);
  const [hasStoredDraft, setHasStoredDraft] = useState<boolean | null>(null);
  const refreshDraftStatus = useCallback(() => {
    try {
      const profileId = String(profile?.id || "profile");
      setHasStoredDraft(Boolean(
        window.localStorage.getItem(`mydancr:dancer-profile-draft:${profileId}`),
      ));
    } catch {
      setHasStoredDraft(false);
    }
  }, [profile?.id]);
  useEffect(() => {
    refreshDraftStatus();
  }, [draftIdentity, profile, refreshDraftStatus]);
  const hasUnsavedChanges = draftChanged || hasStoredDraft === true;
  const profileIsSaved = Boolean(persistedStageName && persistedCity) && hasStoredDraft === false && !hasUnsavedChanges;

  return (
    <div className="dancer-onboarding-profile-workspace">
      <article className="dancer-profile-editor-launch-card" data-ready={profileReady} aria-labelledby="dancer-profile-setup-launch-heading">
        <span>
          <span className="dancer-profile-setup-heading">
            <strong id="dancer-profile-setup-launch-heading">Profile details</strong>
            <span className={`dancer-profile-save-indicator${hasUnsavedChanges ? " is-unsaved" : ""}`} role="status" aria-live="polite" aria-atomic="true">
              {hasUnsavedChanges ? "Unsaved changes" : profileIsSaved ? <><span aria-hidden="true">✓</span> Profile saved</> : null}
            </span>
          </span>
          <small>{persistedStageName && persistedCity ? `${persistedStageName} · ${persistedCity}` : "Add your stage name and city."}</small>
        </span>
        <DancerIdentityEditor key={String(profile?.id || "profile")} onClose={refreshDraftStatus}>
          {identityContent()}
        </DancerIdentityEditor>
      </article>
      {mainPhotoContent}
      <details className="dancer-setup-extra">
        <summary>Avatar <small>{avatarState === "complete" ? "✓ Saved" : "Automatic"}</small></summary>
        {avatarContent}
      </details>
      <details className="dancer-setup-extra">
        <summary>More photos <small>3 approved photos required. More photos are optional.</small></summary>
        {photoContent}
      </details>
      <details className="dancer-setup-extra" onToggle={event => { if (event.currentTarget.open) setVideosOpened(true); }}>
        <summary>Videos <small>1 approved video required · 1–30 seconds. More videos are optional.</small></summary>
        {videosOpened ? videoContent : null}
      </details>
    </div>
  );
}
