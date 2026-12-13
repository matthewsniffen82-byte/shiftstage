/* Small, transient confirmations shared by public profiles and the discovery shell. */
(() => {
  "use strict";
  let dismissCurrent = () => {};

  function dismiss() { dismissCurrent(); }

  const likes = new WeakMap();
  const mediaTaps = new WeakMap();

  function motionAllowed(element) {
    const doc = element?.ownerDocument;
    return Boolean(element?.animate && doc?.defaultView && !doc.hidden
      && !doc.defaultView.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  }

  function profileTransition(backdrop, from, closing = false) {
    if (!from || !motionAllowed(backdrop)) return;
    const to = backdrop.getBoundingClientRect();
    if (!from.width || !from.height || !to.width || !to.height ||
        from.bottom <= to.top || from.top >= to.bottom || from.right <= to.left || from.left >= to.right) return;

    // Scale uniformly and crop to the tapped rectangle to avoid stretching
    // the portrait on wide screens. The card itself never moves.
    const scale = Math.max(from.width / to.width, from.height / to.height);
    const dx = from.left - to.left + (from.width - to.width) / 2;
    const dy = from.top - to.top + (from.height - to.height) / 2;
    const x = Math.max(0, (to.width - from.width / scale) / 2);
    const y = Math.max(0, (to.height - from.height / scale) / 2);
    const compact = {
      translate: `${dx}px ${dy}px`, scale: String(scale),
      clipPath: `inset(${y}px ${x}px round 24px)`, opacity: .25
    };
    const full = { translate: "0px 0px", scale: "1", clipPath: "inset(0px 0px round 0px)", opacity: 1 };
    return backdrop.animate(closing ? [full, compact] : [compact, full], {
      duration: closing ? 180 : 240, easing: "ease-out"
    });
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

  // A profile feed can show several cards at once. A tap on another card
  // or a change in scroll position breaks the pair.
  function mediaTap(media, playback, like, scope = media) {
    const win = media.ownerDocument.defaultView;
    const tapAt = win.performance.now();
    const previous = mediaTaps.get(scope);
    if (previous) {
      win.clearTimeout(previous.timer);
      mediaTaps.delete(scope);
      if (previous.media === media && previous.top === scope.scrollTop && tapAt - previous.at <= 320) {
        like();
        return;
      }
    }
    const tap = { at: tapAt, media, top: scope.scrollTop, timer: 0 };
    mediaTaps.set(scope, tap);
    // Keep play() inside the iOS gesture. Only a pause waits for a second tap.
    const pause = playback && !media.paused;
    if (playback && !pause) playback();
    // An inline profile can reuse its scroller after removing all its cards.
    if (!pause && scope === media) return;
    tap.timer = win.setTimeout(() => {
      mediaTaps.delete(scope);
      if (pause && media.isConnected && !media.paused && tap.top === scope.scrollTop) playback();
    }, 320);
  }

  function profileMediaTap(media, like, playback) {
    const card = media.parentElement;
    mediaTap(media, playback, () => {
      videoHeart(card);
      like();
    }, card.parentElement);
  }

  const selections = new WeakMap();

  // Follow and Going draw immediately. Only a successful save calls the
  // returned confirmation, which belongs to this tap on this profile.
  function selectionTap(button, selected) {
    if (!button) return;
    selections.get(button)?.forEach(animation => animation.cancel());
    selections.delete(button);
    if (!motionAllowed(button)) return;
    const effects = new Set();
    selections.set(button, effects);
    const profile = button.dataset?.profile;
    const win = button.ownerDocument.defaultView;
    function afterRender(play, retry = true) {
      win.requestAnimationFrame(() => {
        if (selections.get(button) !== effects || !button.isConnected || !motionAllowed(button)
          || button.dataset?.profile !== profile) return;
        // The media viewer receives the profile's follow state one render later.
        if (button.getAttribute("aria-pressed") !== String(selected)) {
          if (retry) afterRender(play, false);
          return;
        }
        play(button.querySelector('[data-action-icon="check"] path, [data-profile-action-icon="check"] path, [data-action-icon="clubCheck"] path'));
      });
    }
    function animate(target, frames, options) {
      if (!target) return;
      const effect = target.animate(frames, options);
      effects.add(effect);
      effect.onfinish = effect.oncancel = () => effects.delete(effect);
      return effect;
    }

    let press;
    afterRender(check => {
      press = animate(button, selected ? [
        { scale: "1", easing: "ease-out" },
        { scale: ".91", offset: .22, easing: "ease-out" },
        { scale: "1.08", offset: .61, easing: "ease-in-out" },
        { scale: "1" }
      ] : [
        { scale: "1", easing: "ease-out" }, { scale: ".94", offset: .4, easing: "ease-out" }, { scale: "1" }
      ], { duration: selected ? 250 : 160 });
      if (selected) animate(check, [
        { strokeDasharray: "24", strokeDashoffset: "24" },
        { strokeDasharray: "24", strokeDashoffset: "0" }
      ], { duration: 180, delay: 25, fill: "backwards", easing: "ease-out" });
    });
    if (!selected) return;
    return increasedMetric => afterRender(check => {
      // Let the check draw before it lights up, even on a fast response.
      const delay = Math.max(0, 130 - (press?.currentTime ?? 0));
      animate(check, [
        { filter: "none" },
        { filter: "drop-shadow(0 0 3px #fff)", stroke: "#fff", offset: .35 },
        { filter: "none" }
      ], { duration: 250, delay, easing: "ease-out" });
      if (!increasedMetric) return;
      const count = button.querySelector(".feed-card-action-count")
        || button.closest(".profile-modal, .public-profile-shell")?.querySelector(`[data-profile-metric="${increasedMetric}"] dd`);
      animate(count, [
        { translate: "0 2px", opacity: .7 },
        { translate: "0 -1px", opacity: 1, scale: "1.08", offset: .45 },
        { translate: "0 0", opacity: 1, scale: "1" }
      ], { duration: 220, delay, easing: "ease-out" });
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

  // Several photos can be visible at once. Anchor to the card that owns the
  // action, including its partial offset, rather than the feed's active index.
  function captureMediaPosition(target) {
    const card = target?.closest?.("[data-profile-photo-viewer-index], [data-profile-tv-viewer-index], [data-profile-media-viewer-index], .home-tv-feed-slide");
    if (!card?.isConnected || !card.parentElement) return;
    const feed = card.parentElement;
    const win = card.ownerDocument.defaultView;
    const playbackId = card.dataset.playbackId;
    const pageFeed = () => card.classList.contains("home-tv-feed-slide") &&
      !feed.classList.contains("is-fullscreen-feed") &&
      (card.ownerDocument.fullscreenElement || card.ownerDocument.webkitFullscreenElement) !== feed;
    const top = () => card.getBoundingClientRect().top - (pageFeed() ? 0 : feed.getBoundingClientRect().top);
    const savedTop = top();
    return () => {
      // A closed viewer or a recycled TV slide must never pull the user back.
      if (!card.isConnected || card.parentElement !== feed || card.dataset.playbackId !== playbackId || !card.getClientRects().length) return;
      const delta = top() - savedTop;
      if (Math.abs(delta) > .5) (pageFeed() ? win : feed).scrollBy({ top: delta, behavior: "instant" });
    };
  }

  const api = { show, dismiss, profileTransition, selectionTap, mediaLike, videoHeart, videoTap: mediaTap, profileMediaTap, captureMediaPosition };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.MyDancrActionFeedback = api;
})();
