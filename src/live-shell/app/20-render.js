

    function render() {
      syncDiscoveryCityScope();
      const city = citySelect.value;
      homeTvLandingPreload.sync(city);
      if (activeTab === "venues" && typeof loadPanelStyles === "function") void loadPanelStyles().catch(() => {});
      document.body.classList.toggle("dancer-directory-active", activeTab === "dancers");
      queueHomeTvPageScrollIndicatorSync();
      if (activeTab !== "dancers") syncCityPickerSelection(city, null);
      populateVenueSelect(city);
      if (activeTab === "dancers" && selectedVenueFilter() !== "all" && dancerDirectoryFilter !== "now") {
        dancerDirectoryFilter = "now";
        syncHomeDestinationLocation("dancers");
      }
      const switchingDirectory = activeTab === "dancers" && discoveryMarket(city)?.directoryFilterPending
        && results.querySelector(":scope > .dancer-directory-filters");
      results.setAttribute("aria-busy", switchingDirectory ? "true" : "false");
      // Keep the displayed tab, cards and counts together until the next list
      // can replace them. A status switch must never replace the whole grid
      // with the initial page-loading screen or a false empty state.
      if (switchingDirectory) return;
      const tvVenueFilter = selectedHomeTvVenueFilter(city);
      const tvLaunchScope = `${city}:${tvVenueFilter?.id || ""}`;
      if (homeTvLaunchScope !== tvLaunchScope) {
        homeTvLaunchScope = tvLaunchScope;
        homeTvApprovedCount = null;
        void renderHomeTvLaunch(city, tvVenueFilter);
      }
      document.querySelectorAll("[data-city-label]").forEach((node) => { node.textContent = userLocationOutsideMarkets ? "Near me" : city; });
      updateTabCounts(city);
      updateHomeLiveSummary(city);
      const expectsVenueProfile = activeTab === "venues" && Boolean(selectedVenueName);
      const showClubFilters = activeTab === "venues" && !expectsVenueProfile;
      homeClubFilters.hidden = !showClubFilters;
      if (showClubFilters) {
        for (const button of homeClubFilters.querySelectorAll("[data-club-hours]")) {
          button.setAttribute("aria-pressed", String(button.dataset.clubHours === clubHoursFilter));
        }
      }
      if (!expectsVenueProfile) globalThis.MyDancrDiscoveryMotion?.cancelClubProfile?.();
      document.body.classList.toggle("venue-full-view-open", expectsVenueProfile);
      results.classList.toggle("venue-profile-overlay", expectsVenueProfile);
      if (activeTab === "tv") {
        homeDiscoveryFeedOpen = false;
        deactivateHomeDiscoveryFeed();
        renderHomeTvFeed(city);
        return;
      }
      deactivateHomeTvFeed();

      const loadingDiscovery = liveDiscoveryIsLoading(city);
      const unavailableDiscovery = liveMarketState[city] === "error";
      const allItems = getItems(city, activeTab);
      const openOnly = showClubFilters && clubHoursFilter === "open";
      const items = openOnly ? openClubsNow(allItems, city) : allItems;
      const noOpenClubs = openOnly && allItems.length > 0 && !items.length;
      const venueFilter = selectedVenueFilter();
      const locationPhrase = discoveryLocationPhrase(city);
      const venueFilterLabel = resolveVenueByName(venueFilter, city)?.name || venueFilter;
      const titles = {
        dancers: venueFilter === "all" ? `Dancers ${locationPhrase}` : `Dancers at ${venueFilterLabel}`,
        venues: `Clubs ${locationPhrase}`
      };
      const selectedVenue = activeTab === "venues" && selectedVenueName
        ? resolveVenueByName(selectedVenueName, city)
        : null;
      if (selectedVenue?.hidden) {
        selectedVenueName = null;
        render();
        return;
      }
      const venueProfileOpen = Boolean(selectedVenue);
      document.body.classList.toggle("venue-full-view-open", venueProfileOpen);
      results.classList.toggle("venue-profile-overlay", venueProfileOpen);
      const keepDancerCityOnOneLine =
        !userLocationOutsideMarkets && !selectedVenue && activeTab === "dancers" && venueFilter === "all";
      const usesDiscoverySectionHeader =
        !selectedVenue && (activeTab === "dancers" || activeTab === "venues");
      tabTitle.classList.toggle("dancers-city-title", keepDancerCityOnOneLine);
      const contentHead = tabTitle.closest(".content-head");
      contentHead?.classList.remove("tv-section-head");
      contentHead?.classList.toggle("discovery-section-head", usesDiscoverySectionHeader);
      if (keepDancerCityOnOneLine) {
        const cityTitle = document.createElement("span");
        cityTitle.className = "tab-title-city";
        cityTitle.textContent = city === ALL_CITIES ? "all cities" : city;
        tabTitle.replaceChildren(document.createTextNode("Dancers in "), cityTitle);
      } else {
        tabTitle.textContent = selectedVenue ? `${selectedVenue.name}` : titles[activeTab];
      }
      // The heading describes the whole city/club scope. Status tabs carry
      // their own counts and must not change this total when selected.
      let dancerTotal = activeTab === "dancers" ? discoveryDancerCount(city) : null;
      let hasBothStatuses = false;
      if (activeTab === "dancers" && venueFilter === "all" && !userLocationOutsideMarkets) {
        // A status-filtered response contains only one list. Use both filter
        // counts for the directory total, even on a city with just one page.
        const page = discoveryMarket(city)?.pagination;
        if (page?.filter === "now" || page?.filter === "not_now") {
          const now = discoveryWorkingNowCount(city);
          const off = page.filter === "not_now" && !hasMoreDiscovery(city)
            ? allItems.length : page.statusCounts?.not_now;
          hasBothStatuses = now.count !== null && !now.partial && Number.isSafeInteger(off);
          if (hasBothStatuses) dancerTotal = now.count + off;
        } else {
          hasBothStatuses = dancerTotal !== null || !hasMoreDiscovery(city);
        }
      }
      const resultCount = dancerTotal ?? items.length;
      if (activeTab === "dancers") {
        // A club selection, partial page or loading placeholder isn't a city total.
        const hasCityTotal = !loadingDiscovery && liveMarketState[city] === "ready" && hasBothStatuses;
        syncCityPickerSelection(city, hasCityTotal ? resultCount : null);
      }
      const resultCountLabel = activeTab === "venues"
        ? `${resultCount} club${resultCount === 1 ? "" : "s"}`
        : `${resultCount} dancer${resultCount === 1 ? "" : "s"}${hasMoreDiscovery(city) && dancerTotal === null ? " loaded" : ""}`;
      setHomeTvFeedCount(unavailableDiscovery
        ? "Unavailable"
        : loadingDiscovery
        ? activeTab === "venues" ? "Clubs" : "Dancers"
        : selectedVenue
        ? city
        : resultCountLabel);
      const usesDiscoveryFeed =
        activeTab === "venues" &&
        !selectedVenue &&
        homeDiscoveryFeedUsesInlineLayout();
      // Derive the mobile venue renderer during every render. Filter and data
      // refresh handlers may clear transient feed state, but they must never
      // expose the retired venue grid for a frame before viewport events settle.
      homeDiscoveryFeedOpen = usesDiscoveryFeed;
      if (usesDiscoveryFeed && !(unavailableDiscovery && !items.length)) {
        renderHomeDiscoveryFeed(city, items, { loading: loadingDiscovery, noOpenClubs });
        return;
      }
      if (homeDiscoveryFeedOpen) homeDiscoveryFeedOpen = false;
      deactivateHomeDiscoveryFeed();
      const showsVenueDirectoryLink = activeTab === "venues" && !selectedVenue;
      viewAllBtn.hidden = !showsVenueDirectoryLink || !allItems.length;
      viewAllBtn.textContent = showsVenueDirectoryLink
        ? "View All Clubs"
        : activeTab === "dancers"
          ? "View All Dancers"
          : "View All";
      results.classList.remove("home-dancer-grid");
      results.classList.toggle("card-grid", activeTab !== "venues");
      results.classList.toggle("venue-card-grid", activeTab === "venues" && !selectedVenue);
      if (selectedVenue) {
        viewAllBtn.hidden = true;
        results.classList.remove("card-grid", "venue-card-grid");
        renderStableMediaMarkup(results, venueDetailPage(selectedVenue));
        observeDiscoveryPagination();
        return;
      }
      if (loadingDiscovery && !items.length) {
        results.innerHTML = homeDiscoveryLoadingStateMarkup(city, activeTab);
        return;
      }
      if (liveMarketState[city] === "error" && !items.length) {
        const contentLabel = activeTab === "venues" ? "clubs" : "dancer profiles";
        results.innerHTML = `
          <section class="home-discovery-empty" aria-labelledby="homeDiscoveryErrorTitle" role="alert">
            <strong id="homeDiscoveryErrorTitle">Live ${contentLabel} could not load.</strong>
            <p>Check your connection and try again. MyDancr will request the latest live results.</p>
            <button class="home-discovery-empty-action" type="button" data-retry-live-discovery="${escapeHtml(city)}">Retry</button>
          </section>
        `;
        return;
      }
      if (activeTab === "venues" && !items.length) {
        results.innerHTML = homeClubEmptyStateMarkup(city, noOpenClubs);
        return;
      }
      if (activeTab === "dancers") {
        const changed = renderHomeDancerGrid(city, items);
        observeDiscoveryPagination();
        if (changed !== false) observeDiscoveryGrid();
        return;
      }
      const animateResults = globalThis.MyDancrDiscoveryMotion?.resultsChange?.(results, "venues", city, "all", venueFilter);
      renderStableMediaMarkup(results, items.map(venueCard).join(""));
      animateResults?.();
      globalThis.MyDancrDiscoveryMotion?.clubs(results);
    }

    async function renderHomeTvLaunch(city, venueFilter = null, refresh = false) {
      const launch = document.getElementById("homeTvLaunch");
      const title = document.getElementById("homeTvLaunchTitle");
      const count = document.getElementById("homeTvLaunchCount");
      const desktopCount = document.getElementById("homeTvDesktopCount");
      const mobileCount = document.getElementById("homeTvMobileCount");
      const bottomTv = document.getElementById("homeBottomTv");
      if (!launch || !title || !count) return;
      if (refresh && (homeTvLaunchScope !== `${city}:${venueFilter?.id || ""}` || launch.getAttribute("aria-busy") === "true")) return;

      const requestId = ++homeTvLaunchRequest;
      const tvCityLabel = String(city).trim() || "Las Vegas";
      const venueId = String(venueFilter?.id || "");
      const venueName = String(venueFilter?.name || "");
      const scopeLabel = venueName ? `at ${venueName}` : tvCityLabel;
      const launchParams = new URLSearchParams({ city: tvCityLabel, view: "tv" });
      if (venueId) {
        launchParams.set("tv_venue", venueId);
      }
      launch.href = `/?${launchParams.toString()}`;
      launch.setAttribute("aria-label", `Open MyDancr TV ${scopeLabel} vertical video feed`);
      launch.setAttribute("aria-busy", "true");
      title.textContent = venueName ? `MyDancr TV at ${venueName}` : `MyDancr TV ${tvCityLabel}`;
      const label = `Show MyDancr TV ${scopeLabel} videos in the Home feed`;
      if (homeTvApprovedCount === null) {
        bottomTv?.setAttribute("aria-label", label);
        count.textContent = "Videos";
        count.removeAttribute("title");
        if (desktopCount) { desktopCount.textContent = "..."; desktopCount.removeAttribute("title"); }
        if (mobileCount) mobileCount.textContent = "...";
      }

      try {
        const countParams = new URLSearchParams({ city: tvCityLabel });
        if (venueId) countParams.set("venue", venueId);
        const response = await fetch(`/api/public/tv/count?${countParams.toString()}`, { cache: "default" });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error(payload.error || "Unable to load the MyDancr TV video count.");
        if (requestId !== homeTvLaunchRequest || homeTvLaunchScope !== `${city}:${venueId}`) return;
        if (typeof payload.approvedVideoCount !== "number") throw new Error("Missing TV video count.");
        const approvedVideoCount = Number(payload.approvedVideoCount);
        if (!Number.isSafeInteger(approvedVideoCount) || approvedVideoCount < 0) {
          throw new Error("MyDancr TV returned an invalid video count.");
        }
        homeTvFeeds.publication(city, venueId, approvedVideoCount, payload.latestPublishedAt);
        if (homeTvApprovedCount === approvedVideoCount) return;
        const increased = homeTvApprovedCount !== null && approvedVideoCount > homeTvApprovedCount;
        homeTvApprovedCount = approvedVideoCount;
        count.textContent = `${approvedVideoCount} video${approvedVideoCount === 1 ? "" : "s"}`;
        count.title = `${approvedVideoCount} approved MyDancr TV video${approvedVideoCount === 1 ? "" : "s"} ${scopeLabel}`;
        if (desktopCount) { desktopCount.textContent = String(approvedVideoCount); desktopCount.title = count.title; }
        bottomTv?.setAttribute("aria-label", `${label}, ${count.textContent}`);
        if (mobileCount) {
          mobileCount.textContent = approvedVideoCount > 99 ? "99+" : String(approvedVideoCount);
          if (increased) globalThis.MyDancrDiscoveryMotion?.tvCount(mobileCount);
        }
      } catch {
        if (requestId !== homeTvLaunchRequest || homeTvLaunchScope !== `${city}:${venueId}`) return;
        if (homeTvApprovedCount !== null) return;
        count.textContent = "Count unavailable";
        count.title = "The vertical video feed is still available.";
        if (desktopCount) { desktopCount.textContent = "—"; desktopCount.title = count.title; }
        if (mobileCount) mobileCount.textContent = "—";
      } finally {
        if (requestId === homeTvLaunchRequest && homeTvLaunchScope === `${city}:${venueId}`) {
          launch.setAttribute("aria-busy", "false");
        }
      }
    }

    function trackHomeTvFeedEvent(videoId, eventType) {
      videoId = String(videoId || "").split("~")[0];
      if (!videoId || window.location.protocol === "file:") return Promise.resolve(false);
      const action = { profile_click: "profile_click", follow: "follow", shift_click: "schedule", venue_click: "directions" }[eventType];
      const rankedItem = action && homeTvFeedVideos.find(item => item.id === videoId);
      if (rankedItem?.discovery) {
        void recordDiscoveryEvent(videoId,rankedItem.discovery,"impression");
        void recordDiscoveryEvent(videoId,rankedItem.discovery,action);
      }
      const headers = { "Content-Type": "application/json", Accept: "application/json" };
      if (authSession?.accessToken) headers.Authorization = `Bearer ${authSession.accessToken}`;
      return fetch(`/api/public/tv/${encodeURIComponent(videoId)}/events`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          eventType,
          sessionId: dancrLiveSessionId(),
          source: "home"
        }),
        keepalive: true
      }).then((response) => response.ok).catch(() => false);
    }

    function publicMediaLikeKey(mediaType, mediaId) {
      return `${mediaType}:${mediaId}`;
    }

    function safePublicMediaLikeCount(value) {
      const count = Number(value);
      return Number.isSafeInteger(count) && count >= 0 ? count : 0;
    }

    function compactPublicMediaLikeCount(value) {
      return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })
        .format(safePublicMediaLikeCount(value));
    }

    function publicMediaLikeState(mediaType, mediaId, initialCount = 0) {
      const key = publicMediaLikeKey(mediaType, mediaId);
      if (!publicMediaLikeStates.has(key)) {
        publicMediaLikeStates.set(key, {
          liked: false,
          likeCount: safePublicMediaLikeCount(initialCount),
          pending: false,
          loaded: false
        });
      }
      return publicMediaLikeStates.get(key);
    }

    function recordPublicEngagementShare(targetType, targetId) {
      if (!targetId || !["profile", "photo", "video"].includes(targetType)) return Promise.resolve(false);
      return fetch("/api/public/engagement-shares", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetType, targetId }),
        credentials: "same-origin",
        keepalive: true
      }).then((response) => response.ok).catch(() => false);
    }

    function recordProfileEngagementShare(profileName, city) {
      const profile = publicProfileForNavigation(profileName, city);
      return profile?.id
        ? recordPublicEngagementShare("profile", String(profile.id))
        : Promise.resolve(false);
    }

    function syncPublicMediaLikeButtons(mediaType, mediaId, buttons = document.querySelectorAll("[data-media-like-type][data-media-like-id]")) {
      const state = publicMediaLikeState(mediaType, mediaId);
      buttons.forEach((button) => {
        if (button.dataset.mediaLikeType !== mediaType || button.dataset.mediaLikeId !== mediaId) return;
        const mediaLabel = mediaType === "photo" ? "photo" : "video";
        button.classList.toggle("is-liked", state.liked);
        button.setAttribute("aria-pressed", String(state.liked));
        button.setAttribute("aria-label", `${state.liked ? "Unlike" : "Like"} this ${mediaLabel}. ${state.likeCount} ${state.likeCount === 1 ? "like" : "likes"}.`);
        button.disabled = state.pending;
        const count = button.querySelector("[data-media-like-count]");
        if (count) count.textContent = compactPublicMediaLikeCount(state.likeCount);
        window.MyDancrActionFeedback?.mediaLike?.(button, state.liked, state.likeCount, state.pending);
      });
    }

    function preparePublicMediaLikeButton(button, mediaType, mediaId, initialCount = 0) {
      if (!button) return false;
      if (!mediaId) {
        button.hidden = true;
        return false;
      }
      button.hidden = false;
      button.dataset.mediaLikeType = mediaType;
      button.dataset.mediaLikeId = mediaId;
      publicMediaLikeState(mediaType, mediaId, initialCount);
      // TV cards are prepared before their buttons are attached to the page.
      syncPublicMediaLikeButtons(mediaType, mediaId, [button]);
      return true;
    }

    async function loadPublicMediaLikes(items) {
      if (window.location.protocol === "file:") return;
      const pendingItems = [...new Map((items || [])
        .filter((item) => item?.mediaId && (item.mediaType === "photo" || item.mediaType === "video"))
        .map((item) => {
          const key = publicMediaLikeKey(item.mediaType, item.mediaId);
          const state = publicMediaLikeState(item.mediaType, item.mediaId, item.likeCount);
          return [key, { ...item, key, state }];
        })).values()]
        .filter((item) => !item.state.loaded && !publicMediaLikeLoads.has(item.key));
      for (let index = 0; index < pendingItems.length; index += 50) {
        const group = pendingItems.slice(index, index + 50);
        const params = new URLSearchParams();
        group.forEach((item) => params.append(item.mediaType, item.mediaId));
        const request = fetch(`/api/public/media-likes?${params.toString()}`, {
          cache: "no-store",
          credentials: "same-origin"
        }).then(async (response) => {
          const payload = await response.json();
          if (!response.ok || !payload.ok || !Array.isArray(payload.likes)) {
            throw new Error(payload.error || "Unable to load likes.");
          }
          payload.likes.forEach((item) => {
            const key = publicMediaLikeKey(item.mediaType, item.mediaId);
            // A tap can finish before the initial batch read comes back.
            const current = publicMediaLikeStates.get(key);
            if (current?.pending || current?.loaded) return;
            publicMediaLikeStates.set(key, {
              liked: item.liked === true,
              likeCount: safePublicMediaLikeCount(item.likeCount),
              pending: false,
              loaded: true
            });
            syncPublicMediaLikeButtons(item.mediaType, item.mediaId);
          });
        }).catch(() => false).finally(() => {
          group.forEach((item) => publicMediaLikeLoads.delete(item.key));
        });
        group.forEach((item) => publicMediaLikeLoads.set(item.key, request));
        await request;
      }
    }

    async function togglePublicMediaLike(mediaType, mediaId, statusTarget = null) {
      const state = publicMediaLikeState(mediaType, mediaId);
      if (!mediaId || state.pending) return state;
      const previous = { ...state };
      state.liked = !state.liked;
      state.likeCount = Math.max(0, state.likeCount + (state.liked ? 1 : -1));
      state.pending = true;
      syncPublicMediaLikeButtons(mediaType, mediaId);
      if (statusTarget) statusTarget.textContent = "";
      try {
        const response = await fetch("/api/public/media-likes", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ mediaType, mediaId, liked: state.liked })
        });
        const payload = await response.json();
        if (!response.ok || !payload.ok) throw new Error(payload.error || "Unable to update like.");
        state.liked = payload.liked === true;
        state.likeCount = safePublicMediaLikeCount(payload.likeCount);
        state.loaded = true;
        if (statusTarget) statusTarget.textContent = "";
      } catch {
        Object.assign(state, previous);
        if (statusTarget) statusTarget.textContent = "Unable to update this like.";
      } finally {
        state.pending = false;
        syncPublicMediaLikeButtons(mediaType, mediaId);
      }
      return state;
    }

    function clearHomeTvFeedEngagedTimer(videoId) {
      const timer = homeTvFeedEngagedTimers.get(videoId);
      if (timer) window.clearTimeout(timer);
      homeTvFeedEngagedTimers.delete(videoId);
    }

    function scheduleHomeTvFeedEngagedView(videoId, video) {
      clearHomeTvFeedEngagedTimer(videoId);
      const mediaId = String(videoId).split("~")[0];
      if (homeTvFeedEngagedViews.has(mediaId)) return;
      const timer = window.setTimeout(() => {
        homeTvFeedEngagedTimers.delete(videoId);
        if (homeTvFeedActiveVideoId !== videoId || video.paused) return;
        homeTvFeedEngagedViews.add(mediaId);
        trackHomeTvFeedEvent(videoId, "engaged_view");
      }, 3000);
      homeTvFeedEngagedTimers.set(videoId, timer);
    }

    function syncHomeTvFeedSoundButtons() {
      document.querySelectorAll("[data-home-tv-sound]").forEach((button) => {
        const muted = button.closest(".home-tv-feed-slide")?.querySelector("video")?.muted ?? homeTvFeedMuted;
        const label = muted ? "Turn MyDancr TV sound on" : "Mute MyDancr TV";
        button.classList.toggle("is-muted", muted);
        button.setAttribute("aria-label", label);
        button.setAttribute("title", label);
        button.setAttribute("aria-pressed", String(!muted));
      });
    }

    function homeTvFeedFullscreenElement() {
      return document.fullscreenElement || document.webkitFullscreenElement || null;
    }

    function homeTvFeedFullscreenSurface() {
      return results.classList.contains("home-tv-feed") ? results : null;
    }

    function homeTvFeedIsImmersive() {
      const feed = homeTvFeedFullscreenSurface();
      return Boolean(
        feed &&
        (homeTvFeedFullscreenElement() === feed || feed.classList.contains("is-fullscreen-feed"))
      );
    }

    function setHomeTvFeedFallbackFullscreen(active) {
      const feed = homeTvFeedFullscreenSurface();
      feed?.classList.toggle("is-fullscreen-feed", active);
      document.documentElement.classList.toggle("home-tv-feed-immersive-open", active);
      document.body.classList.toggle("home-tv-feed-immersive-open", active);
    }

    function homeTvFeedActiveSlide() {
      return results.querySelector(
        `.home-tv-feed-slide[data-playback-id="${CSS.escape(homeTvFeedActiveVideoId)}"]`
      ) || results.querySelector(".home-tv-feed-slide");
    }

    function alignHomeTvFeedFullscreenSlide(slide) {
      if (!slide || !homeTvFeedIsImmersive()) return;
      const scrollTop = results.scrollTop;
      window.requestAnimationFrame(() => {
        // Entering full screen schedules several layout callbacks. A swipe can
        // move the viewport before its observer reports the new active card.
        if (!homeTvFeedIsImmersive()) return;
        if (slide === homeTvFeedActiveSlide() && results.scrollTop === scrollTop) {
          results.scrollTo({ top: slide.offsetTop, left: 0, behavior: "instant" });
        }
        window.requestAnimationFrame(setupHomeTvFeedObserver);
      });
    }

    function syncHomeTvFeedFullscreenButtons() {
      const feedIsFullscreen = homeTvFeedIsImmersive();
      document.querySelectorAll("[data-home-tv-fullscreen]").forEach((button) => {
        const label = feedIsFullscreen ? "Exit full-screen videos" : "View videos full screen";
        button.setAttribute("aria-label", label);
        button.setAttribute("title", label);
        button.setAttribute("aria-pressed", String(feedIsFullscreen));
      });
      document.querySelectorAll("[data-home-tv-full-view-close]").forEach((button) => {
        button.hidden = !feedIsFullscreen;
      });
    }

    function syncHomeTvFeedFullscreenState() {
      const feedIsFullscreen = homeTvFeedIsImmersive();
      if (feedIsFullscreen) {
        const activeSlide = homeTvFeedActiveSlide();
        alignHomeTvFeedFullscreenSlide(activeSlide);
      } else if (homeTvFeedWasFullscreen) {
        document.documentElement.classList.remove("home-tv-feed-immersive-open");
        document.body.classList.remove("home-tv-feed-immersive-open");
        const activeSlide = homeTvFeedActiveSlide();
        window.requestAnimationFrame(() => {
          if (activeSlide?.isConnected) {
            window.scrollTo({ top: homeTvFeedFullscreenReturnScrollY, left: 0, behavior: "auto" });
            activeSlide.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
          }
          setupHomeTvFeedObserver();
        });
      }
      homeTvFeedWasFullscreen = feedIsFullscreen;
      syncHomeTvFeedFullscreenButtons();
    }

    async function toggleHomeTvFeedFullscreen(slide, video) {
      if (!slide || !video) return;
      const feed = homeTvFeedFullscreenSurface();
      if (!feed) return;
      const isFullscreen = homeTvFeedIsImmersive();
      try {
        if (isFullscreen) {
          if (homeTvFeedFullscreenElement() === feed) {
            const exit = document.exitFullscreen || document.webkitExitFullscreen;
            if (typeof exit === "function") await exit.call(document);
          } else {
            setHomeTvFeedFallbackFullscreen(false);
            syncHomeTvFeedFullscreenState();
          }
          return;
        }
        const videoId = String(slide.dataset.playbackId || slide.dataset.videoId || "");
        delete slide.dataset.userPaused;
        if (videoId) activateHomeTvFeedVideo(videoId);
        homeTvFeedFullscreenReturnScrollY = window.scrollY || 0;
        let enteredNativeFullscreen = false;
        try {
          if (typeof feed.requestFullscreen === "function") {
            await feed.requestFullscreen({ navigationUI: "hide" });
            enteredNativeFullscreen = true;
          } else if (typeof feed.webkitRequestFullscreen === "function") {
            await feed.webkitRequestFullscreen();
            enteredNativeFullscreen = true;
          }
        } catch {
          enteredNativeFullscreen = false;
        }
        if (!enteredNativeFullscreen) setHomeTvFeedFallbackFullscreen(true);
        homeTvFeedWasFullscreen = true;
        alignHomeTvFeedFullscreenSlide(slide);
        showHomeTvFeedFeedback(slide, "Full screen", "neutral");
      } catch {
        showHomeTvFeedFeedback(slide, "Full screen unavailable", "neutral");
      } finally {
        syncHomeTvFeedFullscreenState();
      }
    }

    function showHomeTvFeedFeedback(slide, message, tone = "default") {
      const feedback = slide?.querySelector(".home-tv-feed-feedback");
      if (!feedback) return;
      window.clearTimeout(slide.homeTvFeedbackTimer);
      feedback.textContent = message;
      feedback.classList.toggle("is-neutral", tone === "neutral");
      feedback.classList.add("show");
      slide.homeTvFeedbackTimer = window.setTimeout(() => {
        feedback.classList.remove("show", "is-neutral");
      }, 1100);
    }

    async function applaudHomeTvFeedVideo(item, slide) {
      const videoId = String(item?.id || "");
      if (!videoId || !slide) return;
      const state = publicMediaLikeState("video", videoId, item.likeCount);
      slide.querySelector(".home-tv-feed-playback")?.classList.remove("show");
      window.MyDancrActionFeedback?.videoHeart?.(slide);
      if (state.liked || state.pending) return;
      const result = await togglePublicMediaLike("video", videoId);
      if (!result.liked) showHomeTvFeedFeedback(slide, "Unable to like");
      if (result.liked) void trackHomeTvFeedEvent(videoId, "applause");
    }

    async function shareHomeTvFeedVideo(item, slide, button) {
      const videoId = String(item?.id || "");
      const dancerName = String(item?.dancer?.stageName || "MyDancr TV").trim() || "MyDancr TV";
      if (!videoId) return;
      const restore = navigator.share ? window.MyDancrActionFeedback?.captureMediaPosition?.(slide) : null;
      const url = new URL(`/tv/${encodeURIComponent(videoId)}`, window.location.origin).toString();
      button.disabled = true;
      try {
        if (navigator.share) {
          await navigator.share({
            title: `${dancerName} on MyDancr TV`,
            text: `Watch ${dancerName} on MyDancr TV.`,
            url
          });
          showHomeTvFeedFeedback(slide, "Shared");
        } else {
          const copied = await copyText(url, "Video link copied");
          if (!copied) return;
          showHomeTvFeedFeedback(slide, "Link copied");
        }
        void recordPublicEngagementShare("video", videoId);
        void trackHomeTvFeedEvent(videoId, "share");
      } catch (error) {
        if (error?.name !== "AbortError") showHomeTvFeedFeedback(slide, "Sharing unavailable");
      } finally {
        button.disabled = false;
        restore?.();
      }
    }

    function watchVideoPosterPresentation(video) {
        let frame = null;
        let paint = null;
        let generation = 0;
        const cancel = () => {
            generation++;
            if (frame !== null)
                video.cancelVideoFrameCallback(frame);
            if (paint !== null)
                window.cancelAnimationFrame(paint);
            frame = null;
            paint = null;
        };
        const reset = () => {
            cancel();
            delete video.dataset.frameReady;
        };
        const reveal = () => {
            if (video.dataset.frameReady === "true" || frame !== null || paint !== null)
                return;
            const source = video.getAttribute("src");
            if (!source)
                return;
            const version = generation;
            const ready = () => video.isConnected && generation === version &&
                video.getAttribute("src") === source && video.readyState >= 2;
            if (typeof video.requestVideoFrameCallback === "function") {
                frame = video.requestVideoFrameCallback(() => {
                    if (generation !== version)
                        return;
                    frame = null;
                    if (ready())
                        video.dataset.frameReady = "true";
                });
            }
            else {
                // Older browsers: allow a paint after the native playing event, never
                // reveal a merely preloaded or autoplay-blocked player.
                paint = window.requestAnimationFrame(() => {
                    if (generation !== version)
                        return;
                    paint = window.requestAnimationFrame(() => {
                        if (generation !== version)
                            return;
                        paint = null;
                        if (ready() && !video.paused)
                            video.dataset.frameReady = "true";
                    });
                });
            }
        };
        video.addEventListener("playing", reveal);
        video.addEventListener("emptied", reset);
        video.addEventListener("error", reset);
        if (!video.paused && video.readyState >= 2)
            reveal();
        return () => {
            reset();
            video.removeEventListener("playing", reveal);
            video.removeEventListener("emptied", reset);
            video.removeEventListener("error", reset);
        };
    }

    // Shared with profile video viewers, including before the TV feature loads.
    function homeTvPlaybackVideoUrl(item) {
      const original = String(item?.videoUrl || "").trim();
      if (item?.mobilePlaybackAvailable !== true || !/Android|iPhone/i.test(navigator.userAgent || "") || !window.matchMedia("(max-width: 760px)").matches) return original;
      try {
        const url = new URL(original, window.location.href);
        if (url.origin !== window.location.origin || url.pathname !== "/api/media/dancer-video" || !url.searchParams.get("id")) return original;
        url.searchParams.set("playback", "mobile");
        return url.href;
      } catch { return original; }
    }

    function fallbackPublicVideoSource(video) {
      const fullVideoUrl = video.dataset.fullVideoUrl;
      if (!fullVideoUrl || video.dataset.videoUrl === fullVideoUrl || !video.hasAttribute("src")) return false;
      const position = video.currentTime;
      video.dataset.videoUrl = fullVideoUrl;
      delete video.dataset.frameReady;
      if (Number.isFinite(position) && position > 0) {
        video.addEventListener("loadedmetadata", () => {
          if (video.dataset.videoUrl === fullVideoUrl && Number.isFinite(video.duration)) {
            video.currentTime = Math.min(position, Math.max(0, video.duration - .1));
          }
        }, { once: true });
      }
      video.src = fullVideoUrl;
      return true;
    }

    function canWarmAdjacentVideo() {
      const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (!connection) return true;
      if (connection.saveData) return false;
      return !["slow-2g", "2g"].includes(String(connection.effectiveType || "").toLowerCase());
    }

    function videoBufferMode(index, activeIndex, allowWarmup, activeReady, hasSource) {
      if (index === activeIndex) return "auto";
      if (!allowWarmup) return "release";
      const distance = Math.abs(index - activeIndex);
      if (distance === 1) return activeReady ? "auto" : hasSource ? "retain" : "release";
      if (distance === 2) return activeReady ? "metadata" : hasSource ? "retain" : "release";
      return "release";
    }

    function applyVideoBufferMode(video, mode) {
      if (mode === "release") {
        delete video.dataset.frameReady;
        releaseDeferredVideoSource(video);
      } else if (mode === "retain") {
        if (!video.paused) video.pause();
        if (video.preload !== "none") video.preload = "none";
      } else {
        attachDeferredVideoSource(video, mode);
      }
    }

    const pageSuspendedVideos = new Set();

    function suspendPageVideoPlayback() {
      homeTvLandingPreload.clear();
      const profileVideo = activeProfileTvViewerVideo();
      document.querySelectorAll(".home-tv-feed-video, .profile-tv-viewer-video").forEach((video) => {
        if (!video.paused) pageSuspendedVideos.add(video);
        video.autoplay = false;
        video.removeAttribute("autoplay");
        video.pause();
        video.preload = "none";
        const homeActive = video.closest(".home-tv-feed-slide")?.getAttribute("aria-current") === "true";
        if (!homeActive && video !== profileVideo) releaseDeferredVideoSource(video);
      });
    }

    function resumePageVideoPlayback() {
      if (document.visibilityState === "hidden") return;
      const videos = [...pageSuspendedVideos];
      pageSuspendedVideos.clear();
      videos.forEach((video) => {
        if (!video.isConnected || !video.hasAttribute("src")) return;
        if (video === activeProfileTvViewerVideo()) {
          video.preload = "auto";
          void playProfileTvViewerVideo(video);
          return;
        }
        const slide = video.closest(".home-tv-feed-slide");
        if (slide && homeTvFeedCoveredByProfile()) {
          pageSuspendedVideos.add(video);
          return;
        }
        if (slide?.getAttribute("aria-current") === "true" && slide.dataset.userPaused !== "true" &&
            slide.dataset.viewportInactive !== "true" &&
            !homeTvFeedCoveredByProfile()) {
          activateHomeTvFeedVideo(String(slide.dataset.playbackId || slide.dataset.videoId || ""));
        }
      });
    }

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") suspendPageVideoPlayback();
      else resumePageVideoPlayback();
    });
    window.addEventListener("pagehide", suspendPageVideoPlayback);
    window.addEventListener("pageshow", resumePageVideoPlayback);

    function attachDeferredVideoSource(video, preload = "metadata") {
      if (!(video instanceof HTMLVideoElement)) return false;
      const videoUrl = String(video.dataset.videoUrl || "").trim();
      if (!videoUrl) return false;
      if (video.preload !== preload) video.preload = preload;
      if (!video.hasAttribute("src")) video.src = videoUrl;
      if (
        video.readyState === HTMLMediaElement.HAVE_NOTHING &&
        video.networkState === HTMLMediaElement.NETWORK_EMPTY
      ) {
        video.load();
      }
      return true;
    }

    function releaseDeferredVideoSource(video) {
      if (!(video instanceof HTMLVideoElement)) return;
      pageSuspendedVideos.delete(video);
      if (video.autoplay) video.autoplay = false;
      if (video.hasAttribute("autoplay")) video.removeAttribute("autoplay");
      if (!video.paused) video.pause();
      if (video.preload !== "none") video.preload = "none";
      if (!video.hasAttribute("src")) return;
      video.removeAttribute("src");
      video.load();
    }

    function homeTvFeedCoveredByProfile() {
      return document.body.classList.contains("profile-full-view-open") ||
        document.body.classList.contains("profile-tv-viewer-open");
    }

    function activateHomeTvFeedVideo(videoId) {
      if (activeTab !== "tv" || !videoId || document.visibilityState === "hidden" || homeTvFeedCoveredByProfile()) return;
      closeHomeTvFeedReportMenus();
      const slides = results.querySelectorAll(".home-tv-feed-slide");
      const incomingIndex = [...slides].findIndex((slide) => String(slide.dataset.playbackId || slide.dataset.videoId || "") === videoId);
      if (incomingIndex < 0) return;
      homeTvFeedActiveVideoId = videoId;
      [...slides].slice(Math.max(0, incomingIndex - 2), incomingIndex + 3).forEach(hydrateHomeTvFeedSlide);
      // A backward swipe visits the incoming card first in DOM order. Stop the
      // outgoing player before any new play request can compete for decoding.
      slides.forEach((slide) => {
        if (String(slide.dataset.playbackId || slide.dataset.videoId || "") === videoId) return;
        const video = slide.querySelector("video");
        if (video && (!video.paused || video.autoplay || video.hasAttribute("autoplay"))) {
          video.autoplay = false;
          video.removeAttribute("autoplay");
          video.pause();
        }
      });
      slides.forEach((slide) => {
        const slideVideoId = String(slide.dataset.playbackId || slide.dataset.videoId || "");
        const video = slide.querySelector("video");
        const isActive = slideVideoId === videoId;
        if (!video) return;
        // Only the incoming and outgoing cards change state during a swipe.
        if (!isActive && slide.getAttribute("aria-current") !== "true") return;
        slide.classList.toggle("is-active", isActive);
        if (isActive) {
          delete slide.dataset.viewportPaused;
          slide.setAttribute("aria-current", "true");
          video.autoplay = true;
          video.setAttribute("autoplay", "");
          video.playsInline = true;
          video.setAttribute("playsinline", "");
          video.setAttribute("webkit-playsinline", "");
          video.muted = homeTvFeedMuted || video.dataset.autoplayMuted === "true";
          video.defaultMuted = video.muted;
          if (video.muted) video.setAttribute("muted", "");
          else video.removeAttribute("muted");
          attachDeferredVideoSource(video, "auto");
          const mediaId = String(slide.dataset.videoId || videoId);
          if (!homeTvFeedImpressions.has(mediaId)) {
            homeTvFeedImpressions.add(mediaId);
            trackHomeTvFeedEvent(videoId, "impression");
          }
          if (slide.dataset.userPaused === "true") {
            slide.classList.remove("is-autoplay-blocked");
            video.pause();
            slide.classList.add("is-paused");
            return;
          }
          slide.classList.remove("is-autoplay-blocked");
          void video.play().then(() => {
            if (video.paused || slide.dataset.userPaused === "true") return;
            slide.classList.remove("is-paused", "is-autoplay-blocked");
            primeHomeTvFeedNeighbors(videoId);
            scheduleHomeTvFeedEngagedView(videoId, video);
          }).catch(async (error) => {
            if (
              error?.name === "AbortError" ||
              !slide.classList.contains("is-active") ||
              slide.dataset.userPaused === "true" ||
              document.visibilityState === "hidden" || homeTvFeedCoveredByProfile()
            ) return;
            if (!video.muted) {
              video.dataset.autoplayMuted = "true";
              video.muted = video.defaultMuted = true;
              video.setAttribute("muted", "");
              syncHomeTvFeedSoundButtons();
              try {
                await video.play();
                if (video.paused || slide.dataset.userPaused === "true") return;
                slide.classList.remove("is-paused", "is-autoplay-blocked");
                primeHomeTvFeedNeighbors(videoId);
                scheduleHomeTvFeedEngagedView(videoId, video);
                return;
              } catch (retryError) {
                if (retryError?.name === "AbortError" || !slide.classList.contains("is-active") ||
                  slide.dataset.userPaused === "true" || document.visibilityState === "hidden" || homeTvFeedCoveredByProfile()) return;
              }
            }
            slide.classList.add("is-paused", "is-autoplay-blocked");
          });
        } else {
          slide.removeAttribute("aria-current");
          slide.classList.remove("is-autoplay-blocked");
          clearHomeTvFeedEngagedTimer(slideVideoId);
          slide.classList.add("is-paused");
        }
      });
      primeHomeTvFeedNeighbors(videoId);
      syncHomeTvFeedSoundButtons();
      maintainHomeTvFeedWindow();
    }

    function primeHomeTvFeedNeighbors(videoId) {
      const slides = [...results.querySelectorAll(".home-tv-feed-slide")];
      const activeIndex = slides.findIndex((slide) => String(slide.dataset.playbackId || slide.dataset.videoId || "") === videoId);
      if (activeIndex < 0) return;
      const activeVideo = slides[activeIndex].querySelector("video.home-tv-feed-video");
      const allowNextWarmup = document.visibilityState !== "hidden" && !homeTvFeedCoveredByProfile() &&
        slides[activeIndex].dataset.viewportInactive !== "true" && canWarmAdjacentVideo();
      const activeReady = activeVideo?.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
      slides.forEach((slide, index) => {
        const video = slide.querySelector("video.home-tv-feed-video");
        if (!video) return;
        const posterUrl = String(video.dataset.posterUrl || "");
        const poster = video.nextElementSibling;
        if (posterUrl && Math.abs(index - activeIndex) <= 2) {
          if (video.getAttribute("poster") !== posterUrl) video.poster = posterUrl;
          if (poster?.getAttribute("src") !== posterUrl) poster?.setAttribute("src", posterUrl);
        } else {
          if (video.hasAttribute("poster")) video.removeAttribute("poster");
          if (poster?.hasAttribute("src")) poster.removeAttribute("src");
        }
        if (index === activeIndex) return;
        const mode = videoBufferMode(index, activeIndex, allowNextWarmup, activeReady, video.hasAttribute("src"));
        applyVideoBufferMode(video, mode);
      });
    }

    function toggleHomeTvFeedPlayback(video) {
      const slide = video.closest(".home-tv-feed-slide");
      const videoId = String(slide?.dataset.playbackId || slide?.dataset.videoId || "");
      if (!videoId) return;
      if (video.paused) {
        delete slide.dataset.userPaused;
        showHomeTvFeedPlaybackFeedback(slide, false);
        activateHomeTvFeedVideo(videoId);
        return;
      }
      clearHomeTvFeedEngagedTimer(videoId);
      slide.dataset.userPaused = "true";
      slide.classList.remove("is-autoplay-blocked");
      video.autoplay = false;
      video.removeAttribute("autoplay");
      video.pause();
      slide.classList.add("is-paused");
      showHomeTvFeedPlaybackFeedback(slide, true);
    }

    function showHomeTvFeedPlaybackFeedback(slide, paused) {
      const playback = slide?.querySelector(".home-tv-feed-playback");
      if (!playback) return;
      if (playback.feedbackTimer) window.clearTimeout(playback.feedbackTimer);
      playback.innerHTML = modalVideoPlaybackIcon(paused);
      playback.classList.add("show");
      playback.feedbackTimer = window.setTimeout(() => {
        playback.classList.remove("show");
        playback.feedbackTimer = 0;
      }, 850);
    }

    function homeTvFeedUsesSnapViewport() {
      return homeTvFeedSnapMedia.matches;
    }

    function ensureHomeTvPageScrollIndicator() {
      if (homeTvPageScrollRail?.isConnected && homeTvPageScrollThumb?.isConnected) return;
      homeTvPageScrollRail = document.createElement("div");
      homeTvPageScrollRail.className = "home-tv-page-scroll-rail";
      homeTvPageScrollRail.hidden = true;
      homeTvPageScrollRail.setAttribute("aria-hidden", "true");
      homeTvPageScrollThumb = document.createElement("span");
      homeTvPageScrollThumb.className = "home-tv-page-scroll-thumb";
      homeTvPageScrollRail.appendChild(homeTvPageScrollThumb);
      document.body.appendChild(homeTvPageScrollRail);
      if ("ResizeObserver" in window) {
        homeTvPageScrollResizeObserver = new ResizeObserver(queueHomeTvPageScrollIndicatorSync);
        homeTvPageScrollResizeObserver.observe(document.body);
      }
    }

    function syncHomeTvPageScrollIndicator() {
      // Android supplies its own viewport indicator; do not add a second one.
      const usesNativeIndicator = document.documentElement.classList.contains("is-android") ||
        document.documentElement.classList.contains("is-samsung-browser");
      const usesPageIndicator = !usesNativeIndicator && homeTvFeedUsesSnapViewport() &&
        (activeTab === "dancers" || activeTab === "venues" || document.documentElement.classList.contains("home-tv-page-snap"));
      document.documentElement.classList.toggle("home-page-scroll-indicator", usesPageIndicator);
      if (!usesPageIndicator) {
        if (homeTvPageScrollRail) {
          homeTvPageScrollRail.hidden = true;
          homeTvPageScrollRail.classList.remove("is-scrolling");
        }
        if (homeTvPageScrollIdleTimer) {
          window.clearTimeout(homeTvPageScrollIdleTimer);
          homeTvPageScrollIdleTimer = 0;
        }
        return;
      }
      ensureHomeTvPageScrollIndicator();
      // A hidden rail has no measurable height, including on its first render.
      homeTvPageScrollRail.hidden = false;
      const scroller = document.scrollingElement || document.documentElement;
      const trackHeight = homeTvPageScrollRail.clientHeight;
      const viewportHeight = Math.max(1, document.documentElement.clientHeight || window.innerHeight);
      const scrollHeight = Math.max(viewportHeight, scroller.scrollHeight);
      const maxScroll = Math.max(0, scrollHeight - viewportHeight);
      if (!trackHeight || maxScroll <= 1) {
        homeTvPageScrollRail.hidden = true;
        return;
      }
      const thumbHeight = Math.min(
        trackHeight,
        Math.max(48, Math.min(96, Math.round(trackHeight * (viewportHeight / scrollHeight)))),
      );
      const progress = Math.min(1, Math.max(0, scroller.scrollTop / maxScroll));
      const thumbOffset = Math.round((trackHeight - thumbHeight) * progress);
      homeTvPageScrollThumb.style.height = `${thumbHeight}px`;
      homeTvPageScrollThumb.style.transform = `translate3d(0, ${thumbOffset}px, 0)`;
      homeTvPageScrollRail.hidden = false;
    }

    function queueHomeTvPageScrollIndicatorSync() {
      if (homeTvPageScrollFrame) return;
      homeTvPageScrollFrame = window.requestAnimationFrame(() => {
        homeTvPageScrollFrame = 0;
        syncHomeTvPageScrollIndicator();
      });
    }

    function markHomeTvPageScrollIndicatorActive() {
      if (!document.documentElement.classList.contains("home-page-scroll-indicator")) return;
      ensureHomeTvPageScrollIndicator();
      homeTvPageScrollRail.classList.add("is-scrolling");
      if (homeTvPageScrollIdleTimer) window.clearTimeout(homeTvPageScrollIdleTimer);
      homeTvPageScrollIdleTimer = window.setTimeout(() => {
        homeTvPageScrollIdleTimer = 0;
        homeTvPageScrollRail?.classList.remove("is-scrolling");
      }, 700);
      queueHomeTvPageScrollIndicatorSync();
    }

    function syncHomeTvPageSnapState() {
      const shouldSnap = activeTab === "tv" && homeTvFeedUsesSnapViewport();
      document.documentElement.classList.toggle("home-tv-page-snap", shouldSnap);
      queueHomeTvPageScrollIndicatorSync();
    }

    function setupHomeTvFeedObserver() {
      homeTvFeedObserver?.disconnect();
      homeTvFeedObserver = null;
      const slides = [...results.querySelectorAll(".home-tv-feed-slide")];
      if (!slides.length) return;
      const initialSlide = homeTvFeedActiveSlide() || slides[0];
      const fullscreenRoot = homeTvFeedIsImmersive() ? results : null;
      const visibleRatios = new Map();
      const updatePlayback = (entries) => {
        entries.forEach((entry) => {
          visibleRatios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
          entry.target.dataset.viewportInactive = entry.isIntersecting ? "false" : "true";
        });
        const activeSlide = homeTvFeedActiveSlide();
        const activeRatio = visibleRatios.get(activeSlide) || 0;
        const visible = [...visibleRatios.entries()].filter(([slide, ratio]) => results.contains(slide) && ratio > .25)
          .sort((left, right) => right[1] - left[1])[0];
        const visibleVideoId = String(visible?.[0].dataset.playbackId || visible?.[0].dataset.videoId || "");
        // Start the incoming card while the swipe is still moving so its native
        // continuation request does not wait until the card is almost settled.
        if (visibleVideoId && (visible[1] >= .5 || activeRatio <= .25)) {
          if (visibleVideoId !== homeTvFeedActiveVideoId || visible[0].dataset.viewportPaused === "true") {
            activateHomeTvFeedVideo(visibleVideoId);
          }
        } else if (activeSlide && activeRatio > .25 &&
            activeSlide.dataset.viewportPaused === "true" && activeSlide.dataset.userPaused !== "true") {
          // The current card may return below the handoff threshold after the
          // initial layout or a scroll toward the header. Resume that same player.
          activateHomeTvFeedVideo(String(activeSlide.dataset.playbackId || activeSlide.dataset.videoId || ""));
        } else if (activeSlide && activeRatio === 0) {
          const video = activeSlide.querySelector("video");
          if (video && activeSlide.dataset.userPaused !== "true") activeSlide.dataset.viewportPaused = "true";
          if (video) {
            video.autoplay = false;
            video.removeAttribute("autoplay");
            video.pause();
            video.preload = "none";
          }
          clearHomeTvFeedEngagedTimer(homeTvFeedActiveVideoId);
          primeHomeTvFeedNeighbors(homeTvFeedActiveVideoId);
        }
      };
      if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver(entries => {
          if (homeTvFeedObserver === observer) updatePlayback(entries);
        }, {
          root: fullscreenRoot,
          rootMargin: fullscreenRoot ? "0px" : "-72px 0px -88px",
          threshold: [0, .25, .5, .6, .72]
        });
        homeTvFeedObserver = observer;
      } else {
        const scroller = fullscreenRoot || window;
        let frame = 0;
        const schedule = () => {
          if (frame) return;
          frame = window.requestAnimationFrame(() => {
            frame = 0;
            const bounds = fullscreenRoot?.getBoundingClientRect();
            const top = bounds?.top ?? 72;
            const bottom = bounds?.bottom ?? window.innerHeight - 88;
            const entries = [...results.querySelectorAll(".home-tv-feed-slide")].map(target => {
              const rect = target.getBoundingClientRect();
              const height = Math.max(0, Math.min(rect.bottom, bottom) - Math.max(rect.top, top));
              return { target, isIntersecting: height > 0, intersectionRatio: height / Math.max(1, rect.height) };
            });
            updatePlayback(entries);
          });
        };
        scroller.addEventListener("scroll", schedule, { passive: true });
        window.addEventListener("resize", schedule);
        homeTvFeedObserver = { observe: schedule, unobserve() {}, disconnect() {
          scroller.removeEventListener("scroll", schedule);
          window.removeEventListener("resize", schedule);
          window.cancelAnimationFrame(frame);
        } };
      }
      slides.forEach((slide) => homeTvFeedObserver.observe(slide));
      activateHomeTvFeedVideo(String(initialSlide?.dataset.playbackId || initialSlide?.dataset.videoId || ""));
    }
