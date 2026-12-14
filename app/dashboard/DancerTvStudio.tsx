"use client";
import { confirmDashboardAction } from "../components/dashboard-dialog";
import { subscribeDancerMediaStatus } from "./dancer-media-status";

import StableVideo from "../components/StableVideo";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { homeDiscoveryHref } from "@/src/lib/dancr/navigation";
import { dancerDashboardProfileHref } from "@/src/lib/dancr/safe-return-path";
import { MAX_DANCER_PROFILE_VIDEOS } from "@/src/lib/dancr/media-limits";
import { isAwaitingClubApproval, mediaRejectionLabel, mediaReviewExplanation, mediaReviewLabel, videoReviewStatus } from "@/src/lib/dancr/media-review-label";
import DancerMediaRetryButton from "./DancerMediaRetryButton";
import DancerMediaUploadRules from "./DancerMediaUploadRules";
import DancerUploadDisclosure from "./DancerUploadDisclosure";
import { uploadResumableVideo } from "./resumable-video-upload";
import { createVideoUploadTiming, type VideoTransfer } from "@/src/lib/dancr/video-upload-timing";
import { createMediaUploadCancellation } from "./media-upload-cancellation";
import { MEDIA_UPLOAD_CONCURRENCY, runMediaUploadBatch } from "./media-upload-batch";
import DancerVideoPreviews from "./DancerVideoPreviews";
import DancerVideoPreview from "./DancerVideoPreview";
import DancerPendingMediaGrid from "./DancerPendingMediaGrid";
import DancerUploadGrid from "./DancerUploadGrid";
import { isVideoProcessingStalled } from "@/src/lib/dancr/video-processing-state";
import DancerRejectedUploadNotice from "./DancerRejectedUploadNotice";
import DancerMediaPinButton from "./DancerMediaPinButton";
import {
  readDashboardAccessToken,
  readDancerMediaEditorVenue,
  requestDancerMediaPin,
  requestDancerTvVideoJson,
  requestDancerTvVideosJson,
} from "./dashboard-session";
import {
  announceDancerProfileVideosChanged,
} from "./dancer-profile-media-sync";
import { cropProfileVideo } from "./profile-video-crop";
import type { VideoUploadEdit } from "@/src/lib/dancr/video-upload-edit-policy";
import { VIDEO_UPLOAD_MAX_SECONDS, VIDEO_UPLOAD_MAX_BYTES } from "@/src/lib/dancr/video-upload-edit-policy";
import { mediaBatchSummary, mediaUploadError } from "./media-upload-feedback";
import { DancerUploadProgress, DancerUploadSummary, usePendingUploadNotice } from "./DancerUploadFeedback";
import "./dancer-upload-queue.css";

type Workspace = {
  profile: {
    id: string;
    stageName: string;
    slug: string;
  };
  profileEligible: boolean;
  profileVisible: boolean;
  maxVideos: number;
  remainingVideoSlots: number;
  videos: ManagedVideo[];
  removedVideoIds?: string[];
};

type ManagedVideo = {
  id: string;
  isPinned?: boolean;
  createdAt?: string;
  videoUrl: string;
  posterUrl?: string | null;
  status: string;
  reviewNotes?: string | null;
  clubReviewedAt?: string | null;
  moderationDetails?: { fileChecksPassed?: boolean };
  uploadValidationPending?: boolean;
  moderationDecision?: "approved" | "review" | "rejected" | null;
  moderationReasonCodes?: string[];
  moderationFrameCount?: number;
  moderationStartedAt?: string | null;
  submittedAt?: string | null;
  publishedAt?: string | null;
  expiresAt?: string | null;
  metrics?: Record<string, number>;
};

type QueuedVideo = {
  id: string;
  uploadId: string;
  editorVenueId?: string | null;
  file: File;
  previewUrl: string;
  source: "library" | "camera";
  stage: "queued" | "validating" | "uploading" | "checking" | "submitted" | "failed" | "rejected";
  progress: number;
  error?: string;
  edit?: VideoUploadEdit;
  reservationRequested?: boolean;
  replaces?: { videoId?: string; queueId?: string };
};

function videoPreparationState(video: ManagedVideo) {
  const status = video.status === "submitted" && video.uploadValidationPending ? "moderating" : video.status;
  return {
    status,
    moderationStatus: isVideoProcessingStalled({ ...video, status }) ? "moderation_error"
      : videoReviewStatus(status, video.moderationDecision, video.clubReviewedAt, video.moderationDetails?.fileChecksPassed),
  };
}

