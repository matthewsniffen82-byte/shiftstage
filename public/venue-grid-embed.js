(function (root) {
  "use strict";
  const grid = root.MydancrDancerGrid;
  const escape = grid.escape;
  function safeImageUrl(value) {
    if (!String(value || "").trim()) return "";
    try {
      const url = new URL(value, root.location.origin);
      return url.protocol === "https:" || (url.origin === root.location.origin && url.protocol === "http:") ? url.href : "";
    } catch { return ""; }
  }
  function imageSources(value) {
    return String(value || "").split(",")
      .map(value => value.trim().match(/^(\S+)\s+(\d+)w$/)).filter(Boolean)
      .map(match => ({ url: safeImageUrl(match[1]), width: Number(match[2]) }))
      .filter(source => source.url && source.width > 0).sort((a, b) => a.width - b.width);
  }
  function cardMarkup(dancer, venue, index, profileHref) {
    const sources = imageSources(dancer.primaryPhotoSrcSet);
    const photo = sources.find(source => source.width >= 320)?.url || sources.at(-1)?.url || safeImageUrl(dancer.primaryPhotoUrl || "");
    const srcset = list => list.map(source => `${escape(source.url)} ${source.width}w`).join(", ");
    const mobile = sources.filter(source => source.width <= 320);
    const photoMarkup = photo
      ? `<picture class="photo-thumbnail">${mobile.length ? `<source media="(max-width: 520px)" sizes="calc((100vw - 20px) / 3)" srcset="${srcset(mobile)}">` : ""}<img class="home-dancer-grid-photo has-custom-photo" src="${escape(photo)}"${sources.length ? ` srcset="${srcset(sources)}"` : ""} sizes="(max-width: 720px) calc((100vw - 20px) / 3), (max-width: 1280px) calc((100vw - 64px) / 3), 390px" width="360" height="640" loading="${index < 6 ? "eager" : "lazy"}" fetchpriority="${index < 3 ? "high" : "auto"}" decoding="async" draggable="false" alt="" aria-hidden="true" data-image-state="loading"></picture>`
      : `<div class="home-dancer-grid-photo" aria-hidden="true">${escape(String(dancer.stageName).trim().charAt(0))}</div>`;
    return grid.render({ id: dancer.id, name: dancer.stageName, reference: dancer.id,
      identityVerified: dancer.identityVerified === true,
      href: profileHref || `/dancers/${encodeURIComponent(dancer.slug)}`, newTab: !profileHref, compact: true,
      groupClass: "is-now", scheduleLabel: "Working Now",
      photoMarkup: index < 6 ? photoMarkup : photoMarkup.replace(/(\s)(src|srcset)=/g, "$1data-grid-$2="),
      venueMarkup: `<span class="home-dancer-grid-venue"><span class="venue-dot" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 21s6-5.3 6-11a6 6 0 0 0-12 0c0 5.7 6 11 6 11Z"></path><circle cx="12" cy="10" r="2.2"></circle></svg></span><span>${escape(venue.name)}</span></span>`,
    });
  }
  function applyTheme(document) {
    const value = String(document.body.dataset.accent || "").trim();
    const accent = /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : "#6d28ff";
    const rgb = accent.slice(1).match(/../g).map(value => parseInt(value, 16) / 255);
    const channels = rgb.map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    const luminance = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
    document.body.style.setProperty("--embed-accent", accent);
    document.body.style.setProperty("--embed-accent-text", luminance > .179 ? "#050507" : "#ffffff");
    document.body.dataset.venueGuestColor = accent === "#6d28ff" ? "default" : "custom";
    const loading = document.getElementById("venue-profile-loading");
    if (luminance > .179) loading.dataset.darkAccentText = "";
    else delete loading.dataset.darkAccentText;
    const [r, g, b] = rgb;
    document.getElementById("venue-profile-accent-matrix").setAttribute("values",
      `0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 1 0`);
  }
  function mountProfileDialog(document, onClose = () => {}, getDancer = () => null) {
    const dialog = document.getElementById("venue-profile-dialog");
    if (!dialog || typeof dialog.showModal !== "function" || !root.addEventListener) return { isOpen: () => false };
    const results = document.getElementById("results");
    const loading = document.getElementById("venue-profile-loading");
    const deal = document.getElementById("venue-profile-deal");
    const entry = document.getElementById("venue-profile-entry");
    const entryLabel = document.getElementById("venue-profile-entry-label");
    const status = document.getElementById("venue-profile-status");
    const fallback = document.getElementById("venue-profile-fallback");
    const back = document.getElementById("venue-profile-back");
    const historyKey = "mydancrVenueProfile";
    let active = null, returning = false;
    const cardSize = document.getElementById("venue-profile-card-size");
    function syncCardSize() {
      const height = cardSize?.offsetHeight;
      if (!active || !height) return;
      active.frame.contentDocument?.documentElement?.style.setProperty("--dancr-scroll-card-height", height + "px");
    }
    // The shared height changes with orientation and the mobile breakpoint.
    // Observe the grid's measurement, never the frame we are resizing.
    const sizeObserver = cardSize && root.ResizeObserver ? new root.ResizeObserver(syncCardSize) : null;
    function profileUrl(href) {
      try {
        const url = new URL(href, root.location.href);
        const prefix = `/embed/venues/${document.body.dataset.venueSlug}/dancers/`;
        if (url.origin !== root.location.origin || !url.pathname.startsWith(prefix)
          || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(url.pathname.slice(prefix.length))) return null;
        // Forward only the existing dashboard return context.
        const clean = new URL(url.pathname, root.location.origin);
        if (url.searchParams.get("from") === "club-dashboard") clean.searchParams.set("from", "club-dashboard");
        return clean;
      } catch { return null; }
    }
    const previewImages = ["venue-profile-photo", "venue-profile-avatar-photo", "venue-profile-thumbnail", "venue-profile-thumbnail-2", "venue-profile-thumbnail-3"];
    function setPreview(id, url) {
      const target = document.getElementById(id);
      target.style.visibility = url ? "" : "hidden";
      if (url) target.src = url;
      else target.removeAttribute("src");
    }
    function reveal(current) {
      const card = current.trigger?.closest(".home-dancer-grid-card");
      const origin = card?.isConnected ? card.getBoundingClientRect() : null;
      // Both the photo and name links belong to the same public roster card.
      // Use its already displayed portrait while the club-scoped viewer loads.
      const image = card?.querySelector("img.home-dancer-grid-photo");
      const photo = safeImageUrl(image?.currentSrc || image?.src);
      document.getElementById("venue-profile-name").textContent = card?.dataset.profile || "Dancer";
      document.getElementById("venue-profile-city").textContent = document.getElementById("venue-city").textContent;
      document.getElementById("venue-profile-club").textContent = document.getElementById("venue-name").textContent;
      // Resolve against the current approved roster, including after refresh.
      const dancer = card && getDancer(card.dataset.publicDancerId);
      const avatar = safeImageUrl(dancer?.avatarUrl);
      const focal = value => Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 50;
      document.getElementById("venue-profile-avatar-photo").style.objectPosition =
        `${focal(dancer?.avatarFocalX)}% ${focal(dancer?.avatarFocalY)}%`;
      document.getElementById("venue-profile-avatar").style.visibility = avatar ? "" : "hidden";
      setPreview("venue-profile-photo", photo);
      setPreview("venue-profile-avatar-photo", avatar);
      setPreview("venue-profile-thumbnail", photo);
      setPreview("venue-profile-thumbnail-2", safeImageUrl(dancer?.nextThumbnails?.[0]));
      setPreview("venue-profile-thumbnail-3", safeImageUrl(dancer?.nextThumbnails?.[1]));
      const count = (value, fallback = "") => Number.isSafeInteger(value) && value >= 0 ? value.toLocaleString("en-US") : fallback;
      document.getElementById("venue-profile-going").textContent = count(dancer?.goingCount);
      document.getElementById("venue-profile-views").textContent = count(dancer?.profileViewsToday);
      document.getElementById("venue-profile-photo-count").textContent = count(dancer?.photoCount, "…");
      loading.dataset.hasPhoto = String(!!photo);
      loading.dataset.hasCard = String(!!card);
      if (document.documentElement.hasAttribute("data-android-dimmed")) loading.dataset.guestDimmed = "";
      else delete loading.dataset.guestDimmed;
      deal.hidden = !card || document.body.dataset.hasActiveDeal !== "true";
      entry.removeAttribute("aria-busy");
      entryLabel.textContent = "Free Entry";
      loading.hidden = false;
      if (!dialog.open) {
        current.scroll = { left: root.scrollX, top: root.scrollY, behavior: "instant" };
        document.body.style.setProperty("--venue-profile-scroll-y", `${-current.scroll.top}px`);
        document.body.classList.add("venue-profile-open");
        dialog.showModal();
      }
      if (origin) current.animation = root.MyDancrActionFeedback?.profileTransition(dialog, origin);
    }
    function carryCardPhoto(frame) {
      // Preserve a decoded face through the handoff only when the approved
      // frame still references that exact image or one of its variants.
      const crop = document.getElementById("venue-profile-avatar-photo");
      const face = frame.contentDocument?.querySelector?.(".profile-titlebar-avatar img");
      if (face && !face.complete && crop.complete && crop.naturalWidth) {
        const url = safeImageUrl(crop.currentSrc || crop.src);
        if (url && (face.src === url || imageSources(face.srcset).some(source => source.url === url))) {
          face.style.background = `${face.style.objectPosition || "center"} / cover no-repeat url(${JSON.stringify(url)})`;
          const clear = () => face.style.removeProperty("background");
          face.addEventListener("load", clear, { once: true });
          face.addEventListener("error", clear, { once: true });
        }
      }
      // A pin, crop or approval may have changed during navigation. Carry
      // decoded pixels only into the same approved asset, never by slot alone.
      const images = frame.contentDocument?.querySelectorAll?.(
        ".profile-featured-photo, [data-featured=true] img, .profile-media-grid-item.is-photo:is([data-media-thumb-index='1'], [data-media-thumb-index='2']) img"
      );
      for (const image of images || []) {
        if (image.complete) continue;
        const target = image.closest("button");
        if (!target) continue;
        const index = Number(target.dataset?.mediaThumbIndex || 0);
        const preview = document.getElementById(index ? `venue-profile-thumbnail-${index + 1}` : "venue-profile-photo");
        if (!preview?.complete || !preview.naturalWidth) continue;
        const photo = safeImageUrl(preview.currentSrc || preview.src);
        if (!photo || !(image.src === photo || image.currentSrc === photo || imageSources(image.srcset).some(source => source.url === photo))) continue;
        target.style.setProperty("background", `center top / cover no-repeat url(${JSON.stringify(photo)})`, "important");
        image.style.transition = "none";
        const clear = () => target.style.removeProperty("background");
        image.addEventListener("load", clear, { once: true });
        image.addEventListener("error", clear, { once: true });
      }
    }
    function discard(current) {
      sizeObserver?.disconnect();
      root.clearTimeout(current.timer);
      current.animation?.cancel();
      loading.hidden = true;
      for (const id of previewImages) setPreview(id, "");
      current.frame.remove(); // Stop playback and release profile listeners.
    }
    function close(updateHistory = true, animate = true) {
      if (!active) return;
      const previous = active;
      if (previous.exit && animate) return;
      const card = previous.trigger?.closest(".home-dancer-grid-card");
      if (animate && dialog.open && card?.isConnected) {
        const exit = root.MyDancrActionFeedback?.profileTransition(dialog, card.getBoundingClientRect(), true, { opening: previous.animation });
        previous.animation = null;
        if (exit) {
          root.clearTimeout(previous.timer);
          previous.exit = exit;
          dialog.inert = true;
          exit.onfinish = exit.oncancel = () => {
            if (active === previous) close(updateHistory, false);
          };
          return;
        }
      }
      active = null;
      dialog.inert = false;
      previous.exit?.cancel();
      discard(previous);
      if (previous.scroll) {
        dialog.close();
        document.body.classList.remove("venue-profile-open");
        document.body.style.removeProperty("--venue-profile-scroll-y");
        root.scrollTo(previous.scroll);
        if (previous.trigger?.isConnected) previous.trigger.focus({ preventScroll: true });
      }
      if (updateHistory && root.history.state?.[historyKey]?.href === previous.href) {
        returning = true;
        root.history.back();
      }
      onClose();
    }
    function open(href, trigger, pushHistory = true) {
      const url = profileUrl(href);
      if (!url) return false;
      if (returning || active?.exit || (dialog.open && active?.frame.dataset.loading !== "true")) return true;
      const previous = active;
      if (active) {
        if (active.href === url.pathname + url.search) return true;
        discard(active);
      }
      const frame = document.createElement("iframe");
      frame.className = "venue-profile-frame";
      frame.title = trigger?.getAttribute("aria-label") || "Dancer profile";
      frame.allow = "autoplay; fullscreen";
      frame.referrerPolicy = "no-referrer";
      const profileHref = url.pathname + url.search;
      url.searchParams.set("overlay", "1");
      frame.src = url.href;
      frame.dataset.loading = "true";
      const current = { frame, href: profileHref, trigger, timer: null, scroll: previous?.scroll };
      active = current;
      fallback.hidden = true;
      fallback.href = profileHref;
      status.textContent = "";
      dialog.setAttribute("aria-label", frame.title);
      // Back can cancel a pending open. A second selection uses the same entry.
      if (pushHistory) {
        const state = { ...root.history.state, [historyKey]: { href: profileHref } };
        if (previous) root.history.replaceState(state, "");
        else root.history.pushState(state, "");
      }
      reveal(current);
      const failed = () => {
        if (active !== current || current.exit || frame.dataset.loading !== "true") return;
        current.openEntry = false;
        deal.hidden = true;
        status.textContent = "This profile could not load. Go back or open it in a new tab.";
        fallback.hidden = false;
        loading.dataset.hasCard = "false";
        loading.dataset.hasPhoto = "false";
        back.focus({ preventScroll: true });
      };
      frame.addEventListener("error", failed);
      current.timer = root.setTimeout(failed, 20000);
      dialog.append(frame);
      return true;
    }
    results.addEventListener("click", event => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest("a[href]");
      if (!link || !results.contains(link) || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      if (open(link.href, link)) event.preventDefault();
    });
    entry.addEventListener("click", () => {
      if (!active || active.frame.dataset.loading !== "true" || deal.hidden || active.openEntry) return;
      // Keep the tap on this exact opening. Only its verified profile can launch a deal.
      active.openEntry = true;
      entry.setAttribute("aria-busy", "true");
      entryLabel.textContent = "Opening…";
    });
    back.addEventListener("click", () => close());
    dialog.addEventListener("cancel", event => { event.preventDefault(); close(); });
    dialog.addEventListener("close", () => { if (!dialog.open && active?.scroll) close(); });
    root.addEventListener("message", event => {
      if (!active || active.exit || event.origin !== root.location.origin || event.source !== active.frame.contentWindow) return;
      if (event.data?.type === "mydancr:embed-profile-close") close();
      else if (event.data?.type === "mydancr:embed-profile-ready") {
        root.clearTimeout(active.timer);
        if (active.frame.dataset.loading !== "true") return;
        syncCardSize();
        sizeObserver?.observe(cardSize);
        root.MyDancrActionFeedback?.continueProfileEntrance(dialog, active.frame);
        carryCardPhoto(active.frame);
        loading.hidden = true;
        active.frame.dataset.loading = "false";
        active.frame.focus({ preventScroll: true });
        if (active.openEntry) {
          active.frame.contentDocument?.querySelector(
            '.profile-portrait-copy .profile-tonight-deal button.free-entry-cta[data-club-deal-state="available"]:enabled:not([aria-disabled="true"], .is-unavailable)'
          )?.click();
        }
      }
    });
    root.addEventListener("popstate", event => {
      returning = false;
      const href = event.state?.[historyKey]?.href;
      if (active?.href === href) return;
      close(false, !href);
      if (typeof href === "string") {
        const trigger = [...results.querySelectorAll("a[href]")].find(link => {
          const url = profileUrl(link.href);
          return url && url.pathname + url.search === href;
        });
        open(href, trigger, false);
      }
    });
    // A reload starts at the grid; do not retain a stale overlay history marker.
    if (root.history.state?.[historyKey]) {
      const state = { ...root.history.state };
      delete state[historyKey];
      root.history.replaceState(state, "");
    }
    return { isOpen: () => !!active };
  }
  function mount(document) {
    const ua = root.navigator?.userAgent || "";
    const android = /Android|Linux.*Mobile/i.test(ua) || root.navigator?.userAgentData?.platform === "Android";
    const samsung = /SamsungBrowser/i.test(ua);
    if (android) document.documentElement.classList.add("is-android");
    if (samsung) document.documentElement.classList.add("is-samsung-browser");
    if (android || samsung) grid.watchAndroidDimming(document);
    applyTheme(document);
    const legacyAccent = document.body.dataset.accent;
    const results = document.getElementById("results");
    const status = document.getElementById("venue-status");
    const refresh = document.getElementById("venue-refresh");
    const more = document.getElementById("venue-more");
    const venueHeading = document.getElementById("venue-heading");
    const venueName = document.getElementById("venue-name");
    const venueCity = document.getElementById("venue-city");
    const venueLogo = document.getElementById("venue-logo");
    venueLogo?.addEventListener("error", () => { venueLogo.hidden = true; });
    const count = document.getElementById("venue-count");
    const sourceSlug = document.body.dataset.venueSlug;
    // In-memory identifiers work even when third-party cookies/storage are blocked.
    const session = root.crypto.randomUUID();
    const watchedImages = new WeakSet();
    function activatePhoto(image) {
      image.loading = "eager";
      const sources = image.closest("picture")?.querySelectorAll("source[data-grid-srcset]") || [];
      for (const source of [...sources, image]) {
        for (const name of ["srcset", "src"]) {
          const value = source.getAttribute("data-grid-" + name);
          if (value) source.setAttribute(name, value);
          source.removeAttribute("data-grid-" + name);
        }
      }
    }
    const nearGrid = root.IntersectionObserver && new root.IntersectionObserver(entries => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        nearGrid.unobserve(target);
        activatePhoto(target);
      }
    }, { rootMargin: "480px 0px" });
    let visit = "", nextCursor = null, busy = false, loadedPages = 1, dancers = [], lastMarkup = "", generation = 0;
    const profileDialog = mountProfileDialog(document, () => { if (rosterExpired()) void load(); },
      id => dancers.find(dancer => dancer.id === id));
    const maxRosterAge = 5 * 60 * 1000;
    let lastConfirmedAt = null;
    function rosterExpired() { return lastConfirmedAt !== null && Date.now() - lastConfirmedAt >= maxRosterAge; }
    function clearRoster() {
      nearGrid?.disconnect();
      dancers = []; nextCursor = null; loadedPages = 1; results.innerHTML = lastMarkup = "";
      lastConfirmedAt = null;
      venueHeading.hidden = true;
      venueName.textContent = "";
      if (venueCity) { venueCity.textContent = ""; venueCity.hidden = true; }
      if (venueLogo) { venueLogo.hidden = true; venueLogo.removeAttribute("src"); }
      showCount();
      more.hidden = true;
    }
    function showCount(value = "") {
      if (!count) return;
      count.textContent = value;
      count.hidden = value === "";
    }
    function render(venue) {
      document.body.dataset.hasActiveDeal = String(venue.hasActiveDeal === true);
      const visible = dancers;
      const query = new URLSearchParams();
      if (document.body.dataset.fromClubDashboard === "true") query.set("from", "club-dashboard");
      const suffix = query.size ? `?${query}` : "";
      const markup = visible.map((dancer, index) => cardMarkup(dancer, venue, index,
        `/embed/venues/${encodeURIComponent(venue.slug)}/dancers/${encodeURIComponent(dancer.slug)}${suffix}`)).join("");
      if (markup !== lastMarkup) {
        nearGrid?.disconnect();
        grid.update(results, markup);
        lastMarkup = markup;
        results.querySelectorAll("img").forEach(image => {
          const ready = () => { image.dataset.imageState = image.naturalWidth ? "ready" : "error"; };
          if (!watchedImages.has(image)) {
            watchedImages.add(image);
            image.addEventListener("load", ready, { once: true });
            image.addEventListener("error", ready, { once: true });
          }
          if (image.hasAttribute("data-grid-src")) {
            if (nearGrid) return nearGrid.observe(image);
            activatePhoto(image);
          }
          if (image.complete) ready();
        });
      }
      venueName.textContent = venue.name;
      if (venueCity) {
        venueCity.textContent = typeof venue.city === "string" ? venue.city.trim() : "";
        venueCity.hidden = !venueCity.textContent;
      }
      const logo = safeImageUrl(venue.logoImageUrl || "");
      if (venueLogo) {
        venueLogo.alt = `${venueName.textContent} logo`;
        if (logo && venueLogo.src !== logo) {
          venueLogo.src = logo;
          venueLogo.hidden = false;
        } else if (!logo) {
          venueLogo.hidden = true;
          venueLogo.removeAttribute("src");
        }
      }
      venueHeading.hidden = false;
      showCount(`${visible.length}${nextCursor ? "+" : ""}`);
    }
    async function load(append = false) {
      // Keep the loaded cards and their positions intact behind an open profile.
      if (profileDialog.isOpen()) return;
      // Check before the busy guard, including when a hidden tab becomes visible.
      // Invalidate an in-flight append so it cannot restore an expired snapshot.
      if (rosterExpired()) {
        clearRoster(); generation++; busy = false; append = false;
        status.textContent = "Unable to confirm who’s working now. Please refresh.";
        status.hidden = false;
      }
      if (busy || (append && !nextCursor)) return;
      const requestId = ++generation;
      const requestStartedAt = Date.now();
      const venueSlug = sourceSlug;
      busy = true;
      refresh.disabled = more.disabled = true;
      refresh.setAttribute("aria-busy", "true");
      results.setAttribute("aria-busy", "true");
      const requestVisit = append ? visit : root.crypto.randomUUID();
      const rows = append ? [...dancers] : [];
      let cursor = append ? nextCursor : null, venue, pages = 0;
      try {
        do {
          const query = new URLSearchParams();
          if (cursor) query.set("cursor", cursor);
          const response = await root.fetch(`/api/public/venue-grid/${encodeURIComponent(venueSlug)}${query.size ? `?${query}` : ""}`, {
            credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(15000),
            headers: { "x-discovery-session": session, "x-discovery-visit": requestVisit },
          });
          const data = await response.json();
          if (requestId !== generation) return;
          if (!response.ok || !data.ok) {
            const error = new Error(data.error || "Unable to load working dancers.");
            error.status = response.status;
            throw error;
          }
          if (data.venue.slug !== venueSlug || !Array.isArray(data.dancers)) throw new Error("Unable to confirm this club’s roster.");
          venue = data.venue;
          rows.push(...data.dancers);
          cursor = data.nextCursor;
          pages++;
        } while (!append && cursor && pages < loadedPages);
        if (profileDialog.isOpen()) return;
        if (Date.now() - requestStartedAt >= maxRosterAge || (append && rosterExpired())) {
          throw new Error("Unable to confirm who’s working now. Please refresh.");
        }
        visit = requestVisit;
        dancers = [...new Map(rows.map(dancer => [dancer.id, dancer])).values()];
        nextCursor = cursor;
        loadedPages = append ? loadedPages + 1 : pages;
        if (!append) lastConfirmedAt = requestStartedAt;
        document.body.dataset.accent = venue.embedAccent || legacyAccent;
        applyTheme(document);
        render(venue);
        refresh.hidden = true;
        status.textContent = dancers.length ? "" : "No participating dancers are working here right now. Check back soon.";
      } catch (error) {
        if (requestId !== generation) return;
        if (profileDialog.isOpen()) return;
        refresh.hidden = false;
        status.textContent = error.message || "Unable to load working dancers. Please refresh.";
        // Preserve short outages, but never retain an unconfirmed roster forever.
        if ([401, 403, 404, 410].includes(error.status) || rosterExpired()) clearRoster();
      } finally {
        if (requestId === generation) {
          status.hidden = !status.textContent;
          more.hidden = !nextCursor;
          refresh.disabled = more.disabled = false;
          refresh.setAttribute("aria-busy", "false");
          results.setAttribute("aria-busy", "false");
          busy = false;
        }
      }
    }
    refresh.addEventListener("click", () => load());
    more.addEventListener("click", () => load(true));
    function refreshVisible() { if (!document.hidden) load(); }
    document.addEventListener("visibilitychange", refreshVisible);
    root.setInterval(refreshVisible, 60000);
    return load();
  }
  root.MydancrVenueEmbed = Object.freeze({ cardMarkup, applyTheme, mountProfileDialog, mount });
  if (root.document?.body?.classList.contains("venue-grid-embed")) mount(root.document);
})(window);
