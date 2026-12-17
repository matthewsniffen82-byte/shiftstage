"use client";

import {
  type CSSProperties,
  type ComponentProps,
  type ReactNode,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync, preload } from "react-dom";
import { HeartIcon, MediaLikeButton } from "@/app/components/MediaLikeButton";
import { ClubDealCard } from "@/app/components/ClubDealCard";
import { DancerMediaFollowButton } from "./DancerProfileActions";
import { PublicReportReasonDialog, type PublicReportReason } from "@/app/components/PublicReportReasonDialog";
import { readBrowserAccessToken } from "@/src/lib/dancr/browser-session";
import { recordPublicEngagementShare } from "@/src/lib/dancr/engagement-client";
import { useVideoSoundPreference } from "@/src/lib/dancr/use-video-sound-preference";
import { useAdaptiveVideoWarmup } from "@/src/lib/dancr/use-adaptive-video-warmup";
import { videoBufferMode } from "@/src/lib/dancr/video-buffer-policy";
import { publicVideoPlaybackUrl, fallbackPublicVideoSource } from "@/src/lib/dancr/public-video-playback";
import { videoResourceRef } from "@/src/lib/dancr/video-resource-ref";
import { useAnonymousMediaLikes } from "@/src/lib/dancr/use-anonymous-media-likes";
import { DANCER_PROFILE_MEDIA_PAGE_SIZE } from "@/src/lib/dancr/media-limits";
import { imageFocalPointCss } from "@/src/lib/dancr/image-focal-point";
import { refreshedMediaIndex } from "@/src/lib/dancr/profile-media-refresh";
import profileActionFeedback from "@/public/profile-action-feedback";
import mediaFullscreen, { type MediaFullscreenController } from "@/public/profile-media-fullscreen";
import mediaProgress from "@/public/profile-media-progress";
import profileVideoViews from "@/public/profile-video-views";
import videoAutoplay from "@/public/video-autoplay-lifecycle";

type DancerPhotoCarouselProps = {
  dancerId?: string;
  preview?: boolean;
  trackVideoViews?: boolean;
  showSocialActions?: boolean;
  photos: Array<{
    id: string;
    imageUrl: string;
    imageSrcSet?: string | null;
    imageWidth?: number | null;
    imageHeight?: number | null;
    focalX?: number;
    likeCount?: number;
    isPinned?: boolean;
    isPrimary?: boolean;
    sortOrder?: number;
  }>;
  videos?: Array<{
    id: string;
    videoUrl: string;
    mobilePlaybackAvailable?: boolean;
    posterUrl?: string | null;
    durationSeconds: number;
    likeCount?: number;
    isPinned?: boolean;
    publishedAt?: string;
  }>;
  pendingVideos?: Promise<ProfileVideoResult>;
  stageName: string;
  viewerStatus?: string;
  viewerCity?: string;
  viewerAvatar?: { url: string; srcSet?: string | null; focalX?: number; focalY?: number };
  viewerVenue?: { name: string; href: string; directions?: boolean } | null;
  viewerDeal?: Pick<ComponentProps<typeof ClubDealCard>, "deal" | "deals" | "venueId" | "venueName" | "sourceType" | "dancerId" | "attributionToken" | "attributionTokens"> | null;
  prioritizeInitialPhotos?: boolean;
  featured?: boolean;
};

type ProfileVideoResult = {
  tvVideos: NonNullable<DancerPhotoCarouselProps["videos"]>;
  unavailable: boolean;
};

// Resolve into the existing gallery. A new profile or a fresher club snapshot
// must win even if the previous server stream completes after the handoff.
function useProfileVideos(request: Promise<ProfileVideoResult> | undefined) {
  const [result, setResult] = useState<{ request: Promise<ProfileVideoResult>; data: ProfileVideoResult } | null>(null);
  useEffect(() => {
    if (!request) return;
    let active = true;
    const update = (data: ProfileVideoResult) => {
      if (active) setResult({ request, data });
    };
    void request.then(update, () => update({ tvVideos: [], unavailable: true }));
    return () => { active = false; };
  }, [request]);
  return result && result.request === request ? result.data : null;
}

type PhotoMedia = {
  id: string;
  kind: "photo";
  imageUrl: string;
  imageSrcSet?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  focalX?: number;
  likeCount?: number;
  isPinned?: boolean;
  isPrimary?: boolean;
  sortOrder?: number;
};

type VideoMedia = {
  id: string;
  kind: "video";
  videoUrl: string;
  mobilePlaybackAvailable?: boolean;
  posterUrl: string | null;
  durationSeconds: number;
  likeCount?: number;
  isPinned?: boolean;
  publishedAt?: string;
};

