

    // Prepare only the first two paused players once the visible directory is
    // ready. A short-lived, page-local result keeps the server's shuffled order
    // intact; it is never persisted or used for a different city/TV scope.
    function createHomeTvLandingPreloader() {
      const ttl = 20 * 1000;
      let timer = 0;
      let idle = 0;
      let state = null;
      let attemptedCity = "";

      // Preparing TV from the dancer tab is speculative. Active playback
      // keeps its own buffer policy, including on slower connections.
      function canPreload() {
        const network = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        return canWarmAdjacentVideo() && !/^3g$/i.test(network?.effectiveType || "")
          && network?.type !== "cellular" && !(network?.downlink > 0 && network.downlink < 2);
      }

      function eligible(city) {
        if (activeTab !== "dancers" || citySelect.value !== city ||
            document.readyState !== "complete" || document.visibilityState === "hidden" ||
            userLocationOutsideMarkets || document.body.classList.contains("overlay-open") ||
            !canPreload() || homeTvFeedStatus === "ready") return false;
        const cards = results.querySelectorAll(".home-dancer-grid-card");
        for (const card of cards) {
          if (!card.hasAttribute("data-row-loading")) continue;
          const rect = card.getBoundingClientRect();
          if (rect.bottom > 0 && rect.top < window.innerHeight) return false;
        }
        return cards.length > 0;
      }

      function clear() {
        window.clearTimeout(timer);
        timer = 0;
        if (idle) window.cancelIdleCallback?.(idle);
        idle = 0;
        const previous = state;
        state = null;
        if (!previous) return;
        window.clearTimeout(previous.expiryTimer);
        previous.controller.abort();
        previous.videos.forEach((video) => {
          releaseDeferredVideoSource(video);
          video.removeAttribute("poster");
        });
        previous.videos.clear();
      }

      function start(city) {
        idle = 0;
        if (state || attemptedCity === city || !eligible(city)) return;
        attemptedCity = city;
        // Speculative profile styles and TV data share the visible-photo,
        // connection and idle checks. Explicit navigation still starts immediately.
        prefetchProfileNavigationFromElement(results.querySelector(".home-dancer-grid-card"));
        const entry = { city, controller: new AbortController(), videos: new Map(),
          expiresAt: Date.now() + ttl, expiryTimer: 0, claimed: false, promise: null };
        state = entry;
        entry.expiryTimer = window.setTimeout(clear, ttl);
        const params = new URLSearchParams({ city, limit: "24" });
        params.set("paging", "1");
        entry.promise = fetchJson(`/api/public/tv?${params.toString()}`, {
          headers: discoveryRequestHeaders("tv"),
          retries: 0, cache: "no-store", signal: entry.controller.signal
        }).then((payload) => {
          if (!payload.ok) throw new Error("TV preload unavailable");
          if (state !== entry) return null;
          if (!entry.claimed && eligible(city)) {
            const videos = Array.isArray(payload.videos) ? payload.videos.filter((item) =>
              item?.id && item?.videoUrl && item?.dancer?.stageName).slice(0, 2) : [];
            videos.forEach((item, index) => {
              const video = document.createElement("video");
              video.dataset.videoUrl = homeTvPlaybackVideoUrl(item);
              video.autoplay = false;
              video.muted = video.defaultMuted = true;
              video.playsInline = true;
              video.setAttribute("playsinline", "");
              video.setAttribute("muted", "");
              const poster = String(item.posterUrl || item.poster_url || "").trim();
              if (poster) video.poster = poster;
              entry.videos.set(String(item.id), video);
              attachDeferredVideoSource(video, index === 0 ? "auto" : "metadata");
            });
          }
          return payload;
        }).catch(() => {
          if (state === entry) clear();
          return null;
        });
        void loadLiveShellFeature("tv").catch(() => {});
      }

      function schedule() {
        const city = citySelect.value;
        if (timer || idle || state || attemptedCity === city || !eligible(city)) return;
        // Let the photo reveal paint before doing optional network/JS work.
        timer = window.setTimeout(() => {
          timer = 0;
          if (window.requestIdleCallback) idle = window.requestIdleCallback(() => start(city), { timeout: 1500 });
          else start(city);
        }, 750);
      }

      function sync(city) {
        if (activeTab !== "dancers") {
          window.clearTimeout(timer);
          timer = 0;
          if (idle) window.cancelIdleCallback?.(idle);
          idle = 0;
        }
        if (state && (state.city !== city || (!state.claimed && !canPreload()) ||
            !["dancers", "tv"].includes(activeTab) || (state.claimed && activeTab !== "tv"))) clear();
      }

      function takePayload(city, venueId, videoId, options, signal) {
        const entry = state;
        if (!entry) return null;
        if (entry.claimed || entry.city !== city || venueId || videoId || options.refresh ||
            entry.expiresAt <= Date.now() || !canPreload() || signal?.aborted) {
          clear();
          return null;
        }
        entry.claimed = true;
        window.clearTimeout(entry.expiryTimer);
        const abort = () => { if (state === entry) clear(); };
        signal?.addEventListener("abort", abort, { once: true });
        return entry.promise.finally(() => signal?.removeEventListener("abort", abort));
      }

      function takeVideo(item) {
        const video = state?.videos.get(String(item.id));
        if (!video) return null;
        state.videos.delete(String(item.id));
        if (video.error || video.dataset.videoUrl !== homeTvPlaybackVideoUrl(item)) {
          releaseDeferredVideoSource(video);
          return null;
        }
        return video;
      }

      return { schedule, sync, clear, takePayload, takeVideo };
    }

    // Development keeps the readable shell together. The production generator
    // supplies content-versioned, on-demand classic scripts at this boundary.
    const LIVE_SHELL_FEATURE_URLS = Object.freeze({});
    const liveShellFeatureLoads = new Map();
    function loadLiveShellFeature(feature, source = LIVE_SHELL_FEATURE_URLS[feature]) {
      if (!source) return Promise.resolve();
      if (liveShellFeatureLoads.has(feature)) return liveShellFeatureLoads.get(feature);
      const pending = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = source;
        script.async = true;
        script.onload = () => { script.onload = script.onerror = null; resolve(); };
        script.onerror = () => {
          script.remove();
          liveShellFeatureLoads.delete(feature);
          reject(Object.assign(new Error("Unable to load this feature. Please try again."), { code: "SHELL_FEATURE_UNAVAILABLE" }));
        };
        document.head.appendChild(script);
      });
      liveShellFeatureLoads.set(feature, pending);
      return pending;
    }

    const shellStyleLoads = new WeakMap();
    let panelStyles;
    function loadPanelStyles() {
      if (!panelStyles) {
        panelStyles = loadShellStyles("panels").then(() => {
          document.querySelectorAll("link[data-directory-styles]").forEach(link => link.remove());
        }).catch(error => {
          panelStyles = null;
          throw error;
        });
      }
      return panelStyles;
    }

    function loadShellStyles(group) {
      const loads = Array.from(document.querySelectorAll(`link[data-shell-styles="${group}"]`), link => {
        if (shellStyleLoads.has(link)) return shellStyleLoads.get(link);
        const pending = new Promise((resolve, reject) => {
          link.onload = () => { link.onload = link.onerror = null; resolve(); };
          link.onerror = () => {
            link.onload = link.onerror = null;
            link.removeAttribute("rel");
            shellStyleLoads.delete(link);
            reject(new Error("Unable to load these styles. Please try again."));
          };
          link.rel = "stylesheet";
        });
        shellStyleLoads.set(link, pending);
        return pending;
      });
      return Promise.all(loads);
    }

    async function loadCropEditor(kind) {
      const feature = kind + "-crop";
      await loadShellStyles(feature);
      await loadLiveShellFeature(feature, document.getElementById(feature + "-script").href);
    }

    async function loadHomeTvFeed(city, venueId = "", selectedVideoId = selectedHomeTvVideoId(), options = {}) {
      homeTvFeedAbort?.abort();
      homeTvFeedPageAbort?.abort();
      homeTvFeedPageAbort = null;
      homeTvFeedNextCursor = null;
      homeTvFeedPageRetryAt = 0;
      homeTvFeedLoopStarted = false;
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      homeTvFeedAbort = controller;
      const requestId = ++homeTvFeedRequest;
      const following = results.dataset?.tvFeed === "following";
      try {
        const params = new URLSearchParams({ city, limit: "24" });
        params.set("paging", "1");
        if (following) {
          params.set("filter", "following");
          params.set("city", ALL_CITIES);
        }
        if (venueId) params.set("venue", venueId);
        if (selectedVideoId) params.set("video", selectedVideoId);
        if (options.refresh) params.set("refresh", String(Date.now()));
        const prepared = !following && homeTvLandingPreload.takePayload(city, venueId, selectedVideoId, options, controller?.signal);
        const requestPayload = () => fetchJson(`/api/public/tv?${params.toString()}`, {
          headers: discoveryRequestHeaders("tv"),
          retries: PUBLIC_DISCOVERY_REQUEST_RETRIES,
          cache: following || options.refresh ? "no-store" : "default",
          signal: controller?.signal
        });
        let [payload] = await Promise.all([
          prepared ? prepared.then((payload) => payload || requestPayload()) : requestPayload(),
          loadLiveShellFeature("tv")
        ]);
        while (payload.ok && !payload.videos?.length && payload.nextCursor) {
          if (controller?.signal.aborted || requestId !== homeTvFeedRequest) return;
          if (params.get("cursor") === payload.nextCursor) throw new Error("TV page did not advance.");
          params.set("cursor", payload.nextCursor);
          if (!payload.nextCursor.startsWith("rank1:")) params.delete("video");
          payload = await requestPayload();
        }
        if (!payload.ok) throw new Error(payload.error || "Unable to load MyDancr TV.");
        if (
          requestId !== homeTvFeedRequest ||
          homeTvFeedCity !== city ||
          homeTvFeedVenueId !== venueId ||
          homeTvFeedSelectedVideoId !== selectedVideoId
        ) return;
        homeTvFeedVideos = Array.isArray(payload.videos)
          ? payload.videos.filter((item) => (
              item?.id &&
              item?.videoUrl &&
              item?.dancer?.stageName &&
              (!venueId || item?.venue?.id === venueId)
            ))
          : [];
        homeTvFeedNextCursor = payload.nextCursor || null;
        homeTvFeedStatus = following && payload.requiresAccount ? "sign-in" : "ready";
        if (following && !payload.requiresAccount) homeTvFeeds.received(payload);
      } catch (error) {
        if (
          requestId !== homeTvFeedRequest ||
          homeTvFeedCity !== city ||
          homeTvFeedVenueId !== venueId ||
          homeTvFeedSelectedVideoId !== selectedVideoId
        ) return;
        homeTvLandingPreload.clear();
        homeTvFeedVideos = [];
        homeTvFeedStatus = error?.code === "BROWSER_VERIFICATION_REQUIRED" ? "verification-required"
          : error?.code === "SHELL_FEATURE_UNAVAILABLE" ? "shell-reload-required" : "error";
      } finally {
        if (homeTvFeedAbort === controller) homeTvFeedAbort = null;
      }
      if (activeTab !== "tv" || citySelect.value !== city) return;
      renderHomeTvFeed(city);
      return homeTvFeedStatus === "ready";
    }

    function resolveVenueByName(venueName, city = citySelect.value) {
      if (!venueName || !discoveryMarket(city)) return null;
      const venues = discoveryMarket(city).venues;
      const exactVenue = venues.find(venue => venue.id && venue.id === venueName);
      if (exactVenue) return exactVenue;
      const bySlug = venues.filter(venue => venue.slug && venue.slug === venueName);
      if (bySlug.length) return bySlug.length === 1 ? bySlug[0] : null;
      const normalizedName = String(venueName).trim().toLowerCase();
      // A renamed club can retain a slug that matches another club's current name.
      const matches = venues.filter(venue => venue.name.toLowerCase() === normalizedName);
      if (matches.length) return matches.length === 1 ? matches[0] : null;
      const normalizedSlug = slugify(venueName);
      const byNormalizedSlug = venues.filter(venue => venue.slug === normalizedSlug || slugify(venue.name) === normalizedSlug);
      return byNormalizedSlug.length === 1 ? byNormalizedSlug[0] : null;
    }

    function openVenueFromName(venueName, options = {}) {
      if (!venueName) return;
      const venue = resolveVenueByName(venueName);
      if (!venue) {
        showToast("Club profile not found", { tone: "error" });
        return;
      }
      // The directory and the full club reuse #results, so measure before rendering.
      const openingRect = options.sourceCard?.getBoundingClientRect();
      if (!selectedVenueName) {
        venueProfileOrigin = discoveryPosition();
        venueProfileReturnContext = captureProfileReturnContext(options.returnTo || "");
      }
      if (venueProfileReturnContext) suspendProfileReturnSurface(venueProfileReturnContext);
      homeDiscoveryFeedOpen = false;
      deactivateHomeDiscoveryFeed();
      selectedVenueName = venue.id || venue.name;
      activeTab = "venues";
      document.querySelectorAll(".tab").forEach((item) => {
        const isActive = item.dataset.tab === "venues";
        item.classList.toggle("active", isActive);
        item.setAttribute("aria-current", isActive ? "page" : "false");
      });
      homeBottomTv?.classList.toggle("active", false);
      homeBottomTv?.setAttribute("aria-current", "false");
      const url = new URL(window.location.href);
      url.searchParams.set("city", citySelect.value);
      url.searchParams.set("venue", venue.slug || slugify(venue.name));
      url.searchParams.delete("profile");
      url.searchParams.delete("view");
      window.history.replaceState(
        {},
        document.title,
        `${url.pathname}?${url.searchParams.toString()}${url.hash}`
      );
      // Opening a club must load its scope even if the directory was showing
      // another club or only dancers who are not working.
      void loadLiveDiscovery(citySelect.value);
      render();
      syncOverlayScrollLock();
      focusVenueProfileStart(options);
      globalThis.MyDancrDiscoveryMotion?.clubProfile?.(results, openingRect);
    }

    function focusVenueProfileStart({ showFocusRing = false } = {}) {
      const resetProfileScroll = () => {
        results.scrollTo({ top: 0, left: 0, behavior: "auto" });
      };
      resetProfileScroll();
      requestAnimationFrame(() => {
        resetProfileScroll();
        requestAnimationFrame(() => {
          resetProfileScroll();
          const closeButton = results.querySelector("[data-close-venue-profile]");
          if (!closeButton) return;
          closeButton.toggleAttribute("data-auto-focus", !showFocusRing);
          closeButton.focus({ preventScroll: true });
          closeButton.addEventListener("blur", () => closeButton.removeAttribute("data-auto-focus"), { once: true });
        });
      });
    }

    function closeVenueProfile() {
      if (!selectedVenueName) return false;
      const params = new URLSearchParams(window.location.search);
      if (params.get("venue_preview") === "1") {
        window.location.assign(params.get("preview_source") === "admin" ? "/admin" : "/dashboard/venue");
        return true;
      }
      const returnContext = venueProfileReturnContext;
      const origin = venueProfileOrigin;
      venueProfileReturnContext = null;
      venueProfileOrigin = null;
      selectedVenueName = null;
      if (origin) restoreDiscoveryFilters(origin);
      activateHomeDestination(origin?.tab || "venues", { scroll: false, dancerFilter: origin?.dancerFilter });
      if (!restoreProfileReturnContext(returnContext)) {
        syncOverlayScrollLock();
        const tab = activeTab === "tv" ? homeBottomTv : document.querySelector(`.tab[data-tab="${activeTab}"]`);
        tab?.focus({ preventScroll: true });
        if (origin) restoreDiscoveryPosition(origin);
        else focusHomeResults();
      }
      return true;
    }

    function scrollToVenueDetail() {
      requestAnimationFrame(() => {
        const target = results.querySelector(".venue-detail .venue-hero") || results.querySelector(".venue-detail") || tabTitle;
        if (!target) return;
        const top = target.getBoundingClientRect().top + window.scrollY - 12;
        window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      });
    }

    function handleVenueCardSurfaceClick(event) {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return false;
      const target = event.target;
      const card = target?.closest?.(".home-venue-discovery-slide, .venue-card");
      if (!card || target.closest('a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [contenteditable], .home-card-qr-notice')) return false;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && card.contains(selection.anchorNode)) return false;
      const profileControl = card.querySelector("[data-open-venue-profile]");
      if (!profileControl || profileControl.disabled || profileControl.getAttribute("aria-disabled") === "true") return false;
      event.preventDefault();
      // Reuse the existing action, including analytics and profile return state.
      profileControl.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: event.detail, view: window }));
      return true;
    }

    const handleProfileNavigationIntent = (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-dancer-directory-filter][aria-pressed="false"]')) {
        if (!navigator.connection?.saveData && !/2g|3g/.test(navigator.connection?.effectiveType || "")) {
          prefetchDancerDirectory(selectedCity());
        }
        return;
      }
      prefetchProfileNavigationFromElement(target);
    };
    results.addEventListener("pointerover", handleProfileNavigationIntent, { passive: true });
    results.addEventListener("focusin", handleProfileNavigationIntent);
    results.addEventListener("touchstart", handleProfileNavigationIntent, { passive: true });
    for (const dashboard of [customerDashboard, venueDashboard]) {
      dashboard.addEventListener("pointerover", handleProfileNavigationIntent, { passive: true });
      dashboard.addEventListener("focusin", handleProfileNavigationIntent);
      dashboard.addEventListener("touchstart", handleProfileNavigationIntent, { passive: true });
    }

    results.addEventListener("click", async (event) => {
      if (!event.target.closest(".home-tv-feed-actions, .home-tv-feed-tools")) closeHomeTvFeedReportMenus();
      if (handleVenueCardSurfaceClick(event)) return;
      const emptyStateAction = event.target.closest("[data-home-empty-action]");
      if (emptyStateAction) {
        event.preventDefault();
        const action = emptyStateAction.dataset.homeEmptyAction;
        if (action === "choose-city") {
          if (citySelectButton && citySelectPanel) {
            openCityPicker();
          } else if (typeof citySelect?.showPicker === "function") {
            citySelect.showPicker();
          } else {
            citySelect?.focus();
          }
          return;
        }
        if (action === "expand-radius") {
          const radiusValue = emptyStateAction.dataset.radiusValue;
          const optionExists = [...(distanceSelect?.options || [])].some((option) => option.value === radiusValue);
          if (!distanceSelect || !radiusValue || !optionExists) return;
          distanceSelect.value = radiusValue;
          distanceSelect.dispatchEvent(new Event("change", { bubbles: true }));
          return;
        }
        if (action === "clear-filters") {
          clubHoursFilter = "all";
          if (distanceSelect) distanceSelect.value = "25 mi";
          if (venueSelect) venueSelect.value = "all";
          homeDiscoveryFeedOpen = false;
          deactivateHomeDiscoveryFeed();
          selectedVenueName = null;
          populateVenueSelect();
          render();
          return;
        }
      }
      const liveDiscoveryRetry = event.target.closest("[data-retry-live-discovery]");
      if (liveDiscoveryRetry) {
        event.preventDefault();
        const retryCity = liveDiscoveryRetry.dataset.retryLiveDiscovery || selectedCity();
        liveMarketState[retryCity] = null;
        const retryRequest = loadLiveDiscovery(retryCity, { force: true });
        if (citySelect.value === retryCity) render();
        await retryRequest;
        return;
      }
      const moreDiscovery = event.target.closest("[data-more-live-discovery]");
      if (moreDiscovery) {
        event.preventDefault();
        await loadLiveDiscovery(moreDiscovery.dataset.moreLiveDiscovery || selectedCity(), { more: true });
        return;
      }
      const dancerFilterButton = event.target.closest("[data-dancer-directory-filter]");
      if (dancerFilterButton) {
        event.preventDefault();
        const nextFilter = dancerFilterButton.dataset.dancerDirectoryFilter;
        if (!dancerDirectoryFilters.includes(nextFilter)) return;
        dancerDirectoryFilter = nextFilter;
        void loadLiveDiscovery(selectedCity());
        syncHomeDestinationLocation("dancers");
        render();
        results.querySelector(`[data-dancer-directory-filter="${nextFilter}"]`)?.focus({ preventScroll: true });
        return;
      }
      const venueProfileClose = event.target.closest("[data-close-venue-profile]");
      if (venueProfileClose) {
        event.preventDefault();
        event.stopPropagation();
        closeVenueProfile();
        return;
      }
      const venueProfileLink = event.target.closest("[data-open-venue-profile]");
      if (venueProfileLink) {
        event.preventDefault();
        event.stopPropagation();
        openVenueFromName(venueProfileLink.dataset.openVenueProfile, {
          showFocusRing: event.detail === 0,
          sourceCard: venueProfileLink.closest(".club-brand-card")
        });
        return;
      }
      const unavailableCardQr = event.target.closest('[data-card-action-slot="qr"][data-card-qr-label]');
      if (unavailableCardQr) {
        event.preventDefault();
        event.stopPropagation();
        showCardQrNotice(
          unavailableCardQr,
          unavailableCardQr.dataset.cardQrLabel || "Club Deal tap",
          unavailableCardQr.dataset.cardQrMessage || "No Club Deal is available right now."
        );
        return;
      }
      const externalVenueQr = event.target.closest("[data-external-venue-qr]");
      if (externalVenueQr) {
        recordVenuePageEvent({
          venueId: externalVenueQr.dataset.venueId,
          eventType: "qr_impression",
          source: "venue_page"
        });
        return;
      }
      const dealPassTrigger = event.target.closest("[data-club-deal-cta], [data-deal-pass]");
      if (dealPassTrigger) {
        await handleDealPassClick(event);
        return;
      }
      if (handleQrClick(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (handleShareClick(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const gridProfileButton = event.target.closest("[data-grid-profile-action]");
      if (gridProfileButton) {
        event.preventDefault();
        event.stopPropagation();
        openProfileModal(gridProfileButton.dataset.gridProfileAction, {
          sourceCard: gridProfileButton.closest(".dancer-card") || gridProfileButton
        });
        return;
      }
      const showDancersButton = event.target.closest("[data-show-dancers]");
      if (showDancersButton) {
        activateHomeDestination("dancers", { dancerFilter: "now", scroll: false });
        document.querySelector('.tab[data-tab="dancers"]')?.focus({ preventScroll: true });
        return;
      }
      const feedActionButton = event.target.closest("[data-feed-action]");
      if (feedActionButton) {
        event.preventDefault();
        event.stopPropagation();
        const action = feedActionButton.dataset.feedAction;
        if (
          (action === "follow" || action === "notify") &&
          !requireCustomerAccountForProfileAction(feedActionButton)
        ) return;
        if (action === "follow") {
          await saveProfileFollow(feedActionButton);
          return;
        }
        if (action === "notify") {
          await saveProfileNotifications(feedActionButton);
          return;
        }
        if (action === "going") {
          await saveProfileGoing(feedActionButton);
          return;
        }
      }
      const cardVenueLink = event.target.closest("[data-card-venue]");
      if (cardVenueLink) {
        event.preventDefault();
        event.stopPropagation();
        openVenueFromName(cardVenueLink.dataset.cardVenue, { showFocusRing: event.detail === 0 });
        return;
      }
      const directionsLink = event.target.closest(".venue-directions-btn");
      if (directionsLink) {
        const venueRecord = resolveVenueByName(directionsLink.dataset.venueId || directionsLink.dataset.venue);
        const city = venueRecord?.city || citySelect.value;
        const venueName = venueRecord?.name || directionsLink.dataset.venue;
        const attributedDancerId = directionsLink.dataset.dancerId || "";
        const venueProfiles = discoveryMarket(city).dancers
          .filter((profile) => isApprovedPublicProfile(profile) && profile.venue === venueName);
        const attributedProfiles = attributedDancerId
          ? venueProfiles.filter((profile) => profile.id === attributedDancerId)
          : venueProfiles;
        const directionSource = attributedDancerId ? "dancer_profile" : "venue_detail";
        attributedProfiles.forEach((profile) => recordUniqueTrendEvent("directionRequests", city, profile.name));
        if (isCustomerSession() && venueRecord?.id) {
          postAuthenticatedJson("/api/customer/directions", {
            venueId: venueRecord.id,
            dancerIds: attributedProfiles.map((profile) => profile.id).filter(Boolean),
            sessionId: dancrLiveSessionId()
          }).catch(() => recordLiveEvent("direction_request", { venueName, dancerId: attributedDancerId || undefined, source: directionSource }));
        } else {
          recordLiveEvent("direction_request", { venueName, dancerId: attributedDancerId || undefined, source: directionSource });
        }
        return;
      }
      const followVenueButton = event.target.closest("[data-venue-follow]");
      if (followVenueButton) {
        event.preventDefault();
        event.stopPropagation();
        if (followVenueButton.disabled) return;
        if (!requireCustomerAccountForProfileAction(followVenueButton)) return;
        const venueReference = followVenueButton.dataset.venueFollow;
        const venueRecord = resolveVenueByName(venueReference);
        const city = venueRecord?.city || citySelect.value;
        const venueName = venueRecord?.name || venueReference;
        if (!venueRecord?.id) {
          showToast("This club follow is unavailable.", { tone: "error" });
          return;
        }
        const owner = authSession?.account?.id;
        const previousAlerts = venueRecord.followAlertsEnabled === true;
        const setFollow = async (willFollow, restoring = false) => {
          window.MyDancrActionFeedback?.dismiss("club-" + venueRecord.id);
          const showFollowFeedback = (following) => {
            const icon = following ? "clubCheck" : "clubPlus";
            const label = following ? "Following" : "Follow";
            const profileControl = followVenueButton.classList.contains("profile-action-icon-control");
            const detailControl = profileControl || followVenueButton.classList.contains("follow-venue-btn");
            followVenueButton.classList.toggle(detailControl ? "is-following" : "is-active", following);
            followVenueButton.setAttribute("aria-pressed", String(following));
            followVenueButton.setAttribute("aria-label", `${following ? "Unfollow" : "Follow"} ${venueName}`);
            followVenueButton.title = label;
            if (followVenueButton.classList.contains("club-secondary-action")) {
              renderStableMediaMarkup(followVenueButton, actionButtonLabel(icon, label));
            } else {
              followVenueButton.innerHTML = profileControl ? `<span class="profile-action-main">${actionButtonLabel(icon, label)}</span>`
                : followVenueButton.classList.contains("venue-card-follow") ? actionIconMarkup(icon) : actionButtonLabel(icon, label);
            }
          };
          followVenueButton.disabled = true;
          followVenueButton.setAttribute("aria-busy", "true");
          showFollowFeedback(willFollow);
          const controls = followVenueButton.parentElement;
          const confirmSelection = window.MyDancrActionFeedback?.selectionTap?.(followVenueButton, willFollow);
          customerSavedStateVersion += 1;
          try {
            // Refresh an expired access token before committing the follow.
            await getAuthenticatedJson("/api/account", {
              timeoutMs: 15000,
              timeoutMessage: "Your sign-in could not be checked. Please try saving this club again."
            });
            const result = await postAuthenticatedJson("/api/customer/venue-follows", {
              venueId: venueRecord.id,
              following: willFollow,
              notificationsEnabled: willFollow && (!restoring || previousAlerts)
            }, { timeoutMs: 15000, timeoutMessage: "Saving this club took too long. Please try again." });
            if (!result?.ok) throw new Error("Sign in required.");
            if (typeof result.following !== "boolean") throw new Error("Could not confirm club follow status.");
            if (owner !== authSession?.account?.id) return;
            // A saved-items refresh may have replaced the array during the request.
            const savedVenues = followedVenuesByCity[city] || (followedVenuesByCity[city] = []);
            const following = result.following === true;
            venueRecord.followAlertsEnabled = following && result.notificationsEnabled === true;
            followedVenuesByCity[city] = savedVenues.filter(id => id !== venueRecord.id);
            if (following) followedVenuesByCity[city].push(venueRecord.id);
            customerSavedStateVersion += 1;
            render();
            if (customerDashboard.classList.contains("show")) renderDashboard();
            // Reconciliation can replace the button. Keep feedback on this club only.
            const savedButton = followVenueButton.isConnected === false && controls?.isConnected
              ? [...controls.querySelectorAll("[data-venue-follow]")].find(button => button.dataset.venueFollow === venueReference)
              : followVenueButton;
            if (willFollow && following && savedButton) {
              if (savedButton === followVenueButton) confirmSelection?.();
              else window.MyDancrActionFeedback?.selectionTap?.(savedButton, true)?.();
            }
            window.MyDancrActionFeedback?.show(savedButton, following ? "Following" : "Unfollowed", true, {
              key: "club-" + venueRecord.id,
              undo: !willFollow && !following ? () => {
                if (!owner || owner !== authSession?.account?.id || followVenueButton.disabled ||
                    resolveVenueByName(venueReference)?.id !== venueRecord.id) throw new Error();
                return setFollow(true, true);
              } : undefined
            });
          } catch (error) {
            showFollowFeedback(!willFollow);
            followVenueButton.disabled = false;
            if (/sign in required|sign-in expired/i.test(error.message || "")) {
              openAuthRole("customer");
              setCustomerAuthStatus("Your sign-in expired. Sign in again to save this club.");
              return;
            }
            showToast(error.message || "Could not save club follow", { tone: "error" });
          } finally {
            customerSavedStateVersion += 1;
            followVenueButton.disabled = false;
            followVenueButton.removeAttribute("aria-busy");
          }
        };
        await setFollow(!(followedVenuesByCity[city] || []).includes(venueRecord.id));
        return;
      }
      const venueJump = event.target.closest("[data-venue-jump]");
      if (venueJump) {
        event.preventDefault();
        const target = document.getElementById(venueJump.dataset.venueJump);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }
      const venueShift = event.target.closest(".venue-shift-row");
      if (venueShift) {
        event.preventDefault();
        openProfileModal(venueShift.dataset.profile, { sourceCard: venueShift });
        return;
      }
      const card = event.target.closest(".dancer-card");
      if (!card) return;
      event.preventDefault();
      openProfileModal(card.dataset.profileReference || card.dataset.profile, { sourceCard: card });
    });

    async function runShareAction(profileName, city, assignedSlug = "", trigger = null) {
      const url = profileShareUrl(profileName, city, assignedSlug);
      const text = profileShareText(profileName, city);
      setShareButtonState(trigger, navigator.share ? "sharing" : "copying");
      if (navigator.share) {
        try {
          await navigator.share({ title: "Dancr profile", text, url });
          setShareButtonState(trigger, "confirmed");
          recordUniqueTrendEvent("socialClicks", city, profileName);
          void recordProfileEngagementShare(assignedSlug || profileName, city);
          return;
        } catch (error) {
          setShareButtonState(trigger, "idle");
          if (error?.name !== "AbortError") showToast("Sharing unavailable", { tone: "error" });
          return;
        }
      }
      const copied = await copyText(url, "Profile link copied");
      setShareButtonState(trigger, copied ? "copied" : "idle");
      if (!copied) return;
      void recordProfileEngagementShare(assignedSlug || profileName, city);
    }

    function closeSharePopovers(exceptPanel = null) {
      document.querySelectorAll("[data-share-popover]").forEach((panel) => {
        if (panel === exceptPanel) return;
        panel.hidden = true;
      });
      document.querySelectorAll("[data-toggle-share]").forEach((button) => {
        const panel = document.querySelector(`[data-share-popover="${CSS.escape(button.dataset.toggleShare)}"]`);
        const isOpen = panel && !panel.hidden;
        button.classList.toggle("is-open", isOpen);
        button.setAttribute("aria-expanded", String(Boolean(isOpen)));
      });
    }

    function profileQrOverlay() {
      let overlay = document.getElementById("profileQrOverlay");
      if (overlay) return overlay;
      document.body.insertAdjacentHTML("beforeend", `
        <div class="profile-qr-overlay" id="profileQrOverlay" aria-hidden="true" hidden>
          <div class="profile-qr-sheet" role="dialog" aria-modal="true" aria-labelledby="profileQrTitle">
            <button class="profile-qr-close" type="button" data-close-qr-overlay data-close-control="" aria-label="Close QR code"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"></path></svg></button>
            <p class="profile-qr-kicker">Profile-sharing QR</p>
            <h3 class="profile-qr-title" id="profileQrTitle">Open dancer account profile</h3>
            <p class="profile-qr-subtitle" id="profileQrSubtitle">Scan to open this dancer profile. This is not a Club Deal.</p>
            <div class="profile-qr-frame">
              <img class="profile-qr-overlay-image" id="profileQrImage" alt="QR code for dancer profile" width="360" height="360" decoding="async">
            </div>
            <p class="profile-qr-load-status" id="profileQrLoadStatus" role="status" aria-live="polite" hidden></p>
            <button class="profile-qr-action" type="button" data-retry-profile-qr hidden>Retry QR code</button>
            <div class="profile-qr-actions">
              <button class="profile-qr-action" type="button" data-copy-qr-profile>Copy link</button>
              <a class="profile-qr-action primary" id="profileQrOpen" href="#" target="_blank" rel="noreferrer">Open profile</a>
            </div>
          </div>
        </div>
      `);
      overlay = document.getElementById("profileQrOverlay");
      overlay.addEventListener("click", (event) => {
        if (event.target === overlay || event.target.closest("[data-close-qr-overlay]")) {
          closeQrPopovers();
          return;
        }
        if (event.target.closest("[data-retry-profile-qr]")) {
          loadProfileQrImage(overlay);
          return;
        }
        if (event.target.closest("[data-copy-qr-profile]")) {
          const url = overlay.dataset.qrUrl;
          if (url) copyText(url, overlay.dataset.qrKind === "venue" ? "Club link copied" : "Profile link copied");
        }
      });
      return overlay;
    }

    function profileShareChoiceOverlay() {
      let overlay = document.getElementById("profileShareChoiceOverlay");
      if (overlay) return overlay;
      document.body.insertAdjacentHTML("beforeend", `
        <div class="profile-qr-overlay profile-share-choice-overlay" id="profileShareChoiceOverlay" aria-hidden="true" hidden>
          <div class="profile-qr-sheet" role="dialog" aria-modal="true" aria-labelledby="profileShareChoiceTitle">
            <button class="profile-qr-close" type="button" data-close-profile-share-choice data-close-control="" aria-label="Close profile sharing"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"></path></svg></button>
            <p class="profile-qr-kicker">Share profile</p>
            <h3 class="profile-qr-title" id="profileShareChoiceTitle">Share this dancer profile</h3>
            <p class="profile-qr-subtitle" id="profileShareChoiceSubtitle">Share this public profile, copy its link, or show a QR code. Show your Club Deal admission pass to club staff for scanning.</p>
            <div class="profile-share-choice-actions">
              <button class="profile-qr-action primary" type="button" data-share-profile-choice>${actionButtonLabel("share", "Share profile")}</button>
              <button class="profile-qr-action" type="button" data-copy-profile-choice>Copy profile link</button>
              <button class="profile-qr-action" type="button" data-show-profile-qr-choice>Show QR code</button>
            </div>
          </div>
        </div>
      `);
      overlay = document.getElementById("profileShareChoiceOverlay");
      overlay.addEventListener("click", (event) => {
        if (event.target === overlay || event.target.closest("[data-close-profile-share-choice]")) {
          closeProfileShareChoice();
          return;
        }
        const profileName = overlay.dataset.profileName || "";
        const city = overlay.dataset.shareCity || selectedCity();
        const assignedSlug = overlay.dataset.profileSlug || "";
        const venueReference = overlay.dataset.venueReference;
        const shareTrigger = overlay.profileShareTrigger;
        if (event.target.closest("[data-share-profile-choice]")) {
          closeProfileShareChoice({ restoreFocus: false });
          if (venueReference) {
            void runVenueShareAction(venueReference, city, shareTrigger);
            return;
          }
          recordLiveEvent("profile_action", { dancerName: profileName, source: "share_opened" });
          void runShareAction(profileName, city, assignedSlug, shareTrigger);
          return;
        }
        if (event.target.closest("[data-copy-profile-choice]")) {
          const copyButton = overlay.querySelector("[data-copy-profile-choice]");
          if (copyButton.disabled) return;
          const venue = venueReference ? resolveVenueByName(venueReference, city) : null;
          if (venueReference && !venue) { showToast("Club profile unavailable", { tone: "error" }); return; }
          const analyticsContext = venue ? venueInteractionContext(shareTrigger) : null;
          const label = venue ? "Copy link" : "Copy profile link";
          copyButton.disabled = true;
          copyButton.setAttribute("aria-busy", "true");
          setShareButtonState(shareTrigger, "copying");
          const operation = copyText(venue ? venueShareUrl(venue, city) : profileShareUrl(profileName, city, assignedSlug), venue ? "Club link copied" : "Profile link copied");
          overlay.copyOperation = operation;
          void operation.then((copied) => {
            if (copied && venue) recordVenueInteraction({ ...analyticsContext, venueId: venue.id, eventType: "share_completed" });
            if (copied && !venue) void recordProfileEngagementShare(assignedSlug || profileName, city);
            if (shareTrigger?.dataset.shareState === "copying") setShareButtonState(shareTrigger, copied ? "copied" : "idle");
            if (overlay.copyOperation !== operation) return;
            copyButton.disabled = false;
            copyButton.setAttribute("aria-busy", "false");
            copyButton.innerHTML = actionButtonLabel(copied ? "check" : "copy", label);
          });
          return;
        }
        if (event.target.closest("[data-show-profile-qr-choice]")) {
          closeProfileShareChoice({ restoreFocus: false });
          if (venueReference) {
            openVenueQrOverlay(venueReference, city, shareTrigger);
            return;
          }
          openQrOverlay(profileName, city, shareTrigger, assignedSlug);
          recordLiveEvent("profile_action", { dancerName: profileName, source: "profile_share_qr_opened" });
        }
      });
      return overlay;
    }

    function openProfileShareChoice(profileName, city, triggerButton, assignedSlug = "", venueReference = "") {
      const overlay = profileShareChoiceOverlay();
      const safeProfileName = String(profileName || "Dancer").trim() || "Dancer";
      const isVenue = Boolean(venueReference);
      overlay.dataset.profileName = safeProfileName;
      overlay.dataset.profileSlug = assignedSlug;
      overlay.dataset.venueReference = venueReference;
      overlay.dataset.shareCity = city || selectedCity();
      overlay.profileShareTrigger = triggerButton || null;
      triggerButton?.setAttribute("aria-expanded", "true");
      setShareButtonState(triggerButton, "open");
      overlay.querySelector(".profile-qr-kicker").textContent = isVenue ? "Share club" : "Share profile";
      overlay.querySelector("[data-share-profile-choice]").innerHTML = actionButtonLabel("share", isVenue ? "Share club" : "Share profile");
      const copyButton = overlay.querySelector("[data-copy-profile-choice]");
      overlay.copyOperation = null;
      copyButton.disabled = false;
      copyButton.setAttribute("aria-busy", "false");
      copyButton.innerHTML = actionButtonLabel("copy", isVenue ? "Copy link" : "Copy profile link");
      overlay.querySelector("[data-close-profile-share-choice]").setAttribute("aria-label", isVenue ? "Close club sharing" : "Close profile sharing");
      document.getElementById("profileShareChoiceTitle").textContent = `${safeProfileName} on MyDancr`;
      document.getElementById("profileShareChoiceSubtitle").textContent = isVenue
        ? "Share this club’s page with friends using a link or QR code."
        : "Share this public profile, copy its link, or show a QR code. Show your Club Deal admission pass to club staff for scanning.";
      overlay.hidden = false;
      overlay.classList.add("show");
      overlay.setAttribute("aria-hidden", "false");
      syncOverlayScrollLock();
      overlay.querySelector("[data-close-profile-share-choice]")?.focus({ preventScroll: true });
    }

    function openVenueShareChoice(venueName, city, triggerButton) {
      const venue = resolveVenueByName(venueName, city);
      if (!venue) { showToast("Club profile unavailable", { tone: "error" }); return; }
      openProfileShareChoice(venue.name, city, triggerButton, "", venue.id || venue.name);
    }

    function closeProfileShareChoice({ restoreFocus = true } = {}) {
      const overlay = document.getElementById("profileShareChoiceOverlay");
      if (!overlay) return;
      const returnTarget = overlay.profileShareTrigger;
      if (overlay.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      overlay.classList.remove("show");
      overlay.setAttribute("aria-hidden", "true");
      overlay.hidden = true;
      delete overlay.dataset.profileName;
      delete overlay.dataset.profileSlug;
      delete overlay.dataset.venueReference;
      delete overlay.dataset.shareCity;
      returnTarget?.setAttribute("aria-expanded", "false");
      if (returnTarget?.dataset.shareState === "open") setShareButtonState(returnTarget, "idle");
      overlay.profileShareTrigger = null;
      syncOverlayScrollLock();
      if (restoreFocus && returnTarget?.isConnected) {
        returnTarget.focus({ preventScroll: true });
      }
    }

    function closeQrPopovers() {
      const overlay = document.getElementById("profileQrOverlay");
      const returnTarget = overlay?.profileQrTrigger;
      if (overlay) {
        if (overlay.contains(document.activeElement)) {
          document.activeElement.blur();
        }
        overlay.classList.remove("show");
        overlay.setAttribute("aria-hidden", "true");
        overlay.hidden = true;
        delete overlay.dataset.qrUrl;
        delete overlay.dataset.qrKind;
        overlay.profileQrTrigger = null;
      }
      document.querySelectorAll("[data-profile-qr], [data-toggle-qr], [data-venue-profile-qr]").forEach((button) => {
        button.classList.remove("is-open");
        button.setAttribute("aria-expanded", "false");
      });
      returnTarget?.classList.remove("is-open");
      returnTarget?.setAttribute("aria-expanded", "false");
      syncOverlayScrollLock();
      if (returnTarget?.isConnected) {
        returnTarget.focus({ preventScroll: true });
      }
    }

    function loadProfileQrImage(overlay) {
      const image = overlay.querySelector("#profileQrImage");
      const status = overlay.querySelector("#profileQrLoadStatus");
      const retry = overlay.querySelector("[data-retry-profile-qr]");
      image.style.visibility = "hidden";
      status.hidden = false;
      status.textContent = "Loading QR code…";
      retry.hidden = true;
      image.onload = () => {
        image.style.visibility = "visible";
        status.textContent = overlay.dataset.qrKind === "venue"
          ? "This QR code opens the club page. For admission, use your Club Deal pass."
          : "";
        status.hidden = !status.textContent;
      };
      image.onerror = () => {
        image.style.visibility = "hidden";
        status.textContent = "QR code unavailable. Try again or copy your link.";
        retry.hidden = false;
      };
      // Reset a failed image so Safari retries the same QR URL.
      image.removeAttribute("src");
      image.src = qrCodeUrl(overlay.dataset.qrUrl);
    }

    function openShareQrOverlay({
      url,
      kicker,
      title,
      subtitle,
      imageAlt,
      openLabel,
      kind,
      triggerButton
    }) {
      const overlay = profileQrOverlay();
      overlay.hidden = false;
      const image = document.getElementById("profileQrImage");
      const kickerNode = overlay.querySelector(".profile-qr-kicker");
      const titleNode = document.getElementById("profileQrTitle");
      const subtitleNode = document.getElementById("profileQrSubtitle");
      const openLink = document.getElementById("profileQrOpen");
      overlay.dataset.qrUrl = url;
      overlay.dataset.qrKind = kind;
      overlay.profileQrTrigger = triggerButton || null;
      loadProfileQrImage(overlay);
      image.alt = imageAlt;
      kickerNode.textContent = kicker;
      titleNode.textContent = title;
      subtitleNode.textContent = subtitle;
      openLink.href = url;
      openLink.textContent = openLabel;
      document.querySelectorAll("[data-profile-qr], [data-toggle-qr], [data-venue-profile-qr]").forEach((button) => {
        const isActive = button === triggerButton;
        button.classList.toggle("is-open", isActive);
        button.setAttribute("aria-expanded", String(isActive));
      });
      triggerButton?.classList.add("is-open");
      triggerButton?.setAttribute("aria-expanded", "true");
      overlay.classList.add("show");
      overlay.setAttribute("aria-hidden", "false");
      overlay.querySelector("[data-close-qr-overlay]")?.focus({ preventScroll: true });
    }

    function openQrOverlay(profileName, city, triggerButton, assignedSlug = "") {
      openShareQrOverlay({
        url: profileShareUrl(profileName, city, assignedSlug),
        kicker: "Profile-sharing QR",
        title: `${profileName} profile QR`,
        subtitle: `Scan to open ${profileName}'s MyDancr profile and follow them. This is not a Club Deal and cannot be redeemed at a club.`,
        imageAlt: `QR code for ${profileName} profile`,
        openLabel: "Open profile",
        kind: "profile",
        triggerButton
      });
    }

    function shareableDancerProfile(profile) {
      if (!isApprovedPublicProfile(profile) || profile?.disabled_at || profile?.disabledAt) return null;
      const profileName = cleanDisplayValue(profile?.stage_name || profile?.stageName || "");
      const city = cleanDisplayValue(profile?.city || profile?.cityName || "");
      return profileName && city ? { profileName, city, slug: String(profile.slug || "") } : null;
    }

    async function openOwnDancerProfileShare(triggerButton) {
      if (!isDancerSession() || !triggerButton) return;
      triggerButton.disabled = true;
      triggerButton.setAttribute("aria-busy", "true");
      try {
        const data = await getAuthenticatedJson("/api/dancer/profile");
        const target = shareableDancerProfile(data?.profile);
        if (!target) {
          showToast("Publish your dancer profile before sharing it", { tone: "warning" });
          return;
        }
        triggerButton.dataset.shareCity = target.city;
        openProfileShareChoice(target.profileName, target.city, triggerButton, target.slug);
        recordLiveEvent("profile_action", {
          dancerName: target.profileName,
          source: "profile_share_nav_opened"
        });
      } catch (error) {
        showToast(error?.message || "Profile sharing unavailable", { tone: "error" });
      } finally {
        triggerButton.disabled = false;
        triggerButton.setAttribute("aria-busy", "false");
      }
    }

    function openVenueQrOverlay(venueName, city, triggerButton) {
      const venue = resolveVenueByName(venueName, city);
      if (!venue) {
        showToast("Club QR unavailable", { tone: "error" });
        return;
      }
      openShareQrOverlay({
        url: venueShareUrl(venue, city),
        kicker: "Club QR",
        title: venue.name,
        subtitle: "No account needed.",
        imageAlt: `QR code for ${venue.name} club page`,
        openLabel: "Open club",
        kind: "venue",
        triggerButton
      });
      if (venue.id) {
        recordVenuePageEvent({
          venueId: venue.id,
          eventType: "qr_impression",
          source: "venue_page"
        });
      }
    }

    function handleQrClick(event) {
      const venueQrButton = event.target.closest("[data-venue-profile-qr]");
      if (venueQrButton) {
        const venueName = venueQrButton.dataset.venueProfileQr;
        if (!venueName) return true;
        openVenueQrOverlay(
          venueName,
          venueQrButton.dataset.shareCity || selectedCity(),
          venueQrButton
        );
        return true;
      }
      const qrButton = event.target.closest("[data-profile-qr], [data-toggle-qr]");
      if (!qrButton) return false;
      const profileName = qrButton.dataset.profileQr;
      if (!profileName) return true;
      openQrOverlay(profileName, qrButton.dataset.shareCity || selectedCity(), qrButton);
      recordLiveEvent("profile_action", { dancerName: profileName, source: "qr_opened" });
      return true;
    }

    function handleShareClick(event) {
      const venueButton = event.target.closest("[data-share-venue]");
      if (venueButton) {
        openVenueShareChoice(
          venueButton.dataset.shareVenue,
          venueButton.dataset.shareCity || selectedCity(),
          venueButton
        );
        return true;
      }
      const profileShareMenuButton = event.target.closest("[data-profile-share-menu]");
      if (profileShareMenuButton) {
        openProfileShareChoice(
          profileShareMenuButton.dataset.profileShareMenu,
          profileShareMenuButton.dataset.shareCity || selectedCity(),
          profileShareMenuButton,
          profileShareMenuButton.dataset.profileSlug || ""
        );
        return true;
      }
      const toggleButton = event.target.closest("[data-toggle-share]");
      if (toggleButton) {
        runShareAction(toggleButton.dataset.toggleShare, selectedCity());
        return true;
      }
      const copyButton = event.target.closest("[data-copy-share]");
      if (copyButton) {
        const city = copyButton.dataset.shareCity || selectedCity();
        const profileName = copyButton.dataset.copyShare;
        void copyText(profileShareUrl(profileName, city), "Profile link copied").then((copied) => {
          if (copied) void recordProfileEngagementShare(profileName, city);
        });
        return true;
      }
      const nativeButton = event.target.closest("[data-native-share]");
      if (nativeButton) {
        recordLiveEvent("profile_action", { dancerName: nativeButton.dataset.nativeShare, source: "share_opened" });
        runShareAction(nativeButton.dataset.nativeShare, nativeButton.dataset.shareCity || selectedCity(), nativeButton.dataset.profileSlug || "");
        return true;
      }
      const socialShare = event.target.closest("[data-social-share]");
      if (socialShare) {
        recordUniqueTrendEvent("socialClicks", socialShare.dataset.shareCity || selectedCity(), socialShare.dataset.profile);
        recordLiveEvent("profile_action", { dancerName: socialShare.dataset.profile, source: `share_${socialShare.dataset.socialShare}` });
        void recordProfileEngagementShare(
          socialShare.dataset.profile,
          socialShare.dataset.shareCity || selectedCity()
        );
        return false;
      }
      return false;
    }

    document.addEventListener("pointerdown", event => {
      document.querySelectorAll("details.dancer-media-menu[open]").forEach(menu => { if (!menu.contains(event.target)) menu.open = false; });
    });
    modalGallery.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const thumb = event.target.closest(".thumb");
      if (!thumb) return;
      if (thumb.hasAttribute("data-profile-tv-index")) {
        const videos = Array.isArray(modalGallery.profileTvVideos) ? modalGallery.profileTvVideos : [];
        const videoIndex = Number(thumb.dataset.profileTvIndex);
        const item = videos[videoIndex];
        if (item) {
          openProfileTvViewer(item, modalGallery.profileTvProfileName || "Dancer", videos, videoIndex);
          const viewer = document.getElementById("profileTvViewer");
          viewer.profileTvReturnTarget = thumb;
          window.MyDancrActionFeedback?.openMediaTransition?.(viewer, thumb, videoIndex);
        }
        return;
      }
      const photoIndex = Number(thumb.dataset.profilePhotoIndex);
      selectModalMediaThumb(thumb, { syncViewer: true });
      openPhotoViewerFromElement(modalImage, Number.isInteger(photoIndex) ? photoIndex : null);
      profilePhotoViewerReturnTarget = thumb;
      window.MyDancrActionFeedback?.openMediaTransition?.(profilePhotoViewer, thumb, photoIndex);
    });

    [modalMediaPhotoTab, modalMediaTvTab].forEach((button) => {
      button?.addEventListener("click", () => {
        if (button.disabled) return;
        setProfileMediaTab(button.dataset.profileMediaTab);
      });
    });

    modalVideoPlayback?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleModalVideoPlayback();
    });
