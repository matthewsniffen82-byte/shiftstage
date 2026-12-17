
    modalVideoSound?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const video = activeModalVideo();
      if (!video) return;
      video.muted = !video.muted;
      syncModalVideoControls();
      setModalVideoControlsVisible(true, { autoHide: true });
    });
    modalVideoProgress?.addEventListener("input", (event) => {
      event.stopPropagation();
      const video = activeModalVideo();
      const requestedTime = Number(event.currentTarget.value);
      if (!video || !Number.isFinite(requestedTime)) return;
      const duration = Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : Number(event.currentTarget.max) || 0;
      video.currentTime = Math.min(Math.max(0, requestedTime), Math.max(0, duration));
      syncModalVideoControls();
      setModalVideoControlsVisible(true, { autoHide: true });
    });
    modalVideoControls?.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      setModalVideoControlsVisible(true);
    });
    modalVideoControls?.addEventListener("pointerup", () => {
      setModalVideoControlsVisible(true, { autoHide: true });
    });

    profilePhotoViewerImage?.addEventListener("scroll", () => {
      window.cancelAnimationFrame(profilePhotoViewerScrollFrame);
      profilePhotoViewerScrollFrame = window.requestAnimationFrame(() => {
        profilePhotoViewerScrollFrame = 0;
        if (profilePhotoViewer.hidden || profilePhotoViewerImage.clientHeight <= 0) return;
        const activePhotoIndex = profilePhotoCardScrollIndex(
          profilePhotoViewerImage.scrollTop + profileMediaCardScrollInset(profilePhotoViewerImage),
          [...profilePhotoViewerImage.querySelectorAll("[data-profile-photo-viewer-index]")].map((slide) => slide.offsetTop),
          profilePhotoViewerImage.clientHeight,
          profilePhotoViewerImage.scrollHeight
        );
        syncProfilePhotoViewerPosition(activePhotoIndex);
      });
    }, { passive: true });

    function openSelectedModalMediaViewer() {
      if (modalImage.dataset.activeMediaType !== "video") return false;
      const videos = Array.isArray(modalGallery.profileTvVideos) ? modalGallery.profileTvVideos : [];
      const videoIndex = Number(modalImage.dataset.activeVideoIndex);
      const item = videos[videoIndex];
      if (!item) return false;
      openProfileTvViewer(item, modalGallery.profileTvProfileName || "Dancer", videos, videoIndex);
      return true;
    }

    modalMediaExpand?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openSelectedModalMediaViewer();
    });
    function openProfileMainPhoto() {
      const mainPhotoIndex = (modalGallery.profilePhotoItems || []).findIndex(
        (photo) => photo.photoUrl === modalImage.dataset.mainPhotoUrl
      );
      if (mainPhotoIndex >= 0) openPhotoViewerFromElement(modalImage, mainPhotoIndex);
    }

    modalImage?.addEventListener("click", () => openProfileMainPhoto());
    modalImage?.addEventListener("keydown", (event) => {
      if (event.target !== modalImage) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openProfileMainPhoto();
      }
    });
    profilePhotoViewerImage?.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      moveModalPhoto(event.key === "ArrowDown" ? 1 : -1, { syncViewer: true });
    });
    profilePhotoViewer?.addEventListener("click", (event) => {
      const selected = event.target.closest(".profile-media-control-options");
      profilePhotoViewer.querySelectorAll(".profile-media-control-options[open]").forEach((menu) => { if (menu !== selected) menu.open = false; });
    });
    profilePhotoViewer?.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const options = profilePhotoViewer.querySelector(".profile-media-control-options[open]");
      if (options) {
        event.preventDefault();
        event.stopPropagation();
        options.open = false;
        options.querySelector("summary").focus({ preventScroll: true });
      } else if (profilePhotoViewer.classList.contains("is-media-fullscreen")) {
        event.preventDefault();
        event.stopPropagation();
        setProfilePhotoFullscreen(false);
      }
    });

    function confirmedFollowerCount(data, errorMessage) {
      const count = Number(data?.followerCount);
      if (!Number.isSafeInteger(count) || count < 0) throw new Error(errorMessage);
      return count;
    }

    function confirmedNotificationCount(data, errorMessage) {
      const count = Number(data?.notificationCount);
      if (!Number.isSafeInteger(count) || count < 0) throw new Error(errorMessage);
      return count;
    }

    function profileFollowSnapshot(profile, city) {
      return {
        following: isFollowingProfile(city, profile.id || profile.name),
        notificationsEnabled: isNotificationOn(city, profile.id || profile.name),
        followerCount: followerNumber(profile, city),
        notificationCount: notificationNumber(profile, city)
      };
    }

    function syncHomeFeedActionButtons(profile, city, feedback = null) {
      document.querySelectorAll(".feed-card-action[data-profile]").forEach((button) => {
        if (button.dataset.profile !== profile.name && button.dataset.profile !== profile.id) return;
        const action = button.dataset.feedAction;
        if (action === "follow") {
          const active = feedback ? feedback.following : button.dataset.homeTvVideoId
            ? followedDancerIds.has(profile.id) : isFollowingProfile(city, profile.id || profile.name);
          // Keep a drawing check mounted while the server syncs the same state.
          const keepCheck = active && button.querySelector?.('[data-action-icon="check"]');
          button.classList.toggle("is-active", active);
          button.setAttribute("aria-pressed", String(active));
          if (button.dataset.iconOnlyAction === "true") {
            const label = active ? `Following ${profile.name}` : `Follow ${profile.name}`;
            if (!keepCheck) button.innerHTML = actionIconMarkup(active ? "check" : "personPlus");
            button.setAttribute("aria-label", label);
            button.title = label;
          } else if (!keepCheck) {
            button.innerHTML = actionButtonLabel(active ? "check" : "personPlus", active ? "Following" : "Follow");
          }
          return;
        }
        if (action === "notify") {
          const active = feedback ? feedback.notificationsEnabled : isNotificationOn(city, profile.id || profile.name);
          button.classList.toggle("is-active", active);
          button.setAttribute("aria-pressed", String(active));
          button.innerHTML = actionButtonLabel(active ? "check" : "bell", active ? "Notifications On" : "Notify");
          return;
        }
        if (action === "going") {
          const active = !!goingTonightSavedByProfile[profile.shiftId || profile.id || profile.name];
          button.classList.toggle("is-active", active);
          button.setAttribute("aria-pressed", String(active));
          const markup = homeFeedGoingActionMarkup(profile, active);
          if (button.innerHTML !== markup) button.innerHTML = markup;
        }
      });
    }

    function syncOpenProfileFollowButton(feedback = null) {
      void refreshOpenProfileWorkingAlert();
      const followButton = document.getElementById("followBtn");
      if (!followButton) return;
      const following = feedback && (followButton.dataset.profile === feedback.profile.name || followButton.dataset.profile === feedback.profile.id)
        ? feedback.following : isFollowingProfile(selectedCity(), followButton.dataset.profile);
      if (!following || !followButton.querySelector?.('[data-action-icon="check"]')) {
        followButton.innerHTML = profileActionButtonMarkup(following ? "check" : "personPlus", following ? "Following" : "Follow");
      }
      followButton.classList.toggle("is-following", following);
      followButton.setAttribute("aria-pressed", String(following));
    }

    function applyProfileFollowState(profile, city, state) {
      const following = state?.following === true;
      const notificationsEnabled = following && state?.notificationsEnabled === true;
      profile.followerCount = Math.max(0, Number(state?.followerCount) || 0);
      profile.notificationCount = Math.max(0, Number(state?.notificationCount) || 0);
      // A TV dancer can be outside the city or the loaded directory page.
      // Key those changes by ID, including when two stage names match.
      setProfileFollowed(city, profile.name, following, profile.id);
      if (notificationsEnabled) enableProfileNotifications(city, profile.id || profile.name);
      else disableProfileNotifications(city, profile.id || profile.name);

      syncOpenProfileFollowButton();

      const openReference = document.getElementById("followBtn")?.dataset.profile;
      if (openReference && openReference !== profile.id && openReference !== profile.name) {
        syncHomeFeedActionButtons(profile, city);
        return { following, notificationsEnabled };
      }
      const followerCountEl = document.getElementById("modalFollowerCount");
      const followerCount = followerNumber(profile, city);
      if (followerCountEl) followerCountEl.textContent = followerCount.toLocaleString();
      const followerLabelEl = document.getElementById("modalFollowerLabel");
      const followerLabel = followerCount === 1 ? "Follower" : "Followers";
      if (followerLabelEl) followerLabelEl.textContent = followerLabel;
      modalName.closest(".profile-modal-name-row")?.setAttribute("data-follower-label", followerLabel);
      syncHomeFeedActionButtons(profile, city);
      return { following, notificationsEnabled };
    }

    function applyConfirmedProfileFollow(profile, city, data) {
      if (typeof data?.following !== "boolean") throw new Error("Could not confirm follow status.");
      const state = applyProfileFollowState(profile, city, {
        following: data?.following === true,
        notificationsEnabled: data?.notificationsEnabled === true,
        followerCount: confirmedFollowerCount(
          data,
          "The preference was saved, but the follower count could not be confirmed."
        ),
        notificationCount: confirmedNotificationCount(
          data,
          "The preference was saved, but the notification count could not be confirmed."
        )
      });
      if (document.getElementById("homeTvFeeds")) homeTvFeeds.followsChanged();
      return state;
    }

    const pendingProfileFollows = new Set();

    async function saveProfileFollow(actionButton, restoreAlerts) {
      if (actionButton.disabled) return;
      const profileName = actionButton.dataset.profile;
      let city = citySelect.value;
      const tvDancer = actionButton.dataset.homeTvVideoId && homeTvFeedVideos.find(item =>
        item.id === actionButton.dataset.homeTvVideoId && item.dancer?.id === profileName)?.dancer;
      const profile = findProfile(profileName) || (tvDancer && { id: tvDancer.id, name: tvDancer.stageName, city: tvDancer.city });
      if (!profile?.id) {
        showToast("This dancer profile is not available to follow.", { tone: "error" });
        return;
      }

      city = profile.city || city;
      if (pendingProfileFollows.has(profile.id)) return;
      pendingProfileFollows.add(profile.id);
      const snapshot = profileFollowSnapshot(profile, city);
      if (tvDancer) {
        snapshot.following = actionButton.getAttribute("aria-pressed") === "true";
        if (snapshot.following) followedDancerIds.add(profile.id);
      }
      const requestedFollowing = restoreAlerts !== undefined || !snapshot.following;
      const owner = authSession?.account?.id;
      window.MyDancrActionFeedback?.dismiss("dancer-" + profile.id);
      actionButton.disabled = true;
      actionButton.setAttribute("aria-busy", "true");
      customerSavedStateVersion += 1;
      syncOpenProfileFollowButton({ profile, following: requestedFollowing });
      syncHomeFeedActionButtons(profile, city, { following: requestedFollowing, notificationsEnabled: requestedFollowing && (restoreAlerts ?? true) });
      const confirmSelection = window.MyDancrActionFeedback?.selectionTap?.(actionButton, requestedFollowing);
      // Saved follows may still be loading, so this may already be followed.
      // Only the successful write can confirm a change to the public count.
      try {
        const data = await postAuthenticatedJson("/api/customer/follows", {
          dancerId: profile.id,
          following: requestedFollowing,
          notificationsEnabled: requestedFollowing && (restoreAlerts ?? true)
        });
        if (owner !== authSession?.account?.id) return;
        if (!data) throw new Error("Sign in required.");
        const { following } = applyConfirmedProfileFollow(profile, city, data);
        if (following) confirmSelection?.(profile.followerCount > snapshot.followerCount ? "followers" : undefined);
        if (following && actionButton.dataset.homeTvVideoId) {
          trackHomeTvFeedEvent(actionButton.dataset.homeTvVideoId, "follow");
        }
        if (following && profile.discovery) {
          void recordDiscoveryEvent(profile.id,profile.discovery,"impression");
          void recordDiscoveryEvent(profile.id,profile.discovery,"follow");
        }
        recordLiveEvent("profile_action", {
          dancerName: profile.name,
          city,
          source: following ? "follow_added" : "follow_removed"
        });
        window.MyDancrActionFeedback?.show(actionButton, following ? "Following" : "Unfollowed", true, {
          key: "dancer-" + profile.id,
          undo: snapshot.following && !following ? () => {
            if (!owner || owner !== authSession?.account?.id || actionButton.dataset.profile !== profileName ||
                (findProfile(profileName)?.id || tvDancer?.id) !== profile.id) throw new Error();
            return saveProfileFollow(actionButton, snapshot.notificationsEnabled);
          } : undefined
        });
        if (customerDashboard.classList.contains("show")) renderDashboard();
      } catch (error) {
        showToast(error.message || "Could not save follow", { tone: "error" });
      } finally {
        pendingProfileFollows.delete(profile.id);
        customerSavedStateVersion += 1;
        actionButton.disabled = false;
        actionButton.removeAttribute("aria-busy");
        syncOpenProfileFollowButton();
        syncHomeFeedActionButtons(profile, city);
      }
    }

    async function saveProfileNotifications(actionButton) {
      if (actionButton.disabled) return;
      const city = citySelect.value;
      const profileName = actionButton.dataset.profile;
      const profile = findProfile(profileName);
      if (!profile?.id) {
        showToast("This dancer profile is not available for notifications.", { tone: "error" });
        return;
      }

      const followButton = document.getElementById("followBtn");
      if (pendingProfileFollows.has(profile.id)) return;
      pendingProfileFollows.add(profile.id);
      const snapshot = profileFollowSnapshot(profile, city);
      const owner = authSession?.account?.id;
      const requestedNotifications = !snapshot.notificationsEnabled;
      actionButton.disabled = true;
      actionButton.setAttribute("aria-busy", "true");
      if (followButton) followButton.disabled = true;
      customerSavedStateVersion += 1;
      syncOpenProfileFollowButton({ profile, following: true });
      syncHomeFeedActionButtons(profile, city, { following: true, notificationsEnabled: requestedNotifications });
      try {
        const data = await postAuthenticatedJson("/api/customer/follows", {
          dancerId: profile.id,
          following: true,
          notificationsEnabled: requestedNotifications
        });
        if (owner !== authSession?.account?.id) return;
        if (!data) throw new Error("Sign in required.");
        const { notificationsEnabled } = applyConfirmedProfileFollow(profile, city, data);
        recordLiveEvent("profile_action", {
          dancerName: profile.name,
          source: notificationsEnabled ? "notify_added" : "notify_removed"
        });
        showToast(notificationsEnabled ? "Notifications on" : "Notifications off");
        if (customerDashboard.classList.contains("show")) renderDashboard();
      } catch (error) {
        showToast(error.message || "Could not save notifications", { tone: "error" });
      } finally {
        pendingProfileFollows.delete(profile.id);
        customerSavedStateVersion += 1;
        actionButton.disabled = false;
        actionButton.removeAttribute("aria-busy");
        if (followButton) followButton.disabled = false;
        syncOpenProfileFollowButton();
        syncHomeFeedActionButtons(profile, city);
      }
    }

    async function saveProfileGoing(actionButton) {
      if (actionButton.disabled) return;
      const profile = findProfile(actionButton.dataset.profile);
      const shiftId = profile?.shiftId;
      const profileName = profile?.name;
      if (!shiftId || shiftId !== actionButton.dataset.shiftId || !profile.scheduled) {
        showToast("This dancer has no posted shift yet.", { tone: "warning" });
        return;
      }
      if (goingWrites.has(shiftId)) return;
      const owner = authSession?.account?.id;
      const write = Symbol();
      customerSavedStateVersion += 1;
      goingReads.delete(shiftId);
      goingWrites.set(shiftId, write);
      const current = () => goingWrites.get(shiftId) === write && owner === authSession?.account?.id && profile.shiftId === shiftId;
      const openGoing = document.getElementById("goingBtn");
      const countEl = openGoing?.dataset.shiftId === shiftId ? document.getElementById("tonightInterestCount") : null;
      const wasGoing = goingTonightSavedByProfile[shiftId] === true;
      const previousCount = tonightInterestCount(profile);
      const requestedGoing = !wasGoing;
      window.MyDancrActionFeedback?.dismiss("going-" + profile.shiftId);
      const optimisticCount = Math.max(0, previousCount + (requestedGoing ? 1 : -1));
      const idleLabel = "I'm Going";
      const activeLabel = "Going";
      actionButton.disabled = true;
      actionButton.setAttribute("aria-busy", "true");
      goingTonightByProfile[shiftId] = optimisticCount;
      profile.goingCount = optimisticCount;
      goingTonightSavedByProfile[shiftId] = requestedGoing;
      if (countEl) {
        countEl.classList.remove("muted");
        countEl.textContent = optimisticCount.toLocaleString();
      }
      actionButton.classList.toggle("is-going", requestedGoing);
      actionButton.setAttribute("aria-label", requestedGoing ? "Remove this shift from your plans" : "Add this shift to your plans");
      actionButton.setAttribute("aria-pressed", String(requestedGoing));
      actionButton.innerHTML = profileActionButtonMarkup(
        requestedGoing ? "check" : "clock",
        requestedGoing ? activeLabel : idleLabel
      );
      syncHomeFeedActionButtons(profile, citySelect.value);
      const confirmSelection = window.MyDancrActionFeedback?.selectionTap?.(actionButton, requestedGoing);
      try {
        const data = await postOptionalAuthJson("/api/customer/going", {
          shiftId: profile.shiftId,
          going: requestedGoing
        });
        if (!current()) return;
        if (typeof data?.going !== "boolean") throw new Error("Could not confirm going status.");
        const savedGoing = data.going === true;
        const realCount = Number(data.goingCount);
        if (!Number.isSafeInteger(realCount) || realCount < 0) {
          throw new Error("The status was saved, but the going count could not be confirmed.");
        }
        goingTonightByProfile[shiftId] = realCount;
        profile.goingCount = realCount;
        goingTonightSavedByProfile[shiftId] = savedGoing;
        if (countEl) {
          countEl.classList.remove("muted");
          countEl.textContent = realCount.toLocaleString();
        }
        actionButton.classList.toggle("is-going", savedGoing);
        actionButton.setAttribute("aria-label", savedGoing ? "Remove this shift from your plans" : "Add this shift to your plans");
        // Preserve an in-progress checkmark unless the displayed state needs correcting.
        if (actionButton.getAttribute("aria-pressed") !== String(savedGoing)) {
          actionButton.innerHTML = profileActionButtonMarkup(savedGoing ? "check" : "clock", savedGoing ? activeLabel : idleLabel);
        }
        actionButton.setAttribute("aria-pressed", String(savedGoing));
        syncHomeFeedActionButtons(profile, citySelect.value);
        if (savedGoing) confirmSelection?.(realCount > previousCount ? "going" : undefined);
        recordLiveEvent("schedule_action", { dancerName: profileName, source: savedGoing ? "going_tonight_added" : "going_removed" });
        window.MyDancrActionFeedback?.show(actionButton, savedGoing ? "I’m Going" : "Removed", false, { key: "going-" + profile.shiftId });
      } catch (error) {
        if (!current()) return;
        goingTonightByProfile[shiftId] = previousCount;
        profile.goingCount = previousCount;
        goingTonightSavedByProfile[shiftId] = wasGoing;
        if (countEl) {
          countEl.classList.remove("muted");
          countEl.textContent = previousCount.toLocaleString();
        }
        actionButton.classList.toggle("is-going", wasGoing);
        actionButton.setAttribute("aria-label", wasGoing ? "Remove this shift from your plans" : "Add this shift to your plans");
        actionButton.setAttribute("aria-pressed", String(wasGoing));
        actionButton.innerHTML = profileActionButtonMarkup(wasGoing ? "check" : "clock", wasGoing ? activeLabel : idleLabel);
        syncHomeFeedActionButtons(profile, citySelect.value);
        showToast(error.message || "Could not save going status", { tone: "error" });
      } finally {
        customerSavedStateVersion += 1;
        if (goingWrites.get(shiftId) === write) goingWrites.delete(shiftId);
        actionButton.disabled = false;
        actionButton.setAttribute("aria-busy", "false");
      }
    }

    profileModal.addEventListener("click", async (event) => {
      if (handleQrClick(event)) return;
      if (handleShareClick(event)) return;
      if (!event.target.closest("[data-qr-popover]")) closeQrPopovers();
      if (!event.target.closest("[data-share-popover]")) closeSharePopovers();
      const socialLink = event.target.closest(".social-link[data-profile]");
      if (socialLink) {
        recordUniqueTrendEvent("socialClicks", citySelect.value, socialLink.dataset.profile);
        if (socialLink.dataset.social) {
          recordLiveEvent("social_click", { dancerName: socialLink.dataset.profile, platform: socialLink.dataset.social, source: "profile_modal" });
        }
        return;
      }
      const venueLink = event.target.closest("[data-open-venue]");
      if (venueLink) {
        closeProfileModal();
        openVenueFromName(venueLink.dataset.openVenue, { showFocusRing: event.detail === 0 });
        return;
      }
      const actionButton = event.target.closest("#followBtn, #goingBtn, #reportBtn");
      if (!actionButton) return;
      if (
        actionButton.id === "followBtn" &&
        !requireCustomerAccountForProfileAction(actionButton)
      ) return;
      if (actionButton.id === "followBtn") {
        await saveProfileFollow(actionButton);
        return;
      }
      if (actionButton.id === "goingBtn") {
        await saveProfileGoing(actionButton);
        return;
      }
      if (actionButton.id === "reportBtn") {
        if (actionButton.disabled) return;
        const profileName = actionButton.dataset.profile;
        openContentReportDialog({
          button: actionButton,
          targetType: actionButton.dataset.reportTargetType,
          targetId: actionButton.dataset.reportTargetId,
          targetLabel: profileName,
          title: "Report profile",
          quickReasons: true
        });
      }
    });

    function dismissProfileModal() {
      // The dashboard animates the still-painted viewer back to its card,
      // then clears the frame. Navigation and access loss still clear immediately.
      if (internalProfileFrameId && internalProfileTargetId) {
        window.parent.postMessage({ type: "mydancr:internal-profile-close", profileId: internalProfileTargetId }, window.location.origin);
        return;
      }
      closeProfileModal();
    }

    const modalCloseButton = document.getElementById("modalClose");
    modalCloseButton.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    }, { passive: true });
    modalCloseButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      dismissProfileModal();
    });
    profilePhotoViewerShare?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void shareProfilePhoto();
    });
    profilePhotoViewerShare?.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    }, { passive: true });
    profilePhotoViewerReport?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openContentReportDialog({
        button: profilePhotoViewerReport,
        status: profilePhotoViewerStatus,
        targetType: profilePhotoViewerReport.dataset.reportTargetType,
        targetId: profilePhotoViewerReport.dataset.reportTargetId,
        targetLabel: profilePhotoViewerReport.dataset.reportTargetLabel,
        title: "Report photo",
        quickReasons: true
      });
    });
    profilePhotoViewerReport?.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    }, { passive: true });
    profilePhotoViewerLike?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const mediaId = profilePhotoViewerLike.dataset.mediaLikeId || "";
      if (mediaId) void togglePublicMediaLike("photo", mediaId, profilePhotoViewerStatus);
    });
    profilePhotoViewerLike?.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    }, { passive: true });
    profilePhotoViewer?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.target === profilePhotoViewer) closeProfilePhotoViewer();
    });
    profilePhotoViewer?.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    }, { passive: true });
    profilePhotoViewerImage?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    document.addEventListener("click", (event) => {
      const closeButton = event.target.closest?.("#modalClose");
      if (!closeButton) return;
      event.preventDefault();
      event.stopPropagation();
      dismissProfileModal();
    }, { capture: true });

    profileBackdrop.addEventListener("click", (event) => {
      if (event.target.closest?.("#profilePhotoViewer")) return;
      if (!event.target.closest("[data-share-popover], [data-toggle-share]")) closeSharePopovers();
      const venueLink = event.target.closest(".profile-modal-summary [data-open-venue]");
      if (venueLink) {
        closeProfileModal();
        openVenueFromName(venueLink.dataset.openVenue, { showFocusRing: event.detail === 0 });
      }
    });

    adminPreviewClose?.addEventListener("click", closeAdminPreview);
    adminPreviewBody?.addEventListener("click", (event) => {
      const contentButton = event.target.closest("[data-admin-delete-photo], [data-admin-delete-social]");
      if (contentButton) {
        const host = contentButton.closest("[data-admin-full-profile]");
        const contentType = contentButton.hasAttribute("data-admin-delete-photo") ? "photo" : "social-link";
        const targetId = contentType === "photo"
          ? contentButton.dataset.adminDeletePhoto
          : contentButton.dataset.adminDeleteSocial;
        deleteLiveAdminDancerContent({
          id: host?.dataset.adminFullProfile,
          stageName: host?.dataset.adminFullProfileName
        }, contentType, targetId, contentButton.dataset.adminContentLabel || "content", contentButton);
        return;
      }
      const deleteButton = event.target.closest("[data-admin-delete-profile]");
      if (!deleteButton) return;
      deleteLiveAdminDancerProfile({
        id: deleteButton.dataset.adminDeleteProfile,
        stageName: deleteButton.dataset.adminDeleteName
      }, deleteButton);
    });
    adminPreviewPopover?.addEventListener("click", (event) => {
      if (event.target === adminPreviewPopover) closeAdminPreview();
    });
    publicContactClose?.addEventListener("click", closePublicContactForm);
    publicContactPopover?.addEventListener("cancel", (event) => {
      event.preventDefault();
      closePublicContactForm();
    });
    window.addEventListener("resize", syncPublicContactViewport, { passive: true });
    window.visualViewport?.addEventListener("resize", syncPublicContactViewport, { passive: true });
    window.visualViewport?.addEventListener("scroll", syncPublicContactViewport, { passive: true });
    publicContactPopover?.addEventListener("click", (event) => {
      if (event.target === publicContactPopover) closePublicContactForm();
    });
    publicContactForm?.addEventListener("submit", submitPublicContactForm);
    accountRequiredClose?.addEventListener("click", () => closeAccountRequiredPrompt());
    accountRequiredPopover?.addEventListener("click", (event) => {
      if (event.target === accountRequiredPopover) closeAccountRequiredPrompt();
    });
    accountRequiredCreateLink?.addEventListener("click", (event) => {
      event.preventDefault();
      if (startInternalProfileAuth("signup")) return;
      closeAccountRequiredPrompt({ restoreFocus: false });
      closeProfileModal();
      openFreshCustomerSignup();
    });
    accountRequiredSignInLink?.addEventListener("click", (event) => {
      event.preventDefault();
      if (startInternalProfileAuth("login")) return;
      closeAccountRequiredPrompt({ restoreFocus: false });
      closeProfileModal();
      openAuthRole("customer");
    });
    contentReportClose?.addEventListener("click", () => closeContentReportDialog());
    contentReportCancel?.addEventListener("click", () => closeContentReportDialog());
    contentReportPopover?.addEventListener("click", (event) => {
      if (event.target === contentReportPopover) closeContentReportDialog();
    });


    accountBtn.addEventListener("click", () => {
      const loggedIn = isCustomerLoggedIn || isDancerLoggedIn || isVenueLoggedIn;
      if (!loggedIn) {
        closeUtilityMenu();
        openAuthRole("customer");
        return;
      }
      dismissAccountTooltip();
      toggleUtilityMenu();
    });

    guestMenuBtn.addEventListener("click", () => {
      closeCustomerQuickPanels();
      toggleUtilityMenu();
    });

    accountTooltip.addEventListener("click", (event) => {
      event.stopPropagation();
      dismissAccountTooltip();
    });

    customerNotificationQuickBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      closeUtilityMenu();
      toggleCustomerQuickPanel("notifications");
    });

    dancerProfileShareQuickBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      closeUtilityMenu();
      closeCustomerQuickPanels();
      void openOwnDancerProfileShare(dancerProfileShareQuickBtn);
    });

    customerDealQuickBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      closeUtilityMenu();
      toggleCustomerQuickPanel("deals");
    });

    customerNotificationsQuickList.addEventListener("click", (event) => {
      const item = event.target.closest("[data-quick-notification-id]");
      const indexedItem = item || event.target.closest("[data-notification-index]");
      if (!indexedItem) return;
      closeCustomerQuickPanels();
      const notification = notificationFromNode(indexedItem);
      if (openPickupNotification(notification)) return;
      if (openDancerReviewIssue(notification)) return;
      markLiveNotificationRead(indexedItem.dataset.quickNotificationId);
    });

    customerNotificationsQuickPanel.addEventListener("click", (event) => {
      if (handleNotificationCenterClick(event)) return;
    });

    customerQuickActions.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || customerNotificationsQuickPanel.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      closeCustomerQuickPanels();
      customerNotificationQuickBtn.focus({ preventScroll: true });
    });

    document.addEventListener("click", (event) => {
      if (!event.target.closest(".utility-menu")) closeUtilityMenu();
      if (!event.target.closest(".customer-quick-actions")) closeCustomerQuickPanels();
    });

    adminBtn.addEventListener("click", () => {
      closeUtilityMenu();
      openAdminDashboard();
    });
    contactAdminBtn?.addEventListener("click", () => {
      closeUtilityMenu();
      openContactAdmin();
    });
    dashboardBtn.addEventListener("click", () => {
      closeUtilityMenu();
      openUnifiedDashboard(activeDashboardType);
    });
    logoutBtn.addEventListener("click", () => {
      closeUtilityMenu();
      logoutAccount();
    });
    document.getElementById("authClose").addEventListener("click", closeAuthPage);
    document.getElementById("dancerSignupClose").addEventListener("click", () => {
      closeDancerSignupPage();
      openAuthPage();
      setAuthEntryMode("create");
      document.getElementById("openDancerSignup").focus({ preventScroll: true });
    });
    document.getElementById("dancerResumeSignup").addEventListener("click", () => {
      const email = document.getElementById("dancerEmail").value.trim();
      closeDancerSignupPage();
      openAuthRole("dancer");
      document.getElementById("customerEmail").value = email;
    });
    document.getElementById("stripeClose").addEventListener("click", closeStripeCheckoutPage);
    document.getElementById("dashboardClose").addEventListener("click", closeDashboard);
    document.getElementById("dancerDashboardClose").addEventListener("click", closeDancerDashboard);
    document.getElementById("venueDashboardClose").addEventListener("click", closeVenueDashboard);
    venueDashboard.addEventListener("click", (event) => {
      const dancerProfileButton = event.target.closest("[data-venue-dashboard-dancer-profile]");
      if (!dancerProfileButton) return;
      event.preventDefault();
      event.stopPropagation();
      const dancerCity = String(dancerProfileButton.dataset.venueDashboardDancerCity || "").trim();
      if (dancerCity && markets[dancerCity]) citySelect.value = dancerCity;
      openProfileModal(dancerProfileButton.dataset.venueDashboardDancerProfile, {
        sourceCard: dancerProfileButton,
        returnTo: "venue-dashboard"
      });
    });
    document.getElementById("venuePreviewPageBtn").addEventListener("click", () => {
      const profile = liveVenueDashboard?.profile;
      if (!profile?.slug) {
        showToast("Club page is still loading", { tone: "info" });
        return;
      }
      const profileCity = String(profile.city || citySelect.value).trim();
      const previewUrl = new URL("/", window.location.origin);
      previewUrl.searchParams.set("city", profileCity || citySelect.value);
      previewUrl.searchParams.set("venue", profile.slug);
      previewUrl.searchParams.set("venue_preview", "1");
      window.location.assign(previewUrl.toString());
    });
    document.getElementById("venueProfileForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = event.submitter || event.currentTarget.querySelector('button[type="submit"]');
      const status = document.getElementById("venueDashboardStatus");
      submit.disabled = true;
      status.textContent = "Saving club page…";
      try {
        const data = await patchAuthenticatedJson("/api/venue/profile", {
          name: document.getElementById("venueProfileNameInput").value,
          address: document.getElementById("venueProfileAddressInput").value,
          phone: document.getElementById("venueProfilePhoneInput").value,
          website: document.getElementById("venueProfileWebsiteInput").value
        });
        liveVenueDashboard = { ...liveVenueDashboard, profile: data.profile };
        renderVenueDashboard();
        status.textContent = "Club page saved and published.";
        showToast("Club page saved");
      } catch (error) {
        status.textContent = error.message || "Unable to save club page.";
      } finally {
        submit.disabled = false;
      }
    });
    document.getElementById("venueQrForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = event.submitter || event.currentTarget.querySelector('button[type="submit"]');
      const status = document.getElementById("venueDashboardStatus");
      const input = document.getElementById("venueQrFileInput");
      const file = input.files?.[0];
      if (!file) {
        status.textContent = "Choose a QR image first.";
        return;
      }
      const headers = authenticatedRequestHeaders();
      if (!headers) return;
      delete headers["Content-Type"];
      const body = new FormData();
      body.set("file", file);
      body.set("label", document.getElementById("venueQrLabelInput").value);
      submit.disabled = true;
      status.textContent = "Uploading and publishing QR code…";
      try {
        const response = await fetch("/api/venue/qr-code", { method: "POST", headers, body });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.ok === false) throw new Error(data.error || "Unable to upload QR code.");
        liveVenueDashboard = { ...liveVenueDashboard, profile: data.profile };
        input.value = "";
        renderVenueDashboard();
        status.textContent = data.message || "QR code published.";
        showToast("Club QR code published");
      } catch (error) {
        status.textContent = error.message || "Unable to upload QR code.";
      } finally {
        submit.disabled = false;
      }
    });
    document.getElementById("venueQrRemoveBtn").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const status = document.getElementById("venueDashboardStatus");
      const headers = authenticatedRequestHeaders();
      if (!headers) return;
      button.disabled = true;
      status.textContent = "Removing QR code…";
      try {
        const response = await fetch("/api/venue/qr-code", { method: "DELETE", headers });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.ok === false) throw new Error(data.error || "Unable to remove QR code.");
        liveVenueDashboard = { ...liveVenueDashboard, profile: data.profile };
        renderVenueDashboard();
        status.textContent = data.message || "QR code removed.";
        showToast("Club QR code removed");
      } catch (error) {
        status.textContent = error.message || "Unable to remove QR code.";
      } finally {
        button.disabled = false;
      }
    });
    function openDancerProfilePreview() {
      const setupStageName = document.getElementById("setupStageName")?.value || "";
      const stageName = getDancerDashboardStageName(setupStageName);
      if (!stageName) {
        showToast("Add a stage name first", { tone: "warning" });
        return;
      }
      document.getElementById("dancerStageName").value = stageName;
      const setupCity = document.getElementById("setupCity")?.value?.trim();
      if (setupCity && markets[setupCity]) {
        document.getElementById("dancerCity").value = setupCity;
      }
      const city = activeDancerCity();
      const profile = ensureActiveDancerProfile(dancerSetup.approval ? "Verified" : "Pending");
      if (!profile) {
        showToast("Create a profile first", { tone: "warning" });
        return;
      }
      citySelect.value = city;
      activeTab = "dancers";
      selectedVenueName = null;
      document.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item.dataset.tab === "dancers"));
      render();
      openProfileModal(profile.name, { preview: true, returnTo: "dancer-dashboard", sourceCard: document.getElementById("previewPublicProfile") });
    }

    document.getElementById("previewPublicProfile")?.addEventListener("click", () => {
      openDancerProfilePreview();
    });
    document.getElementById("adminClose").addEventListener("click", closeAdminDashboard);
    document.getElementById("adminLogoutBtn").addEventListener("click", logoutAdminAccount);
    document.querySelectorAll("[data-admin-auth-mode]").forEach((button) => {
      button.addEventListener("click", () => setAdminAuthMode(button.dataset.adminAuthMode));
    });
    document.getElementById("adminLoginForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = adminAuthMode === "signup" ? document.getElementById("adminCreateBtn") : document.getElementById("adminLoginBtn");
      const status = document.getElementById("adminLiveStatus");
      button.disabled = true;
      try {
        if (adminAuthMode === "signup") {
          const confirmation = document.getElementById("adminConfirmPassword");
          if (document.getElementById("adminPassword").value !== confirmation.value) {
            if (status) status.textContent = "";
            return showFieldError("adminConfirmPassword", "Passwords do not match.");
          }
        }
        const result = await requestAuth({
          mode: adminAuthMode,
          role: "admin",
          username: document.getElementById("adminEmail").value,
          password: document.getElementById("adminPassword").value,
          adminCode: document.getElementById("adminCode")?.value || ""
        });
        const name = result.account?.displayName || "platform admin";
        if (status) status.textContent = `Logged in as ${name}.`;
        button.textContent = adminAuthMode === "signup" ? "Admin created" : "Admin session active";
        await loadLiveAdminApprovals();
      } catch (error) {
        if (status) status.textContent = error.message || "Admin login failed";
        showToast(error.message || "Admin login failed", { tone: "error" });
      } finally {
        button.disabled = false;
        if (adminAuthMode === "signup") button.textContent = "Create admin account";
        else button.textContent = "Sign in";
      }
    });

    adminDashboard.addEventListener("click", (event) => {
      if (handleSupportActionClick(event)) return;
      const adminPreviewLink = event.target.closest("[data-admin-preview-url]");
      if (adminPreviewLink) {
        event.preventDefault();
        openAdminPreview({
          kind: adminPreviewLink.dataset.adminPreviewKind || "file",
          title: adminPreviewLink.dataset.adminPreviewTitle || adminPreviewLink.getAttribute("aria-label") || "Preview",
          url: adminPreviewLink.dataset.adminPreviewUrl || adminPreviewLink.getAttribute("href") || ""
        });
        return;
      }
      const contentReviewButton = event.target.closest("[data-admin-content-review]");
      if (contentReviewButton) {
        event.preventDefault();
        reviewAdminSubmittedContent(contentReviewButton);
        return;
      }
      const imageModerationButton = event.target.closest("[data-admin-image-moderation-action]");
      if (imageModerationButton) {
        event.preventDefault();
        reviewAdminImageModeration(imageModerationButton);
        return;
      }
      const button = event.target.closest("[data-admin-action]");
      if (!button) return;
      const host = button.closest("[data-admin-profile], [data-admin-venue], [data-report]");
      runAdminAction(button.dataset.adminAction, host, button);
    });

    adminDashboard.addEventListener("toggle", (event) => {
      const card = event.target.closest?.("#adminDancers details[data-admin-approval-key]");
      if (!card) return;
      const key = card.dataset.adminApprovalKey;
      if (!key) return;
      if (card.open) adminClosedDancerApprovalCards.delete(key);
      else adminClosedDancerApprovalCards.add(key);
      persistClosedAdminApprovalCards();
    }, true);

    adminDashboard.addEventListener("input", (event) => {
      const approvedSearch = event.target.closest("#adminApprovedDancerSearch");
      if (approvedSearch) {
        adminApprovedDancerSearch = approvedSearch.value;
        renderAdminDancerDirectories();
        return;
      }
      const disapprovedSearch = event.target.closest("#adminDisapprovedDancerSearch");
      if (disapprovedSearch) {
        adminDisapprovedDancerSearch = disapprovedSearch.value;
        renderAdminDancerDirectories();
      }
    });

    document.querySelectorAll("[data-support-form]").forEach((form) => {
      const submitButton = form.querySelector("[data-support-submit]") || form.querySelector('button[type="submit"]');
      const defaultSubmitLabel = submitButton?.textContent?.trim() || "Send to admin";
      form.addEventListener("input", () => {
        if (!submitButton?.classList.contains("is-sent")) return;
        submitButton.classList.remove("is-sent");
        submitButton.textContent = defaultSubmitLabel;
      });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const role = form.dataset.supportForm;
        const subject = document.getElementById(`${role}SupportSubject`)?.value.trim() || "";
        const message = document.getElementById(`${role}SupportMessage`)?.value.trim() || "";
        if (submitButton) {
          submitButton.disabled = true;
          submitButton.classList.remove("is-sent");
          submitButton.textContent = "Sending...";
        }
        const sent = await sendSupportMessage(role, subject, message);
        if (sent) {
          const subjectInput = document.getElementById(`${role}SupportSubject`);
          const messageInput = document.getElementById(`${role}SupportMessage`);
          if (subjectInput) subjectInput.value = "";
          if (messageInput) messageInput.value = "";
        }
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.classList.toggle("is-sent", sent);
          submitButton.textContent = sent ? "\u2713 Sent to admin" : defaultSubmitLabel;
        }
      });
    });

    document.getElementById("authSignInTab").addEventListener("click", () => setAuthEntryMode("signin"));
    document.getElementById("authCreateTab").addEventListener("click", () => setAuthEntryMode("create"));
    document.getElementById("customerCreateAccountFromSignIn").addEventListener("click", () => {
      setAuthEntryMode("create");
      document.getElementById("authCreateTab").focus({ preventScroll: true });
    });
    document.getElementById("customerSignupBtn").addEventListener("click", () => {
      openCustomerSignup();
    });

    document.getElementById("authBackToTypes").addEventListener("click", () => {
      const guest = authPage.dataset.registration === "guest";
      clearAuthFields(guest ? "customer" : "venue");
      setAuthEntryMode("create");
      document.getElementById(guest ? "customerSignupBtn" : "venueSignupBtn").focus({ preventScroll: true });
    });
    document.getElementById("venueSignupBtn").addEventListener("click", openVenueRequest);
    document.getElementById("venueRequestOpenBtn").addEventListener("click", openVenueRequest);
    document.getElementById("venueRequestBackBtn").addEventListener("click", openVenueSignup);

    document.getElementById("customerForgotPasswordBtn").addEventListener("click", () => {
      openPasswordRecovery({
        role: authRoleHint,
        emailInputId: "customerEmail",
        buttonId: "customerForgotPasswordBtn"
      });
    });

    document.getElementById("customerForgotLoginBtn").addEventListener("click", () => {
      sendLoginRecoveryHelp({
        role: authRoleHint,
        emailInputId: "customerEmail",
        buttonId: "customerForgotLoginBtn"
      });
    });

    passwordRecoveryForm?.addEventListener("submit", submitPasswordRecoveryForm);
    document.getElementById("passwordRecoveryEmail")?.addEventListener("input", resetPasswordRecoveryFeedback);
    passwordRecoveryClose?.addEventListener("click", () => closeRecoveryPopover(passwordRecoveryCard));
    passwordRecoveryBack?.addEventListener("click", () => closeRecoveryPopover(passwordRecoveryCard));
    loginRecoveryForm?.addEventListener("submit", submitLoginRecoveryForm);
    loginRecoveryForm?.addEventListener("input", resetLoginRecoveryFeedback);
    loginRecoveryForm?.addEventListener("change", resetLoginRecoveryFeedback);
    loginRecoveryClose?.addEventListener("click", closeLoginRecovery);
    loginRecoveryBack?.addEventListener("click", closeLoginRecovery);
    document.getElementById("loginRecoveryRole")?.addEventListener("change", (event) => {
      const role = event.currentTarget.value;
      document.getElementById("loginRecoveryAccountNameLabel").textContent = role === "dancer" ? "Stage name" : role === "venue" ? "Club name" : "Name used on the account";
      document.getElementById("loginRecoveryTitle").textContent = role === "venue" ? "Find your club sign-in email" : "Find your sign-in email";
    });
    [passwordRecoveryCard, loginRecoveryCard].forEach((popover) => {
      popover?.addEventListener("click", (event) => {
        if (event.target === popover) closeRecoveryPopover(popover);
      });
    });
    document.addEventListener("keydown", (event) => {
      const activePopover = [passwordRecoveryCard, loginRecoveryCard].find((popover) => popover && !popover.hidden);
      if (!activePopover) return;
      if (event.key === "Escape") {
        closeRecoveryPopover(activePopover);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...activePopover.querySelectorAll("button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]")]
        .filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    document.getElementById("adminForgotPasswordBtn").addEventListener("click", () => {
      sendPasswordReset({
        role: "admin",
        emailInputId: "adminEmail",
        buttonId: "adminForgotPasswordBtn",
        statusId: "adminLiveStatus"
      });
    });

    document.querySelectorAll("[data-password-requirements]").forEach((requirements) => {
      const input = document.getElementById(requirements.dataset.passwordRequirements);
      ["input", "change", "focus"].forEach((eventName) => {
        input?.addEventListener(eventName, updatePasswordRequirements);
      });
      input?.form?.addEventListener("reset", () => {
        // Reset fires before the browser restores field values.
        window.setTimeout(updatePasswordRequirements, 0);
      });
    });
    window.addEventListener("pageshow", updatePasswordRequirements);
    updatePasswordRequirements();

    function bindSignupValidation(form) {
      function feedback(field, message, matched = false) {
        const parent = field.closest(".field, .customer-terms-consent, .venue-request-consent");
        if (!parent || !field.id || field.id === "venueRequestState") return;
        let note = parent.querySelector(".signup-field-feedback");
        if (!note) {
          if (!message) return;
          note = document.createElement("small");
          note.id = field.id + "Feedback";
          note.className = "signup-field-feedback";
          note.setAttribute("role", "status");
          parent.append(note);
          const description = field.getAttribute("aria-describedby") || "";
          field.setAttribute("aria-describedby", (description + " " + note.id).trim());
        }
        note.hidden = !message;
        note.classList.toggle("is-match", matched);
        note.textContent = message;
        if (message && !matched) field.setAttribute("aria-invalid", "true");
        else field.removeAttribute("aria-invalid");
      }

      // Submit-time errors reuse the same note as live validation.
      form.showFieldFeedback = feedback;
      const password = form.querySelector('input[autocomplete$="-password"]');
      const confirm = form.querySelector('input[id$="ConfirmPassword"]');
      function compare() {
        const match = password.value === confirm.value;
        feedback(confirm, !confirm.value ? "" : match ? "Passwords match." : "Passwords do not match.", match);
      }
      form.addEventListener("invalid", event => {
        if (password.autocomplete === "new-password") feedback(event.target, event.target.validationMessage);
      }, true);
      form.addEventListener("input", event => {
        if (password.autocomplete !== "new-password") return;
        feedback(event.target, "");
        if (event.target === password || event.target === confirm) compare();
      });
      form.addEventListener("reset", () => {
        delete form.dataset.confirmationEmail;
        for (const field of form.querySelectorAll("input[aria-describedby], select[aria-describedby], textarea[aria-describedby]")) feedback(field, "");
      });
    }
    for (const id of ["authForm", "dancerSignupForm", "venueLoginForm", "venueRequestForm", "adminLoginForm"]) {
      bindSignupValidation(document.getElementById(id));
    }

    const signupConfirmation = document.getElementById("signupEmailConfirmation");
    function activeSignupForm() {
      return document.getElementById(signupConfirmation.dataset.formId);
    }
    document.getElementById("signupResend").addEventListener("click", () => {
      const form = activeSignupForm();
      const submit = form.querySelector('button[type="submit"]');
      signupConfirmation.close();
      if (!submit.disabled) form.requestSubmit(submit);
    });
    document.getElementById("signupChangeEmail").addEventListener("click", () => {
      const email = activeSignupForm().querySelector('input[type="email"]');
      signupConfirmation.close();
      email.focus();
      email.select();
    });
    for (const role of ["customer", "dancer"]) {
      const email = document.getElementById(role + "Email");
      email.addEventListener("input", () => {
        const form = email.form;
        if (!form.dataset.confirmationEmail || email.value.trim() === form.dataset.confirmationEmail) return;
        delete form.dataset.confirmationEmail;
        if (role === "customer" && authMode !== "signup") return;
        const label = role === "customer" ? "Create guest account" : "Create dancer account";
        stopConfirmationResendCooldown(form.querySelector('button[type="submit"]'), label);
        if (role === "customer") setCustomerAuthStatus("");
        else setDancerSignupStatus("");
      });
    }

    document.querySelectorAll("[data-password-toggle]").forEach((button) => {
      button.addEventListener("click", () => {
        const input = document.getElementById(button.dataset.passwordToggle);
        if (!input) return;
        const isVisible = input.type === "text";
        input.type = isVisible ? "password" : "text";
        button.classList.toggle("is-visible", !isVisible);
        button.setAttribute("aria-pressed", String(!isVisible));
        button.setAttribute("aria-label", isVisible ? "Show password" : "Hide password");
      });
    });
