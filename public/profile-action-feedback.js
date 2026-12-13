/* Small, transient confirmations shared by public profiles and the discovery shell. */
(() => {
  "use strict";
  let dismissCurrent = () => {};

  function dismiss() { dismissCurrent(); }

  const likes = new WeakMap();
  const videoTaps = new WeakMap();

  function motionAllowed(element) {
    const doc = element?.ownerDocument;
    return Boolean(element?.animate && doc?.defaultView && !doc.hidden
      && !doc.defaultView.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  }

  function mediaLike(button, liked, count, pending) {
    const previous = likes.get(button);
    if (previous?.liked === liked) {
      previous.count = count;
      return;
    }
    // A rollback or a fresh selection supersedes any unfinished feedback.
    previous?.animations.forEach(animation => animation.cancel());
    const animations = [];
    likes.set(button, { liked, count, animations });
    if (!previous || !pending || !motionAllowed(button)) return;

    const icon = button.querySelector("svg");
    const path = icon?.querySelector("path");
    if (!path) return;
    const pink = "#ff304f";
    const empty = { fill: pink, fillOpacity: 0, stroke: "#fff", filter: "none" };
    const full = { fill: pink, fillOpacity: 1, stroke: pink, filter: "none" };
    if (!liked) {
      animations.push(path.animate([full, empty], { duration: 180, easing: "ease-out" }));
      return;
    }
    animations.push(icon.animate([{ scale: "1" }, { scale: "1.22", offset: .4 }, { scale: "1" }],
      { duration: 230, easing: "ease-out" }));
    animations.push(path.animate([
      empty, { ...full, filter: "drop-shadow(0 0 3px #ff4982)", offset: .45 }, full
    ], { duration: 250, easing: "ease-out" }));
    const counter = button.querySelector("[data-media-like-count]");
    if (counter && count > previous.count) {
      animations.push(counter.animate([
        { translate: "0 2px", opacity: .65 }, { translate: "0 -1px", opacity: 1 }, { translate: "0 0", opacity: 1 }
      ], { duration: 200, easing: "ease-out" }));
    }
  }

  function videoHeart(player) {
    const heart = player?.querySelector(".tv-like-heart");
    if (!motionAllowed(heart)) return;
    heart.getAnimations().forEach(animation => animation.cancel());
    heart.animate([
      { scale: ".45", opacity: 0 },
      { scale: "1.14", opacity: 1, offset: .25 },
      { scale: "1", opacity: 1, offset: .5 },
      { scale: ".92", opacity: 0 }
    ], { duration: 600, easing: "ease-out" });
  }

  // Resume synchronously for iOS playback permission. Only a pause waits
  // for the second tap, and only on the same video.
  function videoTap(video, playback, like) {
    const win = video.ownerDocument.defaultView;
    const tapAt = win.performance.now();
    const previous = videoTaps.get(video);
    if (previous) {
      win.clearTimeout(previous.timer);
      videoTaps.delete(video);
      if (tapAt - previous.at <= 320) {
        like();
        return;
      }
    }
    const tap = { at: tapAt, timer: 0 };
    videoTaps.set(video, tap);
    if (video.paused) {
      playback();
      return;
    }
    tap.timer = win.setTimeout(() => {
      videoTaps.delete(video);
      if (video.isConnected && !video.paused) playback();
    }, 320);
  }

  // Both the React profile and the discovery shell replace the icon on tap.
  // Resolve it after the render, and ignore a closed profile or a newer tap.
  function withGoingButton(button, selected, play) {
    const doc = button?.ownerDocument;
    const win = doc?.defaultView;
    if (!motionAllowed(button)) return;
    win.requestAnimationFrame(() => {
      if (!button.isConnected || button.getAttribute("aria-pressed") !== String(selected)) return;
      const check = button.querySelector('[data-action-icon="check"] path, [data-profile-action-icon="check"] path');
      play(check);
    });
  }

  function goingTap(button, selected) {
    withGoingButton(button, selected, check => {
      button.animate([{ scale: "1" }, { scale: selected ? "1.045" : ".97", offset: .4 }, { scale: "1" }],
        { duration: 190, easing: "ease-out" });
      if (selected) {
        check?.animate([{ strokeDasharray: "24", strokeDashoffset: "24" }, { strokeDasharray: "24", strokeDashoffset: "0" }],
          { duration: 170, easing: "ease-out" });
      }
    });
  }

  function goingConfirmed(button, increased) {
    withGoingButton(button, true, check => {
      check?.animate([
        { filter: "none" },
        { filter: "drop-shadow(0 0 3px #22c55e)", stroke: "#75f7ad", offset: .35 },
        { filter: "none" }
      ], { duration: 250, easing: "ease-out" });
      if (!increased) return;
      const count = button.querySelector(".feed-card-action-count")
        || button.closest(".profile-modal, .public-profile-shell")?.querySelector('[data-profile-metric="going"] dd');
      count?.animate([
        { translate: "0 2px", opacity: .7 },
        { translate: "0 -1px", opacity: 1, scale: "1.08", offset: .45 },
        { translate: "0 0", opacity: 1, scale: "1" }
      ], { duration: 220, easing: "ease-out" });
    });
  }

  function show(anchor, message, fallbackToViewport = false) {
    dismiss();
    const doc = anchor?.ownerDocument || (typeof document !== "undefined" ? document : null);
    if (!doc) return;
    const win = doc.defaultView;
    const rect = anchor?.isConnected && anchor.getClientRects().length ? anchor.getBoundingClientRect() : null;
    const besideButton = rect && rect.bottom > 0 && rect.top < win.innerHeight;
    if (!besideButton && !fallbackToViewport) return;
    const notice = doc.createElement("span");
    notice.className = besideButton ? "profile-action-feedback" : "profile-action-feedback profile-action-feedback-viewport";
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-atomic", "true");
    (doc.fullscreenElement || doc.body).appendChild(notice);
    notice.textContent = message;
    if (besideButton) {
      const size = notice.getBoundingClientRect();
      const left = rect.left >= size.width + 16 ? rect.left - size.width - 8 : rect.right + 8;
      notice.style.left = `${Math.max(8, Math.min(left, win.innerWidth - size.width - 8))}px`;
      notice.style.top = `${Math.max(8, Math.min(rect.top + (rect.height - size.height) / 2, win.innerHeight - size.height - 8))}px`;
    }
    const remove = () => {
      win.clearTimeout(timer);
      doc.removeEventListener("scroll", remove, true);
      win.removeEventListener("resize", remove);
      win.removeEventListener("pagehide", remove);
      notice.remove();
      if (dismissCurrent === remove) dismissCurrent = () => {};
    };
    const timer = win.setTimeout(remove, 1800);
    if (besideButton) doc.addEventListener("scroll", remove, true);
    win.addEventListener("resize", remove);
    win.addEventListener("pagehide", remove);
    dismissCurrent = remove;
  }

  const api = { show, dismiss, goingTap, goingConfirmed, mediaLike, videoHeart, videoTap };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.MyDancrActionFeedback = api;
})();
