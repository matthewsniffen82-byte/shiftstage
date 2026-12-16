/* Small, transient confirmations shared by public profiles and the discovery shell. */
(() => {
  "use strict";
  // One visible notice per document. Only actionable messages and problems
  // wait their turn. A new result for the same item supersedes its old one.
  let current;
  const waiting = [];
  function dismiss(key) {
    const matches = item => key ? item.key === key : item.profile;
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (matches(waiting[i])) waiting.splice(i, 1);
    }
    if (current && matches(current)) current.close(true);
  }

  function clearNotices() {
    waiting.length = 0;
    current?.close(true);
  }

  function toast(message, options = {}) {
    const { anchor, tone = "success", undo, key = message, profile, fallback = true } = options;
    const doc = anchor?.ownerDocument || (typeof document !== "undefined" ? document : null);
    if (!doc?.body || !message) return;
    const item = { doc, message, anchor, tone, undo, key, profile, fallback, disclosure: options.disclosure, dismissible: options.dismissible, important: Boolean(undo) || tone === "error" || tone === "warning" };
    // Repeated taps must not replay the entrance or interrupt an announcement.
    if (current && current.key === key && current.message === message && current.tone === tone
        && current.anchor === anchor && !undo && !current.undo && current.refresh()) return;
    const duplicate = waiting.findIndex(other => other.key === key);
    if (duplicate >= 0) {
      waiting[duplicate] = item;
    } else if (current && (current.key === key || !current.important)) {
      waiting.unshift(item);
      current.close(true);
    } else {
      if (!item.important && waiting.length && !waiting.at(-1).important) waiting.pop();
      waiting.push(item);
      if (!current) nextNotice();
    }
  }

  function nextNotice() {
    const item = waiting.shift();
    if (!item) return;
    const { doc, anchor, message, tone, undo } = item;
    const win = doc.defaultView;
    const viewport = win.visualViewport;
    const bounds = () => {
      const x = viewport?.offsetLeft || 0, y = viewport?.offsetTop || 0;
      return { x, y, width: viewport?.width || win.innerWidth, bottom: y + (viewport?.height || win.innerHeight) };
    };
    const visibleAnchor = () => {
      if (!anchor?.isConnected || !anchor.getClientRects().length) return null;
      const r = anchor.getBoundingClientRect(), view = bounds();
      return r.bottom > view.y && r.top < view.bottom ? r : null;
    };
    let beside = Boolean(visibleAnchor());
    if (!beside && !item.fallback) return nextNotice();
    const notice = doc.createElement("div");
    notice.className = "dancr-notice" + (beside ? " is-contextual" : "");
    notice.setAttribute("data-tone", tone);
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-live", "polite");
    notice.setAttribute("aria-atomic", "true");
    const parent = doc.fullscreenElement || anchor?.closest?.("dialog[open]") || doc.querySelector?.("dialog[open]") || doc.body;
    if (beside && item.disclosure) anchor.setAttribute("aria-expanded", "true");
    parent.appendChild(notice);
    notice.textContent = message;
    const duration = undo || tone === "error" ? 5000 : tone === "success" ? 2000 : 3000;
    let timer, frame, exiting = false, pointer;
    const cleanups = [];
    function listen(target, name, fn, capture = false) {
      if (!target?.addEventListener) return;
      target.addEventListener(name, fn, capture);
      cleanups.push(() => target.removeEventListener(name, fn, capture));
    }
    function finish() {
      if (current !== item) return;
      win.clearTimeout(timer);
      if (frame) win.cancelAnimationFrame(frame);
      cleanups.forEach(fn => fn());
      if (item.disclosure) anchor?.setAttribute("aria-expanded", "false");
      notice.remove();
      current = null;
      nextNotice();
    }
    function close(immediate = false) {
      if (immediate) return finish();
      if (exiting) return;
      exiting = true;
      win.clearTimeout(timer);
      if (!motionAllowed(notice)) return finish();
      notice.setAttribute("data-leaving", "");
      timer = win.setTimeout(finish, 150);
    }
    current = Object.assign(item, {
      close,
      refresh() {
        if (exiting) return false;
        resume();
        return true;
      },
    });

    function place() {
      frame = 0;
      const view = bounds(), r = visibleAnchor();
      if (beside && !r) {
        if (!undo || !item.fallback) return finish();
        beside = false;
        notice.className = "dancr-notice";
      }
      notice.style.maxWidth = Math.min(420, view.width - 16) + "px";
      const { width, height } = notice.getBoundingClientRect();
      const clampX = x => Math.max(view.x + 8, Math.min(x, view.x + view.width - width - 8));
      let left = view.x + (view.width - width) / 2;
      let top;
      if (beside) {
        const roomLeft = r.left - view.x >= width + 16;
        left = clampX(roomLeft ? r.left - width - 8 : r.right + 8);
        top = !roomLeft && left < r.right ? r.top - height - 8 : r.top + (r.height - height) / 2;
      } else {
        const safe = parseFloat(win.getComputedStyle?.(notice).getPropertyValue("--notice-safe")) || 0;
        const nav = doc.getElementById?.("discoveryTabs");
        const dock = nav?.getClientRects().length && win.getComputedStyle(nav).position === "fixed" && nav.getBoundingClientRect();
        const edge = dock && dock.bottom > view.y && dock.top < view.bottom ? dock.top : view.bottom - safe;
        top = edge - height - 12;
        // Check the actual controls under the notice, including fixed media bars.
        notice.style.pointerEvents = "none";
        for (let i = 0; i < 4 && top > view.y + 8; i++) {
          let next = top;
          for (const x of [left + 8, left + width / 2, left + width - 8]) {
            for (const y of [top + 4, top + height - 4]) {
              const control = doc.elementFromPoint?.(x, y)?.closest?.("button, a[href], input, textarea, select, [role=button], video[controls]");
              if (!control || notice.contains(control)) continue;
              const box = control.getBoundingClientRect();
              if (box.height < 150) next = Math.min(next, box.top - height - 10);
            }
          }
          if (next === top || next < view.y + 8) break;
          top = next;
        }
        notice.style.pointerEvents = "";
      }
      notice.style.left = left + "px";
      notice.style.top = Math.max(view.y + 8, Math.min(top, view.bottom - height - 8)) + "px";
    }
    function schedule() {
      if (!frame) frame = win.requestAnimationFrame(place);
    }
    function resume() {
      if (current !== item || exiting) return;
      win.clearTimeout(timer);
      if (!pointer && !notice.contains?.(doc.activeElement)) timer = win.setTimeout(() => close(), duration);
    }
    if (undo || item.dismissible) {
      const action = doc.createElement("button");
      action.type = "button";
      action.textContent = undo ? "Undo" : "×";
      if (!undo) action.setAttribute("aria-label", "Dismiss");
      action.addEventListener("click", async () => {
        if (current !== item || exiting) return;
        if (!undo) return close();
        finish();
        try { await undo(); }
        catch { toast("Couldn’t undo. Try again.", { tone: "error" }); }
      });
      notice.appendChild(action);
    }
    listen(notice, "focusin", () => { if (!exiting) win.clearTimeout(timer); });
    listen(notice, "focusout", () => win.queueMicrotask(resume));
    listen(notice, "pointerdown", event => {
      if (exiting || event.isPrimary === false || event.target.closest?.("button")) return;
      pointer = { x: event.clientX, y: event.clientY, id: event.pointerId };
      notice.setPointerCapture?.(event.pointerId);
      win.clearTimeout(timer);
    });
    listen(notice, "pointerup", event => {
      if (!pointer || event.pointerId !== pointer.id) return;
      const distance = Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y);
      pointer = null;
      if (distance >= 32) close(); else resume();
    });
    listen(notice, "pointercancel", () => { pointer = null; resume(); });
    listen(notice, "keydown", event => { if (event.key === "Escape") close(); });
    listen(win, "pagehide", clearNotices);
    listen(win, "resize", schedule);
    listen(viewport, "resize", schedule);
    listen(viewport, "scroll", schedule);
    listen(doc, "scroll", beside && !undo ? finish : schedule, true);
    listen(doc, "fullscreenchange", clearNotices);
    place();
    resume();
  }

  function show(anchor, message, fallbackToViewport = false, options = {}) {
    toast(message, { ...options, anchor, fallback: fallbackToViewport, profile: true });
  }

  const likes = new WeakMap();
  const mediaTaps = new WeakMap();

  function motionAllowed(element) {
    const doc = element?.ownerDocument;
    return Boolean(element?.animate && doc?.defaultView && !doc.hidden
      && !doc.defaultView.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  }

  const feedbackEffects = new WeakMap();

  function playFeedback(element, frames, duration) {
    if (!element) return;
    feedbackEffects.get(element)?.cancel();
    if (!motionAllowed(element)) return;
    const effect = element.animate(frames, { duration, easing: "cubic-bezier(.2,.8,.25,1)" });
    feedbackEffects.set(element, effect);
    return effect;
  }

  function switchDancer(panel) {
    return playFeedback(panel, [
      { translate: "16px 0", opacity: .3 },
      { translate: "0 0", opacity: 1 }
    ], 210);
  }

  // Animate the real sheet from the tapped card, without moving the page,
  // reparenting the offer or stretching the text on a wide screen.
  function openDeal(sheet, trigger) {
    if (!motionAllowed(sheet)) return;
    feedbackEffects.get(sheet)?.cancel();
    feedbackEffects.delete(sheet);
    const from = trigger?.isConnected ? trigger.getBoundingClientRect() : null;
    const to = sheet.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const win = sheet.ownerDocument.defaultView;
    const visible = from?.width && from.height && from.right > 0 && from.bottom > 0
      && from.left < win.innerWidth && from.top < win.innerHeight;
    const dx = visible ? from.left + from.width / 2 - to.left - to.width / 2 : 0;
    const dy = visible ? from.top + from.height / 2 - to.top - to.height / 2 : 12;
    const scale = visible ? Math.min(1, Math.max(.45, from.width / to.width, from.height / to.height)) : .96;
    const x = visible ? Math.max(0, (to.width - from.width / scale) / 2) : 0;
    const y = visible ? Math.max(0, (to.height - from.height / scale) / 2) : 0;
    return playFeedback(sheet, [
      { translate: `${dx}px ${dy}px`, scale: String(scale), opacity: .25, clipPath: `inset(${y}px ${x}px round 18px)` },
      { translate: "0 0", scale: "1", opacity: 1, clipPath: "inset(0px round 0px)" }
    ], 250);
  }

  function savedPass(card) {
    return playFeedback(card, [
      { translate: "0 0", filter: "none" },
      { translate: "0 -5px", filter: "drop-shadow(0 0 8px rgb(255 255 255 / .42))", offset: .45 },
      { translate: "0 0", filter: "none" }
    ], 280);
  }

  function profileTransition(backdrop, from, closing = false, { media, opening } = {}) {
    // Back can land midway through the expansion. Read the painted values
    // before cancelling it, then measure the untransformed viewport below.
    let interrupted;
    if (closing && opening?.playState === "running" && motionAllowed(backdrop)) {
      const { translate, scale, clipPath, opacity } = backdrop.ownerDocument.defaultView.getComputedStyle(backdrop);
      interrupted = { translate, scale, clipPath, opacity };
    }
    opening?.cancel();
    if (!from || !motionAllowed(backdrop)) return;
    const to = backdrop.getBoundingClientRect();
    if (!from.width || !from.height || !to.width || !to.height ||
        from.bottom <= to.top || from.top >= to.bottom || from.right <= to.left || from.left >= to.right) return;

    // Scale uniformly and crop to the tapped rectangle to avoid stretching
    // the portrait on wide screens. The card itself never moves.
    // The selected photo can occupy just part of a scrolling viewer.
    // Center the crop on its visible artwork, leaving the rest of the feed intact.
    const bounds = media?.getBoundingClientRect() || to;
    const left = Math.max(to.left, bounds.left);
    const top = Math.max(to.top, bounds.top);
    const width = Math.min(to.right, bounds.right) - left;
    const height = Math.min(to.bottom, bounds.bottom) - top;
    if (width <= 0 || height <= 0) return;
    const scale = Math.max(from.width / width, from.height / height);
    const cx = left + width / 2 - to.left;
    const cy = top + height / 2 - to.top;
    const dx = from.left + from.width / 2 - (to.left + to.width / 2) - (cx - to.width / 2) * scale;
    const dy = from.top + from.height / 2 - (to.top + to.height / 2) - (cy - to.height / 2) * scale;
    const halfWidth = from.width / (2 * scale);
    const halfHeight = from.height / (2 * scale);
    const compact = {
      translate: `${dx}px ${dy}px`, scale: String(scale),
      clipPath: `inset(${cy - halfHeight}px ${to.width - cx - halfWidth}px ${to.height - cy - halfHeight}px ${cx - halfWidth}px round 24px)`,
      opacity: media ? .85 : closing ? 0 : .25
    };
    const full = { translate: "0px 0px", scale: "1", clipPath: "inset(0px 0px round 0px)", opacity: 1 };
    // The finish event and React's dialog removal can be a paint apart.
    // Hold the transparent frame so the full-screen profile cannot flash back.
    return backdrop.animate(closing ? [interrupted || full, compact] : [compact, full], {
      duration: closing ? 180 : 240, easing: "ease-out",
      ...(closing && !media && { fill: "forwards" })
    });
  }

  // The grid starts the shared CSS entrance on tap. When a same-origin viewer
  // takes over, continue the fades at their current time, skipping finished ones.
  function continueProfileEntrance(dialog, frame) {
    // The profile root animates inherited opacity variables. The name, status
    // and actions consume those variables but don't own the animations.
    const selector = '[data-profile-layout="portrait-details"]';
    const incoming = frame?.contentDocument?.querySelector(selector);
    if (!incoming) return;
    const current = dialog?.querySelector(selector)?.getAnimations?.() || [];
    if (!incoming.getAnimations) {
      incoming.style.setProperty("animation", "none", "important");
      return;
    }
    // A late handoff has no remaining fades. Cancel just this entrance so
    // unrelated effects and the next dancer in the same frame still work.
    for (const fade of incoming.getAnimations()) {
      if (!/^profile-(identity|shift|actions)-in$/.test(fade.animationName)) continue;
      const previous = current.find(item => item.animationName === fade.animationName);
      if (previous?.currentTime != null) fade.currentTime = previous.currentTime;
      else fade.cancel();
    }
  }

  const mediaTransitions = new WeakMap();

  function cancelMediaTransition(viewer) {
    const state = mediaTransitions.get(viewer);
    if (!state) return;
    mediaTransitions.delete(viewer);
    state.animation?.cancel();
    if (state.closing) viewer.inert = false;
  }

  function viewerArtwork(viewer, index) {
    const card = viewer.querySelector(`[data-profile-photo-viewer-index="${index}"], [data-profile-tv-viewer-index="${index}"], [data-profile-media-viewer-index="${index}"]`);
    return card?.querySelector(".profile-photo-viewer-slide-image, :scope > img, video") || card;
  }

  function openMediaTransition(viewer, thumb, index) {
    cancelMediaTransition(viewer);
    if (!thumb?.isConnected || !motionAllowed(viewer)) return;
    const from = thumb.getBoundingClientRect();
    const state = { thumb, index };
    mediaTransitions.set(viewer, state);
    // The viewer positions the requested slide before this frame is painted.
    viewer.ownerDocument.defaultView.requestAnimationFrame(() => {
      if (mediaTransitions.get(viewer) !== state || state.closing || !viewer.isConnected || viewer.hidden) return;
      const art = viewerArtwork(viewer, index);
      if (art) state.animation = profileTransition(viewer, from, false, { media: art });
    });
  }

  function closeMediaTransition(viewer, index, finish) {
    const state = mediaTransitions.get(viewer);
    if (!state) return false;
    if (state.closing) return true;
    const { thumb, animation } = state;
    const attribute = thumb.dataset.profileTvIndex !== undefined ? "data-profile-tv-index"
      : thumb.dataset.profilePhotoIndex !== undefined ? "data-profile-photo-index" : "data-media-thumb-index";
    const target = index === state.index ? thumb : thumb.closest("#modalGallery, .profile-media-grid")
      ?.querySelector(`[${attribute}="${index}"]`);
    if (!target?.isConnected || !motionAllowed(viewer) || viewer.classList.contains("is-media-fullscreen")) {
      cancelMediaTransition(viewer);
      return false;
    }
    // A quick Back reverses the entrance at its current position.
    if (target === thumb && animation?.playState === "running") {
      animation.reverse();
    } else {
      animation?.cancel();
      const art = viewerArtwork(viewer, index);
      state.animation = art && profileTransition(viewer, target.getBoundingClientRect(), true, { media: art });
    }
    if (!state.animation) {
      mediaTransitions.delete(viewer);
      return false;
    }
    viewer.querySelectorAll("video").forEach(video => { if (!video.paused) video.pause(); });
    state.closing = true;
    viewer.inert = true;
    state.animation.onfinish = state.animation.oncancel = () => {
      if (mediaTransitions.get(viewer) !== state) return;
      mediaTransitions.delete(viewer);
      viewer.inert = false;
      if (viewer.isConnected) finish();
    };
    return true;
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
    const club = button.dataset?.venueFollow;
    const win = button.ownerDocument.defaultView;
    function afterRender(play, retry = true) {
      win.requestAnimationFrame(() => {
        if (selections.get(button) !== effects || !button.isConnected || !motionAllowed(button)
          || button.dataset?.profile !== profile || button.dataset?.venueFollow !== club) return;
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
      if (club) animate(check?.ownerSVGElement, [
        { scale: "1", easing: "ease-out" },
        { scale: "1.18", offset: .4, easing: "ease-in-out" },
        { scale: "1" }
      ], { duration: 220, delay });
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

  const api = { show, dismiss, toast, clearNotices, switchDancer, openDeal, savedPass, profileTransition, continueProfileEntrance, openMediaTransition, closeMediaTransition, cancelMediaTransition,
    selectionTap, mediaLike, videoHeart, videoTap: mediaTap, profileMediaTap, captureMediaPosition };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.MyDancrActionFeedback = api;
})();