export default function DancerTvStudio({ embedded = false, uploadOnly = false, onboarding = false, onBusyChange }: {
  embedded?: boolean; uploadOnly?: boolean; onboarding?: boolean; onBusyChange?: (busy: boolean) => void;
}) {
  const inlineLibrary = uploadOnly || onboarding;
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [queuedVideos, setQueuedVideos] = useState<QueuedVideo[]>([]);
  const [uploadBatchIds, setUploadBatchIds] = useState<string[]>([]);
  const [savedUploadIds, setSavedUploadIds] = useState<Set<string>>(() => new Set());
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [status, setStatus] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cancelingUploads, setCancelingUploads] = useState(false);
  const [cancelingIds, setCancelingIds] = useState<Set<string>>(() => new Set());
  const uploadCancellationRef = useRef<ReturnType<typeof createMediaUploadCancellation> | null>(null);
  const [removingId, setRemovingId] = useState("");
  const [pinningId, setPinningId] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [replacement, setReplacement] = useState<QueuedVideo["replaces"]>();
  const [replacementWarning, setReplacementWarning] = useState("");
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const consentInputRef = useRef<HTMLInputElement>(null);
  const rightsInputRef = useRef<HTMLInputElement>(null);
  const queuedPreviewUrlsRef = useRef<Set<string>>(new Set());
  const workspaceRequestIdRef = useRef(0);
  const workspaceAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);
  const maxVideos = workspace?.maxVideos || MAX_DANCER_PROFILE_VIDEOS;
  const currentVideoCount = workspace?.videos.length || 0;
  const atVideoLimit = currentVideoCount >= maxVideos;
  const videoPermissionsConfirmed = consentConfirmed && rightsConfirmed;
  const hasProcessingVideos = workspace?.videos.some((video) => (
    video.status === "uploading" || video.status === "moderating"
  )) || false;
  const hasReviewVideos = queuedVideos.some(item => item.stage === "submitted" && !workspace?.videos.some(video => video.id === item.uploadId))
    || workspace?.videos.some((video) => video.status === "submitted") || false;

  useEffect(() => {
    setQueuedVideos(current => current.filter(item => {
      if (!workspace?.removedVideoIds?.includes(item.uploadId) && (item.stage !== "submitted" ||
        !workspace?.videos.some(video => video.id === item.uploadId && ["approved", "removed", "hidden", "expired"].includes(video.status)))) return true;
      queuedPreviewUrlsRef.current.delete(item.previewUrl);
      URL.revokeObjectURL(item.previewUrl);
      return false;
    }));
  }, [workspace]);

  const loadWorkspace = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!mountedRef.current || actionInFlightRef.current) return false;
    const requestId = ++workspaceRequestIdRef.current;
    workspaceAbortRef.current?.abort();
    const controller = new AbortController();
    workspaceAbortRef.current = controller;
    if (!readDashboardAccessToken("dancer")) {
      if (!silent) {
        setStatus("Sign in as a dancer to manage MyDancr TV.");
        setIsLoading(false);
      }
      if (requestId === workspaceRequestIdRef.current) workspaceAbortRef.current = null;
      return false;
    }
    if (!silent) setIsLoading(true);
    try {
      const data = await requestDancerTvVideosJson({
        cache: "no-store",
        signal: controller.signal,
        fallbackMessage: "Unable to load MyDancr TV Studio.",
      });
      if (!mountedRef.current || requestId !== workspaceRequestIdRef.current) return false;
      setWorkspace(data);
      return true;
    } catch (error) {
      if (!mountedRef.current || requestId !== workspaceRequestIdRef.current || (error instanceof DOMException && error.name === "AbortError")) return false;
      if (!silent) {
        setStatus(error instanceof Error ? error.message : "Unable to load MyDancr TV Studio.");
      }
      return false;
    } finally {
      if (requestId === workspaceRequestIdRef.current) {
        workspaceAbortRef.current = null;
        if (mountedRef.current && !silent) setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const queuedPreviewUrls = queuedPreviewUrlsRef.current;
    mountedRef.current = true;
    void loadWorkspace();
    return () => {
      mountedRef.current = false;
      workspaceRequestIdRef.current += 1;
      workspaceAbortRef.current?.abort();
      workspaceAbortRef.current = null;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionAbortRef.current = null;
      actionInFlightRef.current = false;
      queuedPreviewUrls.forEach((previewUrl) => URL.revokeObjectURL(previewUrl));
      queuedPreviewUrls.clear();
    };
  }, [loadWorkspace]);

  useEffect(() => {
    if (!hasProcessingVideos && !hasReviewVideos) return;
    let cancelled = false;
    let refreshInFlight = false;
    const refresh = () => {
      if (cancelled || document.visibilityState !== "visible" || refreshInFlight) return false;
      refreshInFlight = true;
      return loadWorkspace({ silent: true })
        .then((updated) => {
          if (updated && !cancelled) announceDancerProfileVideosChanged();
          return Boolean(updated && !cancelled);
        })
        .finally(() => {
          refreshInFlight = false;
        });
    };
    const unsubscribe = subscribeDancerMediaStatus("videos", refresh, hasProcessingVideos);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [hasProcessingVideos, hasReviewVideos, loadWorkspace]);

  function beginVideoAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    workspaceRequestIdRef.current += 1;
    workspaceAbortRef.current?.abort();
    workspaceAbortRef.current = null;
    const requestId = ++actionSequenceRef.current;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { requestId, controller };
  }

  function isCurrentVideoAction(requestId: number, controller: AbortController) {
    return mountedRef.current && !controller.signal.aborted && requestId === actionSequenceRef.current;
  }

  function finishVideoAction(requestId: number) {
    if (requestId !== actionSequenceRef.current) return false;
    actionAbortRef.current = null;
    actionInFlightRef.current = false;
    return mountedRef.current;
  }

  async function refreshWorkspaceForAction(requestId: number, controller: AbortController) {
    try {
      const data = await requestDancerTvVideosJson({
        cache: "no-store",
        signal: controller.signal,
        fallbackMessage: "Unable to refresh MyDancr TV Studio.",
      });
      if (!isCurrentVideoAction(requestId, controller)) return false;
      setWorkspace(data);
      return true;
    } catch {
      return false;
    }
  }

  function queueVideoFiles(files: File[], source: QueuedVideo["source"]) {
    if (actionInFlightRef.current || !files.length) return;
    if (!consentConfirmed || !rightsConfirmed) {
      setStatus("Confirm both permissions before choosing videos.");
      return;
    }

    const availableSlots = replacement ? 1 : Math.max(0, maxVideos - currentVideoCount - queuedVideos.filter(item => item.stage !== "rejected" && !workspace?.videos.some(video => video.id === item.uploadId)).length);
    const selectedFiles = files.slice(0, availableSlots);
    if (!selectedFiles.length) {
      setStatus("Your profile video library is full. Remove a video before adding another.");
      return;
    }

    const additions = selectedFiles.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      queuedPreviewUrlsRef.current.add(previewUrl);
      const validType = file.type.startsWith("video/");
      const uploadId = crypto.randomUUID();
      return {
        id: `${file.name}:${file.size}:${file.lastModified}:${uploadId}`,
        uploadId,
        editorVenueId: readDancerMediaEditorVenue?.() || null,
        file,
        previewUrl,
        source,
        replaces: replacement,
        stage: validType ? "queued" : "failed",
        progress: 0,
        error: validType ? undefined : "Choose an MP4, WebM, or MOV video.",
      } satisfies QueuedVideo;
    });
    const omitted = files.length - selectedFiles.length;
    setUploadBatchIds(additions.map(item => item.uploadId));
    setQueuedVideos((current) => [...current, ...additions]);
    setReplacement(undefined);
    setStatus(omitted ? `${omitted} exceeded the available profile slots.` : "");
    const uploadable = additions.filter((item) => !item.error);
    if (uploadable.length) void uploadVideoBatch(uploadable);
  }

  function openVideoSource(input: HTMLInputElement | null) {
    if (actionInFlightRef.current) return;
    if (!videoPermissionsConfirmed) {
      setStatus("Check both permission boxes first.");
      const missingPermission = !consentConfirmed ? consentInputRef.current : rightsInputRef.current;
      window.requestAnimationFrame(() => missingPermission?.focus());
      return;
    }
    setStatus("");
    input?.click();
  }

  function updateQueuedVideo(id: string, changes: Partial<QueuedVideo>) {
    setQueuedVideos((current) => current.map((item) => item.id === id ? { ...item, ...changes } : item));
  }

  async function cancelVideoUpload(item?: QueuedVideo, video?: ManagedVideo) {
    const id = item?.id || video!.id;
    setCancelingIds(current => new Set(current).add(id));
    if (item && ["queued", "validating", "uploading", "checking"].includes(item.stage) && uploadCancellationRef.current) {
      uploadCancellationRef.current.cancelOne(item.id);
      if (item.stage === "queued") await discardVideoUpload(item.uploadId, item.id, false);
      return; // The upload handler removes its server receipt before retiring it.
    }
    try {
      // Invalid files and metadata failures never reached the server. Dismiss
      // those locally; transfers still need their reservation cleaned up.
      const needsServerRemoval = !item || Boolean(video || item.reservationRequested || savedUploadIds.has(item.uploadId));
      await discardVideoUpload(item?.uploadId || video!.id, item?.id, needsServerRemoval);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to cancel video. Try again.");
    } finally {
      setCancelingIds(current => { const next = new Set(current); next.delete(id); return next; });
    }
  }

  async function discardVideoUpload(uploadId: string, queueId?: string, saved = true, signal?: AbortSignal, editorVenueId?: string | null) {
    if (saved) await requestDancerTvVideoJson(uploadId, { method: "DELETE", signal,
      ...(editorVenueId ? { headers: { "x-dancer-media-venue": editorVenueId } } : {}),
      fallbackMessage: "Unable to remove the video. Refresh its status and try again." });
    if (!mountedRef.current || signal?.aborted) return;
    setUploadBatchIds(current => current.filter(id => id !== uploadId));
    setWorkspace(current => current ? { ...current, videos: current.videos.filter(video => video.id !== uploadId) } : current);
    setQueuedVideos(current => current.filter(item => {
      if (item.id !== queueId && item.uploadId !== uploadId) return true;
      queuedPreviewUrlsRef.current.delete(item.previewUrl); URL.revokeObjectURL(item.previewUrl); return false;
    }));
    announceDancerProfileVideosChanged();
  }

  async function removeQueuedVideo(itemToRemove: QueuedVideo) {
    const action = beginVideoAction();
    if (!action) return;
    const { requestId, controller } = action;
    setIsSubmitting(true);
    setStatus("");
    try {
      const saved = Boolean(itemToRemove.reservationRequested || savedUploadIds.has(itemToRemove.uploadId));
      await discardVideoUpload(itemToRemove.uploadId, itemToRemove.id, saved, controller.signal, itemToRemove.editorVenueId);
      if (isCurrentVideoAction(requestId, controller)) setStatus("Video removed from the queue.");
    } catch (error) {
      if (isCurrentVideoAction(requestId, controller)) {
        setStatus(error instanceof Error ? error.message : "Unable to remove the video. Refresh its status and try again.");
      }
    } finally {
      if (finishVideoAction(requestId)) setIsSubmitting(false);
    }
  }

  async function uploadVideoBatch(batch: QueuedVideo[]) {
    if (!readDashboardAccessToken("dancer")) return setStatus("Sign in as a dancer to upload.");
    if (atVideoLimit && !batch.every(item => item.replaces || workspace?.videos.some(video => video.id === item.uploadId))) return setStatus("Your profile video library is full. Remove a video before adding another.");
    if (!batch.length) return setStatus("Choose MP4, WebM, or MOV videos, or record a new video first.");
    if (!consentConfirmed || !rightsConfirmed) {
      return setStatus("Confirm consent and content rights for every queued video before submitting.");
    }
    const action = beginVideoAction();
    if (!action) return;
    const { requestId, controller } = action;

    setIsSubmitting(true);
    setCancelingUploads(false);
    const cancellation = createMediaUploadCancellation(controller.signal);
    uploadCancellationRef.current = cancellation;
    const failedItems: QueuedVideo[] = [];
    let submittedCount = 0;
    const queuedAt = performance.now();
    try {
      await runMediaUploadBatch(batch, MEDIA_UPLOAD_CONCURRENCY, async queuedItem => {
        if (!isCurrentVideoAction(requestId, controller)) return;
        let item = queuedItem;
        const timing = createVideoUploadTiming(performance.now() - queuedAt, Math.min(batch.length, MEDIA_UPLOAD_CONCURRENCY));
        let transferDetails: VideoTransfer | undefined;
        const transfer = cancellation.start(queuedItem.id);
        if (!transfer) {
          if (cancellation.isCanceled(queuedItem.id)) {
            await discardVideoUpload(queuedItem.uploadId, queuedItem.id, false);
            return;
          }
          updateQueuedVideo(item.id, { stage: "failed", progress: 0, error: "Upload canceled." });
          return;
        }
        updateQueuedVideo(item.id, { stage: "validating", progress: 0, error: undefined });
        let savedUpload = Boolean(workspace?.videos.some(video => video.id === item.uploadId));
        setStatus("Uploading");
        try {
          // Editing includes user interaction, so do not count it as file processing time.
          const edit = item.edit || await cropProfileVideo(item.file, transfer.signal);
          if (!isCurrentVideoAction(requestId, controller)) return;
          transfer.signal.throwIfAborted();
          if (!edit) {
            await discardVideoUpload(item.uploadId, item.id, false);
            return;
          }
          item = { ...item, edit };
          updateQueuedVideo(item.id, { edit });
          const metadata = { ...edit.source, duration: edit.source.durationSeconds };
          if (item.replaces && !inlineLibrary) {
            const { videoId, queueId } = item.replaces;
            if (videoId) {
              await requestDancerTvVideoJson(videoId, { method: "DELETE", signal: transfer.signal, fallbackMessage: "Unable to replace this video. Try again." });
              if (!isCurrentVideoAction(requestId, controller)) return;
              setWorkspace(current => current ? { ...current, videos: current.videos.filter(video => video.id !== videoId) } : current);
            }
            setQueuedVideos(current => current.filter(queued => queued.id !== queueId));
            item = { ...item, replaces: undefined };
            updateQueuedVideo(item.id, { replaces: undefined });
          }
          // Remember the request even if its response is lost, so removing a
          // failed transfer cannot leave a possibly saved upload behind.
          item = { ...item, reservationRequested: true };
          updateQueuedVideo(item.id, { reservationRequested: true });
          const data = await timing.measure("reservationMs", () => requestDancerTvVideosJson({
            method: "POST",
            headers: { "content-type": "application/json", ...(item.editorVenueId ? { "x-dancer-media-venue": item.editorVenueId } : {}) },
            body: JSON.stringify({
              mimeType: item.file.type,
              fileSize: item.file.size,
              durationSeconds: metadata.duration,
              width: metadata.width,
              height: metadata.height,
              consentConfirmed,
              rightsConfirmed,
              uploadId: item.uploadId,
              edit,
            }),
            fallbackMessage: "Unable to prepare upload.",
            signal: controller.signal,
          }));
          if (!isCurrentVideoAction(requestId, controller)) return;
          savedUpload = true;
          transfer.signal.throwIfAborted();
          const preparedVideoId = String(data.upload.videoId || "");
          if (!preparedVideoId) throw new Error("Unable to prepare upload.");

          if (!data.upload.alreadySubmitted && !data.upload.uploadComplete) {
            if (!data.upload.path || !data.upload.token) throw new Error("Unable to prepare upload.");
            setStatus("Uploading");
            updateQueuedVideo(item.id, { stage: "uploading", progress: 0 });
            transferDetails = await timing.measure("transferMs", () => uploadResumableVideo(item.file, {
              path: data.upload.path, token: data.upload.token, signal: transfer.signal,
              onProgress: progress => {
                if (isCurrentVideoAction(requestId, controller) && !transfer.signal.aborted) updateQueuedVideo(item.id, { progress });
              },
            }));
            if (!isCurrentVideoAction(requestId, controller)) return;
          }

          transfer.beginReview();
          if (!data.upload.alreadySubmitted) {
            updateQueuedVideo(item.id, { stage: "checking", progress: 100 });
            setStatus("Uploading");
            await requestDancerTvVideoJson(preparedVideoId, {
              method: "PATCH",
              headers: { "content-type": "application/json", ...(item.editorVenueId ? { "x-dancer-media-venue": item.editorVenueId } : {}) },
              body: JSON.stringify({ action: "submit", uploadTiming: timing.report(transferDetails) }),
              fallbackMessage: "Unable to submit video for review.",
              signal: transfer.signal,
            });
            if (!isCurrentVideoAction(requestId, controller)) return;
          }

          submittedCount += 1;
          if (transfer.canceled) { await discardVideoUpload(preparedVideoId, item.id); return; }
          setSavedUploadIds(current => new Set(current).add(preparedVideoId));
          updateQueuedVideo(item.id, { stage: "submitted", progress: 100, uploadId: preparedVideoId, replaces: undefined });
          // The profile editor keeps the original through picking, cropping, transfer and any retries.
          if (inlineLibrary && item.replaces?.videoId && item.replaces.videoId !== preparedVideoId) {
            try {
              await discardVideoUpload(item.replaces.videoId, item.replaces.queueId, true, controller.signal, item.editorVenueId);
            } catch {
              if (isCurrentVideoAction(requestId, controller)) setReplacementWarning("New video uploaded. Check your videos and remove the original if it’s still there.");
            }
          }
          announceDancerProfileVideosChanged();
        } catch (error) {
          if (!isCurrentVideoAction(requestId, controller)) return;
          if (transfer.canceled) {
            try { await discardVideoUpload(item.uploadId, item.id, savedUpload); }
            catch (cleanupError) { updateQueuedVideo(item.id, { stage: "failed", error: cleanupError instanceof Error ? cleanupError.message : "Unable to cancel video. Try again." }); }
            return;
          }
          if (transfer.signal.aborted) {
            updateQueuedVideo(item.id, { stage: "failed", progress: 0, error: "Upload canceled." });
            return;
          }
          const failedItem: QueuedVideo = {
            ...item,
            stage: error instanceof Error && error.message === "Over 30 seconds" ? "rejected" : "failed",
            progress: 0,
            error: mediaUploadError(error, "video"),
          };
          failedItems.push(failedItem);
          updateQueuedVideo(item.id, failedItem);
        } finally {
          transfer.finish();
          setCancelingIds(current => { const next = new Set(current); next.delete(item.id); return next; });
        }
      }, controller.signal);

      if (!isCurrentVideoAction(requestId, controller)) return;
      setQueuedVideos(current => current.map(item => failedItems.find(failed => failed.id === item.id) || item));
      if (libraryInputRef.current) libraryInputRef.current.value = "";
      if (cameraInputRef.current) cameraInputRef.current.value = "";
      if (submittedCount || failedItems.length) {
        await refreshWorkspaceForAction(requestId, controller);
        if (!isCurrentVideoAction(requestId, controller)) return;
        announceDancerProfileVideosChanged();
      }
      const retryCount = failedItems.filter(item => item.stage === "failed").length;
      setStatus(cancellation.canceled ? "Uploads canceled. Completed uploads are kept." : retryCount ? `${retryCount} ready to retry` : "");
    } catch (error) {
      if (isCurrentVideoAction(requestId, controller)) setStatus(error instanceof Error ? error.message : "Unable to finish uploads. Retry the unfinished videos.");
    } finally {
      if (finishVideoAction(requestId)) {
        uploadCancellationRef.current = null;
        setCancelingUploads(false);
        setIsSubmitting(false);
      }
    }
  }

  async function removeVideo(videoId: string) {
    if (actionInFlightRef.current) return;
    if (!await confirmDashboardAction("Remove this video from your profile?", "Remove video", true)) return;
    if (!readDashboardAccessToken("dancer")) return setStatus("Sign in required.");
    const action = beginVideoAction();
    if (!action) return;
    const { requestId, controller } = action;
    setRemovingId(videoId);
    setStatus("");
    try {
      await requestDancerTvVideoJson(videoId, {
        method: "DELETE",
        fallbackMessage: "Unable to remove video.",
        signal: controller.signal,
      });
      if (!isCurrentVideoAction(requestId, controller)) return;
      setWorkspace((current) => current
        ? {
          ...current,
          videos: current.videos.filter((video) => video.id !== videoId),
          remainingVideoSlots: Math.min(current.maxVideos, current.remainingVideoSlots + 1),
        }
        : current);
      setQueuedVideos(current => current.filter(item => item.uploadId !== videoId));
      setUploadBatchIds(current => current.filter(id => id !== videoId));
      announceDancerProfileVideosChanged();
      setStatus("");
    } catch (error) {
      if (isCurrentVideoAction(requestId, controller)) {
        setStatus(error instanceof Error ? error.message : "Unable to remove video.");
      }
    } finally {
      if (finishVideoAction(requestId)) setRemovingId("");
    }
  }

  async function pinVideo(video: ManagedVideo) {
    if (video.status !== "approved") return;
    const action = beginVideoAction();
    if (!action) return;
    const { requestId, controller } = action;
    setPinningId(video.id);
    setStatus("");
    try {
      const saved = await requestDancerMediaPin("video", video.id, !video.isPinned, controller.signal);
      if (!isCurrentVideoAction(requestId, controller)) return;
      setWorkspace((current) => current ? { ...current, videos: current.videos.map((item) => item.id === saved.id ? { ...item, isPinned: saved.isPinned } : item).sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)) || String(b.createdAt || "").localeCompare(String(a.createdAt || ""))) } : current);
      announceDancerProfileVideosChanged();
      setStatus(saved.isPinned ? "Video pinned." : "Video unpinned.");
    } catch (error) {
      if (isCurrentVideoAction(requestId, controller)) setStatus(error instanceof Error ? error.message : "Unable to save the pin. Try again.");
    } finally {
      if (finishVideoAction(requestId)) setPinningId("");
    }
  }

  function dismissRejectedVideo(videoId: string) {
    setUploadBatchIds(current => current.filter(id => id !== videoId));
    setWorkspace(current => current?.videos.some(video => video.id === videoId) ? { ...current, videos: current.videos.filter(video => video.id !== videoId),
      remainingVideoSlots: Math.min(current.maxVideos, current.remainingVideoSlots + 1) } : current);
    setQueuedVideos(current => current.filter(item => {
      if (item.uploadId !== videoId) return true;
      queuedPreviewUrlsRef.current.delete(item.previewUrl);
      URL.revokeObjectURL(item.previewUrl);
      return false;
    }));
    setReplacement(current => current?.videoId === videoId ? undefined : current);
    announceDancerProfileVideosChanged();
  }

  const videoActionBusy = isSubmitting || retrying || Boolean(removingId) || Boolean(pinningId);
  function replaceFromPreview(videoId: string) {
    if (!inlineLibrary || !workspace || atVideoLimit) return undefined;
    return () => {
      if (actionInFlightRef.current) return;
      setReplacementWarning("");
      setReplacement({ videoId });
    };
  }
  const hasUnsavedUploads = queuedVideos.some(item => !savedUploadIds.has(item.uploadId) && !["submitted", "rejected"].includes(item.stage) && item.error !== "Upload canceled.");
  usePendingUploadNotice("videos", hasUnsavedUploads);
  useEffect(() => { onBusyChange?.(videoActionBusy); return () => onBusyChange?.(false); }, [videoActionBusy, onBusyChange]);

  const approvedVideos = workspace?.videos.filter(video => video.status === "approved") || [];
  const reviewVideos = workspace?.videos.filter(video => !["approved", "hidden", "removed", "expired"].includes(video.status)) || [];
  const visibleQueue = queuedVideos.filter(item => !workspace?.videos.some(video => video.id === item.uploadId && ["approved", "hidden", "removed", "expired"].includes(video.status)));
  const reviews: { item?: QueuedVideo; video?: ManagedVideo }[] = [
    ...visibleQueue.map(item => ({ item, video: reviewVideos.find(video => video.id === item.uploadId) })),
    ...reviewVideos.filter(video => !visibleQueue.some(item => item.uploadId === video.id)).map(video => ({ video })),
  ];
  const reviewStates = reviews.map((review, index) => {
    const { item, video } = review;
    const stalled = Boolean(video && isVideoProcessingStalled(video));
    const reviewStatus = stalled ? "moderation_error" : video ? videoReviewStatus(video.status, video.moderationDecision, video.clubReviewedAt, video.moderationDetails?.fileChecksPassed) : "";
    const awaitingClubApproval = Boolean(video && isAwaitingClubApproval(reviewStatus));
    const uploadStatus = item?.error === "Upload canceled." ? "Upload canceled" : item?.error ? "Upload failed" : item && ["queued", "validating", "uploading", "checking"].includes(item.stage) ? "Uploading" : stalled ? "Upload delayed" : video ? statusLabel(reviewStatus) : item?.stage === "submitted" ? "Awaiting final approval" : "Uploading";
    return { ...review, index, stalled, reviewStatus, awaitingClubApproval, uploadStatus };
  });
  const awaitingReviews = reviewStates.filter(review => review.uploadStatus === "Awaiting final approval");
  const activeReviews = reviewStates.filter(review => review.uploadStatus !== "Awaiting final approval");
  const batchProgress = mediaBatchSummary((uploadBatchIds.length ? uploadBatchIds : reviewVideos.map(video => video.id)).map(id => {
    const item = queuedVideos.find(item => item.uploadId === id);
    const video = workspace?.videos.find(video => video.id === id);
    return { saved: savedUploadIds.has(id) || Boolean(video && !["uploading", "failed"].includes(video.status)),
      failed: Boolean(item?.error) || Boolean(video && (isVideoProcessingStalled(video)
        || mediaReviewLabel(videoReviewStatus(video.status, video.moderationDecision, video.clubReviewedAt, video.moderationDetails?.fileChecksPassed)) === "Review delayed")) };
  }));

  const content = (
    <>
      <DancerTvStudioStyles />
      {!embedded ? (
        <div className="tv-studio-head">
          <div>
            <span>Creator tools</span>
            <h2>
              MyDancr TV
              {workspace?.profile ? (
                <>
                  {" — "}
                  <Link prefetch={false} data-profile-id={workspace.profile.id} data-profile-name={workspace.profile.stageName} href={dancerDashboardProfileHref(workspace.profile.slug, "studio")}>
                    {workspace.profile.stageName}
                  </Link>
                </>
              ) : " Studio"}
            </h2>
            {workspace?.profile ? (
              <p className="tv-profile-connection">
                Videos published here appear on your public {workspace.profile.stageName} profile.
              </p>
            ) : null}
            <p>Post vertical videos to your real profile. MyDancr TV automatically uses your verified current shift, or your next posted shift, whenever it shows club context.</p>
          </div>
          <Link href={homeDiscoveryHref("tv")}>Watch MyDancr TV</Link>
        </div>
      ) : null}

      {isLoading ? <p className="tv-studio-status">Loading videos…</p> : uploadOnly && !workspace ?
        <button type="button" onClick={() => { setStatus(""); void loadWorkspace(); }}>Retry loading video uploads</button> : null}
      {!embedded && !isLoading && workspace && !workspace.profileEligible ? (
        <div className="tv-studio-lock">
          <strong>Profile approval required</strong>
          <p>Your dancer profile must be approved before its moderated videos can appear publicly.</p>
        </div>
      ) : null}
      {workspace?.profileEligible && !workspace.profileVisible ? (
        <div className="tv-studio-incognito">
          <strong>Incognito is on</strong>
          <p>Your approved videos remain saved but are hidden from guests until you turn your profile back on.</p>
        </div>
      ) : null}

      {workspace && atVideoLimit && !replacement ? (
        <div className="tv-studio-limit" role="status">
          <strong>Your profile video library is full</strong>
          <p>{inlineLibrary ? "Remove a video to make room before adding or replacing one." : "Remove a video below before uploading another."}</p>
        </div>
      ) : null}

      {replacementWarning && <p role="status">{replacementWarning}</p>}
      {workspace && (!atVideoLimit || replacement) ? (
        <DancerUploadDisclosure kind="videos" label="Add videos" openRequested={Boolean(replacement)}
          onDismiss={inlineLibrary ? () => setReplacement(undefined) : undefined}>
        <section className="tv-upload-form" aria-label="Add profile videos">
          <DancerMediaUploadRules kind="video" compact={inlineLibrary} videoLimitMB={VIDEO_UPLOAD_MAX_BYTES / (1024 * 1024)} />
          {replacement && inlineLibrary ? <p className="tv-upload-permissions">The new video will replace the original once it uploads.</p>
            : replacement ? <p className="tv-upload-permissions" role="status">Choose a replacement video.<button data-dancr-action="tertiary" type="button" disabled={videoActionBusy} onClick={() => setReplacement(undefined)}>Cancel replacement</button></p> : null}
          <div className="tv-upload-permissions">
            <strong>Confirm permissions</strong>
            <small>Both required</small>
          </div>
          <label className="tv-check">
            <input ref={consentInputRef} checked={consentConfirmed} disabled={videoActionBusy} type="checkbox" onChange={(event) => setConsentConfirmed(event.target.checked)} />
            <span>I am the only person shown, and this video is of me.</span>
          </label>
          <label className="tv-check">
            <input ref={rightsInputRef} checked={rightsConfirmed} disabled={videoActionBusy} type="checkbox" onChange={(event) => setRightsConfirmed(event.target.checked)} />
            <span>I own this video or have permission to publish every visual, recording, song, beat, and other audio it contains.</span>
          </label>
          <div className="tv-video-source-grid">
            <input
              ref={libraryInputRef}
              accept="video/mp4,video/webm,video/quicktime,.mov"
              className="tv-video-source-input"
              disabled={videoActionBusy}
              multiple={!inlineLibrary || !replacement}
              tabIndex={-1}
              type="file"
              onChange={(event) => {
                queueVideoFiles(Array.from(event.target.files || []), "library");
                event.target.value = "";
              }}
            />
            <button
              aria-disabled={!videoPermissionsConfirmed || videoActionBusy}
              aria-label="Choose profile videos from your library"
              className={`tv-video-source-action tv-video-source-library${!videoPermissionsConfirmed ? " is-awaiting-permissions" : ""}`}
              disabled={videoActionBusy}
              type="button"
              onClick={() => openVideoSource(libraryInputRef.current)}
            >
              <span className="tv-video-source-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M4 5.5h16v13H4z" /><path d="m10 9 5 3-5 3z" /></svg>
              </span>
              <span className="tv-video-source-copy">
                {inlineLibrary ? <strong>Gallery</strong> : <strong>Choose video</strong>}
                <small>{inlineLibrary ? replacement ? "Choose a replacement video" : "Choose one or more videos" : "Choose one or several videos"}</small>
              </span>
              <span className="tv-video-source-cta" aria-hidden="true">Choose</span>
            </button>
            <input
              ref={cameraInputRef}
              accept="video/*"
              capture="environment"
              className="tv-video-source-input"
              disabled={videoActionBusy}
              tabIndex={-1}
              type="file"
              onChange={(event) => {
                queueVideoFiles(Array.from(event.target.files || []), "camera");
                event.target.value = "";
              }}
            />
            <button
              aria-disabled={!videoPermissionsConfirmed || videoActionBusy}
              aria-label="Record a new profile video"
              className={`tv-video-source-action${!videoPermissionsConfirmed ? " is-awaiting-permissions" : ""}`}
              disabled={videoActionBusy}
              type="button"
              onClick={() => openVideoSource(cameraInputRef.current)}
            >
              <span className="tv-video-source-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M4 7h11v10H4z" /><path d="m15 10 5-2v8l-5-2z" /></svg>
              </span>
              <span className="tv-video-source-copy">
                {inlineLibrary ? <strong>Camera</strong> : <strong>Record video</strong>}
                <small>{inlineLibrary ? "Record a video" : "Open your camera now"}</small>
              </span>
              <span className="tv-video-source-cta" aria-hidden="true">Open</span>
            </button>
          </div>
          {!inlineLibrary && <small className="tv-upload-requirements">
            Portrait crop (9:16) · MP4, WebM, MOV · 1–{VIDEO_UPLOAD_MAX_SECONDS} sec · {VIDEO_UPLOAD_MAX_BYTES / (1024 * 1024)} MB max · Up to {MEDIA_UPLOAD_CONCURRENCY} videos upload at once; extras wait in line.
          </small>}
          {!embedded ? (
            <div className="tv-schedule-context-note">
              <strong>Club context is automatic</strong>
              <span>Working Now takes priority. Otherwise, MyDancr TV shows your next posted shift. With no current or upcoming shift, no club is shown.</span>
            </div>
          ) : null}
        </section>
        </DancerUploadDisclosure>
      ) : null}

      <DancerUploadGrid kind="videos" canAdd={Boolean(workspace && !atVideoLimit)} items={[...(workspace?.videos || []).filter(video => !["removed", "hidden", "expired"].includes(video.status)
        && !queuedVideos.some(item => item.uploadId === video.id)).map(video => ({
          ...video, ...videoPreparationState(video), imageUrl: video.posterUrl, onReplaceVideo: replaceFromPreview(video.id),
          upload: video.status === "rejected" ? { label: mediaRejectionLabel("video"), error: mediaRejectionLabel("video"), onRemove: () => void removeVideo(video.id) } : undefined,
        })), ...queuedVideos.map(item => {
        const video = workspace?.videos.find(video => video.id === item.uploadId);
        const preparation = video ? videoPreparationState(video) : undefined;
        const failed = Boolean(item.error) || item.stage === "rejected" || video?.status === "rejected";
        const transferring = ["queued", "validating", "uploading", "checking"].includes(item.stage);
        return {
          id: item.uploadId, previewKey: item.uploadId, editorVenueId: item.editorVenueId, imageUrl: video?.posterUrl,
          videoUrl: item.previewUrl || video?.videoUrl,
          onReplaceVideo: failed && !video ? undefined : replaceFromPreview(item.uploadId),
          status: item.stage === "rejected" || video?.status === "rejected" ? "rejected" : transferring ? "uploading" : preparation?.status || "moderating",
          moderationStatus: preparation?.moderationStatus,
          upload: transferring || failed ? {
            label: failed ? item.stage === "rejected" || video?.status === "rejected" ? mediaRejectionLabel("video") : "Upload failed" : item.stage === "checking" ? "Processing" : "Uploading",
            progress: item.stage === "uploading" ? item.progress : item.stage === "queued" ? 0 : undefined,
            error: failed ? item.error || video?.reviewNotes || "Choose another video." : undefined,
            removing: cancelingIds.has(item.id),
            onRemove: async () => {
              if (video?.status === "rejected") return void removeVideo(video.id);
              if (item.stage !== "rejected") return void cancelVideoUpload(item, video);
              if (!inlineLibrary || await confirmDashboardAction("Remove this video?", "Remove video", true)) dismissRejectedVideo(item.uploadId);
            },
            onRetry: item.error && item.stage !== "rejected" && video?.status !== "rejected" ? () => void uploadVideoBatch([{ ...item, stage: "queued", progress: 0, error: undefined }]) : undefined,
          } : undefined,
        };
      })]}>
      <DancerUploadSummary summary={batchProgress} busy={videoActionBusy || hasUnsavedUploads} />
      {activeReviews.length ? <div className="tv-upload-queue" aria-label="Video upload status">
        <strong>Video uploads · {activeReviews.length}</strong>
        {isSubmitting && queuedVideos.some(item => ["queued", "validating", "uploading"].includes(item.stage)) ? <button className="dancer-upload-cancel" type="button" disabled={cancelingUploads} onClick={() => {
          uploadCancellationRef.current?.cancel(); setCancelingUploads(true);
        }}>{cancelingUploads ? "Canceling…" : "Cancel uploads"}</button> : null}
        {activeReviews.map(({ item, video, index, stalled, reviewStatus, awaitingClubApproval, uploadStatus }) => {
          if (item?.stage === "rejected" && !video) return <DancerRejectedUploadNotice key={item.id} id={item.uploadId} kind="video"
            label={item.file.name} localOnly
            disabled={videoActionBusy} onDismiss={() => dismissRejectedVideo(item.uploadId)} />;
          const processing = uploadStatus === "Uploading";
          const uploadProgress = item?.stage === "uploading" ? item.progress : item?.stage === "queued" ? 0 : undefined;
          const note = stalled || uploadStatus === "Review delayed" ? "Processing paused. Tap Retry." : uploadStatus === "Awaiting final approval" ? "" : video ? mediaReviewExplanation("video", reviewStatus, { reasonCodes: video.moderationReasonCodes, message: video.reviewNotes }) : "";
          return video?.status === "rejected" ? <DancerRejectedUploadNotice key={video.id} id={video.id} kind="video"
          label={item?.file.name || `Video ${index + 1}`}
          disabled={videoActionBusy} onDismiss={() => dismissRejectedVideo(video.id)} /> : <article className={`tv-upload-queue-item dancer-upload-review-card${awaitingClubApproval ? " is-awaiting-club" : ""} ${item?.stage === "uploading" ? "is-uploading" : ""}`.trim()} key={item?.id || video?.id}>
          <div className="tv-upload-preview"><DancerVideoPreview key={item?.uploadId || video?.id} label={`Video ${index + 1}`}
            videoUrl={item?.previewUrl || video?.videoUrl} posterUrl={video?.posterUrl}
            disabled={Boolean(video && removingId === video.id) || cancelingIds.has(item?.id || video!.id)} /></div>
          <div className="dancer-upload-review-copy">
            <strong>Video {index + 1}</strong>
            <small role="status" aria-live="polite">{uploadStatus === "Uploading" && uploadProgress !== undefined ? `${uploadStatus} · ${uploadProgress}%` : uploadStatus}</small>
            {processing ? <DancerUploadProgress label={`Video ${index + 1}: Uploading`} progress={uploadProgress} /> : null}
            {item?.error || note ? <p>{item?.error || note}</p> : null}
            {processing || stalled ? <button type="button" disabled={cancelingIds.has(item?.id || video!.id)}
              onClick={() => void cancelVideoUpload(item, video)}>{cancelingIds.has(item?.id || video!.id) ? "Canceling…" : "Cancel"}</button> : null}
            {video && !item?.error && !awaitingClubApproval && !processing ? <DancerMediaRetryButton id={video.id} kind="video" status={video.status} moderationStatus={reviewStatus} disabled={videoActionBusy} onBusyChange={setRetrying}
              onRetried={() => { void loadWorkspace({ silent: true }); }} /> : null}
            {!processing ? <span className="tv-queue-actions">
              {item?.error && !awaitingClubApproval ? <button disabled={videoActionBusy} onClick={() => void uploadVideoBatch([{ ...item, stage: "queued", progress: 0, error: undefined }])} type="button">Retry</button> : null}
              {!awaitingClubApproval ? <button type="button" disabled={videoActionBusy} onClick={() => { setReplacement({ videoId: video?.id, queueId: item?.id }); }}>Replace</button> : null}
              <button data-dancr-action="danger" disabled={videoActionBusy} onClick={() => video ? void removeVideo(video.id) : item && void removeQueuedVideo(item)} type="button">Remove</button>
            </span> : null}
          </div>
        </article>;
        })}
      </div> : null}
      <DancerPendingMediaGrid items={awaitingReviews.map(({ item, video, index }) => ({
        id: video?.id || item!.uploadId, kind: "video", label: `Video ${index + 1}`,
        imageUrl: video?.posterUrl, videoUrl: item?.previewUrl || video?.videoUrl,
        disabled: videoActionBusy, removing: removingId === video?.id,
        onRemove: () => video ? void removeVideo(video.id) : item && void removeQueuedVideo(item),
      }))} />
      </DancerUploadGrid>

      {status && !(status === "Uploading" && reviews.length) ? <div className="tv-studio-status" role="status" aria-live="polite">{status}</div> : null}

      {!uploadOnly && (isLoading || approvedVideos.length) ? <section className="tv-video-manager">
        <div className="tv-manager-title">
          <h3>My videos</h3>
          <span>{isLoading ? "…" : `${approvedVideos.length} ${approvedVideos.length === 1 ? "video" : "videos"}`}</span>
        </div>
        {embedded ? <DancerVideoPreviews videos={approvedVideos} removingId={removingId} disabled={videoActionBusy} onRemove={(videoId) => void removeVideo(videoId)} pinningId={pinningId} onPin={(video) => void pinVideo(video)} /> : <div className="tv-managed-grid">
          {approvedVideos.map((video) => (
            <article className="tv-managed-video" key={video.id}>
              <DancerMediaPinButton available={video.status === "approved"} label="this video" pinned={video.isPinned} busy={pinningId === video.id} disabled={videoActionBusy} onClick={() => void pinVideo(video)} />
              {video.videoUrl ? (
                <StableVideo
                  controls
                  playsInline
                  poster={video.posterUrl || undefined}
                  preload="none"
                  src={video.videoUrl}
                />
              ) : <div className="tv-video-unavailable">Video unavailable</div>}
              <div>
                <span className={`tv-video-status status-${video.status}`}>{statusLabel(video.status)}</span>
                <DancerMediaRetryButton id={video.id} kind="video" status={video.status} disabled={videoActionBusy}
                  onRetried={() => { void loadWorkspace({ silent: true }); }} />
                {video.status === "approved" ? (
                  <p>{!workspace?.profileEligible
                    ? "Uploaded. Will appear on your profile after setup and approval."
                    : workspace?.profileVisible
                      ? "Uploaded. Added to your profile."
                      : "Uploaded and saved. Hidden while incognito is on."}</p>
                ) : null}
                {video.reviewNotes ? <p>{video.reviewNotes}</p> : null}
                {video.metrics ? (
                  <dl>
                    <div><dt>Engaged views</dt><dd>{video.metrics.engaged_view || 0}</dd></div>
                    <div><dt>Profile visits</dt><dd>{video.metrics.profile_click || 0}</dd></div>
                    <div><dt>Club visits</dt><dd>{video.metrics.venue_click || 0}</dd></div>
                    <div><dt>Going</dt><dd>{video.metrics.going || 0}</dd></div>
                  </dl>
                ) : null}
                {video.status === "approved" && workspace?.profileEligible ? <Link href={`/tv/${video.id}`}>Open live video</Link> : null}
                <button data-dancr-action="danger" aria-busy={removingId === video.id} type="button" disabled={videoActionBusy} onClick={() => removeVideo(video.id)}>
                  {removingId === video.id ? "Removing…" : "Remove video"}
                </button>
              </div>
            </article>
          ))}
        </div>}
      </section> : null}
    </>
  );

  return embedded
    ? <article className="info-panel tv-studio-embedded">{content}</article>
    : <main className="tv-studio-page">{content}</main>;
}

