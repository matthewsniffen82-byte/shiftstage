

    // Reuse the exact responsive thumbnail already displayed by the tapped
    // card. Keep it under the selected avatar until the browser paints it.
    function profileAvatarPreview(card, profile) {
      if (!card?.querySelector || (card.dataset?.publicDancerId && card.dataset.publicDancerId !== profile.id)) return "";
      // A card's full portrait is not a preview of a separately cropped face.
      const avatar = profile.avatarPhotoUrl || profile.avatar_photo_url || profile.openingAvatar;
      if (avatar && avatar !== profile.mainPhotoUrl) return "";
      const image = card.querySelector("img.home-dancer-grid-photo, img.venue-lineup-avatar-photo, .home-tv-feed-dancer-photo img");
      if (avatar && image?.src && image.src !== avatar && image.currentSrc !== avatar) {
        const candidates = String(profile.avatarPhotoSrcSet || profile.mainPhotoSrcSet || "").split(",");
        if (!candidates.some(entry => entry.trim().split(/\s+/)[0] === image.currentSrc)) return "";
      }
      const url = safeCssUrl(image?.currentSrc || image?.src);
      if (url) return `url('${url}')`;
      return card.querySelector(".portrait.has-custom-photo, .home-dancer-grid-photo.has-custom-photo")
        ?.style.getPropertyValue("--custom-photo") || "";
    }

    function recordProfileOpen(profile, city, isPrivatePreview = false) {
      const profileName = profile.name;
      const baseProfile = discoveryMarket(city).dancers.find((item) => (
        !item.hidden && (
          (profile.id && item.id === profile.id) ||
          (profile.slug && item.slug === profile.slug)
        )
      )) || profile;
      if (baseProfile?.status === "Verified") {
        recordUniqueTrendEvent("profileViews", city, profileName);
        if (baseProfile.scheduled) recordUniqueTrendEvent("scheduleViews", city, profileName);
      }
      if (!isPrivatePreview) {
        recordLiveEvent("profile_view", { dancerName: profileName, city, source: "profile_modal" });
        if (baseProfile?.scheduled) {
          recordLiveEvent("schedule_view", { dancerName: profileName, city, source: "profile_modal" });
        }
      }
    }

    async function loadDirectoryGallery(profile, index) {
      const controller = new AbortController();
      modalGallery.directoryGallery = controller;
      modalGallery.parentElement.querySelector("[data-gallery-retry]")?.remove();
      const params = new URLSearchParams({ gallery: profile.id });
      if (profile.galleryVenueId) params.set("venue", profile.galleryVenueId);
      const current = () => modalGallery.directoryGallery === controller && !controller.signal.aborted
        && profileModal.dataset.publicDancerId === profile.id;
      try {
        const { gallery } = await fetchJson("/api/public/dancers/" + encodeURIComponent(profile.slug) + "?" + params, {
          cache: "no-store", signal: controller.signal, retries: PUBLIC_DISCOVERY_REQUEST_RETRIES
        });
        if (!current()) return;
        if (!gallery || gallery.id !== profile.id || (gallery.venueId || "") !== profile.galleryVenueId
          || gallery.primaryPhotoUrl !== profile.mainPhotoUrl) throw Object.assign(new Error("Profile changed"), { status: 404 });
        const viewerOpen = !profilePhotoViewer.hidden && profilePhotoViewer.dataset.publicDancerId === profile.id;
        const selectedId = viewerOpen && modalGallery.profilePhotoItems[Number(profilePhotoViewer.dataset.profilePhotoIndex || 0)]?.id;
        modalGallery.profilePhotoItems = profilePhotoGalleryItems({ ...profile, ...gallery }, index);
        modalGallery.profilePendingPhotoIds = null;
        const count = modalGallery.profilePhotoItems.length;
        modalGallery.profileVisiblePhotoCount = Math.min(count, PROFILE_MEDIA_PAGE_SIZE);
        renderProfileMediaLibrary();
        syncProfileMediaTabCounts(count, modalGallery.profileTvVideos.length);
        if (modalMediaTvTab.getAttribute("aria-busy") === "true" && !modalGallery.profileTvVideos.length) {
          modalMediaTvTab.setAttribute("aria-label", "Loading profile videos");
          modalMediaTvCount.textContent = "…";
        }
        if (viewerOpen) {
          const position = Math.max(0, modalGallery.profilePhotoItems.findIndex(item => item.id === selectedId));
          renderProfilePhotoViewerSlides();
          syncProfilePhotoViewerPosition(position);
          scrollProfilePhotoViewerTo(position, { instant: true });
          void loadPublicMediaLikes(modalGallery.profilePhotoItems.map(item => ({
            mediaType: "photo", mediaId: String(item.id || ""), likeCount: item.likeCount
          })));
        }
        if (modalGallery.pendingSharedMedia) openSharedProfileMedia(modalGallery.pendingSharedMedia);
        window.requestAnimationFrame(observeProfileMediaSentinel);
      } catch (error) {
        if (!current()) return;
        if (error.status === 404 || error.status === 403) {
          closeProfileModal();
          void loadLiveDiscovery(selectedCity(), { force: true });
          return;
        }
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "action-btn secondary";
        retry.dataset.galleryRetry = "";
        retry.textContent = "Photos couldn't load. Retry";
        retry.addEventListener("click", () => { if (current()) void loadDirectoryGallery(profile, index); }, { once: true });
        modalGallery.before(retry);
      }
    }

    function openProfileModal(profileReference, options = {}) {
      let city = citySelect.value;
      const isPrivatePreview = Boolean(options.preview);
      const profile = options.dashboardCard || findProfile(profileReference, { includePending: isPrivatePreview });
      if (!profile) return;
      modalGallery.pendingSharedMedia = null;
      modalGallery.directoryGallery?.abort();
      modalGallery.parentElement.querySelector("[data-gallery-retry]")?.remove();
      const internal = profile.internalRoster === true;
      modalGallery.shareVenueId = !internal && !isPrivatePreview ? profile.galleryVenueId || profile.venueId || "" : "";
      const staffProfile = internal && !profile.internalGuestProfile;
      const lastDancer = profileModal.dataset.publicDancerId;
      profileModal.dataset.profileLayout = "portrait-details";
      profileModal.querySelector(":scope > .internal-profile-request-status")?.remove();
      if (!options.fillCard) profileModal.querySelector(":scope > .profile-activity-metrics")?.remove();
      // Restore shared identity before replacing the previous profile's body.
      const previousPortraitInfo = !options.fillCard && profileModal.querySelector(":scope > .profile-portrait-info");
      if (previousPortraitInfo) {
        const identity = previousPortraitInfo.querySelector(".modal-identity");
        if (identity) profileModal.querySelector(".modal-identity-stack").prepend(identity);
        const avatar = previousPortraitInfo.querySelector(".profile-modal-avatar");
        if (avatar) profileModal.querySelector(".profile-modal-avatar-column").prepend(avatar);
        profileModal.querySelector(".profile-details-column").append(modalBody);
        previousPortraitInfo.remove();
      }
      // Dashboard previews retain the club identity but use MyDancr's palette.
      // Only guest Internal profiles inherit the club theme, including media overlays.
      profileModal.dataset.venueBrand = profile.dashboardProfile || staffProfile ? "" : profile.venueSlug || "";
      profileModal.dataset.analyticsDancerId = isPrivatePreview || internal ? "" : String(profile.id || "");
      profileModal.dataset.publicDancerId = isPrivatePreview || internal ? "" : String(profile.id || "");
      profileModal.removeAttribute("data-public-visibility-hidden");
      void Promise.all([loadPanelStyles(), loadShellStyles("profile")]).catch(error => showToast(error.message, { tone: "error" }));
      city = profileDiscoveryCity(profile, city);
      if (!options.fillCard) {
        profileModalReturnContext = captureProfileReturnContext(options.returnTo || "");
        profileModalReturnTarget = profileModalReturnContext?.surface || "";
        savedScrollY = window.scrollY;
      }
      // Framed profiles record their view when the host can actually reveal them.
      if (!internal && !profile.dashboardProfile) recordProfileOpen(profile, city, isPrivatePreview);
      const exactProfileIndex = discoveryMarket(city).dancers.findIndex((item) => (
        (profile.id && item.id === profile.id) ||
        (profile.slug && item.slug === profile.slug)
      ));
      const profileIndex = exactProfileIndex >= 0
        ? exactProfileIndex
        : discoveryMarket(city).dancers.findIndex((item) => item.name === profile.name);
      const isPending = profile.status === "Pending";
      const status = shiftStatus(profile);
      const modalIsWorkingNow = isWorkingTonight(profile, city);
      const modalHasUpcomingShift = false;
      const basePhoto = portraitClass(profileIndex);
      const visiblePhotoUrls = uploadedProfilePhotoUrls(profile, isPrivatePreview);
      const basePhotoUrl = visiblePhotoUrls[0] || (isPrivatePreview ? customPhotoUrl(profile, 0) : "");
      // Scoped avatars and their eventual fallback are resolved by the bridge.
      const avatarPhotoUrl = internal ? profile.avatarPhotoUrl || profile.openingAvatar || "" : publicAvatarPhotoUrl(profile) || basePhotoUrl;

      modalName.textContent = profile.name;
      // Start the responsive portrait before the gallery queues its thumbnails.
      setProfileMainPhoto(basePhotoUrl, profilePhotoSrcSet(profile, basePhotoUrl));
      document.getElementById("modalIdentityBadge").innerHTML = window.MydancrIdentityBadge?.markup(profile.identityVerified, true) || "";
      profileModal.querySelector(".profile-options")?.removeAttribute("open");
      modalGallery.dataset.profileMediaProfile = String(profile.id || "");
      modalGallery.dataset.profileSlug = String(profile.slug || "");
      const profileReportButton = document.getElementById("reportBtn");
      if (profileReportButton) {
        profileReportButton.dataset.profile = profile.name;
        profileReportButton.dataset.reportTargetLabel = profile.name;
        profileReportButton.dataset.reportDefaultLabel = "Report profile";
        prepareContentReportButton(
          profileReportButton,
          "dancer_profile",
          String(profile.id || ""),
          `Report ${profile.name} profile`
        );
      }
      modalStatus.textContent = isPending ? "Pending" : "";
      modalStatus.className = isPending ? "badge pending" : "badge modal-status-hidden";
      modalCity.textContent = city;
      modalCity.hidden = false;
      modalProfileMetrics.innerHTML = profileActivityMetricsMarkup(profile, city);
      modalName.closest(".profile-modal-name-row")?.setAttribute(
        "data-follower-label",
        modalProfileMetrics.querySelector("#modalFollowerLabel")?.textContent?.trim() || "Followers"
      );
      modalRank.className = "badge trend modal-rank";
      modalRank.innerHTML = "";
      modalRank.hidden = true;
      modalRank.setAttribute("aria-hidden", "true");
      modalRank.removeAttribute("aria-label");
      modalProfileAvatar.className = `profile-modal-avatar ${basePhoto}${avatarPhotoUrl ? " has-photo" : ""}`;
      modalProfileAvatar.dataset.workingNow = String(modalIsWorkingNow);
      profileModal.querySelector(".profile-featured-column").dataset.workingNow = String(modalIsWorkingNow);
      modalProfileAvatar.dataset.upcoming = String(modalHasUpcomingShift);
      modalProfileAvatarBorder.textContent = avatarPhotoUrl ? "" : profile.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
      if (avatarPhotoUrl) {
        const avatarImage = ((!internal || profile.publicCardPending) && responsiveCssImageSet(publicAvatarPhotoSrcSet(profile), 96)) || `url('${safeCssUrl(avatarPhotoUrl)}')`;
        // The dashboard's opening portrait belongs under the large photo only.
        const preview = profileAvatarPreview(options.sourceCard, profile);
        modalProfileAvatar.style.backgroundImage = preview && preview !== avatarImage
          ? `${avatarImage}, ${preview}` : avatarImage;
        modalProfileAvatar.style.setProperty(
          "--custom-photo-position",
          avatarPhotoPosition(
            profile.avatarPhotoFocalX ?? profile.mainPhotoFocalX,
            profile.avatarPhotoFocalY ?? profile.mainPhotoFocalY
          )
        );
      } else {
        modalProfileAvatar.style.removeProperty("background-image");
        modalProfileAvatar.style.removeProperty("--custom-photo-position");
      }
      modalProfileAvatar.setAttribute("aria-label", `${profile.name} profile photo`);
      initializeProfileMediaLibrary(profile, profileIndex, { preview: isPrivatePreview, fillCard: options.fillCard });
      if (profile.galleryDeferred && !internal && !isPrivatePreview) void loadDirectoryGallery(profile, profileIndex);
      const photoCount = modalGallery.profilePendingPhotoIds?.length || modalGallery.profilePhotoItems?.length || 0;
      syncProfileMediaTabCounts(photoCount, modalGallery.profileTvVideos.length);
      // Apply the main photo once, even if the first gallery item is pinned.
      setProfileMediaTab("photo", false);
      setModalPhoto(basePhoto, basePhotoUrl);

      modalMediaSocials.replaceChildren();
      modalMediaSocials.hidden = true;

      if (isPending && !isPrivatePreview) {
        modalBody.innerHTML = `
          <div class="lock-list">
            <div class="lock-row"><strong>Pending.</strong> Profile under review.</div>
            <div class="lock-row">Schedule locked.</div>
            <div class="lock-row">Gallery locked.</div>
          </div>
        `;
      } else {
        modalBody.innerHTML = profileModalGridMarkup(profile, { preview: isPrivatePreview, status, city });
        if (!isPrivatePreview && !internal) void hydrateProfileClubDealQr(profileModal);
        if (!profile.vipCardPending && !options.dashboardCard && !(internal && profile.internalVideos)) void loadProfileMyDancrTv(profile);
      }

      syncProfilePortraitDetails(options.fillCard);

      // A dashboard card is already the open homepage modal. Fill its existing
      // portrait and controls without replaying the entrance or moving focus.
      if (options.fillCard) {
        void refreshOpenProfileWorkingAlert();
        if (!internal && profile.shiftId) void refreshProfileGoingState(profile);
        return;
      }
      resetProfileModalScroll();
      profileBackdrop.classList.add("show");
      if (!options.dashboardCard) void refreshOpenProfileWorkingAlert();
      profileBackdrop.setAttribute("aria-hidden", "false");
      // Measure the visible card while the grid still has its scroll position.
      // Locking the page to one viewport can push lower rows off screen.
      globalThis.MyDancrDiscoveryMotion?.profile(profileBackdrop, options.sourceCard || null);
      focusProfileModalStart();
      syncOverlayScrollLock();
      if (lastDancer && profileModal.dataset.publicDancerId && lastDancer !== profileModal.dataset.publicDancerId) {
        window.MyDancrActionFeedback?.switchDancer?.(profileModal);
      }
      if (!isPending && !isPrivatePreview && !internal && profile.shiftId) {
        void refreshProfileGoingState(profile);
      }
    }

    // The avatar carries the selected crop and can finish loading after the shift changes.
    // Keep that same node and let the live label announce the status once.
    function syncProfilePortraitAvatar(portraitCopy) {
      const badge = portraitCopy.querySelector(":scope > .schedule-live")?.querySelector(".profile-schedule-primary");
      const host = badge
        || portraitCopy.querySelector(":scope > .schedule-empty")?.querySelector(".profile-empty-state")
        || portraitCopy.querySelector(".profile-portrait-person");
      if (host && modalProfileAvatar.parentElement !== host) host.prepend(modalProfileAvatar);
      modalProfileAvatar.ariaHidden = badge ? "true" : null;
    }

    function syncProfilePortraitDetails(fillCard = false) {
      if (profileModal.dataset.profileLayout !== "portrait-details") return;
      let portraitInfo = profileModal.querySelector(":scope > .profile-portrait-info");
      if (!portraitInfo) {
        portraitInfo = document.createElement("div");
        portraitInfo.className = "profile-portrait-info";
        const portraitCopy = document.createElement("div");
        portraitCopy.className = "profile-portrait-copy";
        const identity = profileModal.querySelector(".modal-identity");
        const person = document.createElement("div");
        person.className = "profile-portrait-person";
        if (identity) person.append(identity);
        portraitCopy.append(person);
        portraitInfo.append(portraitCopy);
        profileModal.append(portraitInfo);
      }
      const portraitCopy = portraitInfo.querySelector(".profile-portrait-copy");
      // Live profile updates arrive in the original containers. Replace the visible
      // sections in place so counts and requests stay current without reopening.
      const context = modalBody.querySelector(".profile-portrait-context");
      if (context) {
        const person = portraitCopy.querySelector(".profile-portrait-person");
        person.querySelector(".profile-portrait-context")?.remove();
        person.append(context);
      }
      for (const selector of [".profile-shift-card", ".profile-tonight-deal", ".internal-profile-request"]) {
        const next = modalBody.querySelector(selector);
        if (!next) continue;
        portraitCopy.querySelector(`:scope > ${selector}`)?.remove();
        portraitCopy.append(next);
      }
      syncProfilePortraitAvatar(portraitCopy);
      // Keep both table and VIP feedback in the row below the portrait.
      const requestStatus = portraitCopy.querySelector(".internal-profile-request-status");
      if (requestStatus) {
        profileModal.querySelector(":scope > .internal-profile-request-status")?.remove();
        profileModal.append(requestStatus);
      }
      const metrics = modalProfileMetrics.firstElementChild;
      if (metrics) {
        const current = profileModal.querySelector(":scope > .profile-activity-metrics");
        // Dashboard cards already have the matching Home or club stats row.
        // Update its live values without remounting the icons and labels.
        if (fillCard && current && current.className === metrics.className && current.children.length === metrics.children.length
          && [...metrics.children].every((cell, index) => cell.dataset.profileMetric === current.children[index].dataset.profileMetric)) {
          const values = current.querySelectorAll("dd, dt");
          metrics.querySelectorAll("dd, dt").forEach((node, index) => {
            if (values[index].textContent !== node.textContent) values[index].textContent = node.textContent;
          });
          metrics.remove();
        } else {
          current?.remove();
          profileModal.append(metrics);
        }
      }
      portraitCopy.append(modalBody);
    }

    let profileTvViewerMuted = false;
    let profileTvPlaybackFeedbackTimer = 0;

    function profileTvViewerScrollTarget(openingIndexValue, scrollTop, clientHeight, offsets = [], inset = 0, scrollHeight = Infinity) {
      const openingIndex = Number(openingIndexValue);
      if (openingIndexValue !== undefined && Number.isInteger(openingIndex)) {
        return { index: Math.max(0, openingIndex), locked: true };
      }
      if (offsets.length && scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 1) {
        return { index: offsets.length - 1, locked: false };
      }
      return {
        index: offsets.length ? profileMediaCardScrollIndex(scrollTop, offsets, inset)
          : Math.max(0, Math.round(Number(scrollTop || 0) / Math.max(1, Number(clientHeight || 0)))),
        locked: false
      };
    }

    function profileTvViewer() {
      let overlay = document.getElementById("profileTvViewer");
      if (overlay) return overlay;
      document.body.insertAdjacentHTML("beforeend", `
        <div class="profile-tv-viewer profile-media-card-feed" id="profileTvViewer" role="dialog" aria-modal="true" aria-label="MyDancr TV video" aria-hidden="true" hidden>
          <div class="profile-tv-viewer-shell">
            <div class="profile-tv-viewer-stage" id="profileTvViewerStage" aria-label="Dancer videos. Scroll up or down to change videos."></div>
            <span class="profile-tv-playback-feedback" id="profileTvPlaybackFeedback" aria-hidden="true"></span>
            <div class="profile-media-control-tools" role="group" aria-label="Video options">
              <details class="profile-media-control-options" data-compact-menu>
                <summary class="profile-media-control-overflow" aria-label="Video options" title="Video options"><span aria-hidden="true">•••</span></summary>
                <div class="profile-media-control-options-panel">
                  <button class="profile-tv-viewer-report" type="button" data-report-profile-tv aria-haspopup="dialog" aria-label="Report video">${actionIconMarkup("report")}<span>Report video</span></button>
                </div>
              </details>
            </div>
            <div class="profile-tv-viewer-footer">
              <div class="profile-tv-viewer-copy"></div>
              <div class="profile-tv-viewer-actions">
                <button class="profile-tv-viewer-state-control" type="button" data-toggle-profile-tv-sound aria-label="Turn sound on">${profileTvSoundIcon(true)}</button>
                <button class="profile-media-control-follow feed-card-action" type="button" data-profile-tv-follow data-feed-action="follow" data-icon-only-action="true" aria-label="Follow dancer" aria-pressed="false">${actionIconMarkup("personPlus")}</button>
                <button class="profile-tv-viewer-like" type="button" data-like-profile-tv aria-label="Like this profile video" aria-pressed="false">${actionIconMarkup("heart")}<span data-media-like-count>0</span></button>
                <button class="profile-tv-viewer-share" type="button" data-share-profile-tv aria-label="Share this profile video">${actionIconMarkup("share")}</button>
                <button class="profile-media-control-fullscreen" type="button" data-profile-tv-fullscreen aria-label="View videos full screen" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="profile-media-control-expand" d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/><path class="profile-media-control-collapse" d="M8 8H3V3M16 8h5V3M21 21v-5h-5M3 21v-5h5"/></svg></button>
              </div>
              <p class="profile-tv-viewer-status" id="profileTvViewerStatus" aria-live="polite"></p>
            </div>
          </div>
        </div>
      `);
      overlay = document.getElementById("profileTvViewer");
      const stage = document.getElementById("profileTvViewerStage");
      let scrollFrame = 0;

      overlay.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        if (!target.closest(".profile-media-control-options")) overlay.querySelector(".profile-media-control-options").open = false;
        if (target === overlay) {
          closeProfileTvViewer();
          return;
        }
        if (target.closest("[data-toggle-profile-tv-sound]")) {
          toggleProfileTvSound();
          return;
        }
        if (target.closest("[data-profile-tv-follow]")) {
          const button = target.closest("[data-profile-tv-follow]");
          if (requireCustomerAccountForProfileAction(button)) void saveProfileFollow(button);
          return;
        }
        if (target.closest("[data-profile-tv-fullscreen]")) {
          setProfileTvFullscreen(!overlay.classList.contains("is-media-fullscreen"));
          return;
        }
        if (target.closest("[data-like-profile-tv]")) {
          const videoId = overlay.dataset.videoId || "";
          if (videoId) void togglePublicMediaLike("video", videoId, document.getElementById("profileTvViewerStatus"));
          return;
        }
        if (target.closest("[data-report-profile-tv]")) {
          const reportButton = target.closest("[data-report-profile-tv]");
          openContentReportDialog({
            button: reportButton,
            status: document.getElementById("profileTvViewerStatus"),
            targetType: reportButton.dataset.reportTargetType,
            targetId: reportButton.dataset.reportTargetId,
            targetLabel: reportButton.dataset.reportTargetLabel,
            title: "Report video",
            quickReasons: true
          });
          return;
        }
        if (target.closest("[data-share-profile-tv]")) {
          void shareProfileTvVideo();
        }
      });

      overlay.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        const options = overlay.querySelector(".profile-media-control-options[open]");
        if (options) {
          event.preventDefault();
          event.stopPropagation();
          options.open = false;
          options.querySelector("summary").focus({ preventScroll: true });
        } else if (overlay.classList.contains("is-media-fullscreen")) {
          event.preventDefault();
          event.stopPropagation();
          setProfileTvFullscreen(false);
        }
      });

      stage.addEventListener("scroll", () => {
        window.cancelAnimationFrame(scrollFrame);
        scrollFrame = window.requestAnimationFrame(() => {
          scrollFrame = 0;
          if (overlay.hidden || stage.clientHeight <= 0) return;
          const target = profileTvViewerScrollTarget(
            overlay.dataset.openingVideoIndex,
            stage.scrollTop,
            stage.clientHeight,
            [...stage.querySelectorAll("[data-profile-tv-viewer-index]")].map((slide) => slide.offsetTop),
            profileMediaCardScrollInset(stage),
            stage.scrollHeight
          );
          if (target.locked) {
            scrollProfileTvViewerTo(target.index, { instant: true });
            return;
          }
          renderProfileTvViewerItem(target.index, { scroll: false });
        });
      }, { passive: true });
      stage.addEventListener("volumechange", syncProfileTvSoundControl, true);
      return overlay;
    }

    function profileTvScheduleLabel(item) {
      if (item.shift?.isActive) return "Working Now";
      if (!item.shift) return "No shift posted";
      const dateLabel = formatProfileTvShift(item.shift.startsAt, item.shift.timezone);
      return dateLabel ? `Upcoming · ${dateLabel}` : "Upcoming";
    }

    function formatProfileTvDuration(durationSeconds) {
      const totalSeconds = Math.max(0, Math.round(Number(durationSeconds) || 0));
      const minutes = Math.floor(totalSeconds / 60);
      return `${minutes}:${String(totalSeconds % 60).padStart(2, "0")}`;
    }

    function disposeProfileTvViewTracking(overlay) {
      overlay.profileTvViewCleanups?.forEach((dispose) => dispose());
      overlay.profileTvViewCleanups = [];
    }

    function renderProfileTvViewerSlides(overlay, videos, profileName) {
      const stage = document.getElementById("profileTvViewerStage");
      if (!stage) return;
      mountProfileMediaCardControls(overlay);
      mountProfileMediaCardHeader(overlay);
      disposeProfileTvViewTracking(overlay);
      stage.innerHTML = "";
      videos.forEach((item, index) => {
        const slide = document.createElement("section");
        slide.className = "profile-tv-viewer-slide";
        slide.dataset.profileTvViewerIndex = String(index);
        slide.setAttribute("aria-label", `${profileName} video ${index + 1} of ${videos.length}`);
        const video = document.createElement("video");
        video.className = "profile-tv-viewer-video";
        video.dataset.videoUrl = homeTvPlaybackVideoUrl(item);
        video.dataset.fullVideoUrl = String(item.videoUrl || "").trim();
        if (item.loadVideoUrl) video.profileLoadUrl = item.loadVideoUrl;
        video.loop = true;
        video.muted = profileTvViewerMuted;
        video.defaultMuted = profileTvViewerMuted;
        video.playsInline = true;
        video.preload = "none";
        video.setAttribute("controlslist", "nofullscreen noremoteplayback nodownload");
        video.setAttribute("disablepictureinpicture", "");
        const posterUrl = profileVideoPosterUrl(item);
        if (posterUrl && Math.abs(index - Number(overlay.dataset.videoIndex || 0)) <= 2) {
          video.poster = posterUrl;
        }
        video.addEventListener("loadedmetadata", () => {
          sizeProfileMediaCard(slide, video.videoWidth, video.videoHeight, "video");
        });
        video.addEventListener("loadeddata", () => {
          if (Number(overlay.dataset.videoIndex || 0) !== index) return;
          overlay.dataset.loadedVideoIndex = String(index);
          syncProfileTvVideoLoading(overlay, index);
        });
        video.addEventListener("emptied", () => { delete video.dataset.frameReady; });
        video.addEventListener("error", () => {
          if (fallbackPublicVideoSource(video) && !overlay.hidden
            && video === activeProfileTvViewerVideo() && document.visibilityState !== "hidden"
            && video.dataset.userPaused !== "true") void playProfileTvViewerVideo(video);
        });
        watchVideoPosterPresentation(video);
        slide.appendChild(video);
        const poster = document.createElement("img");
        poster.className = "profile-media-video-poster";
        poster.alt = "";
        poster.setAttribute("aria-hidden", "true");
        poster.loading = "eager";
        poster.decoding = "async";
        poster.addEventListener("load", () => {
          sizeProfileMediaCard(slide, poster.naturalWidth, poster.naturalHeight, "poster");
        });
        if (video.poster) poster.src = video.poster;
        slide.appendChild(poster);
        bindProfileMediaCardTap(slide, video, "video", item, () => {
          if (video === activeProfileTvViewerVideo()) toggleProfileTvPlayback();
          else renderProfileTvViewerItem(index, { scroll: false });
        });
        appendProfileMediaBackButton(slide, closeProfileTvViewer);
        const progress = document.createElement("div");
        progress.className = "profile-media-video-progress";
        slide.appendChild(progress);
        window.MyDancrMediaProgress.mount(video, progress);
        stage.appendChild(slide);
        overlay.profileTvViewCleanups.push(window.MyDancrVideoAutoplay.mount(video, {
          isActive: () => !overlay.hidden && video === activeProfileTvViewerVideo() && video.dataset.userPaused !== "true",
          play: () => playProfileTvViewerVideo(video),
        }));
        if (overlay.dataset.publicDancerId) {
          overlay.profileTvViewCleanups.push(window.MyDancrProfileVideoViews.mount(video, {
            videoId: item.id,
            isActive: () => !overlay.hidden && video === activeProfileTvViewerVideo(),
            getSessionId: dancrLiveSessionId,
            getAccessToken: () => authSession?.accessToken,
          }));
        }
      });
      mountProfileMediaCardHeader(overlay, stage);
    }

    function syncProfileTvVideoLoading(overlay, activeIndex) {
      const videos = Array.isArray(overlay?.profileTvVideos) ? overlay.profileTvVideos : [];
      const activeReady = overlay?.dataset.loadedVideoIndex === String(activeIndex);
      const allowNextWarmup = canWarmAdjacentVideo();
      overlay?.querySelectorAll(".profile-tv-viewer-video").forEach((video, index) => {
        const item = videos[index];
        const posterUrl = profileVideoPosterUrl(item);
        const poster = video.nextElementSibling;
        if (posterUrl && Math.abs(index - activeIndex) <= 2) {
          video.poster = posterUrl;
          if (poster?.getAttribute("src") !== posterUrl) poster?.setAttribute("src", posterUrl);
        } else {
          video.removeAttribute("poster");
          poster?.removeAttribute("src");
        }
        const mode = document.visibilityState === "hidden"
          ? index === activeIndex ? "retain" : "release"
          : videoBufferMode(index, activeIndex, allowNextWarmup, activeReady, video.hasAttribute("src"));
        applyVideoBufferMode(video, mode);
      });
    }

    function activeProfileTvViewerVideo() {
      const overlay = document.getElementById("profileTvViewer");
      const index = Math.max(0, Number(overlay?.dataset.videoIndex || 0));
      return overlay?.querySelector(`[data-profile-tv-viewer-index="${index}"] .profile-tv-viewer-video`) || null;
    }

    function scrollProfileTvViewerTo(index, options = {}) {
      const stage = document.getElementById("profileTvViewerStage");
      if (!stage) return false;
      const activeSlide = stage.querySelector(`[data-profile-tv-viewer-index="${index}"]`);
      stage.scrollTo({
        behavior: options.instant || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        top: index === 0 ? 0 : Math.max(0, activeSlide?.offsetTop ?? 0)
      });
      return true;
    }

    function settleProfileTvViewerOpening(overlay, index) {
      if (!overlay || overlay.hidden || overlay.dataset.openingVideoIndex !== String(index)) return;
      window.cancelAnimationFrame(Number(overlay.profileTvOpeningFrame || 0));
      let remainingFrames = 3;
      const settle = () => {
        if (overlay.hidden || overlay.dataset.openingVideoIndex !== String(index)) return;
        renderProfileTvViewerItem(index, { instant: true });
        scrollProfileTvViewerTo(index, { instant: true });
        if (remainingFrames > 0) {
          remainingFrames -= 1;
          overlay.profileTvOpeningFrame = window.requestAnimationFrame(settle);
          return;
        }
        overlay.profileTvOpeningFrame = 0;
        delete overlay.dataset.openingVideoIndex;
      };
      overlay.profileTvOpeningFrame = window.requestAnimationFrame(settle);
    }

    function renderProfileTvViewerItem(index, options = {}) {
      const overlay = document.getElementById("profileTvViewer");
      const videos = overlay?.profileTvVideos || [];
      const nextIndex = Math.min(Math.max(Number(index) || 0, 0), Math.max(0, videos.length - 1));
      const item = videos[nextIndex];
      if (!overlay || !item) return;
      const stage = document.getElementById("profileTvViewerStage");
      const currentIndex = Number(overlay.dataset.videoIndex || 0);
      if (currentIndex === nextIndex && options.scroll === false) return;
      if (currentIndex !== nextIndex) {
        clearProfileTvPlaybackFeedback();
        overlay.querySelector(".profile-media-control-options").open = false;
      }
      overlay.dataset.videoId = String(item.id || "");
      overlay.dataset.videoIndex = String(nextIndex);
      const activeSlide = stage?.querySelector(`[data-profile-tv-viewer-index="${nextIndex}"]`);
      const slideTopBefore = activeSlide?.offsetTop || 0;
      const scrollTopBefore = stage?.scrollTop || 0;
      mountProfileMediaCardControls(overlay, activeSlide);
      if (currentIndex !== nextIndex) delete overlay.dataset.loadedVideoIndex;
      document.getElementById("profileTvViewerStatus").textContent = "";
      preparePublicMediaLikeButton(
        overlay.querySelector("[data-like-profile-tv]"),
        "video",
        String(item.id || ""),
        item.likeCount
      );
      const reportButton = overlay.querySelector("[data-report-profile-tv]");
      if (reportButton) {
        reportButton.dataset.reportTargetLabel = `${overlay.dataset.profileName || "Dancer"} profile video ${nextIndex + 1}`;
        reportButton.dataset.reportDefaultLabel = "Report video";
      }
      prepareContentReportButton(
        reportButton,
        "tv_video",
        String(item.id || ""),
        "Report video"
      );
      const followButton = overlay.querySelector("[data-profile-tv-follow]");
      followButton.dataset.profile = overlay.dataset.publicDancerId || overlay.dataset.profileName;
      followButton.innerHTML = actionIconMarkup("personPlus");
      followButton.setAttribute("aria-label", `Follow ${overlay.dataset.profileName}`);
      followButton.setAttribute("aria-pressed", "false");
      const profile = findProfile(followButton.dataset.profile);
      renderProfileMediaIdentity(overlay.querySelector(".profile-tv-viewer-copy"), profile, overlay.dataset.profileName || "Dancer", closeProfileTvViewer);
      if (profile) syncHomeFeedActionButtons(profile, profile.city || citySelect.value);
      const viewerVideos = [...overlay.querySelectorAll(".profile-tv-viewer-video")];
      syncProfileTvVideoLoading(overlay, nextIndex);
      viewerVideos.forEach((video, videoIndex) => {
        if (videoIndex === nextIndex) {
          video.id = "profileTvViewerVideo";
        } else {
          video.removeAttribute("id");
        }
        video.muted = profileTvViewerMuted || video.dataset.autoplayMuted === "true";
        if (videoIndex !== nextIndex) {
          video.autoplay = false;
          video.removeAttribute("autoplay");
          video.pause();
          delete video.dataset.userPaused;
        }
      });
      if (options.scroll !== false && stage) {
        scrollProfileTvViewerTo(nextIndex, options);
      } else if (stage && activeSlide && activeSlide.offsetTop !== slideTopBefore) {
        // Moving the controls below a short video must not move that video on screen.
        stage.scrollTo({ top: scrollTopBefore + activeSlide.offsetTop - slideTopBefore, behavior: "instant" });
      }
      const video = activeProfileTvViewerVideo();
      if (video?.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        overlay.dataset.loadedVideoIndex = String(nextIndex);
        syncProfileTvVideoLoading(overlay, nextIndex);
      }
      document.body.classList.add("profile-tv-viewer-open");
      syncProfileTvSoundControl();
      if (video) void playProfileTvViewerVideo(video);
    }

    async function playProfileTvViewerVideo(video) {
      if (document.visibilityState === "hidden" || video !== activeProfileTvViewerVideo() || video.dataset.userPaused === "true") return;
      if (video.profileLoadUrl && !video.dataset.videoUrl) {
        const url = await video.profileLoadUrl();
        if (document.visibilityState === "hidden" || video !== activeProfileTvViewerVideo() || video.dataset.userPaused === "true" || video.dataset.videoUrl) return;
        const status = document.getElementById("profileTvViewerStatus");
        if (!url) {
          if (status) status.textContent = "Video couldn't load. Tap to retry.";
          return;
        }
        if (status) status.textContent = "";
        video.dataset.videoUrl = video.dataset.fullVideoUrl = url;
        attachDeferredVideoSource(video, "auto");
      }
      video.autoplay = true;
      video.setAttribute("autoplay", "");
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      if (video.dataset.autoplayMuted === "true") video.muted = true;
      video.defaultMuted = video.muted;
      if (video.muted) video.setAttribute("muted", "");
      try {
        await video.play();
        return;
      } catch (error) {
        if (error?.name === "AbortError" || video !== activeProfileTvViewerVideo()) return;
      }
      // iOS may deny sound-on autoplay for the newly scrolled-to element.
      if (!video.muted) {
        if (document.visibilityState === "hidden" || video.dataset.userPaused === "true") return;
        video.dataset.autoplayMuted = "true";
        video.muted = true;
        video.defaultMuted = true;
        video.setAttribute("muted", "");
        profileTvViewerMuted = true;
        syncProfileTvSoundControl();
        try { await video.play(); return; }
        catch (error) {
          if (error?.name === "AbortError" || video !== activeProfileTvViewerVideo()) return;
        }
      }
      if (video === activeProfileTvViewerVideo()) {
        document.getElementById("profileTvViewerStatus").textContent = "Tap the video to start it.";
      }
    }

    function showRelativeProfileTvVideo(direction) {
      const overlay = document.getElementById("profileTvViewer");
      const currentIndex = Number(overlay?.dataset.videoIndex || 0);
      renderProfileTvViewerItem(currentIndex + direction);
    }

    function openProfileTvViewer(item, profileName, videos, requestedIndex = null) {
      const overlay = profileTvViewer();
      overlay.dataset.venueBrand = profileModal.dataset.venueBrand || "";
      overlay.dataset.publicDancerId = profileModal.dataset.publicDancerId || "";
      overlay.removeAttribute("data-public-visibility-hidden");
      overlay.profileTvVideos = Array.isArray(videos) ? videos : [item];
      const parsedRequestedIndex = Number(requestedIndex);
      const matchingItemIndex = overlay.profileTvVideos.indexOf(item);
      const matchingIdIndex = overlay.profileTvVideos.findIndex((videoItem) => videoItem.id === item.id);
      const fallbackIndex = matchingItemIndex >= 0 ? matchingItemIndex : Math.max(0, matchingIdIndex);
      const initialIndex = requestedIndex !== null && Number.isInteger(parsedRequestedIndex)
        ? Math.min(Math.max(parsedRequestedIndex, 0), Math.max(0, overlay.profileTvVideos.length - 1))
        : fallbackIndex;
      overlay.profileTvReturnTarget = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
      overlay.dataset.videoIndex = String(initialIndex);
      delete overlay.dataset.loadedVideoIndex;
      overlay.dataset.openingVideoIndex = String(initialIndex);
      overlay.dataset.profileName = String(profileName || "Dancer");
      overlay.dataset.profileMediaHeading = `${profileName || "Dancer"} · Videos`;
      overlay.setAttribute("aria-label", `${profileName || "Dancer"} MyDancr TV video`);
      renderProfileTvViewerSlides(overlay, overlay.profileTvVideos, profileName || "Dancer");
      if (document.body.dataset.internalProfileAudience !== "staff") void loadPublicMediaLikes(overlay.profileTvVideos.map((videoItem) => ({
        mediaType: "video",
        mediaId: String(videoItem.id || ""),
        likeCount: videoItem.likeCount
      })));
      overlay.hidden = false;
      overlay.classList.add("show");
      overlay.setAttribute("aria-hidden", "false");
      document.body.classList.add("profile-tv-viewer-open");
      settleProfileTvViewerOpening(overlay, initialIndex);
      window.requestAnimationFrame(() => renderProfileTvViewerItem(initialIndex, { instant: true }));
      overlay.querySelector(`[data-profile-tv-viewer-index="${initialIndex}"] .profile-media-card-back`)?.focus({ preventScroll: true });
      syncOverlayScrollLock();
    }

    function closeProfileTvViewer() {
      const overlay = document.getElementById("profileTvViewer");
      if (!overlay || overlay.hidden) return;
      if (window.MyDancrActionFeedback?.closeMediaTransition?.(overlay, Number(overlay.dataset.videoIndex), closeProfileTvViewer)) return;
      const returnTarget = overlay.profileTvReturnTarget;
      disposeProfileTvViewTracking(overlay);
      disposeProfileMediaFullscreen(overlay);
      const stage = document.getElementById("profileTvViewerStage");
      stage?.querySelectorAll("video").forEach(releaseDeferredVideoSource);
      clearProfileTvPlaybackFeedback();
      overlay.classList.remove("is-media-fullscreen");
      overlay.querySelector(".profile-media-control-options").open = false;
      overlay.querySelector("[data-profile-tv-fullscreen]").setAttribute("aria-pressed", "false");
      overlay.querySelector("[data-profile-tv-fullscreen]").setAttribute("aria-label", "View videos full screen");
      overlay.classList.remove("show");
      overlay.hidden = true;
      overlay.setAttribute("aria-hidden", "true");
      overlay.profileTvVideos = [];
      overlay.profileTvReturnTarget = null;
      window.cancelAnimationFrame(Number(overlay.profileTvOpeningFrame || 0));
      overlay.profileTvOpeningFrame = 0;
      delete overlay.dataset.openingVideoIndex;
      delete overlay.dataset.loadedVideoIndex;
      mountProfileMediaCardControls(overlay);
      mountProfileMediaCardHeader(overlay);
      if (stage) stage.innerHTML = "";
      document.body.classList.remove("profile-tv-viewer-open");
      syncOverlayScrollLock();
      if (returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
    }

    function setProfileTvFullscreen(active) {
      const overlay = document.getElementById("profileTvViewer");
      if (!overlay || overlay.hidden) return;
      void profileMediaFullscreenController(overlay, () => {
        scrollProfileTvViewerTo(Number(overlay.dataset.videoIndex || 0), { instant: true });
      }).set(active);
    }

    function profileTvSoundIcon(muted) {
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 7 9H3v6h4l4 4V5Z"/><path d="${muted ? "m16 9 5 5m0-5-5 5" : "M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"}"/></svg>`;
    }

    function syncProfileTvSoundControl() {
      const video = activeProfileTvViewerVideo();
      const button = document.querySelector("[data-toggle-profile-tv-sound]");
      if (!button) return;
      const muted = Boolean(video?.muted);
      if (video) profileTvViewerMuted = muted;
      button.innerHTML = profileTvSoundIcon(muted);
      button.setAttribute("aria-label", muted ? "Turn sound on" : "Mute video");
      button.setAttribute("aria-pressed", String(!muted));
    }

    function toggleProfileTvSound() {
      const video = activeProfileTvViewerVideo();
      if (!video) return;
      profileTvViewerMuted = !video.muted;
      document.querySelectorAll(".profile-tv-viewer-video").forEach((viewerVideo) => {
        delete viewerVideo.dataset.autoplayMuted;
        viewerVideo.muted = profileTvViewerMuted;
      });
      if (video.paused && video.dataset.userPaused !== "true") void playProfileTvViewerVideo(video);
      syncProfileTvSoundControl();
    }

    function clearProfileTvPlaybackFeedback() {
      if (profileTvPlaybackFeedbackTimer) window.clearTimeout(profileTvPlaybackFeedbackTimer);
      profileTvPlaybackFeedbackTimer = 0;
      document.getElementById("profileTvPlaybackFeedback")?.classList.remove("show");
    }

    function showProfileTvPlaybackFeedback(paused) {
      const feedback = document.getElementById("profileTvPlaybackFeedback");
      if (!feedback) return;
      clearProfileTvPlaybackFeedback();
      feedback.innerHTML = modalVideoPlaybackIcon(paused);
      feedback.classList.add("show");
      profileTvPlaybackFeedbackTimer = window.setTimeout(() => {
        feedback.classList.remove("show");
        profileTvPlaybackFeedbackTimer = 0;
      }, 850);
    }

    function toggleProfileTvPlayback() {
      const video = activeProfileTvViewerVideo();
      if (!video) return;
      if (video.paused) {
        delete video.dataset.userPaused;
        showProfileTvPlaybackFeedback(false);
        if (video.profileLoadUrl && !video.dataset.videoUrl) {
          void playProfileTvViewerVideo(video);
          return;
        }
        void video.play().catch(() => {
          showProfileTvPlaybackFeedback(true);
          document.getElementById("profileTvViewerStatus").textContent = "Tap the video again to start it.";
        });
      } else {
        video.dataset.userPaused = "true";
        video.pause();
        showProfileTvPlaybackFeedback(true);
      }
    }

    async function shareProfileTvVideo() {
      const overlay = document.getElementById("profileTvViewer");
      const videoId = overlay?.dataset.videoId || "";
      const profileName = overlay?.dataset.profileName || "Dancer";
      const status = document.getElementById("profileTvViewerStatus");
      if (!videoId) return;
      const restore = navigator.share ? window.MyDancrActionFeedback?.captureMediaPosition?.(status) : null;
      const url = new URL(`/tv/${encodeURIComponent(videoId)}`, window.location.origin).toString();
      try {
        if (navigator.share) {
          await navigator.share({
            title: `${profileName} on MyDancr TV`,
            text: `Watch ${profileName} on MyDancr TV.`,
            url
          });
          void recordPublicEngagementShare("video", videoId);
          if (status) status.textContent = "Video shared.";
        } else {
          const copied = await copyText(url, "Video link copied");
          if (!copied) return;
          void recordPublicEngagementShare("video", videoId);
          if (status) status.textContent = "Video link copied.";
        }
      } catch (error) {
        if (error?.name === "AbortError") return;
        if (status) status.textContent = "Unable to share this video.";
      } finally {
        restore?.();
      }
    }

    function publicProfileForNavigation(reference, city = citySelect.value) {
      const normalizedReference = String(reference || "").trim();
      if (!normalizedReference) return null;
      return findDirectoryProfile(discoveryMarket(city)?.dancers || [], normalizedReference);
    }

    function pruneProfileNavigationPrefetchCache(now = Date.now()) {
      profileNavigationPrefetchCache.forEach((entry, key) => {
        if (!entry || entry.expiresAt <= now) profileNavigationPrefetchCache.delete(key);
      });
      while (profileNavigationPrefetchCache.size >= PROFILE_NAVIGATION_PREFETCH_LIMIT) {
        const oldestKey = profileNavigationPrefetchCache.keys().next().value;
        if (!oldestKey) break;
        profileNavigationPrefetchCache.delete(oldestKey);
      }
    }

    function requestProfileTvPayload(profile, city = citySelect.value) {
      if (profile?.internalRoster) return profile.internalVideosRequest || Promise.resolve({ ok: true, videos: profile.internalVideos || [] });
      if (!profile?.id || !/^[0-9a-f-]{36}$/i.test(profile.id)) return Promise.resolve(null);
      const now = Date.now();
      const key = `${city}:${profile.id}:${profile.venueId || ""}`;
      const cached = profileNavigationPrefetchCache.get(key);
      if (cached?.expiresAt > now) return cached.promise;
      pruneProfileNavigationPrefetchCache(now);
      const params = new URLSearchParams({
        city,
        dancer: profile.id,
        limit: String(MAX_DANCER_PROFILE_VIDEOS)
      });
      if (profile.venueId) params.set("venue", profile.venueId);
      const promise = fetchJson(`/api/public/tv?${params.toString()}`, {
        retries: PUBLIC_DISCOVERY_REQUEST_RETRIES
      })
        .then((payload) => payload?.ok ? payload : null)
        .catch(() => null);
      profileNavigationPrefetchCache.set(key, {
        expiresAt: now + PROFILE_NAVIGATION_PREFETCH_TTL_MS,
        promise
      });
      void promise.then((payload) => {
        if (payload || profileNavigationPrefetchCache.get(key)?.promise !== promise) return;
        profileNavigationPrefetchCache.delete(key);
      });
      return promise;
    }

    function prefetchProfileNavigation(reference, city = citySelect.value) {
      if (!canWarmAdjacentVideo()) return;
      const profile = publicProfileForNavigation(reference, city);
      if (!profile) return;
      void loadShellStyles("profile").catch(() => {});
      void requestProfileTvPayload(profile, city);
    }

    function prefetchProfileNavigationFromElement(element) {
      if (!(element instanceof Element)) return;
      const target = element.closest(
        "[data-profile-reference], [data-grid-profile-action], .venue-shift-row, .home-tv-feed-dancer, .dancer-card[data-profile], [data-venue-dashboard-dancer-profile]"
      );
      if (!target) return;
      const reference = target.dataset.profileReference ||
        target.dataset.gridProfileAction ||
        target.dataset.venueDashboardDancerProfile ||
        target.dataset.profile ||
        "";
      const city = target.dataset.profileCity || target.dataset.venueDashboardDancerCity || citySelect.value;
      prefetchProfileNavigation(reference, city);
    }

    async function loadProfileMyDancrTv(profile) {
      if (!profile?.id || !/^[0-9a-f-]{36}$/i.test(profile.id)) return;
      const requestProfileId = profile.id;
      const requestCity = citySelect.value;
      const requestToken = {};
      modalGallery.profileTvLoadRequest = requestToken;
      modalGallery.dataset.profileMediaProfile = requestProfileId;
      modalGallery.parentElement.querySelector("[data-profile-tv-retry]")?.remove();
      modalMediaTvTab.setAttribute("aria-busy", "true");
      modalMediaTvTab.setAttribute("aria-label", "Loading profile videos");
      if (!modalGallery.profileTvVideos?.length) modalMediaTvCount.textContent = "…";
      modalGallery.profileTvProfileName = profile.name || "Dancer";
      try {
        const payload = await requestProfileTvPayload(profile, requestCity);
        if (
          modalGallery.dataset.profileMediaProfile !== requestProfileId ||
          modalGallery.profileTvLoadRequest !== requestToken
        ) return;
        if (!payload?.ok || !Array.isArray(payload.videos)) throw new Error("Unable to load profile videos.");
        const videos = payload.videos.slice(0, MAX_DANCER_PROFILE_VIDEOS);
        modalGallery.profileTvVideos = videos;
        modalGallery.profileVisibleVideoCount = Math.min(videos.length, Math.max(PROFILE_MEDIA_PAGE_SIZE, modalGallery.profileVisibleVideoCount || 0));
        renderProfileMediaLibrary();
        const photoCount = modalGallery.profilePendingPhotoIds?.length || modalGallery.profilePhotoItems?.length || 0;
        syncProfileMediaTabCounts(photoCount, videos.length);
        window.requestAnimationFrame(observeProfileMediaSentinel);
      } catch {
        if (modalGallery.dataset.profileMediaProfile !== requestProfileId || modalGallery.profileTvLoadRequest !== requestToken) return;
        modalGallery.profileTvVideos = [];
        modalGallery.profileVisibleVideoCount = 0;
        renderProfileMediaLibrary();
        syncProfileMediaTabCounts(modalGallery.profilePendingPhotoIds?.length || modalGallery.profilePhotoItems?.length || 0, 0);
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "action-btn secondary";
        retry.dataset.profileTvRetry = "";
        retry.textContent = "Videos couldn't load. Retry";
        retry.addEventListener("click", () => { void loadProfileMyDancrTv(profile); }, { once: true });
        modalGallery.before(retry);
      } finally {
        if (modalGallery.dataset.profileMediaProfile === requestProfileId && modalGallery.profileTvLoadRequest === requestToken) {
          modalMediaTvTab.removeAttribute("aria-busy");
        }
      }
    }

    function formatProfileTvShift(startsAt, timeZone) {
      const date = new Date(startsAt);
      if (!Number.isFinite(date.getTime())) return "";
      const options = {
        weekday: "short",
        month: "short",
        day: "numeric",
        ...(timeZone ? { timeZone } : {})
      };
      try {
        return new Intl.DateTimeFormat(undefined, options).format(date);
      } catch {
        delete options.timeZone;
        return new Intl.DateTimeFormat(undefined, options).format(date);
      }
    }

    function clearProfileDeepLink() {
      const url = new URL(window.location.href);
      if (!url.searchParams.has("profile")) return;
      url.searchParams.delete("profile");
      url.searchParams.delete("media");
      url.searchParams.delete("mediaIndex");
      url.searchParams.delete("photoId");
      const search = url.searchParams.toString();
      window.history.replaceState(
        {},
        document.title,
        `${url.pathname}${search ? `?${search}` : ""}${url.hash}`
      );
    }

    function closeProfileModal() {
      modalGallery.directoryGallery?.abort();
      delete profileModal.tvDancer;
      closeInternalProfileFrame();
      profileMediaObserver?.disconnect();
      profileMediaObserver = null;
      window.cancelAnimationFrame(profileMediaObserverScrollFrame);
      profileMediaObserverScrollFrame = 0;
      modalImage?.querySelector("video")?.pause();
      clearModalVideoPreview();
      [
        closeProfileTvViewer,
        closeProfilePhotoViewer,
        () => closeDealPassOverlay(false),
        closeProfileShareChoice,
        closeQrPopovers
      ].forEach((closeOverlay) => {
        try {
          closeOverlay();
        } catch (error) {
          console.warn("Profile overlay cleanup failed", error);
        }
      });
      const returnContext = profileModalReturnContext || captureProfileReturnContext(profileModalReturnTarget);
      profileModalReturnTarget = "";
      profileModalReturnContext = null;
      globalThis.MyDancrDiscoveryMotion?.profile(profileBackdrop);
      profileBackdrop.classList.remove("show");
      profileBackdrop.setAttribute("aria-hidden", "true");
      clearProfileDeepLink();
      const restoredReturnContext = restoreProfileReturnContext(returnContext);
      if (!restoredReturnContext) {
        syncOverlayScrollLock();
        window.scrollTo(0, savedScrollY);
      }
    }

    function syncOverlayScrollLock() {
      const profileFullViewOpen = profileBackdrop.classList.contains("show");
      const profileFullViewWasOpen = document.body.classList.contains("profile-full-view-open");
      const overlayOpen = !!document.querySelector(".page-panel.show, .modal-backdrop.show, .profile-tv-viewer.show, .profile-photo-viewer:not([hidden]), .deal-pass-overlay.show, .profile-qr-overlay.show, .account-required-popover:not([hidden])");
      const dealPassOverlayOpen = !!document.querySelector(".deal-pass-overlay.show");
      const dashboardOverlayOpen = !!document.querySelector(
        "#customerDashboard.show, #dancerDashboard.show, #venueDashboard.show, #adminDashboard.show"
      );
      const accountCreationOverlayOpen =
        dancerSignupPage.classList.contains("show") ||
        stripeCheckoutPage.classList.contains("show");
      const customerAuthOverlayOpen =
        authPage.classList.contains("show") &&
        !document.getElementById("authForm").hidden;
      const venueAuthOverlayOpen =
        authPage.classList.contains("show") &&
        !document.getElementById("venueLoginForm").hidden;
      const venueRequestOverlayOpen =
        authPage.classList.contains("show") &&
        !document.getElementById("venueRequestForm").hidden;
      const accountSurfaceOpen =
        dashboardOverlayOpen ||
        accountCreationOverlayOpen ||
        authPage.classList.contains("show");
      if (dealPassOverlayOpen) document.body.classList.add("deal-pass-overlay-open");
      document.body.classList.toggle("overlay-open", overlayOpen);
      if (!dealPassOverlayOpen) document.body.classList.remove("deal-pass-overlay-open");
      document.documentElement.classList.toggle("deal-pass-overlay-open", dealPassOverlayOpen);
      document.body.classList.toggle("dashboard-overlay-open", dashboardOverlayOpen);
      document.body.classList.toggle("account-creation-overlay-open", accountCreationOverlayOpen);
      document.body.classList.toggle("customer-auth-overlay-open", customerAuthOverlayOpen);
      document.body.classList.toggle("dancer-auth-overlay-open", false);
      document.body.classList.toggle("venue-auth-overlay-open", venueAuthOverlayOpen);
      if (venueRequestOverlayOpen) document.body.classList.add("venue-auth-overlay-open");
      document.body.classList.toggle("account-surface-open", accountSurfaceOpen);
      document.body.classList.toggle("profile-full-view-open", profileFullViewOpen);
      if (profileFullViewOpen && !profileFullViewWasOpen) suspendPageVideoPlayback();
      else if (!profileFullViewOpen && profileFullViewWasOpen) resumePageVideoPlayback();
      syncProfileDestinationNavigation();
    }

    function syncProfileDestinationNavigation() {
      if (!discoveryTabs || !discoveryTabsHomeParent) return;
      const shouldClearProfileStack =
        profileBackdrop.classList.contains("show") &&
        window.matchMedia("(max-width: 720px)").matches;
      if (shouldClearProfileStack) {
        if (discoveryTabs.parentNode !== profileBackdrop.parentNode) {
          profileBackdrop.parentNode?.insertBefore(discoveryTabs, profileBackdrop);
        }
        return;
      }
      if (discoveryTabs.parentNode !== discoveryTabsHomeParent) {
        discoveryTabsHomeParent.insertBefore(discoveryTabs, discoveryTabsHomeNextSibling);
      }
    }

    window.addEventListener("resize", syncProfileDestinationNavigation, { passive: true });

    let authViewportFrame = 0;
    let authViewportRevealField = false;

    function usesSoftKeyboardAuthLayout() {
      return window.matchMedia("(max-width: 720px), (hover: none) and (pointer: coarse)").matches;
    }

    function blurFocusedAuthField() {
      const activeElement = document.activeElement;
      if (
        activeElement instanceof HTMLElement &&
        authPage.contains(activeElement) &&
        activeElement.matches("input, textarea, select")
      ) {
        activeElement.blur();
      }
    }

    function syncAuthVisualViewport(revealField = false) {
      if (!authPage.classList.contains("show")) return;
      const viewport = window.visualViewport;
      const viewportHeight = Math.max(1, Math.round(viewport?.height || window.innerHeight));
      const viewportTop = Math.max(0, Math.round(viewport?.offsetTop || 0));
      authPage.style.setProperty("--dancr-auth-viewport-height", `${viewportHeight}px`);
      authPage.style.setProperty("--dancr-auth-viewport-top", `${viewportTop}px`);

      const activeElement = document.activeElement;
      if (
        revealField && usesSoftKeyboardAuthLayout() &&
        activeElement instanceof HTMLElement &&
        authPage.contains(activeElement) &&
        activeElement.matches("input, textarea, select")
      ) {
        // Scroll only the sheet. scrollIntoView can also pan Safari's viewport,
        // and calling it on viewport scroll keeps pulling users back to the input.
        const field = activeElement.getBoundingClientRect();
        const sheet = authPage.getBoundingClientRect();
        const visibleTop = sheet.top + 12;
        const visibleBottom = sheet.top + authPage.clientHeight - 12;
        const delta = field.top < visibleTop || field.height > visibleBottom - visibleTop
          ? field.top - visibleTop
          : Math.max(0, field.bottom - visibleBottom);
        if (delta) authPage.scrollTop += delta;
      }
    }

    function queueAuthVisualViewportSync(revealField = false) {
      authViewportRevealField ||= revealField === true;
      if (authViewportFrame) return;
      authViewportFrame = window.requestAnimationFrame(() => {
        authViewportFrame = 0;
        const reveal = authViewportRevealField;
        authViewportRevealField = false;
        syncAuthVisualViewport(reveal);
      });
    }

    function resetAuthViewport() {
      blurFocusedAuthField();
      authPage.scrollTo({ top: 0, behavior: "auto" });
      queueAuthVisualViewportSync();
    }

    function focusAuthFieldWhenKeyboardSafe(fieldId, delay = 60) {
      window.setTimeout(() => {
        if (!authPage.classList.contains("show")) return;
        if (usesSoftKeyboardAuthLayout()) {
          resetAuthViewport();
          const activeTabId = authEntryMode === "create"
            ? (document.getElementById("authOverview").hidden ? "authPageTitle" : "authCreateTab")
            : "authSignInTab";
          document.getElementById(activeTabId)?.focus({ preventScroll: true });
          return;
        }
        document.getElementById(fieldId)?.focus({ preventScroll: true });
      }, delay);
    }

    window.visualViewport?.addEventListener("resize", () => queueAuthVisualViewportSync(true), { passive: true });
    window.visualViewport?.addEventListener("scroll", queueAuthVisualViewportSync, { passive: true });
    window.addEventListener("resize", () => queueAuthVisualViewportSync(true), { passive: true });
    window.addEventListener("orientationchange", () => queueAuthVisualViewportSync(true), { passive: true });
    authPage.addEventListener("focusin", (event) => {
      if (!event.target.matches?.("input, textarea, select")) return;
      window.setTimeout(() => queueAuthVisualViewportSync(true), 80);
    });

    function openAuthPage() {
      authPage.classList.add("show");
      authPage.setAttribute("aria-hidden", "false");
      authPage.scrollTo({ top: 0, behavior: "auto" });
      queueAuthVisualViewportSync();
      syncOverlayScrollLock();
    }

    function clearAuthFields(scope = "all") {
      const clearValue = (id, value = "") => {
        const input = document.getElementById(id);
        if (input) input.value = value;
      };

      if (scope === "all" || scope === "customer") {
        document.getElementById("authForm").reset();
        clearValue("customerEmail");
        const emailOptIn = document.getElementById("customerEmailOptIn");
        if (emailOptIn) emailOptIn.checked = false;
        document.getElementById("customerFollowEmailOptIn").checked = false;
        clearValue("customerPassword");
        clearValue("customerConfirmPassword");
        stopConfirmationResendCooldown(document.getElementById("authSubmit"), authMode === "signup" ? "Create guest account" : "Sign in");
        setCustomerAuthStatus("");
      }

      if (scope === "all" || scope === "venue") {
        document.getElementById("venueLoginForm").reset();
        clearValue("venueSignupCode");
        clearValue("venueLoginEmail");
        clearValue("venueLoginPassword");
        clearValue("venueConfirmPassword");
        verifiedVenueSignupCode = "";
        verifiedVenueSignupPreview = null;
        const preview = document.getElementById("venueAccessPreview");
        const codeStatus = document.getElementById("venueCodeStatus");
        if (preview) preview.hidden = true;
        if (codeStatus) {
          codeStatus.hidden = true;
          codeStatus.textContent = "";
        }
        const signupSubmit = document.getElementById("venueJoinNowBtn");
        if (signupSubmit) signupSubmit.textContent = "Create club account";
        setVenueAuthStatus("");
        const requestForm = document.getElementById("venueRequestForm");
        if (requestForm) requestForm.reset();
        const requestSubmit = document.getElementById("venueRequestSubmit");
        if (requestSubmit) {
          requestSubmit.disabled = false;
          requestSubmit.classList.remove("is-submitted");
          requestSubmit.textContent = "Send club request";
        }
        authPage.classList.remove("venue-request-succeeded");
        setVenueRequestStatus("");
      }

      document.querySelectorAll("[data-password-toggle]").forEach((button) => {
        const input = document.getElementById(button.dataset.passwordToggle);
        if (input) input.type = "password";
        button.classList.remove("is-visible");
        button.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-label", "Show password");
      });
      updatePasswordRequirements();
    }

    function setVenueAuthStatus(message = "") {
      const status = document.getElementById("venueAuthStatus");
      if (!status) return;
      status.textContent = message;
      status.hidden = !message;
    }

    function setVenueCodeStatus(message = "") {
      const status = document.getElementById("venueCodeStatus");
      if (!status) return;
      status.textContent = message;
      status.hidden = !message;
    }

    function setVenueRequestStatus(message = "") {
      const status = document.getElementById("venueRequestStatus");
      if (!status) return;
      status.textContent = message;
      status.hidden = !message;
    }
