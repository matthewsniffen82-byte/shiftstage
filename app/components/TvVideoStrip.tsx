"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import videoAutoplay from "@/public/video-autoplay-lifecycle";
import { MediaLikeButton } from "@/app/components/MediaLikeButton";
import { recordPublicEngagementShare } from "@/src/lib/dancr/engagement-client";
import type { MyDancrTvVideo } from "@/src/lib/dancr/tv";
import { useAdaptiveVideoWarmup } from "@/src/lib/dancr/use-adaptive-video-warmup";
import { useVideoSoundPreference } from "@/src/lib/dancr/use-video-sound-preference";
import { useAnonymousMediaLikes } from "@/src/lib/dancr/use-anonymous-media-likes";
import { videoPosterRef } from "@/src/lib/dancr/video-resource-ref";

export function TvVideoStrip({
  title,
  videos,
  showDancerName = true,
}: {
  title: string;
  videos: MyDancrTvVideo[];
  showDancerName?: boolean;
}) {
  const [activeVideo, setActiveVideo] = useState<MyDancrTvVideo | null>(null);
  const [viewerStatus, setViewerStatus] = useState("");
  const [playbackFeedback, setPlaybackFeedback] = useState<{ paused: boolean; key: number } | null>(null);
  const [viewerMuted, setViewerMuted] = useVideoSoundPreference();
  const [playbackMuted, setPlaybackMuted] = useState(true);
  const allowVideoWarmup = useAdaptiveVideoWarmup();
  const mediaLikeSeeds = useMemo(() => videos.map((video) => ({
    mediaType: "video" as const,
    mediaId: video.id,
    likeCount: video.likeCount,
  })), [videos]);
  const { stateFor: mediaLikeStateFor, toggle: toggleMediaLike } = useAnonymousMediaLikes(mediaLikeSeeds);
  const [viewerReadyVideoId, setViewerReadyVideoId] = useState("");
  const viewerVideo = useRef<HTMLVideoElement | null>(null);
  const previewCards = useRef<Record<string, HTMLButtonElement | null>>({});
  const closeButton = useRef<HTMLButtonElement | null>(null);
  const swipeStartX = useRef<number | null>(null);
  const swipeHandled = useRef(false);
  const playbackFeedbackTimer = useRef(0);
  const playbackFeedbackKey = useRef(0);
  const activeIndex = activeVideo
    ? videos.findIndex((video) => video.id === activeVideo.id)
    : -1;
  const previewPlaybackKey = JSON.stringify(videos.map((video) => [video.id, video.videoUrl]));
  const viewerOpen = Boolean(activeVideo);

  useEffect(() => {
    const cards = Object.values(previewCards.current).filter(
      (card): card is HTMLButtonElement => Boolean(card),
    );
    if (!cards.length) return;
    if (viewerOpen) {
      cards.forEach(pausePreviewCard);
      return;
    }
    let activeCard: HTMLButtonElement | null = null;
    let stopAutoplay: (() => void) | undefined;
    const activate = (card: HTMLButtonElement) => {
      playPreviewCard(card);
      if (card === activeCard) return;
      stopAutoplay?.();
      activeCard = card;
      const video = card.querySelector("video");
      if (video) stopAutoplay = videoAutoplay.mount(video, {
        isActive: () => activeCard === card && video.autoplay,
        play: () => playPreviewCard(card),
      });
    };
    const deactivate = (card: HTMLButtonElement) => {
      if (card === activeCard) {
        stopAutoplay?.();
        activeCard = null;
      }
      pausePreviewCard(card);
    };

    if (!("IntersectionObserver" in window)) {
      activate(cards[0]);
      return () => deactivate(cards[0]);
    }

    const visibility = new Map<HTMLButtonElement, number>();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        visibility.set(entry.target as HTMLButtonElement, entry.intersectionRatio);
      });
      const mostVisible = cards.reduce<HTMLButtonElement | null>((current, card) => {
        const ratio = visibility.get(card) || 0;
        const currentRatio = current ? visibility.get(current) || 0 : 0;
        return ratio > currentRatio ? card : current;
      }, null);
      cards.forEach((card) => {
        if (card === mostVisible && (visibility.get(card) || 0) >= 0.65) {
          activate(card);
        } else {
          deactivate(card);
        }
      });
    }, { threshold: [0, 0.65, 0.9] });

    cards.forEach((card) => observer.observe(card));
    return () => {
      observer.disconnect();
      cards.forEach(deactivate);
    };
  }, [viewerOpen, previewPlaybackKey]);

  useEffect(() => () => window.clearTimeout(playbackFeedbackTimer.current), []);

  useEffect(() => {
    if (!activeVideo) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    const showKeyboardVideo = (direction: -1 | 1) => {
      setActiveVideo((current) => {
        if (!current) return current;
        const currentIndex = videos.findIndex((video) => video.id === current.id);
        return videos[currentIndex + direction] || current;
      });
      setViewerStatus("");
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveVideo(null);
      if (event.key === "ArrowLeft") showKeyboardVideo(-1);
      if (event.key === "ArrowRight") showKeyboardVideo(1);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [activeVideo, videos]);

  function showRelativeVideo(direction: -1 | 1) {
    setActiveVideo((current) => {
      if (!current) return current;
      const currentIndex = videos.findIndex((video) => video.id === current.id);
      const nextIndex = currentIndex + direction;
      return videos[nextIndex] || current;
    });
    setViewerStatus("");
  }

  async function toggleViewerPlayback() {
    const video = viewerVideo.current;
    if (!video) return;
    if (video.paused) {
      if (video.error) video.load();
      delete video.dataset.userPaused;
      if (await playViewerVideo(video)) showPlaybackFeedback(false);
      return;
    }
    video.dataset.userPaused = "true";
    video.pause();
    showPlaybackFeedback(true);
  }

  const playViewerVideo = useCallback(async (video: HTMLVideoElement) => {
    const eligible = () => video === viewerVideo.current && document.visibilityState !== "hidden" && video.dataset.userPaused !== "true";
    if (!eligible()) return false;
    video.muted = viewerMuted || video.dataset.autoplayMuted === "true";
    video.defaultMuted = video.muted;
    if (video.muted) video.setAttribute("muted", "");
    setPlaybackMuted(video.muted);
    try {
      await video.play();
      if (!eligible()) return false;
      setViewerStatus("");
      return true;
    } catch (error) {
      if (!eligible() || (error instanceof DOMException && error.name === "AbortError")) return false;
    }

    if (!video.muted) {
      video.dataset.autoplayMuted = "true";
      video.muted = true;
      video.defaultMuted = true;
      video.setAttribute("muted", "");
      setPlaybackMuted(true);
      try {
        await video.play();
        if (!eligible()) return false;
        setViewerStatus("");
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return false;
      }
    }

    if (!eligible()) return false;
    setViewerStatus(video.error ? "Video could not play. Tap to retry or choose another video." : "Tap the video to start it.");
    return false;
  }, [viewerMuted]);

  useEffect(() => {
    const video = viewerVideo.current;
    if (!activeVideo || !video) return;
    return videoAutoplay.mount(video, {
      isActive: () => video === viewerVideo.current && video.dataset.userPaused !== "true",
      play: () => playViewerVideo(video),
    });
  }, [activeVideo, playViewerVideo]);

  function showPlaybackFeedback(paused: boolean) {
    window.clearTimeout(playbackFeedbackTimer.current);
    playbackFeedbackKey.current += 1;
    setPlaybackFeedback({ paused, key: playbackFeedbackKey.current });
    playbackFeedbackTimer.current = window.setTimeout(() => setPlaybackFeedback(null), 850);
  }

  function toggleViewerSound() {
    const video = viewerVideo.current;
    if (!video) return;
    const muted = !video.muted;
    delete video.dataset.autoplayMuted;
    video.muted = muted;
    setPlaybackMuted(muted);
    setViewerMuted(muted);
    if (video.paused && video.dataset.userPaused !== "true") {
      void video.play().catch(error => {
        if (error?.name !== "AbortError" && viewerVideo.current === video && video.paused && video.dataset.userPaused !== "true" && document.visibilityState !== "hidden") {
          setViewerStatus("Tap the video to start it.");
        }
      });
    }
  }

  function finishVideoSwipe(clientX: number) {
    if (swipeStartX.current === null) return;
    const distance = clientX - swipeStartX.current;
    swipeStartX.current = null;
    if (Math.abs(distance) < 50) return;
    swipeHandled.current = true;
    showRelativeVideo(distance < 0 ? 1 : -1);
  }

  async function shareVideo(video: MyDancrTvVideo) {
    const url = new URL(`/tv/${encodeURIComponent(video.id)}`, window.location.origin).toString();
    setViewerStatus("");
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${video.dancer.stageName} on MyDancr TV`,
          text: `Watch ${video.dancer.stageName} on MyDancr TV.`,
          url,
        });
        void recordPublicEngagementShare("video", video.id);
        setViewerStatus("Video shared.");
      } else {
        await navigator.clipboard.writeText(url);
        void recordPublicEngagementShare("video", video.id);
        setViewerStatus("Video link copied.");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setViewerStatus("Unable to share this video.");
    }
  }

  if (!videos.length) return null;

  return (
    <section
      aria-label={title}
      className="tv-video-strip"
      data-video-count={Math.min(videos.length, 4)}
    >
      <TvVideoStripStyles />
      <div className="tv-strip-head">
        <div>
          <span>MyDancr TV</span>
          <h2>{title}</h2>
        </div>
      </div>
      <div className="tv-strip-list">
        {videos.map((video, index) => {
          const schedule = tvProfileShiftLabel(video);
          const videoPosition = `Video ${index + 1} of ${videos.length}`;
          const videoMetadata = `${videoPosition} · ${formatVideoDuration(video.durationSeconds)} · ${formatVideoDate(video.publishedAt)}`;
          return (
            <button
              aria-label={`Open ${video.dancer.stageName} MyDancr TV ${videoPosition} full screen, ${schedule.label}, ${formatVideoDuration(video.durationSeconds)}`}
              className="tv-strip-card"
              data-public-dancer-id={video.dancer.id}
              key={video.id}
              ref={(element) => {
                previewCards.current[video.id] = element;
              }}
              type="button"
              onBlur={(event) => pausePreviewCard(event.currentTarget)}
              onClick={() => {
                setViewerStatus("");
                setActiveVideo(video);
              }}
              onFocus={(event) => playPreviewCard(event.currentTarget)}
              onMouseEnter={(event) => playPreviewCard(event.currentTarget)}
              onMouseLeave={(event) => pausePreviewCard(event.currentTarget)}
            >
              <video
                key={`video:${video.videoUrl}`}
                aria-hidden="true"
                data-video-url={video.videoUrl}
                loop
                muted
                playsInline
                poster={video.posterUrl || undefined}
                preload="none"
              />
              {video.posterUrl ? (
                <img
                  key={`poster:${video.videoUrl}`}
                  className="tv-strip-poster"
                  ref={videoPosterRef}
                  src={video.posterUrl}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  loading={index < 3 ? "eager" : "lazy"}
                  onError={(event) => { event.currentTarget.hidden = true; }}
                  onLoad={(event) => { event.currentTarget.hidden = false; }}
                />
              ) : null}
              <div>
                {showDancerName ? <strong>{video.dancer.stageName}</strong> : null}
                <span className={`tv-strip-schedule ${schedule.className}`}>{schedule.label}</span>
                <span className="tv-strip-meta">{videoMetadata}</span>
                <span className="tv-strip-open">Open full screen</span>
              </div>
            </button>
          );
        })}
      </div>
      {activeVideo ? (
        <div
          className="tv-video-viewer"
          data-public-dancer-id={activeVideo.dancer.id}
          role="dialog"
          aria-modal="true"
          aria-label={`${activeVideo.dancer.stageName} MyDancr TV video`}
          onClick={(event) => {
            if (event.currentTarget === event.target) setActiveVideo(null);
          }}
        >
          <div className="tv-video-viewer-shell">
            <button
              className="tv-video-viewer-close"
              type="button"
              data-close-control="" aria-label="Close full-screen video"
              ref={closeButton}
              onClick={() => setActiveVideo(null)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
            <div
              className="tv-video-viewer-stage"
              onTouchStart={(event) => {
                swipeHandled.current = false;
                if (event.touches.length !== 1) {
                  swipeStartX.current = null;
                  return;
                }
                swipeStartX.current = event.changedTouches[0]?.clientX ?? null;
              }}
              onTouchMove={(event) => {
                if (event.touches.length !== 1) swipeStartX.current = null;
              }}
              onTouchEnd={(event) => {
                finishVideoSwipe(event.changedTouches[0]?.clientX ?? 0);
              }}
            >
              <video
                key={activeVideo.id}
                autoPlay
                controlsList="nofullscreen noremoteplayback nodownload"
                disablePictureInPicture
                loop
                muted={viewerMuted}
                playsInline
                poster={activeVideo.posterUrl || undefined}
                preload="auto"
                ref={viewerVideo}
                src={activeVideo.videoUrl}
                onCanPlay={(event) => {
                  if (event.currentTarget.paused && event.currentTarget.dataset.userPaused !== "true") {
                    void playViewerVideo(event.currentTarget);
                  }
                }}
                onLoadedData={() => setViewerReadyVideoId(activeVideo.id)}
                onError={event => {
                  if (viewerVideo.current === event.currentTarget) setViewerStatus("Video could not play. Tap to retry or choose another video.");
                }}
                onClick={() => {
                  if (swipeHandled.current) {
                    swipeHandled.current = false;
                    return;
                  }
                  void toggleViewerPlayback();
                }}
                onDoubleClick={(event) => event.preventDefault()}
              />
              {activeVideo.posterUrl ? (
                <img
                  key={`poster:${activeVideo.id}`}
                  className="tv-strip-poster"
                  ref={videoPosterRef}
                  src={activeVideo.posterUrl}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  onError={(event) => { event.currentTarget.hidden = true; }}
                  onLoad={(event) => { event.currentTarget.hidden = false; }}
                />
              ) : null}
              {playbackFeedback ? (
                <span className="tv-video-playback-feedback" key={playbackFeedback.key} aria-hidden="true">
                  <PlaybackFeedbackIcon paused={playbackFeedback.paused} />
                </span>
              ) : null}
              <button
                className="tv-video-viewer-previous"
                type="button"
                aria-label="Previous dancer video"
                disabled={activeIndex <= 0}
                onClick={() => showRelativeVideo(-1)}
              >
                ‹
              </button>
              <button
                className="tv-video-viewer-next"
                type="button"
                aria-label="Next dancer video"
                disabled={activeIndex >= videos.length - 1}
                onClick={() => showRelativeVideo(1)}
              >
                ›
              </button>
            </div>
            <div className="tv-video-viewer-footer">
              <div>
                <strong>{activeVideo.dancer.stageName}</strong>
                <span>{tvProfileShiftLabel(activeVideo).label} · {activeIndex + 1}/{videos.length}</span>
              </div>
              <div className="tv-video-viewer-actions">
                {(() => {
                  const like = mediaLikeStateFor("video", activeVideo.id);
                  return (
                    <MediaLikeButton
                      key={activeVideo.id}
                      className="tv-video-viewer-like"
                      liked={like.liked}
                      likeCount={like.likeCount}
                      mediaType="video"
                      pending={like.pending}
                      onToggle={() => {
                        setViewerStatus("");
                        void toggleMediaLike("video", activeVideo.id).catch(() => {
                          setViewerStatus("Unable to update this like.");
                        });
                      }}
                    />
                  );
                })()}
                <button
                  aria-label={playbackMuted ? "Turn sound on" : "Mute video"}
                  className="tv-video-viewer-state-control"
                  type="button"
                  onClick={toggleViewerSound}
                >
                  <SoundStateIcon muted={playbackMuted} />
                </button>
                <button
                  aria-label="Share this profile video"
                  className="tv-video-viewer-share"
                  type="button"
                  onClick={() => shareVideo(activeVideo)}
                >
                  <ShareIcon />
                </button>
              </div>
              <p aria-live="polite">{viewerStatus}</p>
              <div className="tv-video-viewer-gallery" aria-label={`${activeVideo.dancer.stageName} videos`}>
                {videos.map((video, index) => (
                  <button
                    className={video.id === activeVideo.id ? "active" : ""}
                    type="button"
                    key={video.id}
                    aria-current={video.id === activeVideo.id ? "true" : undefined}
                    aria-label={`Open video ${index + 1} of ${videos.length}`}
                    onClick={() => {
                      setViewerStatus("");
                      setActiveVideo(video);
                    }}
                  >
                    <video
                      aria-hidden="true"
                      muted
                      playsInline
                      poster={Math.abs(index - activeIndex) <= 2 ? video.posterUrl || undefined : undefined}
                      preload={allowVideoWarmup && viewerReadyVideoId === activeVideo.id && index === activeIndex + 1 ? "metadata" : "none"}
                      src={allowVideoWarmup && viewerReadyVideoId === activeVideo.id && index === activeIndex + 1 ? video.videoUrl : undefined}
                    />
                    <span>{index + 1}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function playPreviewCard(card: HTMLButtonElement) {
  const preview = card.querySelector("video");
  if (!preview) return;
  card.closest(".tv-video-strip")
    ?.querySelectorAll<HTMLVideoElement>(".tv-strip-card video")
    .forEach((video) => {
      const active = video === preview;
      video.autoplay = active;
      if (!active) releasePreviewVideo(video);
    });
  const videoUrl = String(preview.dataset.videoUrl || "").trim();
  if (!preview.hasAttribute("src") && videoUrl) preview.src = videoUrl;
  preview.preload = "auto";
  preview.muted = true;
  preview.defaultMuted = true;
  preview.setAttribute("muted", "");
  return preview.play().catch(() => undefined);
}

function pausePreviewCard(card: HTMLButtonElement) {
  const preview = card.querySelector("video");
  if (!preview) return;
  preview.autoplay = false;
  releasePreviewVideo(preview);
}

function releasePreviewVideo(video: HTMLVideoElement) {
  video.pause();
  video.preload = "none";
  if (!video.hasAttribute("src")) return;
  video.removeAttribute("src");
  video.load();
}

function tvProfileShiftLabel(video: MyDancrTvVideo) {
  if (video.shift?.isActive) {
    return { className: "is-now", label: "Working now" };
  }
  if (video.shift) {
    return {
      className: "is-upcoming",
      label: formatTvProfileShift(video.shift.shiftDate || video.shift.startsAt, video.shift.timezone),
    };
  }
  return { className: "is-no-shift", label: "No shift posted" };
}

function formatTvProfileShift(startsAt: string, timeZone: string) {
  const date = new Date(startsAt);
  if (!Number.isFinite(date.getTime())) return "soon";
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: timeZone || "UTC",
    }).format(date).replace(",", "").replace(", ", " · ");
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date).replace(",", "").replace(", ", " · ");
  }
}

function formatVideoDuration(durationSeconds: number) {
  const seconds = Math.max(0, Math.round(durationSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function formatVideoDate(publishedAt: string) {
  const date = new Date(publishedAt);
  if (!Number.isFinite(date.getTime())) return "Published";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
}

function SoundStateIcon({ muted }: { muted: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M4 10v4h4l5 4V6L8 10H4Z" />
      {muted ? (
        <>
          <path d="m17 9 4 6" />
          <path d="m21 9-4 6" />
        </>
      ) : (
        <>
          <path d="M16 9.5a4 4 0 0 1 0 5" />
          <path d="M18.5 7a7.5 7.5 0 0 1 0 10" />
        </>
      )}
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

function TvVideoStripStyles() {
  return (
    <style>{`
      .tv-video-strip { max-width: 1120px; margin: 22px auto 0; display: grid; gap: 12px; }
      .tv-strip-head { display: flex; align-items: end; justify-content: space-between; gap: 14px; }
      .tv-strip-head > div { display: grid; gap: 5px; }
      .tv-strip-head span { color: #7eeaff; font-size: 10px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
      .tv-strip-head h2 { margin: 0; font-size: clamp(22px, 4vw, 34px); }
      .tv-strip-list { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(190px, 240px); gap: 10px; overflow-x: auto; overscroll-behavior-inline: contain; scroll-snap-type: x proximity; padding-bottom: 4px; }
      .tv-strip-card { position: relative; min-height: 330px; padding: 0; overflow: hidden; border: 1px solid rgba(139,92,246,.3); border-radius: 10px; color: #fff; background: radial-gradient(circle at 50% 28%,rgba(126,234,255,.1),transparent 30%),linear-gradient(145deg,rgba(109,40,217,.2),#020204 72%); font: inherit; text-align: left; scroll-snap-align: start; cursor: pointer; }
      .tv-strip-card:focus-visible { outline: 2px solid #7eeaff; outline-offset: 2px; }
      .tv-strip-card video { width: 100%; height: 100%; min-height: 330px; display: block; object-fit: cover; background: transparent; }
      .tv-strip-poster { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
      video[data-frame-ready="true"] + .tv-strip-poster { opacity: 0; }
      .tv-strip-card::after { content: ""; position: absolute; inset: 42% 0 0; background: linear-gradient(180deg, transparent, rgba(0,0,0,.92)); }
      .tv-strip-card > div { position: absolute; z-index: 2; left: 12px; right: 12px; bottom: 12px; display: grid; gap: 5px; }
      .tv-strip-card strong { overflow: hidden; color: #fff; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; text-shadow: 0 2px 8px rgba(0,0,0,.9); }
      .tv-strip-schedule { width: fit-content; max-width: 100%; padding: 4px 7px; overflow: hidden; border: 1px solid rgba(255,255,255,.16); border-radius: 999px; color: #b8b2c4; background: rgba(7,7,12,.76); font-size: 10px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
      .tv-strip-schedule.is-now { border-color: rgba(77,236,157,.38); color: #80f3b6; background: rgba(31,143,87,.24); }
      .tv-strip-schedule.is-upcoming { border-color: rgba(126,234,255,.32); color: #9fefff; background: rgba(34,199,255,.16); }
      .tv-strip-meta { overflow: hidden; color: #d5cedf; font-size: 9px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
      .tv-strip-open { width: fit-content; color: #fff; font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
      .tv-video-viewer { position: fixed; z-index: 1000; inset: 0; width: 100%; height: 100vh; height: 100dvh; min-height: 0; display: grid; place-items: center; padding: 0; overscroll-behavior: none; touch-action: none; background: rgba(0,0,0,.96); backdrop-filter: blur(18px); }
      .tv-video-viewer-shell { position: relative; width: 100%; max-width: none; height: 100%; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr) auto; overflow: hidden; border: 0; border-radius: 0; background: #000; box-shadow: none; overscroll-behavior: none; touch-action: none; }
      .tv-video-viewer-stage { position: relative; min-height: 0; overflow: hidden; background: radial-gradient(circle at 50% 28%,rgba(126,234,255,.1),transparent 30%),linear-gradient(145deg,rgba(109,40,217,.2),#020204 72%); overscroll-behavior: none; touch-action: none; }
      .tv-video-viewer-stage > video { width: 100%; height: 100%; min-height: 0; display: block; object-fit: cover; background: transparent; touch-action: none; user-select: none; -webkit-user-select: none; }
      .tv-video-playback-feedback { position: absolute; z-index: 4; top: 50%; left: 50%; width: 64px; height: 64px; display: grid; place-items: center; border: 1px solid rgba(255,255,255,.28); border-radius: 50%; color: #fff; background: rgba(0,0,0,.58); box-shadow: 0 10px 30px rgba(0,0,0,.42); pointer-events: none; transform: translate(-50%, -50%); animation: tv-video-playback-feedback 850ms ease both; -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
      .tv-video-playback-feedback svg { width: 29px; height: 29px; fill: currentColor; stroke: none; }
      .tv-video-viewer-close { position: absolute; z-index: 3; top: calc(16px + env(safe-area-inset-top, 0px)); right: calc(16px + env(safe-area-inset-right, 0px)); width: 44px; height: 44px; display: grid; place-items: center; padding: 0; border: 1px solid rgba(255,255,255,.24); border-radius: 50%; color: #fff; background-color: rgba(5,5,10,.5); background-image: linear-gradient(155deg, rgba(255,255,255,.13), rgba(255,255,255,.035)); box-shadow: inset 0 1px 0 rgba(255,255,255,.16), inset 0 -1px 0 rgba(255,255,255,.035), 0 10px 26px rgba(0,0,0,.32); line-height: 1; cursor: pointer; -webkit-backdrop-filter: blur(14px) saturate(1.12); backdrop-filter: blur(14px) saturate(1.12); }
      .tv-video-viewer-close svg { width: 20px; height: 20px; display: block; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
      .tv-video-viewer-previous, .tv-video-viewer-next { position: absolute; z-index: 2; top: 50%; width: 44px; height: 44px; display: grid; place-items: center; border: 1px solid rgba(255,255,255,.24); border-radius: 999px; color: rgba(255,255,255,.88); background-color: rgba(5,5,10,.5); background-image: linear-gradient(155deg, rgba(255,255,255,.13), rgba(255,255,255,.035)); box-shadow: inset 0 1px 0 rgba(255,255,255,.16), inset 0 -1px 0 rgba(255,255,255,.035), 0 10px 26px rgba(0,0,0,.32); font-size: 34px; line-height: 1; transform: translateY(-50%); cursor: pointer; -webkit-backdrop-filter: blur(14px) saturate(1.12); backdrop-filter: blur(14px) saturate(1.12); }
      .tv-video-viewer-previous { left: 12px; }
      .tv-video-viewer-next { right: 12px; }
      .tv-video-viewer-previous:disabled, .tv-video-viewer-next:disabled { opacity: .28; cursor: default; }
      .tv-video-viewer-footer { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 10px 14px; padding: 13px 14px calc(13px + env(safe-area-inset-bottom)); border-top: 1px solid rgba(255,255,255,.1); background: #09090d; }
      .tv-video-viewer-footer > div:first-child { min-width: 0; display: grid; gap: 3px; }
      .tv-video-viewer-footer strong { overflow: hidden; color: #fff; font-size: 16px; text-overflow: ellipsis; white-space: nowrap; }
      .tv-video-viewer-footer span { color: #9fefff; font-size: 11px; font-weight: 700; }
      .tv-video-viewer-actions { display: grid; grid-template-columns: repeat(3, 44px); gap: 8px; }
      .tv-video-viewer-actions button { width: 44px; min-width: 44px; max-width: 44px; height: 44px; min-height: 44px; max-height: 44px; display: grid; place-items: center; padding: 0; border: 1px solid rgba(255,255,255,.24); border-radius: 50% !important; color: #fff; background-color: rgba(5,5,10,.5); background-image: linear-gradient(155deg, rgba(255,255,255,.13), rgba(255,255,255,.035)); box-shadow: inset 0 1px 0 rgba(255,255,255,.16), inset 0 -1px 0 rgba(255,255,255,.035), 0 10px 26px rgba(0,0,0,.32); font-weight: 700; cursor: pointer; -webkit-backdrop-filter: blur(14px) saturate(1.12); backdrop-filter: blur(14px) saturate(1.12); }
      .tv-video-viewer-close:hover, .tv-video-viewer-close:focus-visible, .tv-video-viewer-previous:hover:not(:disabled), .tv-video-viewer-previous:focus-visible:not(:disabled), .tv-video-viewer-next:hover:not(:disabled), .tv-video-viewer-next:focus-visible:not(:disabled), .tv-video-viewer-actions button:hover, .tv-video-viewer-actions button:focus-visible { border-color: rgba(255,255,255,.4); background-color: rgba(18,18,26,.62); box-shadow: inset 0 1px 0 rgba(255,255,255,.2), 0 0 0 2px rgba(126,234,255,.16), 0 12px 28px rgba(0,0,0,.36); }
      .tv-video-viewer-actions .tv-video-viewer-state-control { justify-self: center; }
      .tv-video-viewer-like { gap: 0 !important; padding: 5px 0 3px !important; font-size: 9px; line-height: 1; }
      .tv-video-viewer-like svg { width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
      .tv-video-viewer-like.is-liked { color: #fff; }
      .tv-video-viewer-like.is-liked svg { color: #ff304f; fill: currentColor; }
      .tv-video-viewer-state-control svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
      .tv-video-viewer-state-control svg .is-fill { fill: currentColor; stroke: none; }
      .tv-video-viewer-share svg { width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
      .tv-video-viewer-footer p { min-height: 16px; grid-column: 1 / -1; margin: 0; color: #a7f3d0; font-size: 11px; font-weight: 700; }
      .tv-video-viewer-gallery { grid-column: 1 / -1; display: grid; grid-auto-flow: column; grid-auto-columns: 72px; gap: 8px; padding-bottom: 3px; overflow-x: auto; overscroll-behavior-inline: contain; scroll-snap-type: x proximity; }
      .tv-video-viewer-gallery button { position: relative; width: 72px; height: 78px; padding: 0; overflow: hidden; border: 2px solid transparent; border-radius: 9px; background: #000; scroll-snap-align: center; cursor: pointer; }
      .tv-video-viewer-gallery button.active { border-color: var(--dancr-color-text-secondary); box-shadow: 0 0 0 1px var(--dancr-color-white-medium); }
      .tv-video-viewer-gallery video { width: 100%; height: 100%; display: block; object-fit: cover; pointer-events: none; }
      .tv-video-viewer-gallery span { position: absolute; right: 4px; bottom: 4px; min-width: 20px; height: 20px; display: grid; place-items: center; border-radius: 999px; color: #fff; background: rgba(0,0,0,.76); font-size: 10px; font-weight: 700; }
      @keyframes tv-video-playback-feedback { 0% { opacity: 0; transform: translate(-50%, -50%) scale(.82); } 18%, 70% { opacity: 1; transform: translate(-50%, -50%) scale(1); } 100% { opacity: 0; transform: translate(-50%, -50%) scale(.94); } }
      @media (max-width: 620px) {
        .tv-strip-list { grid-auto-columns: minmax(150px, 42vw); }
        .tv-strip-card, .tv-strip-card video { min-height: 270px; }
        .tv-video-viewer-footer { grid-template-columns: minmax(0, 1fr); }
      }
    `}</style>
  );
}