function statusLabel(status: string) {
  return mediaReviewLabel(status, "", "video");
}

function DancerTvStudioStyles() {
  return (
    <style>{`
      .tv-studio-page { min-height: 100vh; padding: 28px clamp(14px, 4vw, 54px) 60px; background: var(--dancr-color-background); color: #f7f2ff; font-family: Inter, ui-sans-serif, system-ui, sans-serif; }
      .tv-studio-page > * { max-width: 920px; margin-left: auto; margin-right: auto; }
      .tv-studio-embedded { grid-column: 1 / -1; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; overflow: hidden; }
      .tv-studio-head { display: flex; align-items: end; justify-content: space-between; gap: 18px; margin-bottom: 18px; }
      .tv-studio-head > div { display: grid; gap: 7px; }
      .tv-studio-head span { color: #7eeaff; font-size: 11px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
      .tv-studio-head h2 { margin: 0; font-size: clamp(30px, 5vw, 50px); line-height: 1; }
      .tv-studio-head h2 a { color: #7eeaff; text-decoration-thickness: 2px; text-underline-offset: .12em; }
      .tv-studio-head h2 a:focus-visible { outline: 2px solid #7eeaff; outline-offset: 4px; border-radius: 4px; }
      .tv-studio-head p { margin: 0; max-width: 58ch; color: #b9accd; line-height: 1.5; }
      .tv-studio-head .tv-profile-connection { color: #e2d9ef; font-weight: 700; }
      .tv-studio-head > a, .tv-managed-video a { min-height: 42px; display: inline-flex; align-items: center; justify-content: center; padding: 0 15px; border: 1px solid rgba(34,199,255,.38); border-radius: 999px; color: #fff; background: rgba(34,199,255,.08); font-weight: 700; text-decoration: none; white-space: nowrap; }
      .tv-upload-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 14px; border: 1px solid var(--dancr-color-border); border-radius: 8px; background: #0b0b10; }
      .tv-upload-form > label { min-width: 0; display: grid; align-content: start; gap: 9px; color: #e8e5ef; font-size: 13px; font-weight: 400; line-height: 1.45; }
      .tv-upload-permissions, .tv-video-source-grid, .tv-upload-requirements, .tv-upload-queue { min-width: 0; max-width: 100%; grid-column: 1 / -1; }
      .tv-upload-permissions { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; }
      .tv-upload-permissions strong { color: #fff; font-size: 14px; }
      .tv-video-source-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: 1fr; gap: 10px; }
      .tv-video-source-action { position: relative; min-width: 0; min-height: 44px; height: 100%; display: grid; grid-template-columns: 20px minmax(0,1fr); align-items: center; gap: 7px; padding: 8px 10px; border: 1px solid var(--dancr-color-border); border-radius: 8px; color: #f8f5fb; background: linear-gradient(var(--dancr-color-control-secondary),var(--dancr-color-control-secondary)); box-sizing: border-box; cursor: pointer; appearance: none; -webkit-tap-highlight-color: transparent; text-align: left; font: inherit; }
      .tv-video-source-action:hover { border-color: var(--dancr-color-border-strong); background: linear-gradient(var(--dancr-color-control-secondary),var(--dancr-color-control-secondary)); }
      .tv-video-source-action.tv-video-source-library[aria-disabled="false"]:not(:disabled) { border-color: var(--dancr-color-border); color: #fff; background: linear-gradient(var(--dancr-color-control-secondary),var(--dancr-color-control-secondary)); }
      .tv-video-source-action.tv-video-source-library[aria-disabled="false"]:hover:not(:disabled) { background: linear-gradient(#6d28ff,#6d28ff); }
      .tv-video-source-action:focus-visible { outline: 2px solid #7eeaff; outline-offset: 2px; }
      .tv-video-source-action.is-awaiting-permissions { color: #bdb7c8; border-color: var(--dancr-color-border); opacity: 1; }
      .tv-video-source-action:disabled { opacity: .5; cursor: progress; }
      .tv-video-source-input { position: fixed; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); opacity: 0; pointer-events: none; }
      .tv-video-source-icon { width: 20px; height: 20px; display: grid; place-items: center; color: inherit; background: transparent; }
      .tv-video-source-icon svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
      .tv-video-source-copy { min-width: 0; display: grid; gap: 2px; }
      .tv-video-source-copy strong { color: inherit; font-size: 13px; }
      .tv-video-source-copy small { color: #aaa2b4; font-size: 10px; line-height: 1.3; }
      .tv-video-source-cta { display: none; }
      .tv-upload-form small { color: #c1bdcc; font-size: 11px; font-weight: 400; }
      .tv-upload-requirements { display: block; padding-top: 8px; border-top: 1px solid var(--dancr-color-border); line-height: 1.45; overflow-wrap: anywhere; }
      .tv-upload-queue { display: grid; gap: 10px; }
      .tv-upload-queue-item { min-width: 0; display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 12px; padding: 10px; border: 1px solid rgba(251,191,36,.38); border-radius: 10px; background: rgba(251,191,36,.07); }
      .tv-upload-queue-item.is-uploading { border-color: rgba(34,211,238,.58); box-shadow: inset 3px 0 0 rgba(34,211,238,.8); }
      .tv-upload-preview { position:relative; width: 96px; aspect-ratio: 9 / 16; max-height: 170px; overflow:hidden; object-fit: contain; border: 1px solid rgba(255,255,255,.1); border-radius: 8px; background: #000; }
      .tv-upload-queue-item > div { min-width: 0; display: grid; align-content: start; gap: 6px; }
      .tv-upload-queue-item p { margin: 0; color: #fca5a5; font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
      .tv-upload-queue-item button { width: fit-content; min-height: 36px; padding: 0 12px; border: 1px solid rgba(239,68,68,.36); border-radius: 8px; color: #fecaca; background: rgba(239,68,68,.12); font-weight: 700; cursor: pointer; }
      .tv-queue-actions { display: flex; flex-wrap: wrap; gap: 7px; }
      .tv-queue-actions button:first-child:not(:last-child) { border-color: rgba(34,211,238,.36); color: #b5f1ff; background: rgba(34,211,238,.1); }
      .tv-check { grid-column: 1 / -1; grid-template-columns: 20px minmax(0, 1fr) !important; align-items: start; min-height: 44px; padding: 2px 0; border: 0; border-radius: 0; background: transparent; box-sizing: border-box; cursor: pointer; }
      .tv-check input { width: 20px; height: 20px; margin: 1px 0 0; accent-color: #a78bfa; }
      .tv-schedule-context-note { grid-column: 1 / -1; display: grid; gap: 4px; padding: 12px; border: 1px solid rgba(34,199,255,.22); border-radius: 8px; background: rgba(34,199,255,.07); }
      .tv-schedule-context-note span { color: #a9dce8; font-size: 12px; line-height: 1.45; }
      .tv-studio-status, .tv-studio-lock, .tv-studio-incognito, .tv-studio-limit { margin-top: 12px; padding: 12px 14px; border: 1px solid rgba(34,199,255,.24); border-radius: 8px; background: rgba(34,199,255,.07); color: #b5f1ff; line-height: 1.5; }
      .tv-studio-lock, .tv-studio-incognito, .tv-studio-limit { display: grid; gap: 4px; }
      .tv-studio-lock p, .tv-studio-incognito p, .tv-studio-limit p { margin: 0; color: #cfc5de; }
      .tv-studio-incognito { border-color: rgba(255,200,90,.3); background: rgba(255,200,90,.07); color: #ffe19d; }
      .tv-video-manager { width: 100%; max-width: 100%; min-width: 0; margin-top: 22px; display: grid; gap: 12px; box-sizing: border-box; }
      .tv-manager-title { display: flex; align-items: center; justify-content: space-between; }
      .tv-manager-title h3 { margin: 0; font-size: 23px; }
      .tv-manager-title span { min-width: 34px; min-height: 28px; display: grid; place-items: center; border-radius: 999px; color: #7eeaff; background: rgba(34,199,255,.09); font-weight: 700; }
      .tv-managed-grid { width: 100%; max-width: 100%; min-width: 0; display: grid; gap: 12px; box-sizing: border-box; }
      .tv-managed-video { width: 100%; max-width: 100%; min-width: 0; display: grid; grid-template-columns: 180px minmax(0, 1fr); gap: 13px; padding: 12px; border: 1px solid rgba(255,255,255,.09); border-radius: 10px; background: rgba(11,11,16,.82); box-sizing: border-box; overflow: hidden; }
      .tv-managed-video > video, .tv-video-unavailable { width: 180px; aspect-ratio: 9 / 16; max-height: 310px; object-fit: contain; border-radius: 8px; background: #000; }
      .tv-video-unavailable { display: grid; place-items: center; color: #9f94b3; font-size: 12px; }
      .tv-managed-video > div { width: 100%; max-width: 100%; min-width: 0; display: grid; align-content: start; gap: 8px; box-sizing: border-box; }
      .tv-managed-video small { max-width: 100%; color: #a99ebc; overflow-wrap: anywhere; }
      .tv-managed-video p { max-width: 100%; margin: 0; padding: 9px; border: 1px solid rgba(255,91,116,.22); border-radius: 8px; color: #ffc2cc; background: rgba(255,91,116,.06); box-sizing: border-box; overflow-wrap: anywhere; }
      .tv-video-status { width: fit-content; padding: 5px 8px; border: 1px solid rgba(255,255,255,.14); border-radius: 999px; color: #d8d0e8; font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
      .tv-video-status.status-approved { color: var(--dancr-color-success); border-color: var(--dancr-color-success-medium); background: var(--dancr-color-success-soft); }
      .tv-video-status.status-moderating { color: #94e5ff; border-color: rgba(34,199,255,.34); background: rgba(34,199,255,.08); }
      .tv-video-status.status-submitted { color: #ffe19d; border-color: rgba(255,200,90,.3); background: rgba(255,200,90,.07); }
      .tv-video-status.status-rejected { color: #ffb5c1; border-color: rgba(255,91,116,.3); background: rgba(255,91,116,.07); }
      .tv-moderation-summary { color: #bcd4ff !important; }
      .tv-managed-video dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin: 0; }
      .tv-managed-video dl div { display: grid; gap: 3px; padding: 8px; border-radius: 7px; background: rgba(255,255,255,.04); }
      .tv-managed-video dt { color: #9f94b3; font-size: 10px; }
      .tv-managed-video dd { margin: 0; font-weight: 700; }
      .tv-managed-video button { min-height: 38px; justify-self: start; padding: 0 12px; border: 1px solid rgba(255,91,116,.22); border-radius: 8px; color: #ffb5c1; background: rgba(255,91,116,.06); font-weight: 700; cursor: pointer; }
      .tv-no-videos { color: #9f94b3; }
      @media (max-width: 680px) {
        .tv-studio-page { padding: 18px 10px 50px; }
        .tv-studio-head { align-items: start; flex-direction: column; }
        .tv-upload-form { grid-template-columns: 1fr; padding: 12px; }
        .tv-upload-form > * { grid-column: auto !important; }
        .tv-video-source-grid { grid-template-columns: 1fr; }
        .tv-managed-video { grid-template-columns: minmax(0, 1fr); gap: 10px; padding: 10px; }
        .tv-managed-video > video, .tv-video-unavailable { width: min(100%, 240px); max-height: 420px; justify-self: center; }
        .tv-managed-video dl { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .tv-managed-video > div > a, .tv-managed-video > div > button { width: 100%; justify-self: stretch; box-sizing: border-box; }
      }
    `}</style>
  );
}