type ProfileMedia = PhotoMedia | VideoMedia;
type MediaTab = ProfileMedia["kind"];
type MediaViewer = { kind: MediaTab; index: number };
type PlaybackFeedback = { index: number; paused: boolean; key: number };
type MediaReportTarget = {
  key: string;
  targetId: string;
  targetLabel: string;
  targetType: "dancer_profile" | "profile_photo" | "tv_video";
  title: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function orderPinnedMedia<T extends ProfileMedia>(items: T[]): T[] {
  return [...items].sort((left, right) => {
    // Home puts the portrait first, even when another photo is pinned.
    if (left.kind === "photo" && right.kind === "photo" && Boolean(left.isPrimary) !== Boolean(right.isPrimary)) {
      return left.isPrimary ? -1 : 1;
    }
    if (Boolean(left.isPinned) !== Boolean(right.isPinned)) return left.isPinned ? -1 : 1;
    if (left.kind === "photo" && right.kind === "photo") {
      return Number(left.sortOrder || 0) - Number(right.sortOrder || 0) || left.id.localeCompare(right.id);
    }
    if (left.kind === "video" && right.kind === "video") return String(right.publishedAt || "").localeCompare(String(left.publishedAt || ""));
    return 0;
  });
}

export function DancerPhotoCarousel({
  dancerId,
  preview = false,
  trackVideoViews = true,
  showSocialActions = true,
  photos,
  videos: suppliedVideos = [],
  pendingVideos,
  stageName,
  viewerStatus = "No shift posted",
  viewerCity = "",
  viewerAvatar,
  viewerVenue,
  viewerDeal,
  prioritizeInitialPhotos = false,
  featured = false,
}: DancerPhotoCarouselProps) {
  const videoResult = useProfileVideos(pendingVideos);
  const videos = videoResult?.tvVideos ?? suppliedVideos;
  const videosLoading = Boolean(pendingVideos && !videoResult);
  const videosUnavailable = videoResult?.unavailable;
  const photoMedia = useMemo<PhotoMedia[]>(
    () =>
      orderPinnedMedia(photos
        .filter((photo) => photo.imageUrl)
        .map((photo) => ({ ...photo, kind: "photo" as const }))),
    [photos],
  );
  const videoMedia = useMemo<VideoMedia[]>(
    () =>
      orderPinnedMedia(videos
        .filter((video) => video.videoUrl)
        .map((video) => ({
          ...video,
          kind: "video" as const,
          posterUrl: video.posterUrl || null,
        }))),
    [videos],
  );
  const mediaLikeSeeds = useMemo(() => [
    ...photoMedia.map((item) => ({ mediaType: "photo" as const, mediaId: item.id, likeCount: item.likeCount })),
    ...videoMedia.map((item) => ({ mediaType: "video" as const, mediaId: item.id, likeCount: item.likeCount })),
  ], [photoMedia, videoMedia]);
  // Warm only the first two rows, including while the Photos tab is selected.
  videoMedia.slice(0, 6).forEach((video) => {
    if (video.posterUrl) preload(video.posterUrl, { as: "image", fetchPriority: "low" });
  });
  const { stateFor: mediaLikeStateFor, toggle: toggleMediaLike } = useAnonymousMediaLikes(preview ? [] : mediaLikeSeeds);
  const [activeTab, setActiveTab] = useState<MediaTab>(
    photoMedia.length || !videoMedia.length ? "photo" : "video",
  );
  const [viewer, setViewer] = useState<MediaViewer | null>(null);
  const [viewerFullscreen, setViewerFullscreen] = useState(false);
  const featuredPhotoIndex = Math.max(0, photoMedia.findIndex((photo) => photo.isPrimary));
  const featuredPhoto = preview && !photoMedia.some(photo => photo.isPrimary) ? undefined : photoMedia[featuredPhotoIndex];
  const [visibleCounts, setVisibleCounts] = useState<Record<MediaTab, number>>({
    photo: DANCER_PROFILE_MEDIA_PAGE_SIZE,
    video: DANCER_PROFILE_MEDIA_PAGE_SIZE,
  });
  const [inlineMuted, setInlineMuted] = useVideoSoundPreference();
  const allowVideoWarmup = useAdaptiveVideoWarmup();
  const [viewerVideoReadyVersion, setViewerVideoReadyVersion] = useState(0);
  const [shareStatus, setShareStatus] = useState("");
  const [missingSharedPhoto, setMissingSharedPhoto] = useState(false);
  const [shareStatusIndex, setShareStatusIndex] = useState(0);
  const [reportTarget, setReportTarget] = useState<MediaReportTarget | null>(null);
  const reportReturn = useRef<(() => void) | undefined>(undefined);
  const [reportReceipt, setReportReceipt] = useState<{ id: string; createdAt: string } | null>(null);
  const [reportError, setReportError] = useState("");
  const [reportSaving, setReportSaving] = useState(false);
  const [reportedTargets, setReportedTargets] = useState<string[]>([]);
  const [playbackFeedback, setPlaybackFeedback] = useState<PlaybackFeedback | null>(null);
  const deepLinkHandled = useRef(false);
  const backButton = useRef<HTMLButtonElement | null>(null);
  const viewerFeed = useRef<HTMLDivElement | null>(null);
  const viewerSurface = useRef<HTMLDivElement | null>(null);
  const fullscreenController = useRef<MediaFullscreenController | null>(null);
  const viewerTrigger = useRef<HTMLButtonElement | null>(null);
  const pendingViewerIndex = useRef(0);
  const viewerOpeningIndex = useRef<number | null>(null);
  const viewerOpeningFrame = useRef(0);
  const playbackTapIndex = useRef<number | null>(null);
  const playbackTapTimer = useRef(0);
  const playbackFeedbackTimer = useRef(0);
  const playbackFeedbackKey = useRef(0);
  const reportAbortRef = useRef<AbortController | null>(null);
  const lazyLoadSentinel = useRef<HTMLDivElement | null>(null);
  const tabGroupId = useId();
  const activeItems: ProfileMedia[] =
    activeTab === "photo" ? photoMedia : videoMedia;
  const visibleItemCount = Math.min(visibleCounts[activeTab], activeItems.length);
  const visibleItems = activeItems.slice(0, visibleItemCount);
  const hasMoreItems = visibleItemCount < activeItems.length;
  const viewerItems: ProfileMedia[] = viewer?.kind === "photo"
    ? photoMedia
    : viewer?.kind === "video"
      ? videoMedia
      : [];
  const viewerIndex = viewer
    ? Math.min(Math.max(viewer.index, 0), Math.max(0, viewerItems.length - 1))
    : 0;
  const activeViewerItem = viewerItems[viewerIndex];
  const viewerMediaKey = JSON.stringify(viewerItems.map(item => [item.id, item.kind === "video" ? publicVideoPlaybackUrl(item) : item.imageUrl]));
  const viewerKind = viewer?.kind;
  const activeTabId = `${tabGroupId}-${activeTab}-tab`;
  const panelId = `${tabGroupId}-panel`;
  const previousMedia = useRef({ photo: photoMedia, video: videoMedia });
  const scrollViewerToIndex = useCallback((
    index: number,
    options: { instant?: boolean } = {},
  ) => {
    const feed = viewerFeed.current;
    if (!feed) return false;
    const slide = feed.querySelector<HTMLElement>(
      `[data-profile-media-viewer-index="${index}"]`,
    );
    feed.scrollTo({
      behavior: options.instant || window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      top: index === 0 ? 0 : Math.max(0, slide?.offsetTop ?? 0),
    });
    return true;
  }, []);
  useLayoutEffect(() => {
    const previous = previousMedia.current;
    previousMedia.current = { photo: photoMedia, video: videoMedia };
    if (!viewer) return;
    const next = viewer.kind === "photo" ? photoMedia : videoMedia;
    if (previous[viewer.kind] === next) return;
    const index = refreshedMediaIndex(previous[viewer.kind], next, viewer.index);
    if (index === null) { setViewer(null); return; }
    if (index !== viewer.index) {
      pendingViewerIndex.current = index;
      viewerOpeningIndex.current = null;
      setViewer({ ...viewer, index });
      scrollViewerToIndex(index, { instant: true });
    }
  }, [photoMedia, videoMedia, viewer, scrollViewerToIndex]);
  const settleViewerAtIndex = useCallback((index: number) => {
    if (viewerOpeningIndex.current !== index) return;
    window.cancelAnimationFrame(viewerOpeningFrame.current);
    let remainingFrames = 3;
    const settle = () => {
      if (viewerOpeningIndex.current !== index) return;
      scrollViewerToIndex(index, { instant: true });
      if (remainingFrames > 0) {
        remainingFrames -= 1;
        viewerOpeningFrame.current = window.requestAnimationFrame(settle);
        return;
      }
      viewerOpeningFrame.current = 0;
      pendingViewerIndex.current = index;
      if (viewerOpeningIndex.current === index) viewerOpeningIndex.current = null;
      setViewer((current) => current ? { ...current, index } : current);
    };
    viewerOpeningFrame.current = window.requestAnimationFrame(settle);
  }, [scrollViewerToIndex]);
  const currentViewerScrollIndex = useCallback(() => {
    const feed = viewerFeed.current;
    if (!feed) return 0;
    const slides = [...feed.querySelectorAll<HTMLElement>("[data-profile-media-viewer-index]")];
    if (!slides.length) return 0;
    const scrollTop = feed.scrollTop + (parseFloat(getComputedStyle(feed).scrollPaddingTop) || 0);
    if (viewerKind === "photo") {
      return profilePhotoCardScrollIndex(scrollTop, slides.map((slide) => slide.offsetTop), feed.clientHeight, feed.scrollHeight);
    }
    if (scrollTop > 0 && scrollTop + feed.clientHeight >= feed.scrollHeight - 1) return slides.length - 1;
    return slides.reduce((closestIndex, slide, index) => (
      Math.abs(slide.offsetTop - scrollTop) <
      Math.abs(slides[closestIndex].offsetTop - scrollTop)
        ? index
        : closestIndex
    ), 0);
  }, [viewerKind]);

  useEffect(() => {
    const surface = viewerSurface.current;
    if (!viewerKind || !surface) return;
    const controller = mediaFullscreen.createController(surface, {
      onChange(active, index = pendingViewerIndex.current) {
        if (active) profileActionFeedback.cancelMediaTransition(surface);
        pendingViewerIndex.current = index;
        flushSync(() => {
          setViewerFullscreen(active);
          setViewer(current => current ? { ...current, index } : current);
        });
        scrollViewerToIndex(index, { instant: true });
      },
      onLayout() {
        const index = pendingViewerIndex.current;
        const scrollTop = viewerFeed.current?.scrollTop;
        window.requestAnimationFrame(() => {
          if (viewerSurface.current === surface && pendingViewerIndex.current === index && viewerFeed.current?.scrollTop === scrollTop) {
            scrollViewerToIndex(index, { instant: true });
          }
        });
      },
    });
    fullscreenController.current = controller;
    return () => {
      profileActionFeedback.cancelMediaTransition(surface);
      controller.dispose();
      if (fullscreenController.current === controller) fullscreenController.current = null;
    };
  }, [viewerKind, scrollViewerToIndex]);

  useEffect(() => {
    if (preview || deepLinkHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const requestedKind = params.get("media");
    if (requestedKind !== "photo" && requestedKind !== "video") {
      deepLinkHandled.current = true;
      return;
    }
    const requestedItems = requestedKind === "photo" ? photoMedia : videoMedia;
    const byId = requestedKind === "photo" && params.has("photoId")
      ? photoMedia.findIndex(item => item.id === params.get("photoId")) : null;
    if (byId === -1) {
      deepLinkHandled.current = true;
      setMissingSharedPhoto(true);
      return;
    }
    if (!requestedItems.length) return;
    const requestedIndex = Number(params.get("mediaIndex"));
    const index = byId ?? (Number.isInteger(requestedIndex)
      ? Math.min(Math.max(requestedIndex, 0), requestedItems.length - 1)
      : 0);
    deepLinkHandled.current = true;
    pendingViewerIndex.current = index;
    viewerOpeningIndex.current = index;
    setActiveTab(requestedKind);
    setViewer({ kind: requestedKind, index });
    settleViewerAtIndex(index);
  }, [preview, photoMedia, settleViewerAtIndex, videoMedia]);

  useEffect(() => {
    if (activeTab === "photo" && !photoMedia.length && videoMedia.length) {
      setActiveTab("video");
    }
    if (activeTab === "video" && !videoMedia.length && photoMedia.length) {
      setActiveTab("photo");
    }
  }, [activeTab, photoMedia.length, videoMedia.length]);

  useEffect(() => {
    const sentinel = lazyLoadSentinel.current;
    if (!sentinel || !hasMoreItems) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisibleCounts((current) => ({
          ...current,
          [activeTab]: Math.min(
            activeItems.length,
            current[activeTab] + DANCER_PROFILE_MEDIA_PAGE_SIZE,
          ),
        }));
      },
      { rootMargin: "480px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [activeItems.length, activeTab, hasMoreItems, visibleItemCount]);

  useEffect(() => {
    if (!viewerKind) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusFrame = window.requestAnimationFrame(() => {
      scrollViewerToIndex(viewerOpeningIndex.current ?? pendingViewerIndex.current, { instant: true });
      backButton.current?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
    };
  }, [scrollViewerToIndex, viewerKind]);

  useEffect(() => () => {
    window.clearTimeout(playbackTapTimer.current);
    window.clearTimeout(playbackFeedbackTimer.current);
    reportAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (preview || !trackVideoViews || viewerKind !== "video") return;
    const video = viewerFeed.current?.querySelectorAll<HTMLVideoElement>("video")[viewerIndex];
    const item = videoMedia[viewerIndex];
    if (!video || !item) return;
    return profileVideoViews.mount(video, {
      videoId: item.id,
      isActive: () => video.closest("[aria-current]")?.getAttribute("aria-current") === "true",
      getAccessToken: readBrowserAccessToken,
    });
  }, [preview, trackVideoViews, viewerKind, viewerIndex, videoMedia]);

  useEffect(() => {
    if (viewerKind !== "video") return;
    const videos = [...(viewerFeed.current?.querySelectorAll<HTMLVideoElement>("video") || [])];
    const activeReady = videos[viewerIndex]?.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
    videos.forEach((video, index) => {
      const mode = document.visibilityState === "hidden"
        ? index === viewerIndex ? "retain" : "release"
        : videoBufferMode(index, viewerIndex, allowVideoWarmup, activeReady, video.hasAttribute("src"));
      if (mode === "release") {
        video.pause();
        video.preload = "none";
        if (video.hasAttribute("src")) {
          delete video.dataset.frameReady;
          video.removeAttribute("src");
          video.load();
        }
      } else if (mode === "retain") {
        video.pause();
        video.preload = "none";
      } else {
        video.preload = mode;
        if (!video.hasAttribute("src")) video.src = video.dataset.videoUrl || "";
      }
    });
  }, [allowVideoWarmup, viewerVideoReadyVersion, viewerIndex, viewerKind, viewerMediaKey]);

  useEffect(() => {
    if (!viewerKind) return;
    const feed = viewerFeed.current;
    if (!feed) return;
    let cancelled = false;
    let stopAutoplay: (() => void) | undefined;
    const videos = [...feed.querySelectorAll<HTMLVideoElement>("video")];
    videos.forEach((video, index) => {
      video.muted = inlineMuted;
      video.autoplay = index === viewerIndex && viewerKind === "video";
      if (index === viewerIndex && viewerKind === "video") {
        const eligible = () => !cancelled && video.isConnected &&
          document.visibilityState !== "hidden" && video.dataset.userPaused !== "true";
        const play = () => video.play().catch(async (error) => {
          if (!eligible() || error?.name === "AbortError") return;
          if (!video.muted) {
            video.muted = true;
            setInlineMuted(true);
            try { await video.play(); return; }
            catch (retryError) {
              if (cancelled || (retryError instanceof DOMException && retryError.name === "AbortError")) return;
            }
          }
          if (eligible()) {
            setShareStatusIndex(index);
            setShareStatus("Tap the video to start it.");
          }
        });
        stopAutoplay = videoAutoplay.mount(video, {
          isActive: () => !cancelled && video.dataset.userPaused !== "true",
          play,
        });
      } else {
        video.removeAttribute("autoplay");
        video.pause();
        delete video.dataset.userPaused;
      }
    });
    return () => { cancelled = true; stopAutoplay?.(); };
  }, [inlineMuted, setInlineMuted, viewerIndex, viewerKind, viewerMediaKey]);

  useEffect(() => {
    if (viewerKind !== "video") return;
    let resumeVideo: HTMLVideoElement | null = null;
    const suspend = () => {
      const videos = [...(viewerFeed.current?.querySelectorAll<HTMLVideoElement>("video") || [])];
      const active = videos[viewerIndex];
      if (active && !active.paused) resumeVideo = active;
      videos.forEach((video, index) => {
        video.pause();
        video.preload = "none";
        if (index !== viewerIndex && video.hasAttribute("src")) {
          delete video.dataset.frameReady;
          video.removeAttribute("src");
          video.load();
        }
      });
    };
    const resume = () => {
      if (document.visibilityState === "hidden") return;
      const video = resumeVideo;
      resumeVideo = null;
      setViewerVideoReadyVersion((version) => version + 1);
      if (video?.isConnected && video.dataset.userPaused !== "true") {
        video.preload = "auto";
        void video.play().catch(() => undefined);
      }
    };
    const visibilityChanged = () => document.visibilityState === "hidden" ? suspend() : resume();
    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("pagehide", suspend);
    window.addEventListener("pageshow", resume);
    return () => {
      resumeVideo = null;
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("pagehide", suspend);
      window.removeEventListener("pageshow", resume);
    };
  }, [viewerIndex, viewerKind]);

  const closeViewer = useCallback(function closeViewer() {
    if (profileActionFeedback.closeMediaTransition(viewerSurface.current, pendingViewerIndex.current, closeViewer)) return;
    fullscreenController.current?.dispose();
    fullscreenController.current = null;
    setViewerFullscreen(false);
    window.cancelAnimationFrame(viewerOpeningFrame.current);
    viewerOpeningFrame.current = 0;
    viewerOpeningIndex.current = null;
    setViewer(null);
    setShareStatus("");
    setReportTarget(null);
    setReportError("");
    setPlaybackFeedback(null);
    playbackTapIndex.current = null;
    window.clearTimeout(playbackTapTimer.current);
    window.clearTimeout(playbackFeedbackTimer.current);
    clearMediaDeepLink();
    const trigger = viewerTrigger.current;
    window.requestAnimationFrame(() => {
      if (!viewerSurface.current) trigger?.focus({ preventScroll: true });
    });
  }, []);

  useEffect(() => {
    if (!viewerKind) return;
    const itemCount = viewerKind === "photo" ? photoMedia.length : videoMedia.length;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (document.querySelector(".club-deal-dialog-backdrop")) return;
      if (document.querySelector(".profile-account-gate")) return;
      if (reportTarget && (reportSaving || event.key !== "Escape")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (reportTarget && !reportSaving) {
          setReportTarget(null);
          setReportError("");
          return;
        }
        if (viewerFullscreen) {
          void fullscreenController.current?.set(false);
          return;
        }
        closeViewer();
        return;
      }
      const previousKey = "ArrowUp";
      const nextKey = "ArrowDown";
      if (event.key !== previousKey && event.key !== nextKey) return;
      event.preventDefault();
      const direction = event.key === nextKey ? 1 : -1;
      const currentIndex = currentViewerScrollIndex();
      const nextIndex = Math.min(Math.max(currentIndex + direction, 0), itemCount - 1);
      if (nextIndex === currentIndex) return;
      setShareStatus("");
      scrollViewerToIndex(nextIndex);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [closeViewer, currentViewerScrollIndex, photoMedia.length, reportSaving, reportTarget, scrollViewerToIndex, videoMedia.length, viewerKind, viewerFullscreen]);

  function openViewer(
    kind: MediaTab,
    index: number,
    trigger: HTMLButtonElement,
  ) {
    viewerTrigger.current = trigger;
    pendingViewerIndex.current = index;
    viewerOpeningIndex.current = index;
    setShareStatus("");
    setReportTarget(null);
    flushSync(() => setViewer({ kind, index }));
    window.requestAnimationFrame(() => scrollViewerToIndex(index, { instant: true }));
    settleViewerAtIndex(index);
    profileActionFeedback.openMediaTransition(viewerSurface.current, trigger, index);
  }

  function showPlaybackFeedback(index: number, paused: boolean) {
    window.clearTimeout(playbackFeedbackTimer.current);
    playbackFeedbackKey.current += 1;
    setPlaybackFeedback({ index, paused, key: playbackFeedbackKey.current });
    playbackFeedbackTimer.current = window.setTimeout(() => setPlaybackFeedback(null), 850);
  }

  function handleViewerPlaybackChange(index: number, paused: boolean) {
    if (!paused && index === viewerIndex) {
      setShareStatus(current => current === playbackFailure || current === "Tap the video to start it." ? "" : current);
    }
    if (playbackTapIndex.current !== index) return;
    playbackTapIndex.current = null;
    window.clearTimeout(playbackTapTimer.current);
    showPlaybackFeedback(index, paused);
  }

  function handleViewerTap(media: HTMLImageElement | HTMLVideoElement, item: ProfileMedia, index: number) {
    const playback = media instanceof HTMLVideoElement ? () => toggleViewerPlayback(media, index) : undefined;
    if (preview || !item.id) {
      playback?.();
      return;
    }
    profileActionFeedback.profileMediaTap(media, () => {
      playbackTapIndex.current = null;
      setPlaybackFeedback(null);
      const like = mediaLikeStateFor(item.kind, item.id);
      if (like.liked || like.pending) return;
      setShareStatusIndex(index);
      setShareStatus("");
      void toggleMediaLike(item.kind, item.id, "like").catch(() => {
        setShareStatus("Unable to update this like.");
      });
    }, playback);
  }

  function toggleViewerPlayback(video: HTMLVideoElement, index: number) {
    playbackTapIndex.current = index;
    viewerFeed.current?.querySelectorAll<HTMLVideoElement>("video").forEach((other) => {
      if (other !== video) other.pause();
    });
    if (index !== viewerIndex) setViewer({ kind: "video", index });
    if (video.paused) {
      // Attach an unwarmed card's source while this tap still grants playback permission.
      if (!video.hasAttribute("src") && video.dataset.videoUrl) video.src = video.dataset.videoUrl;
      else if (video.error) video.load();
      delete video.dataset.userPaused;
      playSelectedVideo(video, index);
    } else {
      video.dataset.userPaused = "true";
      video.pause();
    }
  }

  const playbackFailure = "Video could not play. Tap to retry or choose another video.";

  function playSelectedVideo(video: HTMLVideoElement, index: number) {
    void video.play().catch((error) => {
      if (error?.name === "AbortError" || !video.paused || video.dataset.userPaused === "true"
        || document.visibilityState === "hidden" || !video.isConnected
        || video.closest("[aria-current]")?.getAttribute("aria-current") !== "true") return;
      setShareStatusIndex(index);
      setShareStatus(playbackFailure);
    });
  }

  function viewerShareUrl(item: ProfileMedia, index = viewerIndex) {
    if (item.kind === "video") {
      return new URL(`/tv/${encodeURIComponent(item.id)}`, window.location.origin).toString();
    }
    const url = new URL(window.location.href);
    url.searchParams.set("media", "photo");
    url.searchParams.set("mediaIndex", String(index));
    url.searchParams.set("photoId", item.id);
    return url.toString();
  }

  async function copyViewerShareUrl(url: string) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return;
    }
    const textarea = document.createElement("textarea");
    textarea.value = url;
    textarea.readOnly = true;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    if (!copied) throw new Error("Unable to copy media link");
  }

  async function shareViewerItem(item = activeViewerItem, index = viewerIndex) {
    if (preview || !item) return;
    const url = viewerShareUrl(item, index);
    const isVideo = item.kind === "video";
    const restore = typeof navigator.share === "function" ? captureViewerPosition(index) : undefined;
    setShareStatusIndex(index);
    setShareStatus("");
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${stageName} on ${isVideo ? "MyDancr TV" : "MyDancr"}`,
          text: `${isVideo ? "Watch" : "View"} ${stageName} on ${isVideo ? "MyDancr TV" : "MyDancr"}.`,
          url,
        });
        void recordPublicEngagementShare(item.kind, item.id);
        setShareStatus(isVideo ? "Video shared." : "Photo shared.");
        return;
      }
      await copyViewerShareUrl(url);
      void recordPublicEngagementShare(item.kind, item.id);
      setShareStatus(isVideo ? "Video link copied." : "Photo link copied.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareStatus(isVideo ? "Unable to share this video." : "Unable to share this photo.");
    } finally {
      restore?.();
    }
  }

  function captureViewerPosition(index: number) {
    const slide = viewerFeed.current?.querySelector(`[data-profile-media-viewer-index="${index}"]`);
    return profileActionFeedback.captureMediaPosition(slide);
  }

  function activeMediaReportTarget(item = activeViewerItem, index = viewerIndex): MediaReportTarget | null {
    if (!item || !dancerId) return null;
    if (item.kind === "video" && UUID_PATTERN.test(item.id)) {
      return {
        key: `tv_video:${item.id}`,
        targetId: item.id,
        targetLabel: `${stageName} profile video ${index + 1}`,
        targetType: "tv_video",
        title: "Report video",
      };
    }
    if (UUID_PATTERN.test(item.id)) {
      return {
        key: `profile_photo:${item.id}`,
        targetId: item.id,
        targetLabel: `${stageName} profile photo ${index + 1}`,
        targetType: "profile_photo",
        title: "Report photo",
      };
    }
    return {
      key: `dancer_profile:${dancerId}:${item.kind}`,
      targetId: dancerId,
      targetLabel: `${stageName} profile ${item.kind}`,
      targetType: "dancer_profile",
      title: `Report ${item.kind}`,
    };
  }

  useLayoutEffect(() => {
    if (!reportTarget) {
      reportReturn.current?.();
      reportReturn.current = undefined;
    }
  }, [reportTarget]);

  function openMediaReport(item = activeViewerItem, index = viewerIndex) {
    const target = activeMediaReportTarget(item, index);
    if (preview || !target || reportSaving || reportedTargets.includes(target.key)) return;
    reportReturn.current = captureViewerPosition(index);
    setShareStatusIndex(index);
    setReportError("");
    setReportReceipt(null);
    setReportTarget(target);
  }

  async function submitMediaReport(reason: PublicReportReason) {
    if (preview || !reportTarget || reportSaving) return;
    const controller = new AbortController();
    reportAbortRef.current?.abort();
    reportAbortRef.current = controller;
    setReportSaving(true);
    setReportError("");
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      const accessToken = readBrowserAccessToken("customer");
      if (accessToken) headers.authorization = `Bearer ${accessToken}`;
      const response = await fetch("/api/reports", {
        method: "POST",
        headers,
        credentials: "same-origin",
        body: JSON.stringify({
          targetType: reportTarget.targetType,
          targetId: reportTarget.targetId,
          targetLabel: reportTarget.targetLabel,
          ...reason,
          caseKind: "safety",
        }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      if (!response.ok || !data.ok || !data.report?.id) {
        throw new Error(data.error || "Unable to submit report.");
      }
      setReportedTargets((current) => current.includes(reportTarget.key) ? current : [...current, reportTarget.key]);
      setShareStatus(`Report received. Case reference: ${data.report.id}. Save for follow-up with support@mydancr.com.`);
      setReportReceipt(data.report);
    } catch (error) {
      if (controller.signal.aborted) return;
      setReportError(error instanceof Error ? error.message : "Unable to submit report.");
    } finally {
      if (reportAbortRef.current === controller) reportAbortRef.current = null;
      if (!controller.signal.aborted) setReportSaving(false);
    }
  }

  function handleViewerScroll() {
    if (viewerOpeningIndex.current !== null) {
      scrollViewerToIndex(viewerOpeningIndex.current, { instant: true });
      return;
    }
    const nextIndex = Math.min(
      Math.max(currentViewerScrollIndex(), 0),
      Math.max(0, viewerItems.length - 1),
    );
    if (nextIndex !== viewerIndex) {
      viewerFeed.current?.querySelectorAll<HTMLDetailsElement>(".profile-media-control-options[open]").forEach((menu) => { menu.open = false; });
    }
    pendingViewerIndex.current = nextIndex;
    setViewer((current) => {
      if (!current || current.index === nextIndex) return current;
      return { ...current, index: nextIndex };
    });
    setShareStatus("");
  }

  function renderViewerControls(item: ProfileMedia, index: number, openDeal?: (trigger: HTMLElement | null) => void) {
    const target = activeMediaReportTarget(item, index);
    const workingNow = viewerStatus === "Working Now";
    const avatarUrl = viewerAvatar?.url || (preview ? "" : featuredPhoto?.imageUrl);
    return (
      <>
        <div className="profile-media-control-tools" role="group" aria-label={`${item.kind === "video" ? "Video" : "Photo"} options`}>
          <details className="profile-media-control-options" data-compact-menu onKeyDown={(event) => {
            if (event.key !== "Escape" || !event.currentTarget.open) return;
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }}>
            <summary className="profile-media-control-overflow" aria-label={`${item.kind === "video" ? "Video" : "Photo"} options`}
              onClick={(event) => {
                const selected = event.currentTarget.parentElement;
                viewerFeed.current?.querySelectorAll<HTMLDetailsElement>(".profile-media-control-options[open]").forEach((menu) => { if (menu !== selected) menu.open = false; });
              }}><span aria-hidden="true">•••</span></summary>
            <div className="profile-media-control-options-panel">
              <button className="profile-media-viewer-report" type="button" aria-haspopup="dialog"
                disabled={!target || reportSaving || reportedTargets.includes(target.key)}
                onClick={() => openMediaReport(item, index)}>
                <ReportIcon /><span>{target && reportedTargets.includes(target.key) ? "Media reported" : `Report ${item.kind}`}</span>
              </button>
            </div>
          </details>
        </div>
        <div className="profile-media-viewer-footer">
          <div className="profile-media-viewer-copy">
            <button className="profile-media-identity" type="button" onClick={closeViewer} aria-label={`Back to ${stageName} profile`}>
              <span className="profile-media-avatar" data-dancer-avatar="" data-working-now={workingNow ? "true" : undefined} aria-hidden="true">
                <span data-dancer-avatar-border="">{stageName.charAt(0).toLocaleUpperCase()}
                  {avatarUrl ? <img src={avatarUrl} srcSet={viewerAvatar?.srcSet || undefined} sizes="48px" width={48} height={48} alt="" loading="lazy" decoding="async"
                    style={{ objectPosition: imageFocalPointCss(viewerAvatar?.focalX, viewerAvatar?.focalY) }} onError={(event) => { event.currentTarget.hidden = true; }} /> : null}
                </span>
              </span>
              <span className="profile-media-identity-text"><strong>{stageName}</strong>{viewerCity ? <span className="profile-media-identity-meta">{viewerCity}</span> : null}</span>
            </button>
            <div className="profile-media-context">
              <span className={`profile-media-schedule${workingNow ? " is-now" : ""}`}>{workingNow ? "Working Now" : "Not working now"}</span>
              {workingNow && viewerVenue ? <div className="profile-media-club-row">
                <a className="profile-media-venue"
                  onClick={preview && !viewerVenue.directions ? event => event.preventDefault() : undefined}
                  href={viewerVenue.href} target={viewerVenue.directions ? "_blank" : undefined}
                  rel={viewerVenue.directions ? "noopener noreferrer" : undefined}
                  aria-label={viewerVenue.directions ? `Directions to ${viewerVenue.name}` : `Open ${viewerVenue.name} club profile`}><VenuePinIcon /><span>{viewerVenue.name}</span></a>
                {!preview && viewerDeal && openDeal ? <button className="profile-media-entry" type="button" onClick={(event) => openDeal(event.currentTarget)} aria-label={`View Free Entry for ${viewerVenue.name}`}><span className="free-entry-label">Free Entry</span><span className="free-entry-cue" aria-hidden="true">›</span></button> : null}
              </div> : null}
            </div>
          </div>
          <div className="profile-media-viewer-actions">
            {item.kind === "video" ? (
              <button
                aria-label={inlineMuted ? "Turn sound on" : "Mute video"}
                aria-pressed={!inlineMuted}
                className="profile-media-viewer-sound"
                onClick={() => setInlineMuted((muted) => !muted)}
                type="button"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M11 5 7 9H3v6h4l4 4V5Z" />
                  {inlineMuted ? <path d="m16 9 5 5m0-5-5 5" /> : <path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12" />}
                </svg>
              </button>
            ) : null}
            {showSocialActions ? <DancerMediaFollowButton stageName={stageName} /> : null}
            {(() => {
              const like = preview ? { liked: false, likeCount: item.likeCount || 0, pending: false } : mediaLikeStateFor(item.kind, item.id);
              return (
                <MediaLikeButton
                  className="profile-media-viewer-like"
                  liked={like.liked}
                  likeCount={like.likeCount}
                  mediaType={item.kind}
                  pending={like.pending}
                  onToggle={() => {
                    if (preview) return;
                    setShareStatusIndex(index);
                    setShareStatus("");
                    void toggleMediaLike(item.kind, item.id).catch(() => {
                      setShareStatus("Unable to update this like.");
                    });
                  }}
                />
              );
            })()}
            {showSocialActions ? <button
              aria-label={item.kind === "video" ? "Share this TV video" : "Share this profile photo"}
              className="profile-media-viewer-share"
              onClick={() => void shareViewerItem(item, index)}
              type="button"
            >
              <ShareIcon />
            </button> : null}
            <button className="profile-media-control-fullscreen" type="button"
              aria-label={viewerFullscreen ? "Exit full-screen media" : "View media full screen"} aria-pressed={viewerFullscreen}
              onClick={() => {
                pendingViewerIndex.current = index;
                void fullscreenController.current?.set(!viewerFullscreen);
              }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={viewerFullscreen ? "M8 8H3V3M16 8h5V3M21 21v-5h-5M3 21v-5h5" : "M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"} /></svg>
            </button>
            <span aria-live="polite" className="profile-media-viewer-share-status">
              {shareStatusIndex === index ? shareStatus : ""}
            </span>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
    {featured ? (
      <aside className="profile-featured-column" aria-label="Featured profile photo" data-working-now={viewerStatus === "Working Now"}>
        {featuredPhoto ? (
          <>
            <button
              className="profile-featured-open"
              type="button"
              aria-label={`Open ${stageName} main photo`}
              onClick={(event) => openViewer("photo", featuredPhotoIndex, event.currentTarget)}
            >
              <img
                key={featuredPhoto.imageUrl}
                className="profile-featured-photo"
                alt={`${stageName} profile photo`}
                data-image-state="loading"
                decoding="async"
                fetchPriority="high"
                sizes="(max-width: 759px) 100vw, (max-width: 1180px) 54vw, 638px"
                src={featuredPhoto.imageUrl}
                srcSet={featuredPhoto.imageSrcSet || undefined}
                onLoad={markImageReady}
                onError={markImageUnavailable}
                ref={prepareFeaturedPhoto}
              />
            </button>
          </>
        ) : <span className="profile-featured-empty">No approved profile photos yet.</span>}
      </aside>
    ) : null}
    <section
      aria-label={`${stageName} approved profile media`}
      className="profile-media-section"
      data-dancer-media-tabs
      data-profile-media-open={Boolean(viewer && activeViewerItem)}
    >
      <div
        aria-label={`${stageName} media type`}
        className="profile-media-tabs"
        role="tablist"
      >
        <button
          aria-controls={panelId}
          aria-label={`Photos, ${photoMedia.length}`}
          aria-selected={activeTab === "photo"}
          className={activeTab === "photo" ? "active" : ""}
          disabled={!photoMedia.length}
          id={`${tabGroupId}-photo-tab`}
          onClick={() => setActiveTab("photo")}
          role="tab"
          type="button"
        >
          <svg aria-hidden="true" className="profile-media-tab-icon" viewBox="0 0 24 24">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <circle cx="8.5" cy="9" r="1.5" />
            <path d="m5 17 4.5-4.5 3.2 3.2 2.2-2.2L19 17" />
          </svg>
          <span className="profile-media-tab-label">Photos</span>
          <span aria-hidden="true" className="profile-media-tab-count">
            {photoMedia.length}
          </span>
        </button>
        <button
          aria-controls={panelId}
          aria-busy={videosLoading || undefined}
          aria-label={videosLoading ? "Loading profile videos" : videosUnavailable ? "Videos unavailable" : `Videos, ${videoMedia.length}`}
          aria-selected={activeTab === "video"}
          className={activeTab === "video" ? "active" : ""}
          disabled={!videoMedia.length}
          id={`${tabGroupId}-video-tab`}
          onClick={() => setActiveTab("video")}
          role="tab"
          type="button"
        >
          <svg aria-hidden="true" className="profile-media-tab-icon" viewBox="0 0 24 24">
            <rect x="3" y="5" width="18" height="14" rx="3" />
            <path className="profile-media-tab-play" d="m10 9 5 3-5 3Z" />
          </svg>
          <span className="profile-media-tab-label">Videos</span>
          <span aria-hidden="true" className="profile-media-tab-count">
            {videosLoading ? "…" : videosUnavailable ? "—" : videoMedia.length}
          </span>
        </button>
      </div>
      <div
        aria-label={`${stageName} ${activeTab === "photo" ? "photos" : "videos"}`}
        aria-labelledby={activeTabId}
        className="profile-media-grid"
        id={panelId}
        role="tabpanel"
      >
        {visibleItems.map((item, index) => (
          <div className="profile-media-grid-cell" key={`${item.kind}-${item.id}`}>
            {item.kind === "photo" && item.isPinned ? <svg className="dancer-photo-pin-indicator" role="img" aria-label="Pinned photo" viewBox="0 0 24 24"><path d="m16 3 5 5-4 1-3 5-4-4 5-3 1-4Z" /><path d="m9 9 6 6M12 12l-7 7" /></svg> : null}
            <button
              aria-label={`Open ${stageName} ${item.kind} ${index + 1} of ${activeItems.length}`}
              className={`profile-media-grid-item is-${item.kind}`}
              data-media-thumb-index={index}
              data-featured={featured && item.kind === "photo" && item.id === featuredPhoto?.id || undefined}
              onClick={(event) => openViewer(item.kind, index, event.currentTarget)}
              type="button"
            >
              {item.kind === "photo" ? (
                <picture style={{ display: "contents" }}>
                  <source
                    media="(max-width: 520px)"
                    sizes="calc((100vw - 20px) / 3)"
                    srcSet={item.imageSrcSet?.split(",").filter(source => {
                      const width = Number(source.trim().match(/\s+(\d+)w$/)?.[1]);
                      return width > 0 && width <= 320;
                    }).join(",") || undefined}
                  />
                  <img
                    key={item.imageUrl}
                    alt=""
                    aria-hidden="true"
                    data-image-state="loading"
                    decoding="async"
                    draggable={false}
                    height={item.imageHeight || undefined}
                    loading={prioritizeInitialPhotos && (photoMedia.length <= DANCER_PROFILE_MEDIA_PAGE_SIZE || index < 6) ? "eager" : "lazy"}
                    fetchPriority={prioritizeInitialPhotos && index < 3 ? "high" : "auto"}
                    onError={markImageUnavailable}
                    onLoad={markImageReady}
                    ref={settleImageElement}
                    sizes="(max-width: 720px) calc((100vw - 6px) / 3), 250px"
                    src={item.imageUrl}
                    srcSet={item.imageSrcSet || undefined}
                    width={item.imageWidth || undefined}
                  />
                </picture>
              ) : (
                <>
                  {item.posterUrl ? (
                    <img
                      key={item.posterUrl}
                      alt=""
                      aria-hidden="true"
                      data-image-state="loading"
                      decoding="async"
                      draggable={false}
                      loading={index < 6 ? "eager" : "lazy"}
                      fetchPriority="low"
                      onError={markImageUnavailable}
                      onLoad={markImageReady}
                      ref={settleImageElement}
                      src={item.posterUrl}
                    />
                  ) : (
                    <span aria-hidden="true" className="profile-media-poster-placeholder" />
                  )}
                  <span aria-hidden="true" className="profile-media-play" />
                </>
              )}
            </button>
          </div>
        ))}
        {hasMoreItems ? (
          <div
            aria-hidden="true"
            className="profile-media-grid-sentinel"
            data-profile-media-lazy-sentinel
            ref={lazyLoadSentinel}
          />
        ) : null}
        {activeItems.length ? (
          <span aria-live="polite" className="profile-media-grid-status">
            Showing {visibleItemCount} of {activeItems.length} {activeTab === "photo" ? "photos" : "videos"}
          </span>
        ) : null}
        {!activeItems.length && videosLoading ? (
          <span className="profile-media-grid-loading" role="status" aria-label="Loading profile videos" />
        ) : null}
        {!activeItems.length && !videosLoading && !videosUnavailable ? (
          <p className="profile-media-empty">
            No approved {activeTab === "photo" ? "photos" : "videos"} yet.
          </p>
        ) : null}
      </div>
      {missingSharedPhoto && <p role="status">This photo is no longer available.</p>}
      {videosUnavailable ? <p role="status">Videos are temporarily unavailable. Reload the page to try again.</p> : null}
      {viewer && activeViewerItem ? (
        <ProfileMediaDealHost deal={viewerStatus === "Working Now" ? viewerDeal : null}>
          {(openDeal) => (
        <div
          aria-label={`${stageName} ${viewer.kind} viewer`}
          aria-modal="true"
          className={`profile-media-viewer profile-media-card-feed is-${viewer.kind}${viewerFullscreen ? " is-media-fullscreen" : ""}`}
          ref={viewerSurface}
          data-profile-media-heading={`${stageName} · ${viewer.kind === "photo" ? "Photos" : "Videos"}`}
          role="dialog"
          onClick={(event) => {
            if ((event.target as Element).closest(".profile-media-control-options")) return;
            event.currentTarget.querySelectorAll<HTMLDetailsElement>(".profile-media-control-options[open]").forEach((menu) => { menu.open = false; });
          }}
        >
          <div
            className="profile-media-viewer-stage"
            data-profile-media-scroll-feed
            onScroll={handleViewerScroll}
            ref={viewerFeed}
          >
            <div className="profile-media-card-header">
              <div className="profile-media-card-heading">
                {stageName} · {viewer.kind === "photo" ? "Photos" : "Videos"}
              </div>
            </div>
            {viewerItems.map((item, index) => (
              <section
                aria-label={`${stageName} ${item.kind} ${index + 1} of ${viewerItems.length}`}
                aria-current={index === viewerIndex ? "true" : undefined}
                className="profile-media-viewer-slide"
                data-profile-media-viewer-index={index}
                data-profile-photo-card={item.kind === "photo" ? "true" : undefined}
                data-media-controls={item.kind === "photo" && item.imageWidth && item.imageHeight
                  ? item.imageWidth / item.imageHeight >= .8 ? "below" : "overlay" : undefined}
                style={item.kind === "photo" && item.imageWidth && item.imageHeight ? {
                  "--profile-media-card-ratio": `${item.imageWidth} / ${item.imageHeight}`,
                } as CSSProperties : undefined}
                key={`${item.kind}-viewer-${item.id}`}
              >
                <button
                  aria-label="Back to dancer profile"
                  className="profile-media-card-back"
                  onClick={closeViewer}
                  ref={index === viewerIndex ? backButton : undefined}
                  type="button"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24">
                    <path d="M19 12H5m7-7-7 7 7 7" />
                  </svg>
                </button>
                {item.kind === "photo" ? (
                  // The top card stays selected while two following cards can be visible.
                  // Load both neighbors eagerly, keeping the rest of the gallery deferred.
                  <img
                    key={item.imageUrl}
                    alt={`${stageName} photo ${index + 1} of ${viewerItems.length}`}
                    data-image-state="loading"
                    decoding={index === viewerIndex ? "sync" : "async"}
                    draggable={false}
                    height={item.imageHeight || undefined}
                    loading={Math.abs(index - viewerIndex) <= 2 ? "eager" : "lazy"}
                    onClick={(event) => handleViewerTap(event.currentTarget, item, index)}
                    onDoubleClick={(event) => event.preventDefault()}
                    onError={markImageUnavailable}
                    onLoad={markImageReady}
                    ref={settleImageElement}
                    sizes="100vw"
                    src={Math.abs(index - viewerIndex) <= 2 ? item.imageUrl : undefined}
                    srcSet={Math.abs(index - viewerIndex) <= 2 ? item.imageSrcSet || undefined : undefined}
                    width={item.imageWidth || undefined}
                  />
                ) : (
                  <>
                  <video
                    key={publicVideoPlaybackUrl(item)}
                    ref={videoResourceRef}
                    aria-label={`${stageName} video ${index + 1} of ${viewerItems.length}`}
                    controls={false}
                    controlsList="nofullscreen noremoteplayback nodownload"
                    disablePictureInPicture
                    loop
                    muted={inlineMuted}
                    onClick={(event) => handleViewerTap(event.currentTarget, item, index)}
                    onDoubleClick={(event) => event.preventDefault()}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      toggleViewerPlayback(event.currentTarget, index);
                    }}
                    onPause={() => handleViewerPlaybackChange(index, true)}
                    onPlay={() => handleViewerPlaybackChange(index, false)}
                    onLoadedMetadata={(event) => {
                      const video = event.currentTarget;
                      sizeProfileMediaCard(video, video.videoWidth, video.videoHeight, "video");
                    }}
                    onLoadedData={() => {
                      if (index === viewerIndex) setViewerVideoReadyVersion((version) => version + 1);
                    }}
                    onEmptied={(event) => { delete event.currentTarget.dataset.frameReady; }}
                    onError={(event) => {
                      const video = event.currentTarget;
                      const retry = fallbackPublicVideoSource(video);
                      if (index !== viewerIndex || !video.hasAttribute("src") || document.visibilityState === "hidden" || video.dataset.userPaused === "true") return;
                      if (retry) playSelectedVideo(video, index);
                      else {
                        setShareStatusIndex(index);
                        setShareStatus(playbackFailure);
                      }
                    }}
                    onPointerDown={() => {
                      playbackTapIndex.current = index;
                      window.clearTimeout(playbackTapTimer.current);
                      playbackTapTimer.current = window.setTimeout(() => {
                        if (playbackTapIndex.current === index) playbackTapIndex.current = null;
                      }, 500);
                    }}
                    onVolumeChange={(event) => {
                      if (event.currentTarget.muted !== inlineMuted) {
                        setInlineMuted(event.currentTarget.muted);
                      }
                    }}
                    playsInline
                    role="button"
                    tabIndex={index === viewerIndex ? 0 : -1}
                    poster={Math.abs(index - viewerIndex) <= 2 ? item.posterUrl || undefined : undefined}
                    preload="none"
                    data-video-url={publicVideoPlaybackUrl(item)}
                    data-full-video-url={item.videoUrl}
                  />
                  {item.posterUrl ? (
                    <img
                      alt=""
                      aria-hidden="true"
                      className="profile-media-video-poster"
                      decoding="async"
                      draggable={false}
                      loading="eager"
                      onError={markImageUnavailable}
                      onLoad={(event) => {
                        const poster = event.currentTarget;
                        sizeProfileMediaCard(poster, poster.naturalWidth, poster.naturalHeight, "poster");
                      }}
                      src={Math.abs(index - viewerIndex) <= 2 ? item.posterUrl : undefined}
                    />
                  ) : null}
                  </>
                )}
                {!preview && item.id ? <span className="tv-like-heart" aria-hidden="true"><HeartIcon /></span> : null}
                {item.kind === "video" && playbackFeedback?.index === index ? (
                  <span
                    aria-hidden="true"
                    className="profile-media-playback-feedback"
                    key={playbackFeedback.key}
                  >
                    <PlaybackFeedbackIcon paused={playbackFeedback.paused} />
                  </span>
                ) : null}
                {item.kind === "video" ? <ProfileVideoProgress /> : null}
                {renderViewerControls(item, index, openDeal)}
              </section>
            ))}
          </div>
          {reportTarget ? (
            <PublicReportReasonDialog
              receipt={reportReceipt}
              error={reportError}
              onClose={() => setReportTarget(null)}
              onReason={(reason) => void submitMediaReport(reason)}
              saving={reportSaving}
              title={reportTarget.title}
              titleId="profile-media-report-title"
            />
          ) : null}
        </div>
          )}
        </ProfileMediaDealHost>
      ) : null}
    </section>
    </>
  );
}

function ProfileVideoProgress() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = host.current;
    const video = container?.parentElement?.querySelector("video");
    if (container && video) return mediaProgress.mount(video, container);
  }, []);
  return <div className="profile-media-video-progress" ref={host} />;
}

function ProfileMediaDealHost({ deal, children }: {
  deal: DancerPhotoCarouselProps["viewerDeal"];
  children: (openDeal?: (trigger: HTMLElement | null) => void) => ReactNode;
}) {
  return deal ? <ClubDealCard {...deal} renderTrigger={children} /> : children();
}

function ShareIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4" />
    </svg>
  );
}

function VenuePinIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

function ReportIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M5 21V4" />
      <path d="M5 5h11l-1.8 3L16 11H5" />
    </svg>
  );
}

function PlaybackFeedbackIcon({ paused }: { paused: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d={paused ? "m9 7 8 5-8 5Z" : "M7 6h3v12H7zM14 6h3v12h-3z"} />
    </svg>
  );
}

function markImageReady(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.dataset.imageState = "ready";
  sizeProfilePhotoCard(event.currentTarget);
}

function markImageUnavailable(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.dataset.imageState = "error";
}

function settleImageElement(image: HTMLImageElement | null) {
  if (!image?.complete) return;
  image.dataset.imageState = image.naturalWidth > 0 ? "ready" : "error";
  sizeProfilePhotoCard(image);
}

// Only a variant of the same image can stand in for the avatar. A separate
// face crop must never briefly display the full portrait.
function prepareFeaturedPhoto(photo: HTMLImageElement | null) {
  if (!photo) return;
  settleImageElement(photo);
  const avatar = photo.closest(".public-profile-shell")?.querySelector<HTMLImageElement>(".profile-titlebar-avatar img");
  if (!avatar || !avatar.src || avatar.src !== photo.src || (avatar.complete && avatar.naturalWidth)) return;
  const clear = () => avatar.style.removeProperty("background");
  const preview = () => {
    if (!photo.currentSrc || !photo.naturalWidth || (avatar.complete && avatar.naturalWidth)) return;
    avatar.style.background = `${avatar.style.objectPosition || "center"} / cover no-repeat url(${JSON.stringify(photo.currentSrc)})`;
    avatar.addEventListener("load", clear, { once: true });
  };
  if (photo.complete) preview();
  else photo.addEventListener("load", preview, { once: true });
  return () => {
    photo.removeEventListener("load", preview);
    avatar.removeEventListener("load", clear);
    clear();
  };
}

function profilePhotoCardScrollIndex(scrollTop: number, offsets: number[], viewportHeight: number, scrollHeight: number) {
  if (!offsets.length) return 0;
  if (scrollTop > 0 && scrollTop + viewportHeight >= scrollHeight - 1) return offsets.length - 1;
  return offsets.reduce((active, offset, index) => offset <= scrollTop + 1 ? index : active, 0);
}

function sizeProfilePhotoCard(image: HTMLImageElement) {
  sizeProfileMediaCard(image, image.naturalWidth, image.naturalHeight);
}

function sizeProfileMediaCard(media: HTMLElement, width: number, height: number, source = "photo") {
  const slide = media.closest<HTMLElement>("[data-profile-media-viewer-index]");
  const feed = slide?.closest<HTMLElement>(".profile-media-viewer-stage");
  if (!slide || !feed || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
  if (source === "poster" && slide.dataset.mediaRatioSource === "video") return;
  slide.dataset.mediaRatioSource = source;
  const ratio = `${width} / ${height}`;
  if (slide.style.getPropertyValue("--profile-media-card-ratio") === ratio) return;
  const anchor = [...feed.querySelectorAll<HTMLElement>("[data-profile-media-viewer-index]")].reverse()
    .find((card) => card.offsetTop <= feed.scrollTop + 1);
  const before = anchor?.offsetTop || 0;
  slide.style.setProperty("--profile-media-card-ratio", ratio);
  slide.dataset.mediaControls = width / height >= .8 ? "below" : "overlay";
  if (anchor && anchor.offsetTop !== before) feed.scrollTo({ top: feed.scrollTop + anchor.offsetTop - before, behavior: "instant" });
}

function clearMediaDeepLink() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("media") && !url.searchParams.has("mediaIndex")) return;
  url.searchParams.delete("media");
  url.searchParams.delete("mediaIndex");
  url.searchParams.delete("photoId");
  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
}
