"use client";

import { confirmDashboardAction } from "../components/dashboard-dialog";
import { useEffect, useRef, useState } from "react";
import { dancerPhotoItemsFromProfile } from "./DancerPhotoPanel";
import type { LoadState } from "./dashboard-types";
import { mediaClubRejection, mediaLibraryStatus, mediaLibraryStatusLabel, onboardingSubmissionLabel, selectedClubMediaRows, type ClubMediaState, type ClubMediaStatus } from "@/src/lib/dancr/club-media-status";
import { dancerMainPhotoSelection } from "./dancer-main-photo-selection";
import { uploadMainProfilePhoto } from "./main-profile-photo-upload";
import DancerMediaPreparationProgress from "./DancerMediaPreparationProgress";
import { isMediaProcessing } from "./media-preparation-progress";
import { mediaUploadError } from "./media-upload-feedback";
import { DancerUploadsSavedNotice, usePendingUploadNotice } from "./DancerUploadFeedback";
import DancerSavedPhotoCrop from "./DancerSavedPhotoCrop";
import DancerChooseMainPhoto from "./DancerChooseMainPhoto";
import DancerPhotoControls from "./DancerPhotoControls";
import DancerPhotoPreview from "./DancerPhotoPreview";
import DancerMediaRetryButton from "./DancerMediaRetryButton";
import DancerMediaUploadRules from "./DancerMediaUploadRules";
import { isAwaitingClubApproval, mediaRejectionLabel, mediaReviewLabel } from "@/src/lib/dancr/media-review-label";
import { readSession, requestDancerPhotosJson, requestDancerProfileJson } from "./dashboard-session";
import "../../public/dancer-main-photo.css";
import "./dancer-upload-queue.css";

