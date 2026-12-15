

    function deactivateHomeTvFeed(cancelPendingRequest = true) {
      results.tvProfileRequest?.abort();
      results.tvProfileRequest = null;
      if (cancelPendingRequest && document.getElementById("homeTvFeeds")) homeTvFeeds.leave();
      homeTvFeedPageAbort?.abort();
      homeTvFeedPageAbort = null;
      if (cancelPendingRequest && homeTvFeedAbort) {
        homeTvFeedRequest += 1;
        homeTvFeedAbort.abort();
        homeTvFeedAbort = null;
        homeTvFeedCity = "";
        homeTvFeedStatus = "idle";
      }
      const fullscreenElement = homeTvFeedFullscreenElement();
      if (fullscreenElement === results) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (typeof exit === "function") {
          const exitResult = exit.call(document);
          if (exitResult?.catch) void exitResult.catch(() => {});
        }
      }
      setHomeTvFeedFallbackFullscreen(false);
      homeTvFeedWasFullscreen = false;
      homeTvFeedObserver?.disconnect();
      homeTvFeedObserver = null;
      homeTvFeedActiveVideoId = "";
      homeTvFeedEngagedTimers.forEach((timer) => window.clearTimeout(timer));
      homeTvFeedEngagedTimers.clear();
      results.querySelectorAll(".home-tv-feed-video").forEach(releaseDeferredVideoSource);
      results.classList.remove("home-tv-feed");
      document.documentElement.classList.remove("home-tv-page-snap");
      homeTvFeedLandingPending = false;
      delete results.dataset.homeTvFeedKey;
      const bottomTv = document.getElementById("homeBottomTv");
      bottomTv?.classList.remove("active");
      bottomTv?.setAttribute("aria-current", "false");
    }

    function returnToHomeDiscoveryMain() {
      if (profileBackdrop.classList.contains("show")) return false;
      activateHomeDestination("dancers", { dancerFilter: "now", scroll: false });
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
      });
      return true;
    }

    function homeTvFeedSchedule(item) {
      if (item.shift?.isActive) return { label: "Working Now", className: "is-now" };
      if (item.dancer?.slug?.trim()) return { label: "Not working now", className: "is-inactive" };
      return null;
    }

    function createHomeTvFeedMediaFallback() {
      const fallback = document.createElement("div");
      fallback.className = "home-tv-feed-media-fallback";
      fallback.setAttribute("aria-hidden", "true");
      const status = document.createElement("span");
      status.className = "home-tv-feed-media-status";
      status.hidden = true;
      fallback.appendChild(status);
      return fallback;
    }

    function syncHomeTvFeedProgress(video, slide) {
      const progress = slide.querySelector(".home-tv-feed-progress");
      const scrubber = slide.querySelector(".home-tv-feed-scrubber");
      if (!(progress instanceof HTMLCanvasElement) || !scrubber) return;
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const currentTime = duration ? Math.min(duration, Math.max(0, video.currentTime || 0)) : 0;
      const ratio = duration ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
      const bounds = progress.getBoundingClientRect();
      const scale = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      const pixelWidth = Math.max(1, Math.round(bounds.width * scale));
      const pixelHeight = Math.max(1, Math.round(bounds.height * scale));
      if (progress.width !== pixelWidth || progress.height !== pixelHeight) {
        progress.width = pixelWidth;
        progress.height = pixelHeight;
      }
      const context = progress.getContext("2d");
      if (context) {
        context.clearRect(0, 0, pixelWidth, pixelHeight);
        context.fillStyle = "rgba(255, 255, 255, 0.18)";
        context.fillRect(0, 0, pixelWidth, pixelHeight);
        const playedWidth = ratio > 0
          ? Math.min(pixelWidth, Math.max(scale, Math.round(pixelWidth * ratio)))
          : 0;
        if (playedWidth > 0) {
          context.fillStyle = "#6d28ff";
          context.fillRect(0, 0, playedWidth, pixelHeight);
        }
      }
      scrubber.setAttribute("aria-valuemax", String(duration || 1));
      scrubber.setAttribute("aria-valuenow", String(currentTime));
      scrubber.setAttribute("aria-disabled", String(!duration));
      scrubber.setAttribute(
        "aria-valuetext",
        duration
          ? `${formatProfileTvDuration(currentTime)} of ${formatProfileTvDuration(duration)}`
          : "Video loading"
      );
    }

    function createHomeTvFeedProgress(slide, video) {
      const fragment = document.createDocumentFragment();
      const progress = document.createElement("canvas");
      progress.className = "home-tv-feed-progress";
      progress.setAttribute("aria-hidden", "true");
      const scrubber = document.createElement("div");
      scrubber.className = "home-tv-feed-scrubber";
      scrubber.setAttribute("role", "slider");
      scrubber.tabIndex = 0;
      scrubber.setAttribute("aria-orientation", "horizontal");
      scrubber.setAttribute("aria-valuemin", "0");
      scrubber.setAttribute("aria-valuemax", "1");
      scrubber.setAttribute("aria-valuenow", "0");
      scrubber.setAttribute("aria-label", "Video playback position");
      scrubber.setAttribute("aria-valuetext", "Video loading");
      scrubber.setAttribute("aria-disabled", "true");

      const seekToClientX = (clientX) => {
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        if (!duration) return;
        const bounds = scrubber.getBoundingClientRect();
        const ratio = bounds.width > 0
          ? Math.min(1, Math.max(0, (clientX - bounds.left) / bounds.width))
          : 0;
        video.currentTime = duration * ratio;
        syncHomeTvFeedProgress(video, slide);
      };

      let seekingPointerId = null;
      scrubber.addEventListener("pointerdown", (event) => {
        if (scrubber.getAttribute("aria-disabled") === "true") return;
        event.preventDefault();
        seekingPointerId = event.pointerId;
        try { scrubber.setPointerCapture(event.pointerId); } catch {}
        seekToClientX(event.clientX);
      });
      scrubber.addEventListener("pointermove", (event) => {
        if (seekingPointerId !== event.pointerId) return;
        event.preventDefault();
        seekToClientX(event.clientX);
      });
      const finishSeek = (event) => {
        if (seekingPointerId !== event.pointerId) return;
        seekToClientX(event.clientX);
        seekingPointerId = null;
        try { scrubber.releasePointerCapture(event.pointerId); } catch {}
      };
      scrubber.addEventListener("pointerup", finishSeek);
      scrubber.addEventListener("pointercancel", (event) => {
        if (seekingPointerId === event.pointerId) seekingPointerId = null;
      });
      scrubber.addEventListener("keydown", (event) => {
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        if (!duration) return;
        const smallStep = Math.max(1, duration * 0.05);
        const largeStep = Math.max(2, duration * 0.1);
        let nextTime = video.currentTime || 0;
        if (event.key === "ArrowLeft" || event.key === "ArrowDown") nextTime -= smallStep;
        else if (event.key === "ArrowRight" || event.key === "ArrowUp") nextTime += smallStep;
        else if (event.key === "PageDown") nextTime -= largeStep;
        else if (event.key === "PageUp") nextTime += largeStep;
        else if (event.key === "Home") nextTime = 0;
        else if (event.key === "End") nextTime = duration;
        else return;
        event.preventDefault();
        video.currentTime = Math.min(duration, Math.max(0, nextTime));
        syncHomeTvFeedProgress(video, slide);
      });
      fragment.append(progress, scrubber);
      window.requestAnimationFrame(() => syncHomeTvFeedProgress(video, slide));
      return fragment;
    }

    function showRelativeHomeTvFeedSlide(slide, direction) {
      const slides = [...results.querySelectorAll(".home-tv-feed-slide")];
      const currentIndex = slides.indexOf(slide);
      if (currentIndex < 0) return;
      const nextSlide = slides[(currentIndex + direction + slides.length) % slides.length];
      nextSlide.scrollIntoView({ block: "start", behavior: "smooth" });
      activateHomeTvFeedVideo(String(nextSlide.dataset.playbackId || nextSlide.dataset.videoId || ""));
      nextSlide.querySelector("video")?.focus({ preventScroll: true });
    }

    function fallbackHomeTvFeedVideo(video, slide, videoId) {
      if (!fallbackPublicVideoSource(video)) return false;
      if (slide.getAttribute("aria-current") === "true") activateHomeTvFeedVideo(videoId);
      return true;
    }

    function createHomeTvFeedVideo(item, index, slide, totalVideos) {
      const dancerName = String(item?.dancer?.stageName || "MyDancr TV").trim() || "MyDancr TV";
      const videoId = String(slide.dataset.playbackId || item.id);
      const video = homeTvLandingPreload.takeVideo(item) || document.createElement("video");
      video.className = "home-tv-feed-video";
      video.dataset.videoUrl = homeTvPlaybackVideoUrl(item);
      video.dataset.fullVideoUrl = String(item.videoUrl || "").trim();
      video.loop = true;
      video.autoplay = index === 0 && !homeTvFeedCoveredByProfile();
      video.muted = homeTvFeedMuted;
      video.defaultMuted = homeTvFeedMuted;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      if (homeTvFeedMuted) video.setAttribute("muted", "");
      if (video.autoplay) video.setAttribute("autoplay", "");
      const posterUrl = String(item?.posterUrl || item?.poster_url || "").trim();
      video.dataset.posterUrl = posterUrl;
      if (posterUrl && index <= 2) video.poster = posterUrl;
      watchVideoPosterPresentation(video);
      video.preload = index === 0 ? "auto" : "none";
      video.controlsList = "nodownload noremoteplayback nofullscreen";
      video.disablePictureInPicture = true;
      video.tabIndex = 0;
      video.setAttribute("role", "button");
      video.setAttribute(
        "aria-label",
        `${dancerName} MyDancr TV video. Tap to play or pause, double tap to like${
          totalVideos > 1 ? ", or scroll up or down for another video" : ""
        }.`
      );
      video.addEventListener("click", () => {
        const gesture = window.MyDancrActionFeedback?.videoTap;
        if (!gesture) return toggleHomeTvFeedPlayback(video);
        gesture(video, () => toggleHomeTvFeedPlayback(video), () => applaudHomeTvFeedVideo(item, slide));
      });
      video.addEventListener("dblclick", (event) => event.preventDefault());
      video.addEventListener("contextmenu", (event) => event.preventDefault());
      video.addEventListener("keydown", (event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          showRelativeHomeTvFeedSlide(slide, event.key === "ArrowDown" ? 1 : -1);
          return;
        }
        if (event.key === "a" || event.key === "A") {
          event.preventDefault();
          applaudHomeTvFeedVideo(item, slide);
          return;
        }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggleHomeTvFeedPlayback(video);
        }
      });
      video.addEventListener("loadstart", () => {
        slide.classList.add("is-media-loading");
        slide.classList.remove("is-media-unavailable");
        slide.setAttribute("aria-busy", "true");
        const mediaStatus = slide.querySelector(".home-tv-feed-media-status");
        if (mediaStatus) {
          mediaStatus.hidden = true;
          mediaStatus.textContent = "";
        }
      });
      video.addEventListener("loadeddata", () => {
        slide.classList.remove("is-media-loading", "is-media-unavailable");
        slide.removeAttribute("aria-busy");
        if (slide.classList.contains("is-active")) primeHomeTvFeedNeighbors(videoId);
        syncHomeTvFeedProgress(video, slide);
      });
      video.addEventListener("durationchange", () => syncHomeTvFeedProgress(video, slide));
      video.addEventListener("volumechange", syncHomeTvFeedSoundButtons);
      video.addEventListener("error", () => {
        if (fallbackHomeTvFeedVideo(video, slide, videoId)) return;
        slide.classList.remove("is-media-loading");
        slide.classList.add("is-media-unavailable");
        slide.removeAttribute("aria-busy");
        const mediaStatus = slide.querySelector(".home-tv-feed-media-status");
        if (mediaStatus) {
          mediaStatus.hidden = false;
          mediaStatus.textContent = "Video unavailable";
        }
        showHomeTvFeedFeedback(slide, "Video unavailable");
      });
      video.addEventListener("play", () => {
        slide.classList.remove("is-paused", "is-autoplay-blocked");
        syncHomeTvFeedProgress(video, slide);
        scheduleHomeTvFeedEngagedView(videoId, video);
      });
      video.addEventListener("pause", () => {
        slide.classList.add("is-paused");
        syncHomeTvFeedProgress(video, slide);
        clearHomeTvFeedEngagedTimer(videoId);
      });
      video.addEventListener("timeupdate", () => {
        syncHomeTvFeedProgress(video, slide);
        if (
          video.duration > 0 &&
          video.currentTime / video.duration >= .95 &&
          !homeTvFeedCompletedViews.has(String(item.id))
        ) {
          homeTvFeedCompletedViews.add(String(item.id));
          trackHomeTvFeedEvent(videoId, "completed");
        }
      });
      trackDiscoveryVideo(item, video, slide);
      if (index === 0) attachDeferredVideoSource(video, "auto");
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        slide.classList.remove("is-media-loading", "is-media-unavailable");
        slide.removeAttribute("aria-busy");
      }
      return video;
    }

    // A TV dancer may be outside the loaded directory page or filter.
    // Resolve that one public profile without replacing the grid or losing
    // the video and its return target to a full page navigation.
    async function openTvProfileFromLink(id, slug, city, card, href) {
      const request = new AbortController();
      results.tvProfileRequest = request;
      const current = () => results.tvProfileRequest === request && card.isConnected &&
        activeTab === "tv" && !homeTvFeedCoveredByProfile() && !document.hidden;
      const timer = window.setTimeout(() => request.abort(), 15000);
      card.setAttribute("aria-busy", "true");
      try {
        const response = await readPublicProfile(slug, request.signal);
        if (!current()) return;
        const source = response?.profile;
        if (!response?.ok || source?.verified !== true || source.id !== id || source.slug !== slug || source.city !== city || !discoveryMarket(city)) {
          window.location.assign(href);
          return;
        }
        const profile = mapLiveDancer(source, isWorkingTonight(source, city), 0, {});
        if (!isApprovedPublicProfile(profile)) return showToast("Profile unavailable");
        profileModal.tvDancer = profile;
        openProfileModal(id, { sourceCard: card });
      } catch {
        if (current()) window.location.assign(href);
      } finally {
        window.clearTimeout(timer);
        card.removeAttribute("aria-busy");
        if (results.tvProfileRequest === request) results.tvProfileRequest = null;
      }
    }

    function createHomeTvFeedCopy(item, scheduleContext) {
      const videoId = String(item.id);
      const dancerName = String(item?.dancer?.stageName || "MyDancr TV").trim() || "MyDancr TV";
      const dancerSlug = String(item?.dancer?.slug || "").trim();
      const dancerCity = String(item?.dancer?.city || citySelect.value).trim() || "Las Vegas";
      const dancerPhotoUrl = String(item?.dancer?.avatarPhotoUrl || item?.dancer?.primaryPhotoUrl || "").trim();
      const dancerPhotoPosition = avatarPhotoPosition(
        item?.dancer?.avatarPhotoFocalX ?? item?.dancer?.primaryPhotoFocalX,
        item?.dancer?.avatarPhotoFocalY ?? item?.dancer?.primaryPhotoFocalY
      );
      const venueName = item?.shift?.isActive ? String(item?.venue?.name || "").trim() : "";
      const venueSlug = item?.shift?.isActive ? String(item?.venue?.slug || "").trim() : "";
      const profileHref = dancerSlug
        ? `/?city=${encodeURIComponent(dancerCity)}&profile=${encodeURIComponent(dancerSlug)}`
        : "#";
      const copy = document.createElement("div");
      copy.className = "home-tv-feed-copy";

      const openDancerProfile = (event) => {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        results.tvProfileRequest?.abort();
        results.tvProfileRequest = null;
        trackHomeTvFeedEvent(videoId, "profile_click");
        if (!dancerSlug) {
          event.preventDefault();
          return;
        }
        const profile = discoveryMarket(selectedCity())?.dancers.find((profileItem) => (
          profileItem.slug === dancerSlug && isApprovedPublicProfile(profileItem)
        ));
        if (!profile) {
          if (!item.dancer?.id) return;
          event.preventDefault();
          void openTvProfileFromLink(item.dancer.id, dancerSlug, dancerCity, copy, profileHref);
          return;
        }
        event.preventDefault();
        openProfileModal(profileReferenceValue(profile), { sourceCard: copy });
      };

      const profileLink = (className, label) => {
        const link = document.createElement("a");
        link.className = className;
        link.href = profileHref;
        link.dataset.profileReference = dancerSlug;
        link.dataset.profileCity = dancerCity;
        link.setAttribute("aria-label", label);
        link.addEventListener("click", openDancerProfile);
        return link;
      };
      const dancer = document.createElement("div");
      dancer.className = "home-tv-feed-dancer";
      const dancerPhoto = document.createElement("span");
      dancerPhoto.className = "home-tv-feed-dancer-photo";
      dancerPhoto.setAttribute("data-dancer-avatar", "");
      dancerPhoto.setAttribute("aria-hidden", "true");
      const dancerIsWorkingNow = Boolean(item?.shift?.isActive);
      const liveProfile = dancerSlug && dancerIsWorkingNow && scheduleContext?.className === "is-now";
      const inactiveProfile = dancerSlug && !dancerIsWorkingNow && scheduleContext?.className === "is-inactive";
      if (dancerIsWorkingNow) dancerPhoto.setAttribute("data-working-now", "true");
      const dancerPhotoBorder = document.createElement("span");
      dancerPhotoBorder.setAttribute("data-dancer-avatar-border", "");
      dancerPhotoBorder.textContent = dancerName.charAt(0).toLocaleUpperCase();
      if (dancerPhotoUrl) {
        const dancerPhotoImage = document.createElement("img");
        const primaryPhotoUrl = String(item?.dancer?.primaryPhotoUrl || "").trim();
        // A failed responsive thumbnail must not permanently discard the avatar.
        // Retry the feed's approved fallback URL, then its primary profile photo.
        const photoFallbacks = [...new Set([dancerPhotoUrl, primaryPhotoUrl].filter(Boolean))];
        dancerPhotoImage.addEventListener("error", () => {
          const fallbackUrl = photoFallbacks.shift();
          if (!fallbackUrl) {
            dancerPhotoImage.remove();
            return;
          }
          dancerPhotoImage.removeAttribute("srcset");
          if (fallbackUrl === primaryPhotoUrl && primaryPhotoUrl !== dancerPhotoUrl) {
            dancerPhotoImage.style.objectPosition = avatarPhotoPosition(
              item?.dancer?.primaryPhotoFocalX,
              item?.dancer?.primaryPhotoFocalY
            );
          }
          dancerPhotoImage.src = fallbackUrl;
        });
        dancerPhotoImage.sizes = "48px";
        dancerPhotoImage.srcset = String(item?.dancer?.avatarPhotoSrcSet || "");
        dancerPhotoImage.width = 48;
        dancerPhotoImage.height = 48;
        dancerPhotoImage.src = dancerPhotoUrl;
        dancerPhotoImage.alt = "";
        dancerPhotoImage.loading = "lazy";
        dancerPhotoImage.decoding = "async";
        dancerPhotoImage.referrerPolicy = "no-referrer";
        dancerPhotoImage.style.objectPosition = dancerPhotoPosition;
        dancerPhotoBorder.appendChild(dancerPhotoImage);
      }
      dancerPhoto.appendChild(dancerPhotoBorder);
      const nameRow = document.createElement("span");
      nameRow.className = "home-tv-feed-dancer-name-row";
      const dancerLabel = profileLink("home-tv-feed-dancer-name", `Open ${dancerName}'s live profile`);
      dancerLabel.textContent = dancerName;
      const dancerCopy = document.createElement("span");
      dancerCopy.className = "home-tv-feed-dancer-copy";
      const meta = document.createElement("span");
      meta.className = "home-tv-feed-meta";
      meta.textContent = dancerCity;
      nameRow.append(dancerLabel);
      // Keep the verification dialog trigger outside the profile link.
      if (dancerSlug && item.dancer.identityVerified === true) {
        const badge = window.MydancrIdentityBadge?.markup(true, true);
        if (badge) nameRow.insertAdjacentHTML("beforeend", badge);
      }
      dancerCopy.append(nameRow, meta);
      if (liveProfile || inactiveProfile) dancer.append(dancerCopy);
      else dancer.append(dancerPhoto, dancerCopy);
      copy.appendChild(dancer);

      if (scheduleContext || venueName) {
        const context = document.createElement("div");
        context.className = "home-tv-feed-context";
        if (scheduleContext) {
          const schedule = document.createElement("span");
          schedule.className = `home-tv-feed-schedule ${scheduleContext.className}`;
          schedule.textContent = scheduleContext.className === "is-now" ? "Working now" : scheduleContext.label;
          if (liveProfile) {
            const status = profileLink("home-tv-feed-live-profile", `${dancerName} is working now. Open profile`);
            status.append(dancerPhoto, schedule);
            context.appendChild(status);
          } else if (inactiveProfile) {
            const status = profileLink("home-tv-feed-inactive-profile", `${dancerName} is not working now. Open profile`);
            status.append(dancerPhoto, schedule);
            const alert = document.createElement("span");
            alert.className = "home-tv-feed-working-alert";
            alert.innerHTML = actionIconMarkup("bell");
            const hint = document.createElement("span");
            hint.dataset.tvWorkingAlert = dancerName;
            hint.dataset.dancerId = item.dancer.id || "";
            hint.dataset.dancerCity = dancerCity;
            alert.appendChild(hint);
            context.append(status, alert);
            refreshTvWorkingAlert(hint);
          } else {
            context.appendChild(schedule);
          }
        }
        if (venueName) {
          const venue = document.createElement(venueSlug ? "a" : "span");
          venue.className = "home-tv-feed-venue";
          if (venueSlug) {
            venue.href = venueExperienceHref(
              { slug: venueSlug, name: venueName },
              item?.dancer?.city || citySelect.value
            );
            venue.setAttribute("aria-label", `Open ${venueName} club profile`);
            venue.addEventListener("click", async event => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) { void trackHomeTvFeedEvent(videoId, "venue_click"); return; }
              event.preventDefault();
              await Promise.race([trackHomeTvFeedEvent(videoId, "venue_click"), new Promise(resolve => setTimeout(resolve, 1200))]);
              window.location.assign(venue.href);
            });
          }
          venue.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"></path><circle cx="12" cy="10" r="2.5"></circle></svg>';
          const venueCopy = document.createElement("span");
          venueCopy.className = "home-tv-feed-venue-copy";
          const venueLabel = document.createElement("span");
          venueLabel.className = "home-tv-feed-venue-name";
          venueLabel.textContent = venueName;
          const venueDistance = document.createElement("span");
          venueDistance.className = "home-tv-feed-venue-distance";
          venueDistance.hidden = true;
          venueCopy.append(venueLabel, venueDistance);
          venue.appendChild(venueCopy);
          syncHomeTvFeedVenueDistance(venue, item);
          const clubRow = document.createElement("div");
          clubRow.className = "home-tv-feed-club-row";
          clubRow.appendChild(venue);
          const deal = createHomeTvFeedDealButton(item);
          if (deal) clubRow.appendChild(deal);
          context.appendChild(clubRow);
        }
        copy.appendChild(context);
      }
      return copy;
    }

    function syncHomeTvFeedVenueDistance(venue, item) {
      const distance = venue?.querySelector(".home-tv-feed-venue-distance");
      if (!distance) return;
      const label = item?.shift?.isActive ? profileCardDistanceLabel({
        city: item.venue?.city || item.dancer?.city || selectedCity(),
        venueId: item.venue?.id,
        venueSlug: item.venue?.slug,
        venue: item.venue?.name
      }) : "";
      distance.textContent = label ? `${label} away` : "";
      distance.hidden = !label;
      if (venue.hasAttribute("href")) {
        venue.setAttribute("aria-label", `Open ${String(item?.venue?.name || "").trim()} club profile${label ? `, ${label} away` : ""}`);
      }
    }

    function syncHomeTvFeedDistances() {
      const videos = new Map(homeTvFeedVideos.map(item => [String(item.id), item]));
      results.querySelectorAll(".home-tv-feed-slide[data-video-id]").forEach(slide => {
        syncHomeTvFeedVenueDistance(slide.querySelector(".home-tv-feed-venue"), videos.get(slide.dataset.videoId));
      });
    }

    function createHomeTvFeedActionButton(className, label, iconMarkup) {
      const button = document.createElement("button");
      button.className = `home-tv-feed-action ${className}`;
      button.type = "button";
      button.setAttribute("aria-label", label);
      button.title = label;
      button.innerHTML = iconMarkup;
      return button;
    }

    function homeTvFeedDealState(item) {
      const workingNow = item?.shift?.isActive === true;
      const available = Boolean(
        workingNow &&
        item?.venue?.id &&
        item?.deal?.id &&
        item?.dealAttributionToken
      );
      if (available) {
        return {
          key: "available",
          label: "Club Deal",
          detail: "A tracked Club Deal is available during this verified check-in."
        };
      }
      if (workingNow) {
        return {
          key: "no-active-offer",
          label: "No Club Deal available",
          detail: "This club does not have an active tracked offer right now."
        };
      }
      if (item?.shift) {
        return {
          key: "available-when-working",
          label: "Unlocks when working",
          detail: "A tracked Club Deal can unlock after a verified check-in when the club has an active offer."
        };
      }
      return {
        key: "not-available-now",
        label: "Not available now",
        detail: "A verified current check-in is required before dancer attribution can be carried to an admission pass."
      };
    }

    function createHomeTvFeedDealButton(item) {
      const dealState = homeTvFeedDealState(item);
      let deal = null;
      if (dealState.key === "available") {
        deal = createHomeTvFeedActionButton(
          "home-tv-feed-deal-action is-available",
          dealState.label,
          freeEntryButtonLabel()
        );
        deal.dataset.cardActionSlot = "qr";
        deal.dataset.clubDealState = dealState.key;
        const dealTitle = String(item.deal.dealTitle || "Club Deal").trim() || "Club Deal";
        const venueName = String(item.venue.name || "this club").trim() || "this club";
        const offerCount = Array.isArray(item.deals) && item.deals.length ? item.deals.length : 1;
        deal.setAttribute("aria-label", `View free entry for ${venueName}`);
        deal.title = offerCount > 1 ? `${offerCount} Club Deals` : dealTitle;
        deal.dataset.clubDealCta = encodeDealPass({
          deal: item.deal,
          deals: item.deals,
          venueId: item.venue.id,
          venueSlug: item.venue.slug,
          venueName,
          sourceType: "dancer_profile",
          dancerId: item.dancer.id,
          dancerName: item.dancer.stageName,
          attributionToken: item.dealAttributionToken,
          dealAttributionTokens: item.dealAttributionTokens
        });
        deal.dataset.feedLiveQr = "true";
        deal.addEventListener("click", () => closeHomeTvFeedReportMenus());
      }

      return deal;
    }

    function closeHomeTvFeedReportMenus() {
      results.querySelectorAll(".home-tv-feed-options[open]").forEach((menu) => { menu.open = false; });
      if (activeContentReport?.button?.dataset?.homeTvReport === "true") {
        closeContentReportDialog({ restoreFocus: false });
      }
    }

    function createHomeTvFeedActions(item, slide, video) {
      const videoId = String(item.id);
      const dancerName = String(item?.dancer?.stageName || "MyDancr TV").trim() || "MyDancr TV";
      const dancerCity = String(item?.dancer?.city || citySelect.value).trim() || "Las Vegas";
      const actions = document.createElement("div");
      actions.className = "home-tv-feed-actions";
      actions.setAttribute("aria-label", "Video actions");
      const sound = createHomeTvFeedSoundButton(slide);
      const fullscreen = createHomeTvFeedFullscreenButton(slide, video);

      const like = createHomeTvFeedActionButton(
        "home-tv-feed-like-action",
        "Like",
        `${actionIconMarkup("heart")}<span data-media-like-count>${compactPublicMediaLikeCount(item.likeCount)}</span>`
      );
      preparePublicMediaLikeButton(like, "video", videoId, item.likeCount);
      like.addEventListener("click", async () => {
        closeHomeTvFeedReportMenus();
        await togglePublicMediaLike("video", videoId);
      });

      const share = createHomeTvFeedActionButton(
        "home-tv-feed-share-action",
        "Share",
        actionIconMarkup("share")
      );
      share.addEventListener("click", () => {
        closeHomeTvFeedReportMenus();
        void shareHomeTvFeedVideo(item, slide, share);
      });

      const isFollowed = isFollowingTvDancer(item.dancer?.id, dancerCity, dancerName);
      const follow = document.createElement("button");
      const followLabel = isFollowed ? `Following ${dancerName}` : `Follow ${dancerName}`;
      follow.className = `home-tv-feed-action home-tv-feed-follow-action feed-card-action ${isFollowed ? "is-active" : ""}`;
      follow.type = "button";
      follow.dataset.feedAction = "follow";
      follow.dataset.profile = String(item?.dancer?.id || dancerName);
      follow.dataset.homeTvVideoId = videoId;
      follow.dataset.iconOnlyAction = "true";
      follow.setAttribute("aria-label", followLabel);
      follow.title = followLabel;
      follow.setAttribute("aria-pressed", String(isFollowed));
      follow.innerHTML = actionIconMarkup(isFollowed ? "check" : "personPlus");
      follow.addEventListener("click", () => closeHomeTvFeedReportMenus());

      actions.append(sound, follow, like, share, fullscreen);
      return actions;
    }

    function createHomeTvFeedTools(item) {
      const videoId = String(item.id);
      const dancerName = String(item?.dancer?.stageName || "MyDancr TV").trim() || "MyDancr TV";
      const tools = document.createElement("div");
      tools.className = "home-tv-feed-tools";
      tools.setAttribute("role", "group");
      tools.setAttribute("aria-label", "Video options");
      const options = document.createElement("details");
      options.className = "home-tv-feed-options";
      options.dataset.compactMenu = "";
      const summary = document.createElement("summary");
      summary.className = "home-tv-feed-overflow-action";
      summary.setAttribute("aria-label", "Video options");
      summary.title = "Video options";
      summary.innerHTML = '<span aria-hidden="true">•••</span>';
      summary.addEventListener("click", () => {
        if (!options.open) closeHomeTvFeedReportMenus();
      });
      options.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !options.open) return;
        event.preventDefault();
        event.stopPropagation();
        options.open = false;
        summary.focus({ preventScroll: true });
      });
      const panel = document.createElement("div");
      panel.className = "home-tv-feed-options-panel";
      const overflow = document.createElement("button");
      overflow.className = "home-tv-feed-report-action";
      overflow.type = "button";
      overflow.title = "Report video";
      overflow.setAttribute("aria-haspopup", "dialog");
      overflow.innerHTML = `${actionIconMarkup("report")}<span>Report video</span>`;
      overflow.dataset.homeTvReport = "true";
      overflow.dataset.reportDefaultLabel = "Report video";
      prepareContentReportButton(
        overflow,
        "tv_video",
        videoId,
        "Report video"
      );

      overflow.addEventListener("click", () => {
        if (overflow.disabled) return;
        openContentReportDialog({
          button: overflow,
          targetType: "tv_video",
          targetId: videoId,
          targetLabel: `${dancerName} MyDancr TV video`,
          title: "Report video",
          quickReasons: true
        });
      });
      panel.appendChild(overflow);
      options.append(summary, panel);
      tools.append(options);
      return tools;
    }

    function createHomeTvFeedSoundButton(slide) {
      const sound = document.createElement("button");
      sound.className = "home-tv-feed-action home-tv-feed-sound";
      sound.type = "button";
      sound.dataset.homeTvSound = "true";
      sound.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 7 9H3v6h4l4 4V5Z"></path><path class="home-tv-feed-sound-waves" d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"></path><path class="home-tv-feed-sound-muted" d="m16 9 5 5m0-5-5 5"></path></svg>';
      sound.addEventListener("click", () => {
        closeHomeTvFeedReportMenus();
        homeTvFeedMuted = !(slide.querySelector("video")?.muted ?? homeTvFeedMuted);
        results.querySelectorAll(".home-tv-feed-video").forEach((feedVideo) => {
          delete feedVideo.dataset.autoplayMuted;
          feedVideo.muted = homeTvFeedMuted;
          feedVideo.defaultMuted = homeTvFeedMuted;
          if (homeTvFeedMuted) feedVideo.setAttribute("muted", "");
          else feedVideo.removeAttribute("muted");
        });
        syncHomeTvFeedSoundButtons();
      });
      return sound;
    }

    function createHomeTvFeedFullscreenButton(slide, video) {
      const button = document.createElement("button");
      button.className = "home-tv-feed-action home-tv-feed-fullscreen";
      button.type = "button";
      button.dataset.homeTvFullscreen = "true";
      button.innerHTML = [
        '<svg class="home-tv-feed-video-expand-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"></path></svg>',
        '<svg class="home-tv-feed-video-collapse-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8H3V3M16 8h5V3M21 21v-5h-5M3 21v-5h5"></path></svg>'
      ].join("");
      button.addEventListener("click", () => {
        closeHomeTvFeedReportMenus();
        void toggleHomeTvFeedFullscreen(slide, video);
      });
      return button;
    }

    function createHomeTvFeedFullViewCloseButton(slide, video) {
      const button = createHomeTvFeedActionButton(
        "home-tv-feed-full-view-close",
        "Back to video feed",
        actionIconMarkup("back")
      );
      button.dataset.homeTvFullViewClose = "true";
      button.hidden = !homeTvFeedIsImmersive();
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        closeHomeTvFeedReportMenus();
        if (!homeTvFeedIsImmersive()) return;
        void toggleHomeTvFeedFullscreen(slide, video);
      });
      return button;
    }

    function renderHomeTvFeedSlide(slide, item, videoIndex, totalVideos) {
      const dancerName = String(item?.dancer?.stageName || "MyDancr TV").trim() || "MyDancr TV";
      const scheduleContext = homeTvFeedSchedule(item);
      const previousVideoId = String(slide.dataset.playbackId || slide.dataset.videoId || "");
      if (previousVideoId) clearHomeTvFeedEngagedTimer(previousVideoId);
      slide.dataset.videoId = String(item.id);
      slide.dataset.publicDancerId = String(item.dancer?.id || "");
      slide.dataset.venueBrand = item.shift?.isActive ? String(item.venue?.slug || "") : "";
      slide.classList.toggle("has-media-poster", Boolean(item?.posterUrl || item?.poster_url));
      delete slide.dataset.userPaused;
      slide.classList.remove("is-media-unavailable", "is-autoplay-blocked");
      slide.classList.add("is-media-loading", "is-paused");
      slide.setAttribute(
        "aria-label",
        `${dancerName} MyDancr TV video ${videoIndex + 1} of ${totalVideos}, ${
          scheduleContext?.label || "no shift currently posted"
        }`
      );
      const fallback = createHomeTvFeedMediaFallback();
      const video = createHomeTvFeedVideo(item, videoIndex, slide, totalVideos);
      const poster = document.createElement("img");
      poster.className = "home-tv-feed-poster";
      poster.alt = "";
      poster.setAttribute("aria-hidden", "true");
      poster.loading = "eager";
      poster.decoding = "async";
      if (video.poster) poster.src = video.poster;
      poster.addEventListener("error", () => { poster.hidden = true; });
      poster.addEventListener("load", () => { poster.hidden = false; });
      const playback = document.createElement("span");
      playback.className = "home-tv-feed-playback";
      playback.innerHTML = modalVideoPlaybackIcon(true);
      playback.setAttribute("aria-hidden", "true");
      const heart = document.createElement("span");
      heart.className = "tv-like-heart";
      heart.innerHTML = actionIconMarkup("heart");
      heart.setAttribute("aria-hidden", "true");
      const feedback = document.createElement("span");
      feedback.className = "home-tv-feed-feedback";
      feedback.setAttribute("role", "status");
      feedback.setAttribute("aria-live", "polite");
      const children = [
        fallback,
        video,
        poster,
        playback,
        createHomeTvFeedFullViewCloseButton(slide, video),
        createHomeTvFeedActions(item, slide, video),
        createHomeTvFeedTools(item),
        createHomeTvFeedCopy(item, scheduleContext),
        createHomeTvFeedProgress(slide, video),
        heart,
        feedback
      ];
      slide.replaceChildren(...children);
      syncHomeTvFeedSoundButtons();
      syncHomeTvFeedFullscreenButtons();
    }

    function createHomeTvFeedSlide(item, index, total) {
      const slide = document.createElement("article");
      slide.className = "home-tv-feed-slide is-paused is-media-loading";
      slide.dataset.playbackId = String(item.id);
      renderHomeTvFeedSlide(slide, item, index, total);
      return slide;
    }

    ["fullscreenchange", "webkitfullscreenchange"].forEach((eventName) => {
      document.addEventListener(eventName, syncHomeTvFeedFullscreenState);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !results.classList.contains("is-fullscreen-feed")) return;
      setHomeTvFeedFallbackFullscreen(false);
      syncHomeTvFeedFullscreenState();
    });
    const refreshHomeTvFeedViewportMode = () => {
      if (activeTab !== "tv" || !results.classList.contains("home-tv-feed")) return;
      syncHomeTvPageSnapState();
      window.requestAnimationFrame(setupHomeTvFeedObserver);
    };
    if (typeof homeTvFeedSnapMedia.addEventListener === "function") {
      homeTvFeedSnapMedia.addEventListener("change", refreshHomeTvFeedViewportMode);
    } else {
      homeTvFeedSnapMedia.addListener(refreshHomeTvFeedViewportMode);
    }
    window.addEventListener("scroll", markHomeTvPageScrollIndicatorActive, { passive: true });
    window.addEventListener("resize", queueHomeTvPageScrollIndicatorSync, { passive: true });
    window.addEventListener("orientationchange", queueHomeTvPageScrollIndicatorSync, { passive: true });
    window.visualViewport?.addEventListener("resize", queueHomeTvPageScrollIndicatorSync, { passive: true });

    function setHomeTvFeedCount(text, venueFilter = null) {
      const isVenueFiltered = Boolean(venueFilter?.id);
      tabCount.textContent = isVenueFiltered ? `${text} · Clear` : text;
      tabCount.classList.toggle("is-tv-venue-filter", isVenueFiltered);
      if (isVenueFiltered) {
        tabCount.setAttribute("role", "button");
        tabCount.setAttribute("tabindex", "0");
        tabCount.setAttribute("aria-label", `Clear ${venueFilter.name} club filter`);
        tabCount.setAttribute("title", `Show all ${selectedCity()} MyDancr TV videos`);
        return;
      }
      tabCount.removeAttribute("role");
      tabCount.removeAttribute("tabindex");
      tabCount.removeAttribute("aria-label");
      tabCount.removeAttribute("title");
    }

    function renderHomeTvFeedMessage(message, retryCity = "", requiresVerification = false) {
      const state = document.createElement("div");
      state.className = retryCity ? "locked" : "home-results-empty";
      state.setAttribute("role", retryCity ? "alert" : "status");
      state.textContent = message;
      results.replaceChildren(state);
      delete results.dataset.homeTvFeedKey;
      if (!retryCity) return;
      const retry = document.createElement("button");
      retry.className = "view-all";
      retry.type = "button";
      retry.textContent = requiresVerification ? "Reload MyDancr TV" : "Retry MyDancr TV";
      retry.addEventListener("click", () => {
        if (requiresVerification) {
          // A challenge returned to fetch cannot run its browser check. Let a
          // user-requested document navigation complete it, retaining TV scope.
          const destination = new URL(window.location.href);
          destination.searchParams.set("view", "tv");
          destination.searchParams.set("city", retryCity);
          for (const [key, value] of [["tv_venue", homeTvFeedVenueId], ["tv_video", homeTvFeedSelectedVideoId]]) {
            if (value) destination.searchParams.set(key, value);
            else destination.searchParams.delete(key);
          }
          destination.searchParams.set("tv_refresh", String(Date.now()));
          window.location.replace(destination.href);
          return;
        }
        homeTvFeedStatus = "loading";
        renderHomeTvFeed(retryCity);
        return loadHomeTvFeed(retryCity, homeTvFeedVenueId, homeTvFeedSelectedVideoId, { refresh: true });
      });
      results.appendChild(retry);
    }

    function renderHomeTvFeedLoading() {
      const loading = document.createElement("div");
      loading.className = "home-tv-feed-loading";
      loading.setAttribute("role", "status");
      loading.setAttribute("aria-label", "Loading MyDancr TV");
      loading.innerHTML = '<span class="home-tv-feed-loading-copy" aria-hidden="true"><span></span><span></span><span></span></span>';
      results.replaceChildren(loading);
      delete results.dataset.homeTvFeedKey;
    }

    function hydrateHomeTvFeedSlide(slide) {
      if (slide.dataset.pendingVideoIndex === undefined) return;
      const index = Number(slide.dataset.pendingVideoIndex);
      const item = homeTvFeedVideos[index];
      if (!item || String(item.id) !== slide.dataset.videoId || !results.contains(slide)) return;
      delete slide.dataset.pendingVideoIndex;
      const userPaused = slide.dataset.userPaused;
      // Only initial construction may autoplay before viewport ownership is set.
      renderHomeTvFeedSlide(slide, item, Math.max(1, index), homeTvFeedVideos.length);
      if (userPaused) slide.dataset.userPaused = userPaused;
    }

    function finishHomeTvFeedCards(feedKey) {
      const next = () => {
        if (activeTab !== "tv" || results.dataset.homeTvFeedKey !== feedKey || document.visibilityState === "hidden") return;
        const slides = [...results.querySelectorAll(".home-tv-feed-slide")];
        const activeIndex = Math.max(0, slides.indexOf(homeTvFeedActiveSlide()));
        const slide = slides.slice(Math.max(0, activeIndex - 4), activeIndex + 5)
          .find((slide) => slide.dataset.pendingVideoIndex !== undefined);
        if (!slide) return;
        hydrateHomeTvFeedSlide(slide);
        // Yield between cards so playback, paint and swipe input can proceed.
        window.requestAnimationFrame(() => window.setTimeout(next, 0));
      };
      window.requestAnimationFrame(() => window.setTimeout(next, 0));
    }

    function createHomeTvFeedPlaceholder(index, copy = 0) {
      const item = homeTvFeedVideos[index];
      const slide = document.createElement("article");
      slide.className = "home-tv-feed-slide is-paused is-media-loading";
      slide.dataset.videoId = String(item.id);
      slide.dataset.publicDancerId = String(item.dancer?.id || "");
      slide.dataset.playbackId = copy ? `${item.id}~${copy}` : String(item.id);
      slide.dataset.feedVideoIndex = String(index);
      slide.dataset.pendingVideoIndex = String(index);
      slide.setAttribute("aria-label", `${item.dancer.stageName} MyDancr TV video`);
      return slide;
    }

    function restoreHomeTvFeedScroll(slide, previousTop) {
      const delta = slide.getBoundingClientRect().top - previousTop;
      if (Math.abs(delta) > .5) {
        const scroller = homeTvFeedIsImmersive() ? results : window;
        scroller.scrollBy({ top: delta, left: 0, behavior: "instant" });
      }
    }

    function appendHomeTvFeedPage(firstNewIndex) {
      const active = homeTvFeedActiveSlide();
      const before = active.getBoundingClientRect().top;
      const slides = [...results.querySelectorAll(".home-tv-feed-slide")];
      const copyOf = slide => Number(slide.dataset.playbackId.split("~")[1] || 0);
      // A small library can have several copies in the scroll window. Keep the
      // playing copy when the new page makes some of the others redundant.
      const copiesNeeded = Math.ceil(8 / homeTvFeedVideos.length);
      const keep = new Set([copyOf(active)]);
      for (const slide of slides) {
        if (keep.size < copiesNeeded) keep.add(copyOf(slide));
      }
      for (const slide of slides) {
        const copy = copyOf(slide);
        if (!keep.has(copy)) {
          const video = slide.querySelector("video");
          if (video) releaseDeferredVideoSource(video);
          clearHomeTvFeedEngagedTimer(slide.dataset.playbackId);
          homeTvFeedObserver?.unobserve(slide);
          slide.remove();
        } else if (Number(slide.dataset.feedVideoIndex) === firstNewIndex - 1) {
          // The old last clip can be in the middle after a wrap.
          const next = slide.nextSibling;
          for (let index = firstNewIndex; index < homeTvFeedVideos.length; index++) {
            const card = createHomeTvFeedPlaceholder(index, copy);
            results.insertBefore(card, next);
            homeTvFeedObserver?.observe(card);
          }
        }
      }
      restoreHomeTvFeedScroll(active, before);
    }

    function maintainHomeTvFeedWindow() {
      if (activeTab !== "tv" || homeTvFeedStatus !== "ready" || document.visibilityState === "hidden" || homeTvFeedCoveredByProfile()) return;
      const activeSlide = homeTvFeedActiveSlide();
      let slides = [...results.querySelectorAll(".home-tv-feed-slide")];
      if (!activeSlide || !slides.length) return;
      let index = slides.indexOf(activeSlide);
      if (homeTvFeedNextCursor && Number(activeSlide.dataset.feedVideoIndex) >= homeTvFeedVideos.length - 7) void loadNextHomeTvFeedPage();

      if (homeTvFeedVideos.length) {
        // Short libraries need distinct playback instances on either side of a
        // repeat boundary. Media IDs remain unchanged for likes/profile actions.
        if (slides.length < 8) {
          const count = homeTvFeedVideos.length;
          const target = Math.ceil(8 / count) * count;
          for (let position = slides.length; position < target; position++) {
            const slide = createHomeTvFeedPlaceholder(position % count, Math.floor(position / count));
            results.appendChild(slide);
            homeTvFeedObserver?.observe(slide);
          }
          slides = [...results.querySelectorAll(".home-tv-feed-slide")];
        }
        // Move only distant cards; the active player and both buffered neighbors
        // in each direction keep their elements and loaded media.
        const before = activeSlide.getBoundingClientRect().top;
        if (index >= slides.length - 3) {
          homeTvFeedLoopStarted = true;
          const moveCount = index - (slides.length - 4);
          for (const slide of slides.slice(0, moveCount)) {
            delete slide.dataset.userPaused;
            results.appendChild(slide);
          }
        } else if (homeTvFeedLoopStarted && index < 3) {
          for (const slide of slides.slice(-(3 - index))) {
            delete slide.dataset.userPaused;
            results.insertBefore(slide, slides[0]);
          }
        }
        restoreHomeTvFeedScroll(activeSlide, before);
      }

      slides = [...results.querySelectorAll(".home-tv-feed-slide")];
      index = slides.indexOf(activeSlide);
      slides.forEach((slide, position) => {
        if (Math.abs(position - index) <= 2) hydrateHomeTvFeedSlide(slide);
        else if (Math.abs(position - index) > 4 && slide.dataset.pendingVideoIndex === undefined) {
          const video = slide.querySelector("video");
          if (video) releaseDeferredVideoSource(video);
          clearHomeTvFeedEngagedTimer(String(slide.dataset.playbackId || slide.dataset.videoId));
          slide.replaceChildren();
          slide.dataset.pendingVideoIndex = slide.dataset.feedVideoIndex;
        }
      });
      primeHomeTvFeedNeighbors(homeTvFeedActiveVideoId);
      finishHomeTvFeedCards(results.dataset.homeTvFeedKey);
    }

    async function loadNextHomeTvFeedPage(retry = false) {
      if (!homeTvFeedNextCursor || homeTvFeedPageAbort || (!retry && Date.now() < homeTvFeedPageRetryAt) || activeTab !== "tv") return;
      const controller = new AbortController();
      homeTvFeedPageAbort = controller;
      homeTvFeedPageRetryAt = 0;
      const requestId = homeTvFeedRequest;
      const city = homeTvFeedCity;
      const venueId = homeTvFeedVenueId;
      const retryButton = results.querySelector("[data-tv-page-retry]");
      if (retryButton) {
        const active = homeTvFeedActiveSlide();
        const before = active?.getBoundingClientRect().top;
        retryButton.remove();
        if (active) restoreHomeTvFeedScroll(active, before);
      }
      try {
        let added = [];
        // A page can be empty after current visibility/shift checks. Continue
        // the cursor instead of incorrectly treating that as the end of TV.
        do {
          const cursor = homeTvFeedNextCursor;
          const params = new URLSearchParams({ city, limit: "24", paging: "1", cursor });
          if (results.dataset.tvFeed === "following") {
            params.set("filter", "following");
            params.set("city", ALL_CITIES);
          }
          if (homeTvFeedSelectedVideoId && cursor.startsWith("rank1:")) params.set("video",homeTvFeedSelectedVideoId);
          if (venueId) params.set("venue", venueId);
          const payload = await fetchJson(`/api/public/tv?${params}`, {
            headers: discoveryRequestHeaders("tv"), cache: "no-store",
            retries: PUBLIC_DISCOVERY_REQUEST_RETRIES, signal: controller.signal
          });
          if (controller.signal.aborted || requestId !== homeTvFeedRequest || activeTab !== "tv") return;
          if (!payload.ok) throw new Error("Unable to load more videos.");
          if (payload.nextCursor === cursor) throw new Error("TV page did not advance.");
          const known = new Set(homeTvFeedVideos.map((item) => item.id));
          added = (Array.isArray(payload.videos) ? payload.videos : []).filter((item) => {
            if (!item?.id || !item.videoUrl || !item.dancer?.stageName || known.has(item.id) ||
                (venueId && item.venue?.id !== venueId)) return false;
            known.add(item.id);
            return true;
          });
          homeTvFeedNextCursor = payload.nextCursor || null;
        } while (!added.length && homeTvFeedNextCursor);
        const start = homeTvFeedVideos.length;
        homeTvFeedVideos.push(...added);
        if (added.length) appendHomeTvFeedPage(start);
        results.dataset.homeTvFeedKey = `${city}:${venueId}:${homeTvFeedVideos.map((item) => item.id).join(",")}`;
        void loadPublicMediaLikes(added.map((item) => ({ mediaType: "video", mediaId: item.id, likeCount: item.likeCount })));
        renderHomeTvFeed(city);
        maintainHomeTvFeedWindow();
      } catch (error) {
        if (controller.signal.aborted || requestId !== homeTvFeedRequest) return;
        homeTvFeedPageRetryAt = error?.status === 409 ? Infinity : Date.now() + 30000;
        const retryButton = document.createElement("button");
        retryButton.type = "button";
        retryButton.className = "view-all";
        retryButton.dataset.tvPageRetry = "true";
        retryButton.textContent = error?.status === 409 ? "This feed has expired. Tap to refresh" : "Unable to load more videos. Tap to retry";
        retryButton.addEventListener("click", () => {
          if (error?.status === 409) void loadHomeTvFeed(city,venueId,homeTvFeedSelectedVideoId,{refresh:true});
          else void loadNextHomeTvFeedPage(true);
        });
        const active = homeTvFeedActiveSlide();
        const before = active?.getBoundingClientRect().top;
        results.prepend(retryButton);
        if (active) restoreHomeTvFeedScroll(active, before);
      } finally {
        if (homeTvFeedPageAbort === controller) homeTvFeedPageAbort = null;
      }
    }

    function renderHomeTvFeed(city) {
      const bottomTv = document.getElementById("homeBottomTv");
      bottomTv?.classList.add("active");
      bottomTv?.setAttribute("aria-current", "page");
      tabTitle.classList.remove("dancers-city-title");
      tabTitle.closest(".content-head")?.classList.add("discovery-section-head", "tv-section-head");
      viewAllBtn.hidden = true;
      results.classList.remove("card-grid", "home-dancer-grid", "home-discovery-feed", "home-venue-discovery-feed", "venue-card-grid");
      results.classList.add("home-tv-feed");
      syncHomeTvPageSnapState();

      if (document.getElementById("homeTvFeeds")) homeTvFeeds.sync();
      const following = results.dataset.tvFeed === "following";
      const venueFilter = following ? null : selectedHomeTvVenueFilter(city);
      const venueId = venueFilter?.id || "";
      const selectedVideoId = following ? "" : selectedHomeTvVideoId();
      if (following) tabTitle.textContent = `MyDancr TV ${discoveryLocationPhrase(ALL_CITIES)}`;
      else tabTitle.textContent = venueFilter ? `MyDancr TV at ${venueFilter.name}` : `MyDancr TV ${discoveryLocationPhrase(city)}`;
      if (
        homeTvFeedCity !== city ||
        homeTvFeedVenueId !== venueId ||
        homeTvFeedSelectedVideoId !== selectedVideoId
      ) {
        homeTvFeedCity = city;
        homeTvFeedVenueId = venueId;
        homeTvFeedSelectedVideoId = selectedVideoId;
        homeTvFeedStatus = "loading";
        homeTvFeedVideos = [];
        void loadHomeTvFeed(city, venueId, selectedVideoId);
      }
      if (homeTvFeedStatus === "loading") {
        if (document.getElementById("homeTvFeeds")) homeTvFeeds.hideUpdate();
        setHomeTvFeedCount("Videos", venueFilter);
        results.removeAttribute("aria-label");
        results.setAttribute("aria-busy", "true");
        renderHomeTvFeedLoading();
        settleHomeTvFeedLanding();
        return;
      }
      results.removeAttribute("aria-busy");
      if (homeTvFeedStatus === "sign-in") {
        setHomeTvFeedCount("Following");
        renderHomeTvFeedMessage("Sign in to watch videos from dancers you follow.");
        const signIn = document.createElement("button");
        signIn.type = "button";
        signIn.className = "view-all";
        signIn.dataset.accountAction = "tv-following";
        signIn.textContent = "Sign in";
        signIn.addEventListener("click", () => openAccountRequiredPrompt(signIn));
        results.appendChild(signIn);
        settleHomeTvFeedLanding({ complete: true });
        return;
      }
      if (homeTvFeedStatus === "verification-required") {
        setHomeTvFeedCount("Reload needed", venueFilter);
        renderHomeTvFeedMessage("Complete a quick browser check to continue watching.", city, true);
        settleHomeTvFeedLanding({ complete: true });
        return;
      }
      if (homeTvFeedStatus === "shell-reload-required") {
        setHomeTvFeedCount("Reload needed", venueFilter);
        renderHomeTvFeedMessage("Reload the page to finish loading MyDancr TV.", city, true);
        settleHomeTvFeedLanding({ complete: true });
        return;
      }
      if (homeTvFeedStatus === "error") {
        setHomeTvFeedCount("Unavailable", venueFilter);
        renderHomeTvFeedMessage("MyDancr TV videos are temporarily unavailable.", city);
        settleHomeTvFeedLanding({ complete: true });
        return;
      }
      if (!homeTvFeedVideos.length) {
        homeTvLandingPreload.clear();
        setHomeTvFeedCount("0 videos", venueFilter);
        renderHomeTvFeedMessage(following ? "No videos yet. New videos from dancers you follow will appear here." : venueFilter
          ? `No videos from dancers working now at ${venueFilter.name}.`
          : `No videos ${discoveryLocationPhrase(city)} yet.`);
        settleHomeTvFeedLanding({ complete: true });
        return;
      }

      const feedScope = following ? "from dancers you follow across all cities" : venueFilter ? `at ${venueFilter.name}` : discoveryLocationPhrase(city);
      setHomeTvFeedCount(
        `${homeTvFeedVideos.length} video${homeTvFeedVideos.length === 1 ? "" : "s"}`,
        venueFilter,
      );
      results.setAttribute(
        "aria-label",
        `Swipe through ${homeTvFeedVideos.length} MyDancr TV video${homeTvFeedVideos.length === 1 ? "" : "s"} ${feedScope}`
      );
      const feedKey = `${city}:${venueId}:${homeTvFeedVideos.map((item) => item.id).join(",")}`;
      if (results.dataset.homeTvFeedKey === feedKey) {
        syncHomeTvFeedDistances();
        settleHomeTvFeedLanding({ complete: true });
        return;
      }
      homeTvFeedObserver?.disconnect();
      homeTvFeedLoopStarted = false;
      results.replaceChildren(
        ...homeTvFeedVideos.map((item, index) => {
          if (index < 3) {
            const slide = createHomeTvFeedSlide(item, index, homeTvFeedVideos.length);
            slide.dataset.feedVideoIndex = String(index);
            return slide;
          }
          // Retain every card's scroll/snap slot, but build only the first player
          // and its two upcoming neighbors before starting native playback.
          return createHomeTvFeedPlaceholder(index);
        })
      );
      homeTvLandingPreload.clear();
      results.dataset.homeTvFeedKey = feedKey;
      syncHomeTvFeedSoundButtons();
      void loadPublicMediaLikes(homeTvFeedVideos.map((item) => ({
        mediaType: "video",
        mediaId: String(item.id || ""),
        likeCount: item.likeCount
      })));
      setupHomeTvFeedObserver();
      finishHomeTvFeedCards(feedKey);
      settleHomeTvFeedLanding({ complete: true });
    }