export function DancerMainPhotoPanel({ inline = false, onboarding = false, profile, onProfileChange, onBusyChange, showRules = true, clubStatuses = [], clubMedia }: {
  inline?: boolean;
  onboarding?: boolean;
  clubMedia?: ClubMediaState;
  clubStatuses?: ClubMediaStatus[];
  showRules?: boolean;
  onBusyChange?: (busy: boolean) => void;
  profile?: LoadState["profile"];
  onProfileChange?: (profile: Record<string, unknown>) => void;
}) {
  const { photos, main, pendingPhoto, displayed, unavailable } = dancerMainPhotoSelection(dancerPhotoItemsFromProfile(profile), clubMedia);
  const clubScoped = Boolean(clubMedia?.filterToClub);
  const hasSubmissionState = clubScoped || Boolean(clubMedia?.submissionDrafts);
  const clubRejection = mediaClubRejection(clubScoped ? selectedClubMediaRows(clubMedia) : clubStatuses, displayed?.id);
  const pending = Boolean(pendingPhoto);
  const awaitingClubApproval = Boolean(!clubRejection && pendingPhoto && (hasSubmissionState
    ? mediaLibraryStatus(pendingPhoto, clubMedia, "photo") === "pending"
    : isAwaitingClubApproval(pendingPhoto.status, pendingPhoto.moderationStatus)));
  const approvedChoices = photos.filter(photo => photo.status === "approved" && photo.id !== main?.id
    && (!clubScoped || mediaLibraryStatus(photo, clubMedia, "photo") === "approved"));
  const reviewDelayed = Boolean(pendingPhoto && mediaReviewLabel(pendingPhoto.status, pendingPhoto.moderationStatus) === "Review delayed");
  const pendingReviewId = (Array.isArray(profile?.pending_photo_reviews) ? profile.pending_photo_reviews : []).some((review: Record<string, unknown>) => review.id === pendingPhoto?.id) ? pendingPhoto?.id : undefined;
  const [busy, setBusy] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [status, setStatus] = useState("");
  const [retry, setRetry] = useState(false);
  const [editRequested, setEditRequested] = useState(0);
  const action = useRef<AbortController | null>(null);
  const cancelRequested = useRef(false);
  const uploadReceived = useRef(false);
  const selection = useRef<{ file: File; uploadKey: string; replacementPhotoId?: string; pendingReviewId?: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  usePendingUploadNotice("main", Boolean(selection.current) || busy || cropping);

  useEffect(() => () => { action.current?.abort(); selection.current = null; }, []);

  useEffect(() => { onBusyChange?.(busy || cropping); return () => onBusyChange?.(false); }, [busy, cropping, onBusyChange]);

  async function upload() {
    if (action.current || !selection.current || unavailable) return;
    const controller = new AbortController();
    action.current = controller;
    cancelRequested.current = false; uploadReceived.current = false;
    setBusy(true); setRetry(false); setStatus("Uploading");
    try {
      const result = await uploadMainProfilePhoto(selection.current.file, {
        ...selection.current, signal: controller.signal,
        isCanceled: () => cancelRequested.current,
        onUploadStart: () => { if (!controller.signal.aborted) setStatus("Uploading"); },
        onUploadProgress: percent => {
          if (controller.signal.aborted || action.current !== controller) return;
          if (percent === 100) uploadReceived.current = true;
          if (!cancelRequested.current) setStatus("Uploading");
        },
      });
      if (controller.signal.aborted) return;
      selection.current = null;
      if (!result) { setStatus("Crop canceled. Your main photo hasn’t changed."); return; }
      if (result.profile) onProfileChange?.(result.profile);
      const message = result.decision === "canceled" ? "Upload canceled." : result.decision === "rejected" ? mediaRejectionLabel("photo") : "";
      setStatus([message, result.replacementWarning, result.refreshFailed ? "Photo uploaded. Reload the dashboard to see its latest status." : ""].filter(Boolean).join(" "));
    } catch (error) {
      if (controller.signal.aborted) return;
      if (cancelRequested.current || error instanceof Error && error.name === "AbortError") selection.current = null;
      else setRetry(true);
      setStatus(mediaUploadError(error, "photo"));
    } finally {
      if (!controller.signal.aborted) { action.current = null; setBusy(false); }
    }
  }

  function choose(file?: File) {
    if (!file || action.current || cropping || awaitingClubApproval || unavailable) return;
    selection.current = null;
    setRetry(false);
    if (!file.size || file.size > 25 * 1024 * 1024 || (!file.type.startsWith("image/") && !/\.(heic|heif)$/i.test(file.name))) {
      setStatus("Choose a JPEG, PNG, WebP, HEIC, or HEIF photo up to 25 MB.");
      return;
    }
    selection.current = { file, uploadKey: crypto.randomUUID(), replacementPhotoId: main?.id || (pendingReviewId ? undefined : pendingPhoto?.id), pendingReviewId };
    void upload();
  }

  function cancelUpload() {
    cancelRequested.current = true;
    if (uploadReceived.current) { setStatus("Canceling…"); return; }
    action.current?.abort(); action.current = null; selection.current = null;
    setBusy(false); setRetry(false); setStatus("Upload canceled.");
  }

  async function remove(cancelPending = false) {
    if (!displayed || action.current || cropping || unavailable) return;
    const message = photoState === "draft" ? "Remove this main photo? It hasn’t been submitted for approval."
      : pending ? main ? "Remove this pending main photo? Your approved photo will stay in use." : "Remove this pending main photo?"
      : "Remove your main photo? An approved main photo is required to complete your profile.";
    if (!cancelPending && !await confirmDashboardAction(message, "Remove photo", true)) return;
    const owner = readSession()?.account?.id;
    if (!owner) { setStatus("Sign in again to remove your photo."); return; }
    const controller = new AbortController();
    action.current = controller;
    selection.current = null; setRetry(false); setBusy(true); setStatus("Removing photo…");
    const current = () => !controller.signal.aborted && readSession()?.account?.id === owner;
    try {
      await requestDancerPhotosJson({ method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ photoId: displayed.id }), signal: controller.signal });
      if (!current()) return;
      onProfileChange?.({ ...profile,
        dancer_photos: (Array.isArray(profile?.dancer_photos) ? profile.dancer_photos : []).filter((photo: Record<string, unknown>) => photo.id !== displayed.id),
        pending_photo_reviews: (Array.isArray(profile?.pending_photo_reviews) ? profile.pending_photo_reviews : []).filter((photo: Record<string, unknown>) => photo.id !== displayed.id),
      });
      const refreshed = await requestDancerProfileJson({ cache: "no-store", signal: controller.signal });
      if (!current()) return;
      if (!refreshed.profile) throw new Error("Photo removed. Reload to see the latest status.");
      onProfileChange?.(refreshed.profile); setStatus("");
    } catch (error) {
      if (current()) setStatus(error instanceof Error ? error.message : "Unable to remove your photo. Try again.");
    } finally {
      if (!controller.signal.aborted) { action.current = null; setBusy(false); }
    }
  }

  const activeUpload = busy && Boolean(selection.current);
  const processing = Boolean(pendingPhoto && isMediaProcessing(pendingPhoto));
  const showProgress = !cancelRequested.current && (activeUpload || !busy && !retry && !reviewDelayed && !clubRejection && processing);
  const needsAttention = !busy && (Boolean(clubRejection) || retry || reviewDelayed);
  const libraryState = displayed && (hasSubmissionState || onboarding) ? mediaLibraryStatus(displayed, clubMedia, "photo") : null;
  const photoState = libraryState ?? displayed?.status ?? "required";
  const setupLabel = onboarding && libraryState ? onboardingSubmissionLabel(libraryState, clubMedia) : null;
  const photoLabel = unavailable ? clubMedia?.loading ? "Loading club media…" : clubMedia?.error ? "Club media unavailable. Try again shortly." : "Choose a club to manage your main photo"
    : showProgress ? "Uploading…" : !displayed ? "Required"
    : reviewDelayed && !clubRejection ? "Review delayed"
    : inline && photoState === "draft" ? "Ready for review"
    : setupLabel ?? (hasSubmissionState ? mediaLibraryStatusLabel(displayed, clubMedia, "photo") : mediaReviewLabel(displayed.status, displayed.moderationStatus));
  const displayState = busy || showProgress ? "uploading" : unavailable ? "unknown" : clubRejection ? "rejected"
    : reviewDelayed ? "delayed" : setupLabel === "Checking…" ? "checking" : photoState;
  const directActions = onboarding || inline;
  const previewLabel = onboarding || clubScoped ? `Main photo · ${photoLabel}` : pending ? "Main photo awaiting review" : "Current main profile photo";
  const pendingLabel = onboarding ? previewLabel : "Main photo awaiting final approval";
  const cropControl = displayed?.status === "approved" ? <DancerSavedPhotoCrop key={displayed.id} photo={displayed}
    disabled={busy || pending} onBusyChange={setCropping} onProfileChange={onProfileChange} /> : null;
  const cancelControl = activeUpload ? <button data-dancr-action="tertiary" type="button" disabled={cancelRequested.current} onClick={cancelUpload}>{cancelRequested.current ? "Canceling…" : "Cancel"}</button> : null;

  return <section className="dancer-main-photo-panel" aria-label="Main profile photo" aria-busy={busy || cropping}>
    <button className="dancer-main-photo-preview dancer-photo-edit-target dancer-photo-preview-surface" data-empty={!displayed} data-needs-attention={needsAttention || undefined} type="button" disabled={busy || cropping || awaitingClubApproval || unavailable}
      aria-label={awaitingClubApproval ? pendingLabel : !displayed ? "Add main photo" : directActions ? "Replace main photo" : "Edit main photo"}
      onClick={() => displayed && !directActions ? setEditRequested(value => value + 1) : input.current?.click()}>
      {displayed?.imageUrl ? <DancerPhotoPreview src={displayed.imageUrl} alt={previewLabel} /> : pending ? <span>{onboarding ? "Main photo" : "Main photo awaiting review"}</span> : <span className="dancer-main-photo-placeholder">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 7h3l1.5-2h5L16 7h3a2 2 0 0 1 2 2v10H3V9a2 2 0 0 1 2-2Z" /><circle cx="12" cy="13" r="3" /></svg>
        <span>Add main photo</span>
      </span>}
    </button>
    <div className="dancer-main-photo-copy">
      <h3>Main photo</h3>
      <p>Shown on your dancer card and profile. Your avatar is created automatically.</p>
      {showProgress ? <DancerMediaPreparationProgress key={busy && selection.current ? selection.current.uploadKey : displayed?.id}
        label="Main photo" showLabel={false} className="dancer-upload-overall" /> : null}
      <strong className="dancer-main-photo-state" role="status" aria-live="polite" data-needs-attention={needsAttention || undefined}
        data-state={busy ? "pending" : clubRejection ? "rejected" : photoState} data-media-status={displayState}>
        {showProgress ? "Uploading…" : busy ? ["Removing photo…", "Canceling…"].includes(status) ? status : "Uploading…" : clubRejection || photoLabel}
      </strong>
      {clubRejection ? <small className="dancer-media-rejection-help">Choose a different main photo for this club. Your avatar updates automatically.</small> : null}
      <DancerUploadsSavedNotice saved={Boolean(!onboarding && !showProgress && !clubScoped && photoState !== "draft" && !clubRejection && pendingPhoto && !reviewDelayed && !busy && !cropping && !retry)} />
      {!onboarding && photoState === "draft" && !showProgress ? <p className="dancer-main-photo-batch-hint">Saved. Submit with your other media.</p> : null}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" aria-label="Upload main profile photo" hidden disabled={busy || cropping || awaitingClubApproval || unavailable} onChange={event => { choose(event.target.files?.[0]); event.target.value = ""; }} />
      {directActions ? <div className="dancer-main-photo-actions">
        {cancelControl ?? (displayed && <>
          {!awaitingClubApproval && <>
            <button type="button" className="dancer-setup-replace-photo" disabled={busy || cropping || unavailable} onClick={() => input.current?.click()}>Replace photo</button>
            {cropControl}
          </>}
          <button type="button" className="dancer-setup-remove-photo" disabled={busy || cropping || unavailable} onClick={() => void remove()}>Remove photo</button>
        </>)}
      </div> : <div className="dancer-main-photo-actions">
        {cancelControl ?? (pending && !clubScoped && !awaitingClubApproval && !clubRejection ? <button data-dancr-action="danger" type="button" disabled={busy || cropping} onClick={() => void remove(true)}>Remove photo</button> : null)}
        {awaitingClubApproval ? <button data-dancr-action="danger" type="button" aria-label="Remove pending main photo" disabled={busy || cropping} onClick={() => void remove()}>Remove</button> : <DancerPhotoControls label="main photo" compact={!clubScoped} hidden={!displayed && !clubScoped} openRequested={editRequested} disabled={busy || cropping || unavailable} primary={
          <button type="button" aria-label={pending ? "Replace main photo" : displayed ? "Change main photo" : "Add main photo"} disabled={busy || cropping || unavailable} onClick={() => input.current?.click()}>{busy ? "Updating…" : pending ? "Replace" : displayed ? "Change" : "Add"}</button>
        }>
          {displayed ? <>
            {cropControl}
            <button data-dancr-action="danger" type="button" disabled={busy || cropping} onClick={() => void remove()}>{photoState === "draft" ? "Remove photo" : pending ? "Remove pending photo" : "Remove main photo"}</button>
          </> : null}
        </DancerPhotoControls>}
      </div>}
      {!pending && approvedChoices.length > 0 ? <details className="dancer-saved-photo-picker" open={!main}>
        <summary>Choose an approved main photo</summary>
        <div className="dancer-saved-photo-choices">
          {approvedChoices.map((photo, index) => <DancerChooseMainPhoto
            key={photo.id} photo={photo} mainPhotoId={main?.id} disabled={busy || cropping}
            onBusyChange={setCropping} onProfileChange={onProfileChange} label={`Use approved photo ${index + 1} as main photo`}
            thumbnail={<img src={photo.imageUrl} alt={`Approved photo ${index + 1}`} />} />)}
        </div>
      </details> : null}
      {retry && !awaitingClubApproval ? <button type="button" disabled={busy} onClick={() => void upload()}>Retry main photo upload</button> : null}
      {pendingPhoto && reviewDelayed ? <DancerMediaRetryButton id={pendingPhoto.id} kind="photo" status={pendingPhoto.status} moderationStatus={pendingPhoto.moderationStatus}
        disabled={busy || cropping} onBusyChange={setBusy} onRetried={({ profile }) => { if (profile) onProfileChange?.(profile); }} /> : null}
      <p className="dancer-main-photo-status" role="status" aria-live="polite">{busy ? "" : status}</p>
    </div>
    {showRules ? <DancerMediaUploadRules kind="photo" /> : null}
  </section>;
}
