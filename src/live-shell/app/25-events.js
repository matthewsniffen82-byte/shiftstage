

    dancerDashboard.addEventListener("click", async (event) => {
      const avatarUpload = event.target.closest("[data-approved-avatar-upload]");
      if (avatarUpload) {
        event.preventDefault();
        openApprovedAvatarUploadPicker({
          preserveSetupStep: Boolean(avatarUpload.closest('#setupChecklist [data-step="profile"]'))
        });
        return;
      }
      const avatarRemove = event.target.closest("[data-approved-avatar-remove]");
      if (avatarRemove) {
        event.preventDefault();
        avatarRemove.disabled = true;
        avatarRemove.setAttribute("aria-busy", "true");
        setApprovedAvatarUploadStatus("Removing avatar...", "moderating");
        try {
          await removeApprovedDancerAvatar();
          if (pendingAvatarObjectUrl) URL.revokeObjectURL(pendingAvatarObjectUrl);
          pendingAvatarObjectUrl = "";
          renderDancerSetup();
          renderApprovedVisualProfileEditor();
          renderDancerManagement();
          setApprovedAvatarUploadStatus("Avatar removed. Your main photo is now used in avatar circles.");
          showToast("Avatar removed");
        } catch (error) {
          const message = normalizeRequestError(error, "Could not remove avatar");
          setApprovedAvatarUploadStatus(message, "error");
          showToast(message, { tone: "error" });
        } finally {
          if (avatarRemove.isConnected) {
            avatarRemove.disabled = false;
            avatarRemove.removeAttribute("aria-busy");
          }
        }
        return;
      }
      const retryProfileVideos = event.target.closest("[data-approved-profile-video-retry]");
      if (retryProfileVideos) {
        event.preventDefault();
        approvedProfileVideoStatusTone = "";
        void loadApprovedProfileVideos({ force: true });
        return;
      }
      const addProfileVideo = event.target.closest("[data-approved-profile-video-add]");
      if (addProfileVideo) {
        event.preventDefault();
        document.getElementById("approvedProfileVideoInput")?.click();
        return;
      }
      const removeProfileVideo = event.target.closest("[data-approved-profile-video-remove]");
      if (removeProfileVideo) {
        event.preventDefault();
        const videoId = removeProfileVideo.dataset.approvedProfileVideoRemove || "";
        if (!videoId || !window.confirm("Remove this video from your profile and MyDancr TV?")) return;
        approvedProfileVideoRemovingId = videoId;
        approvedProfileVideoStatus = "Removing video...";
        approvedProfileVideoStatusTone = "";
        renderApprovedProfileVideoManager();
        try {
          await removeApprovedProfileVideo(videoId);
          showToast("Profile video removed");
        } catch (error) {
          approvedProfileVideoStatus = error?.message || "Unable to remove the video.";
          approvedProfileVideoStatusTone = "error";
          showToast(approvedProfileVideoStatus, { tone: "error" });
        } finally {
          approvedProfileVideoRemovingId = "";
          renderApprovedProfileVideoManager();
        }
        return;
      }
      const profileEditorClose = event.target.closest("[data-approved-profile-editor-close]");
      if (profileEditorClose) {
        event.preventDefault();
        event.stopPropagation();
        closeApprovedProfileEditor();
        return;
      }
      if (await handleApprovedEditPopoverClick(event)) return;
      if (handleNotificationCenterClick(event)) return;
      if (handleSupportActionClick(event)) return;
      if (handleAccountControlClick(event)) return;
      if (handleShareClick(event)) return;
      if (event.target.closest("[data-readonly-profile-tool]")) return;
      const photoEditToggle = event.target.closest("[data-approved-photo-edit-toggle]");
      if (photoEditToggle) {
        event.preventDefault();
        approvedPhotoEditMode = !approvedPhotoEditMode;
        closeApprovedVisualEditPopover();
        renderApprovedVisualProfileEditor();
        return;
      }
      const visualPhotoSelect = event.target.closest("[data-approved-visual-photo-select]");
      if (visualPhotoSelect) {
        event.preventDefault();
        if (approvedPhotoEditMode) {
          console.log("DELETE_CLICK", {
            photoId: visualPhotoSelect.dataset.photoId || "",
            label: visualPhotoSelect.dataset.photoLabel || "",
            storagePath: visualPhotoSelect.dataset.photoStoragePath || ""
          });
          openApprovedVisualEditPopover("photo", {
            photoId: visualPhotoSelect.dataset.photoId,
            target: visualPhotoSelect.dataset.photoTarget,
            photoUrl: visualPhotoSelect.dataset.photoUrl,
            storagePath: visualPhotoSelect.dataset.photoStoragePath,
            label: visualPhotoSelect.dataset.photoLabel,
            status: visualPhotoSelect.dataset.reviewStatus,
            notes: visualPhotoSelect.dataset.reviewNotes,
            anchor: visualPhotoSelect
          });
          return;
        }
        activeApprovedVisualPhotoTarget = visualPhotoSelect.dataset.approvedVisualPhotoSelect || visualPhotoSelect.dataset.photoTarget || "";
        renderApprovedVisualProfileEditor();
        return;
      }
      const visualEdit = event.target.closest("[data-profile-visual-edit]");
      if (visualEdit) {
        event.preventDefault();
        if (visualEdit.dataset.profileVisualEdit === "photo" && !approvedPhotoEditMode) {
          openPhotoViewerFromElement(visualEdit);
          return;
        }
        openApprovedVisualEditPopover(visualEdit.dataset.profileVisualEdit, {
          photoId: visualEdit.dataset.photoId,
          target: visualEdit.dataset.photoTarget,
          photoUrl: visualEdit.dataset.photoUrl,
          storagePath: visualEdit.dataset.photoStoragePath,
          label: visualEdit.dataset.photoLabel,
          platform: visualEdit.dataset.socialPlatform,
          status: visualEdit.dataset.reviewStatus,
          notes: visualEdit.dataset.reviewNotes,
          anchor: visualEdit
        });
        return;
      }
      const visualPhotoReplace = event.target.closest("[data-approved-visual-photo-replace]");
      if (visualPhotoReplace) {
        event.preventDefault();
        pendingApprovedPhotoTarget = visualPhotoReplace.dataset.photoTarget || "gallery";
        pendingApprovedPhotoAutoSubmit = false;
        closeApprovedVisualEditPopover();
        openApprovedPhotoUploadPicker("Choose a replacement picture. Approved photos go live automatically.");
        return;
      }
      const visualPhotoAdd = event.target.closest("[data-approved-visual-photo-add]");
      if (visualPhotoAdd) {
        event.preventDefault();
        pendingApprovedPhotoTarget = visualPhotoAdd.dataset.approvedVisualPhotoAdd || "gallery";
        pendingApprovedPhotoAutoSubmit = false;
        openApprovedPhotoUploadPicker("Choose a picture. Approved photos go live automatically.");
        return;
      }
      const visualPhotoDelete = event.target.closest("[data-approved-visual-photo-delete]");
      if (visualPhotoDelete) {
        event.preventDefault();
        const payload = {
          photoId: visualPhotoDelete.dataset.photoId || "",
          target: visualPhotoDelete.dataset.photoTarget || "",
          label: visualPhotoDelete.dataset.photoLabel || "Profile photo",
          photoUrl: visualPhotoDelete.dataset.photoUrl || "",
          storagePath: visualPhotoDelete.dataset.photoStoragePath || ""
        };
        visualPhotoDelete.disabled = true;
        try {
          const deleted = await deleteApprovedDancerPhoto(payload);
          closeApprovedVisualEditPopover();
          showToast(deleted ? "Photo deleted. Press Save profile when ready." : "Photo could not be deleted.", { tone: deleted ? "success" : "error" });
        } catch (error) {
          showToast(error.message || "Could not delete photo", { tone: "error" });
        } finally {
          visualPhotoDelete.disabled = false;
        }
        return;
      }
      if (event.target.closest("[data-approved-edit-close]")) {
        event.preventDefault();
        closeApprovedVisualEditPopover();
        return;
      }
      const fixTargetButton = event.target.closest("[data-fix-target]");
      if (fixTargetButton) {
        event.preventDefault();
        jumpToDancerFixTarget(fixTargetButton.dataset.fixTarget);
        return;
      }
      const dancerControlAction = event.target.closest("[data-dancer-control-action]");
      if (dancerControlAction) {
        event.preventDefault();
        event.stopPropagation();
        handleDancerControlAction(dancerControlAction.dataset.dancerControlAction, dancerControlAction);
        return;
      }
      const shiftVerifyAction = event.target.closest("[data-shift-verify-action]");
      if (shiftVerifyAction) {
        handleShiftVerificationAction(shiftVerifyAction.dataset.shiftVerifyAction, shiftVerifyAction);
        return;
      }
      const shiftAction = event.target.closest("[data-shift-action]");
      if (shiftAction) {
        handleShiftManagerAction(shiftAction.dataset.shiftAction, shiftAction);
        return;
      }
      const approvalToggle = event.target.closest("[data-setup-checklist-toggle]");
      const approvalCommand = approvalToggle?.closest("#dancerApprovalCommand");
      if (approvalToggle && approvalCommand && !approvalCommand.classList.contains("approved")) {
        setupChecklistExpanded = !setupChecklistExpanded;
        if (setupChecklistExpanded && !activeSetupStep) {
          activeSetupStep = nextIncompleteStep() || "profile";
        }
        renderDancerSetup();
        return;
      }
      const setupToggleButton = event.target.closest("#setupChecklistToggle");
      if (setupToggleButton) {
        setupChecklistExpanded = !setupChecklistExpanded;
        if (setupChecklistExpanded && !activeSetupStep) {
          activeSetupStep = nextIncompleteStep() || "profile";
        }
        renderDancerSetup();
        return;
      }
      const submitReviewButton = event.target.closest("[data-submit-review]");
      if (submitReviewButton) {
        submitDancerProfileForReview(submitReviewButton);
        return;
      }
      const previewProfileButton = event.target.closest("[data-preview-profile]");
      if (previewProfileButton) {
        openDancerProfilePreview();
        return;
      }
      const toggle = event.target.closest("[data-step-toggle]");
      if (toggle) {
        const step = toggle.dataset.stepToggle;
        if (canOpenStep(step)) {
          setupChecklistExpanded = true;
          activeSetupStep = activeSetupStep === step ? "" : step;
          renderDancerSetup();
          scrollToSetupStep(step);
        } else {
          const missingStep = firstUnsavedSetupRequirement(step);
          if (missingStep) {
            setupChecklistExpanded = true;
            activeSetupStep = missingStep;
            renderDancerSetup();
            showToast(`Complete and save Step ${setupOrder().indexOf(missingStep) + 1} ${setupStepDisplayName(missingStep)} first.`, { tone: "warning" });
            scrollToSetupStep(missingStep);
          }
        }
        return;
      }
      const completeButton = event.target.closest("[data-complete-step]");
      if (completeButton) {
        completeSetupStep(completeButton.dataset.completeStep);
      }
    });

    dancerDashboard.addEventListener("keydown", (event) => {
      if (handleNotificationCenterKeydown(event)) return;
      const approvalToggle = event.target.closest("[data-setup-checklist-toggle]");
      const approvalCommand = approvalToggle?.closest("#dancerApprovalCommand");
      if (!approvalToggle || !approvalCommand || approvalCommand.classList.contains("approved")) return;
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      setupChecklistExpanded = !setupChecklistExpanded;
      if (setupChecklistExpanded && !activeSetupStep) {
        activeSetupStep = nextIncompleteStep() || "profile";
      }
      renderDancerSetup();
    });

    dancerDashboard.addEventListener("input", (event) => {
      if (event.target.closest("#shiftDate")) {
        renderShiftDisplayPreview();
        return;
      }

      const approvedStageNameInput = event.target.closest("[data-approved-stage-name-input]");
      if (approvedStageNameInput) {
        ["profileStageName", "approvedControlStageName"].forEach((fieldId) => {
          const field = document.getElementById(fieldId);
          if (field && field.value !== approvedStageNameInput.value) field.value = approvedStageNameInput.value;
        });
        document.querySelectorAll("[data-approved-stage-name-preview]").forEach((preview) => {
          preview.textContent = approvedStageNameInput.value.trim() || "Stage name";
        });
        syncApprovedProfileSubmitState();
        return;
      }

      if (event.target.closest("#publicProfileForm, #approvedProfileEditFields, .social-control-grid")) {
        mirrorApprovedProfileEditField(event.target);
        return;
      }

      const profileField = event.target.closest("[data-setup-profile-field]");
      if (!profileField) return;
      const value = profileField.value;
      if (profileField.dataset.setupProfileField === "stageName") {
        setDancerSetupField("dancerStageName", value);
        updateDancerDashboardName(value);
        saveDancerProfileDraft({ stageName: value });
      }
      if (profileField.dataset.setupProfileField === "city") {
        setDancerSetupField("dancerCity", value);
        saveDancerProfileDraft({ city: value });
      }
    });

    dancerDashboard.addEventListener("focusout", (event) => {
      if (!event.target.closest("#setupChecklist [data-setup-form], #setupChecklist [data-setup-profile-editor]")) return;
      window.setTimeout(() => {
        if (dancerSetupRefreshPending && !dancerSetupEditorHasFocus()) {
          renderDancerSetupWhenEditorIdle();
        }
      }, 0);
    });

    dancerDashboard.addEventListener("change", (event) => {
      if (event.target.closest("#shiftDate")) {
        renderShiftDisplayPreview();
        return;
      }
      if (event.target.closest("#publicProfileForm, #approvedProfileEditFields, .social-control-grid")) {
        mirrorApprovedProfileEditField(event.target);
      }
    });

    dancerDashboard.addEventListener("submit", async (event) => {
      const profileVideoForm = event.target.closest("#approvedProfileVideoUploadForm");
      if (profileVideoForm) {
        event.preventDefault();
        if (approvedProfileVideoSubmitting) return;
        if (document.querySelector("[data-setup-profile-editor]")) captureDancerSetupProfileDraft();
        approvedProfileVideoSubmitting = true;
        approvedProfileVideoStatus = "Uploading";
        approvedProfileVideoStatusTone = "";
        const submit = profileVideoForm.querySelector('button[type="submit"]');
        if (submit) {
          submit.disabled = true;
          submit.textContent = "Uploading";
        }
        try {
          await submitApprovedProfileVideo(profileVideoForm);
        } catch (error) {
          approvedProfileVideoStatus = error?.message || "Unable to upload the profile video.";
          approvedProfileVideoStatusTone = "error";
          showToast(approvedProfileVideoStatus, { tone: "error" });
        } finally {
          approvedProfileVideoSubmitting = false;
          renderApprovedProfileVideoManager();
        }
        return;
      }
      const shiftForm = event.target.closest("#shiftPostForm");
      if (shiftForm) {
        event.preventDefault();
        postVerifiedShift();
        return;
      }

      const profileEditForm = event.target.closest("#publicProfileForm");
      if (profileEditForm) {
        event.preventDefault();
        await saveApprovedDancerProfile({ trigger: profileEditForm.querySelector("[data-dancer-control-action='save-profile']") });
        return;
      }

      const photosForm = event.target.closest("[data-setup-form='photos']");
      if (photosForm) {
        event.preventDefault();
        captureDancerSetupProfileDraft();
        submitSetupPhotos(photosForm);
        return;
      }

      const form = event.target.closest("[data-setup-form='profile']");
      if (!form) return;
      event.preventDefault();
      const stageNameValidation = validateDancerStageName(document.getElementById("setupStageName").value);
      const stageName = stageNameValidation.value;
      const city = document.getElementById("setupCity").value.trim();
      if (!stageNameValidation.valid) {
        showFieldError("setupStageName", stageNameValidation.error);
        return;
      }
      if (!city) {
        showFieldError("setupCity", "Choose a city.");
        return;
      }
      document.getElementById("dancerStageName").value = stageName;
      document.getElementById("dancerCity").value = city;
      pendingDancerSignupCity = city;
      updateDancerDashboardName(stageName);
      saveDancerProfileDraft({ stageName, city });
      const submit = document.querySelector("[data-setup-profile-save]");
      const status = document.getElementById("setupProfileSaveStatus");
      if (submit) {
        submit.disabled = true;
        submit.setAttribute("aria-busy", "true");
        submit.textContent = "Saving profile...";
      }
      if (status) {
        status.hidden = false;
        status.classList.remove("is-success", "is-error");
        status.textContent = "Saving your avatar, stage name, and city...";
      }
      try {
        if (isDancerSession()) {
          const data = await patchAuthenticatedJson("/api/dancer/profile", {
            stageName,
            city
          });
          if (!data) throw new Error("Sign in required");
          if (data.profile) applyDancerApprovalProfile(data.profile);
          markDancerProfileSetupSaved(true);
        } else {
          markDancerProfileSetupSaved(true);
        }
        completeSetupStep("profile", { keepOpen: true });
        clearStoredDancerProfileDraft();
        const refreshedSubmit = document.querySelector("[data-setup-profile-save]");
        const refreshedStatus = document.getElementById("setupProfileSaveStatus");
        if (refreshedSubmit) {
          refreshedSubmit.disabled = false;
          refreshedSubmit.removeAttribute("aria-busy");
          refreshedSubmit.classList.add("is-saved");
          refreshedSubmit.textContent = "Saved ✓";
        }
        if (refreshedStatus) {
          refreshedStatus.hidden = false;
          refreshedStatus.classList.add("is-success");
          refreshedStatus.textContent = "Profile saved. Your avatar, stage name, and city are preserved.";
        }
        showToast("Profile saved");
        window.setTimeout(() => {
          const currentSubmit = document.querySelector("[data-setup-profile-save]");
          if (currentSubmit && currentSubmit.textContent.includes("Saved")) {
            currentSubmit.classList.remove("is-saved");
            currentSubmit.textContent = "Save profile";
          }
        }, 3200);
      } catch (error) {
        const message = error.message || "Could not save live profile";
        const currentStatus = document.getElementById("setupProfileSaveStatus");
        if (currentStatus) {
          currentStatus.hidden = false;
          currentStatus.classList.remove("is-success");
          currentStatus.classList.add("is-error");
          currentStatus.textContent = `Profile was not saved. ${message}`;
        }
        showToast(message, { tone: "error" });
      } finally {
        if (submit?.isConnected) {
          submit.disabled = false;
          submit.removeAttribute("aria-busy");
          submit.textContent = "Save profile";
        }
      }
    });

    document.addEventListener("click", (event) => {
      handleDealPassClick(event);
    });

    // Route dismissal to the top layer before the viewer or fullscreen feed
    // can handle the same key. Keep arrows available to controls in the popup.
    function handleMediaPopupKey(event) {
      if (!["Escape", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      const popup = document.querySelector("#accountRequiredPopover:not([hidden]), #contentReportPopover:not([hidden]), #clubDealHubOverlay.show, #dealPassOverlay.show, #profileShareChoiceOverlay.show, #profileQrOverlay.show");
      if (!popup) return;
      if (event.key !== "Escape") {
        if (!popup.contains(event.target)) event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (accountRequiredPopover && !accountRequiredPopover.hidden) {
        closeAccountRequiredPrompt();
      } else if (popup === contentReportPopover) closeContentReportDialog();
      else if (popup.id === "clubDealHubOverlay") closeClubDealHub();
      else if (popup.id === "dealPassOverlay") closeDealPassOverlay();
      else if (popup.id === "profileShareChoiceOverlay") closeProfileShareChoice();
      else if (popup.id === "profileQrOverlay") closeQrPopovers();
    }
    document.addEventListener("keydown", handleMediaPopupKey, true);

    document.addEventListener("keydown", (event) => {
      const openTvViewer = document.getElementById("profileTvViewer");
      if (openTvViewer && !openTvViewer.hidden && event.key === "ArrowUp") {
        event.preventDefault();
        showRelativeProfileTvVideo(-1);
        return;
      }
      if (openTvViewer && !openTvViewer.hidden && event.key === "ArrowDown") {
        event.preventDefault();
        showRelativeProfileTvVideo(1);
        return;
      }
      if (event.key === "Escape") {
        if (openTvViewer && !openTvViewer.hidden) {
          closeProfileTvViewer();
          return;
        }
      }
      const cardVenueLink = event.target.closest?.("[data-card-venue]");
      if (cardVenueLink && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        event.stopPropagation();
        openVenueFromName(cardVenueLink.dataset.cardVenue, {
          returnTo: customerDashboard.classList.contains("show") ? "customer-dashboard" : "",
          showFocusRing: true
        });
        return;
      }
      if (event.key === "Escape") {
        if (adminPreviewPopover && !adminPreviewPopover.hidden) {
          closeAdminPreview();
          return;
        }
        if (publicContactPopover && !publicContactPopover.hidden) {
          closePublicContactForm();
          return;
        }
      }
      if (event.key === "Escape" && profileBackdrop.classList.contains("show")) {
        if (profilePhotoViewer && !profilePhotoViewer.hidden) {
          closeProfilePhotoViewer();
          return;
        }
        if (internalProfileFrameId && !event.defaultPrevented) dismissProfileModal();
        event.preventDefault();
        return;
      }
      if (event.key === "Escape") closeUtilityMenu();
    });

    const homeBottomTv = document.getElementById("homeBottomTv");
    function createHomeTvFeeds(control, updateButton) {
      if (!control) return null;
      const followingButton = control.querySelector('[data-tv-mode="following"]');
      const dot = followingButton.querySelector(".tv-new-dot");
      let account = "", version = "", seen = 0, lastCheck = 0, timer = 0, pending = null;
      let latestPublication = 0, updatedRequest = null;
      const accountId = () => isCustomerSession() ? String(authSession.account.id || "") : "";
      const seenKey = () => "mydancrTvFollowingSeen:" + account;
      const isFollowing = () => results.dataset.tvFeed === "following";

      function hideUpdate() {
        updateButton.hidden = true;
      }

      function syncUpdate() {
        const available = isFollowing() ? !dot.hidden : updatedRequest === homeTvFeedRequest;
        updateButton.hidden = control.hidden || activeTab !== "tv" || homeTvFeedStatus !== "ready" || !available;
      }

      // Reuse the scoped count poll. An equal total can hide a new post
      // when another video expires during the same interval.
      function publication(city, venueId, total, publishedAt) {
        const latest = Date.parse(publishedAt) || 0;
        const changed = homeTvApprovedCount !== null &&
          (total > homeTvApprovedCount || (latestPublication && latest > latestPublication));
        latestPublication = latest;
        if (!isFollowing() && (city !== homeTvFeedCity || venueId !== homeTvFeedVenueId)) return;
        if (!total) updatedRequest = null;
        else if (changed && (isFollowing() || (homeTvFeedStatus === "ready" && !homeTvFeedAbort))) updatedRequest = homeTvFeedRequest;
        syncUpdate();
      }

      function acceptForYouUpdate() {
        if (updatedRequest === null) return;
        homeTvVisitId = crypto.randomUUID();
        updatedRequest = null;
      }

      updateButton.addEventListener("click", () => {
        if (updateButton.hidden || activeTab !== "tv" || homeTvFeedStatus !== "ready" || homeTvFeedAbort) return;
        hideUpdate();
        if (!isFollowing()) acceptForYouUpdate();
        homeTvFeedStatus = "loading";
        renderHomeTvFeed(homeTvFeedCity);
        void loadHomeTvFeed(homeTvFeedCity, homeTvFeedVenueId, homeTvFeedSelectedVideoId, { refresh: true });
      });

      function indicator(show) {
        dot.hidden = !show;
        followingButton.setAttribute("aria-label", show ? "Following, new videos available" : "Following");
        syncUpdate();
      }

      function stopChecking() {
        window.clearTimeout(timer);
        pending?.abort();
        pending = null;
      }

      function leave() {
        stopChecking();
        control.hidden = true;
        hideUpdate();
        if (isFollowing()) {
          homeTvFeedCity = "";
          homeTvFeedVideos = [];
          homeTvFeedNextCursor = null;
          delete results.dataset.tvFeed;
        }
      }

      function select(mode) {
        if (activeTab !== "tv") return;
        if (mode === "following" && !requireCustomerAccountForProfileAction(followingButton)) return;
        deactivateHomeTvFeed();
        // A public post can arrive while Following is playing. Switch
        // snapshots only when the viewer chooses For You again.
        if (mode === "for-you") acceptForYouUpdate();
        results.dataset.tvFeed = mode;
        homeTvFeedCity = "";
        renderHomeTvFeed(citySelect.value);
      }

      function received(payload) {
        if (!isFollowing() || account !== accountId()) return;
        // Ignore a status request started before this page was loaded.
        stopChecking();
        lastCheck = Date.now();
        version = payload.followingVersion || "";
        const latest = Date.parse(payload.videos?.[0]?.publishedAt);
        if (latest > seen) {
          seen = latest;
          try { localStorage.setItem(seenKey(), String(seen)); } catch {}
        }
        indicator(false);
      }

      // Announce new posts without interrupting playback. A changed
      // follow list does invalidate the personal feed.
      async function check() {
        if (!account || control.hidden || document.hidden || pending || activeTab !== "tv") return;
        window.clearTimeout(timer);
        const request = new AbortController();
        pending = request;
        lastCheck = Date.now();
        try {
          const status = await fetchJson("/api/public/tv?filter=following&status=1", {
            headers: discoveryRequestHeaders(), cache: "no-store", retries: 0, signal: request.signal
          });
          if (!status.ok || request.signal.aborted || account !== accountId()) return;
          if (status.requiresAccount) {
            indicator(false);
            if (isFollowing()) select("for-you");
            return;
          }
          const changed = version && version !== status.followingVersion;
          version = status.followingVersion;
          indicator(Date.parse(status.publishedAt) > seen);
          if (changed && isFollowing() && homeTvFeedStatus === "ready") select("following");
        } catch { /* A failed indicator check must not affect playback. */ }
        finally {
          if (pending === request) {
            pending = null;
            timer = window.setTimeout(check, 60000);
          }
        }
      }

      function sync() {
        const current = accountId();
        if (account !== current) {
          if (isFollowing() && (account || !current)) leave();
          else stopChecking();
          account = current;
          version = "";
          lastCheck = seen = 0;
          try { if (account) seen = Number(localStorage.getItem(seenKey())) || 0; } catch {}
          indicator(false);
        }
        control.hidden = false;
        syncUpdate();
        for (const button of control.querySelectorAll("[data-tv-mode]")) {
          button.setAttribute("aria-pressed", String(button.dataset.tvMode === (results.dataset.tvFeed || "for-you")));
        }
        if (current && !pending) {
          window.clearTimeout(timer);
          timer = window.setTimeout(check, Math.max(0, 60000 - (Date.now() - lastCheck)));
        }
      }

      control.addEventListener("click", event => {
        const button = event.target.closest("[data-tv-mode]");
        if (!button || button.getAttribute("aria-pressed") === "true" && dot.hidden) return;
        if (button === followingButton || isFollowing()) select(button.dataset.tvMode);
      });
      document.addEventListener("visibilitychange", () => document.hidden ? stopChecking() : void check());
      window.addEventListener("pageshow", () => void check());
      window.addEventListener("focus", () => { if (Date.now() - lastCheck > 5000) void check(); });
      return { sync, leave, received, publication, hideUpdate, followsChanged() {
        if (control.hidden) return;
        stopChecking();
        version = "";
        lastCheck = 0;
        if (isFollowing()) select("following");
        else void check();
      } };
    }

    const homeTvFeeds = createHomeTvFeeds(document.getElementById("homeTvFeeds"), document.getElementById("homeTvNewVideos"));
    homeClubFilters.addEventListener("click", (event) => {
      const button = event.target.closest("[data-club-hours]");
      if (!button || button.dataset.clubHours === clubHoursFilter) return;
      clubHoursFilter = button.dataset.clubHours;
      render();
    });
    const homeDestinationOrder = ["dancers", "tv", "venues"];
    const dancerDirectoryFilters = ["now", "not_now"];

    function dancerDirectoryFilterFromLocation() {
      const params = new URLSearchParams(window.location.search);
      const requestedFilter = params.get("dancer_filter");
      if (dancerDirectoryFilters.includes(requestedFilter)) return requestedFilter;
      return "now";
    }

    function homeDestinationFromLocation() {
      const requestedView = new URLSearchParams(window.location.search).get("view");
      if (requestedView === "tonight" || requestedView === "trending") return "dancers";
      return homeDestinationOrder.includes(requestedView) ? requestedView : "dancers";
    }

    function homeDestinationWasRequested() {
      const requestedView = new URLSearchParams(window.location.search).get("view");
      return homeDestinationOrder.includes(requestedView) || requestedView === "tonight" || requestedView === "trending";
    }

    function syncHomeDestinationLocation(nextTab) {
      if (!homeDestinationOrder.includes(nextTab)) return;
      const url = new URL(window.location.href);
      url.searchParams.set("city", citySelect.value);
      url.searchParams.set("view", nextTab);
      if (nextTab === "dancers") {
        url.searchParams.set("dancer_filter", dancerDirectoryFilter);
      } else {
        url.searchParams.delete("dancer_filter");
      }
      url.searchParams.delete("profile");
      url.searchParams.delete("venue");
      if (nextTab !== "tv") {
        url.searchParams.delete("tv_video");
        url.searchParams.delete("tv_venue");
      }
      const search = url.searchParams.toString();
      window.history.replaceState(
        {},
        document.title,
        `${url.pathname}${search ? `?${search}` : ""}${url.hash}`
      );
      rememberHomeDiscoveryDestination(nextTab);
    }

    function rememberHomeDiscoveryDestination(nextTab) {
      const params = new URLSearchParams(window.location.search);
      if (internalProfileFrameId || params.has("venue_preview") || params.has("auth")
        || params.has("dancr_dashboard") || !homeDestinationOrder.includes(nextTab)) return;
      const remembered = new URLSearchParams({ city: citySelect.value, view: nextTab });
      if (nextTab === "dancers") remembered.set("dancer_filter", dancerDirectoryFilter);
      try { window.sessionStorage.setItem("mydancr:home-return:v1", `/?${remembered}`); } catch { /* The dashboard can still use its referring homepage. */ }
    }

    // Local to this tab. Never reuse a deep link, preview or authentication URL.
    function discoveryPosition() {
      return {
        city: citySelect.value, tab: activeTab, scrollY: Math.max(0, window.scrollY || 0),
        dancerFilter: dancerDirectoryFilter, clubHours: clubHoursFilter,
        following: activeTab === "tv" && results.dataset.tvFeed === "following",
        distance: distanceSelect.value, venue: selectedVenueFilter()
      };
    }

    function saveDiscoveryPosition() {
      if (internalProfileFrameId || selectedVenueName || !homeDestinationOrder.includes(activeTab)) return;
      try {
        window.sessionStorage.setItem("mydancr:discovery-position:v1", JSON.stringify(discoveryPosition()));
      } catch { /* The normal destination URL still works without storage. */ }
    }

    function takeDiscoveryPosition(params) {
      if (internalProfileFrameId) return null;
      try {
        const key = "mydancr:discovery-position:v1";
        const raw = window.sessionStorage.getItem(key);
        window.sessionStorage.removeItem(key);
        if (!raw || !document.referrer || params.get("view") !== activeTab ||
          [...params.keys()].some(key => !["city", "view", "dancer_filter"].includes(key))) return null;
        const from = new URL(document.referrer);
        if (from.origin !== window.location.origin || !/^\/(dashboard|admin|vip|account)(\/|$)/.test(from.pathname)) return null;
        const saved = JSON.parse(raw);
        if (saved?.tab !== activeTab || saved.city !== citySelect.value || saved.city !== params.get("city") ||
          (activeTab === "dancers" && saved.dancerFilter !== dancerDirectoryFilter) ||
          !Number.isFinite(saved.scrollY) || saved.scrollY < 0) return null;
        return saved;
      } catch { return null; }
    }

    function restoreDiscoveryFilters(saved) {
      if (saved.tab === "venues" && saved.clubHours === "all") clubHoursFilter = "all";
      if (saved.tab === "tv" && saved.following === true && isCustomerSession()) results.dataset.tvFeed = "following";
      if ([...distanceSelect.options].some(option => option.value === saved.distance)) {
        distanceSelect.value = saved.distance;
        syncDistancePickerSelection();
      }
    }

    // Wait for the grid or TV feed to regain its height. A new tap, scroll or
    // destination cancels the pending restoration just like a normal tab landing.
    function restoreDiscoveryPosition(saved) {
      cancelHomeResultsFocus({ releaseTvLanding: true });
      const run = homeResultsFocusRun;
      const observer = typeof ResizeObserver === "function" ? new ResizeObserver(restore) : null;
      let pendingVenue = saved.venue && saved.venue !== "all" ? saved.venue : null;
      const timeout = window.setTimeout(stop, 4000);
      function stop() {
        observer?.disconnect();
        window.removeEventListener("pointerdown", stop, true);
        window.clearTimeout(timeout);
      }
      function restore() {
        if (run !== homeResultsFocusRun || activeTab !== saved.tab || selectedVenueName || citySelect.value !== saved.city) return stop();
        if (pendingVenue && venueSelect) {
          if (![...venueSelect.options].some(option => option.value === pendingVenue)) return;
          if (venueSelect.value !== pendingVenue) {
            venueSelect.value = pendingVenue;
            void loadLiveDiscovery(saved.city);
            render();
          }
          pendingVenue = null;
        }
        window.scrollTo({ top: saved.scrollY, left: 0, behavior: "instant" });
        if (Math.abs(window.scrollY - saved.scrollY) < 1) stop();
      }
      window.addEventListener("pointerdown", stop, { capture: true, once: true });
      if (observer) observer.observe(results);
      else window.requestAnimationFrame(restore);
    }

    function clearHomeDestinationLocation() {
      const url = new URL(window.location.href);
      url.searchParams.delete("view");
      url.searchParams.delete("dancer_filter");
      url.searchParams.delete("profile");
      url.searchParams.delete("venue");
      url.searchParams.delete("tv_video");
      url.searchParams.delete("tv_venue");
      const search = url.searchParams.toString();
      window.history.replaceState(
        {},
        document.title,
        `${url.pathname}${search ? `?${search}` : ""}${url.hash}`
      );
    }

    function activateHomeDestination(nextTab, options = {}) {
      if (!homeDestinationOrder.includes(nextTab)) return false;
      const previousDestinationIndex = homeDestinationOrder.indexOf(activeTab);
      const nextDestinationIndex = homeDestinationOrder.indexOf(nextTab);
      const transitionDirection = Math.sign(nextDestinationIndex - previousDestinationIndex);
      const leavingAnotherDestination = activeTab !== nextTab;
      if (nextTab === "venues" && leavingAnotherDestination) clubHoursFilter = "open";
      if (nextTab === "dancers") {
        dancerDirectoryFilter = dancerDirectoryFilters.includes(options.dancerFilter)
          ? options.dancerFilter
          : leavingAnotherDestination
            ? "now"
            : dancerDirectoryFilter;
      }
      if (profileBackdrop.classList.contains("show")) closeProfileModal();
      deactivateHomeTvFeed(nextTab !== "tv");
      deactivateHomeDiscoveryFeed();
      if (nextTab === "venues" && activeTab === "venues" && selectedVenueName) {
        selectedVenueName = null;
      }
      activeTab = nextTab;
      void loadLiveDiscovery(selectedCity());
      homeTvFeedLandingPending = nextTab === "tv" && options.scroll !== false;
      homeDiscoveryFeedOpen =
        nextTab === "venues" &&
        homeDiscoveryFeedUsesInlineLayout();
      tonightExpanded = false;
      dancersExpanded = false;
      if (activeTab !== "venues") selectedVenueName = null;
      document.querySelectorAll(".tab").forEach((item) => {
        const isActive = item.dataset.tab === nextTab;
        item.classList.toggle("active", isActive);
        item.setAttribute("aria-current", isActive ? "page" : "false");
      });
      const isTv = nextTab === "tv";
      homeBottomTv?.classList.toggle("active", isTv);
      homeBottomTv?.setAttribute("aria-current", isTv ? "page" : "false");
      syncHomeDestinationLocation(nextTab);
      render();
      if (options.scroll !== false) {
        homeResultsSmoothLandingPending = true;
        startHomeDestinationTransition(transitionDirection);
        focusHomeResults();
      }
      return true;
    }

    homeBottomTv?.addEventListener("click", (event) => {
      event.preventDefault();
      activateHomeDestination("tv");
    });
    window.addEventListener("touchstart", releaseHomeResultsLandingForUser, { passive: true, capture: true });
    window.addEventListener("wheel", releaseHomeResultsLandingForUser, { passive: true, capture: true });
    window.addEventListener("keydown", releaseHomeResultsLandingForUser, { capture: true });
    window.addEventListener("resize", handleHomeDiscoveryFeedViewportChange, { passive: true });
    window.addEventListener("orientationchange", handleHomeDiscoveryFeedViewportChange, { passive: true });
    window.visualViewport?.addEventListener("resize", handleHomeDiscoveryFeedViewportChange, { passive: true });

    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => activateHomeDestination(tab.dataset.tab || ""));
    });

    function installIphoneBottomNavigationTouch() {
      const isIphoneWebKit =
        /iP(?:hone|ad|od)/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      if (!discoveryTabs || !isIphoneWebKit) return;

      const MAX_MOVEMENT_PX = 10;
      const MAX_DURATION_MS = 900;
      let target = null;
      let startX = 0;
      let startY = 0;
      let startedAt = 0;

      function resetTap() {
        target = null;
        startX = 0;
        startY = 0;
        startedAt = 0;
      }

      function destinationFor(element) {
        if (!(element instanceof Element)) return "";
        const button = element.closest(".tab, #homeBottomTv");
        if (!button || !discoveryTabs.contains(button)) return "";
        return button.id === "homeBottomTv" ? "tv" : button.dataset.tab || "";
      }

      discoveryTabs.addEventListener("touchstart", (event) => {
        resetTap();
        if (event.touches.length !== 1) return;
        const destination = destinationFor(event.target);
        if (!homeDestinationOrder.includes(destination)) return;
        const touch = event.touches[0];
        target = destination;
        startX = touch.clientX;
        startY = touch.clientY;
        startedAt = Date.now();
      }, { passive: true });

      discoveryTabs.addEventListener("touchend", (event) => {
        if (!target || event.changedTouches.length !== 1) {
          resetTap();
          return;
        }
        const destination = target;
        const touch = event.changedTouches[0];
        const moved = Math.hypot(touch.clientX - startX, touch.clientY - startY);
        const elapsed = Date.now() - startedAt;
        resetTap();
        if (moved > MAX_MOVEMENT_PX || elapsed > MAX_DURATION_MS) return;
        if (event.cancelable) event.preventDefault();
        activateHomeDestination(destination);
      }, { passive: false });

      discoveryTabs.addEventListener("touchcancel", resetTap, { passive: true });
    }

    installIphoneBottomNavigationTouch();

    const homeDestinationSwipe = {
      startX: 0,
      startY: 0,
      startedAt: 0,
      tracking: false,
      axis: "pending"
    };
    const HOME_DESTINATION_SWIPE_MIN_PX = 34;
    const HOME_DESTINATION_SWIPE_FLICK_MIN_PX = 22;
    const HOME_DESTINATION_SWIPE_FLICK_VELOCITY = .32;
    const HOME_DESTINATION_SWIPE_DIRECTION_LOCK_PX = 10;
    const HOME_DESTINATION_SWIPE_HORIZONTAL_RATIO = 1.08;
    const HOME_DESTINATION_SWIPE_MAX_MS = 1400;
    const HOME_DESTINATION_SWIPE_EDGE_GUARD_PX = 20;

    function homeDestinationIsSelected() {
      return Boolean(discoveryTabs?.querySelector(".tab.active, .home-bottom-tv.active"));
    }

    function homeDestinationSwipeBlocked(target) {
      if (!(target instanceof Element)) return true;
      return Boolean(target.closest(
        "input, select, textarea, [contenteditable], [role='slider'], " +
        "iframe, #discoveryTabs, .global-mobile-bottom-nav, [data-global-navigation-swipe='ignore'], " +
        "#modalImage, #modalGallery, .profile-photo-viewer, " +
        ".profile-tv-strip-list, .profile-tv-viewer"
      ));
    }

    function setHomeDestinationSwipeOffset(deltaX) {
      const currentIndex = homeDestinationOrder.indexOf(activeTab);
      const direction = deltaX < 0 ? 1 : -1;
      const canMove =
        currentIndex >= 0 &&
        currentIndex + direction >= 0 &&
        currentIndex + direction < homeDestinationOrder.length;
      const resistance = canMove ? .16 : .05;
      const maxOffset = canMove ? 30 : 10;
      const offset = Math.max(-maxOffset, Math.min(maxOffset, deltaX * resistance));
      document.body.style.setProperty("--home-destination-swipe-offset", `${offset}px`);
      document.body.classList.add("home-destination-swipe-active");
    }

    function resetHomeDestinationSwipe() {
      homeDestinationSwipe.tracking = false;
      homeDestinationSwipe.startX = 0;
      homeDestinationSwipe.startY = 0;
      homeDestinationSwipe.startedAt = 0;
      homeDestinationSwipe.axis = "pending";
      document.body.classList.remove("home-destination-swipe-active");
      document.body.style.removeProperty("--home-destination-swipe-offset");
    }

    function moveToAdjacentHomeDestination(direction) {
      const currentIndex = homeDestinationOrder.indexOf(activeTab);
      const nextIndex = currentIndex + direction;
      if (currentIndex < 0 || nextIndex < 0 || nextIndex >= homeDestinationOrder.length) return false;
      return activateHomeDestination(homeDestinationOrder[nextIndex]);
    }

    document.addEventListener("touchstart", (event) => {
      resetHomeDestinationSwipe();
      if (
        window.innerWidth > 720 ||
        event.touches.length !== 1 ||
        !homeDestinationIsSelected() ||
        homeDestinationSwipeBlocked(event.target)
      ) return;
      const touch = event.touches[0];
      if (
        touch.clientX <= HOME_DESTINATION_SWIPE_EDGE_GUARD_PX ||
        touch.clientX >= window.innerWidth - HOME_DESTINATION_SWIPE_EDGE_GUARD_PX
      ) return;
      homeDestinationSwipe.startX = touch.clientX;
      homeDestinationSwipe.startY = touch.clientY;
      homeDestinationSwipe.startedAt = Date.now();
      homeDestinationSwipe.tracking = true;
    }, { passive: true, capture: true });

    document.addEventListener("touchmove", (event) => {
      if (!homeDestinationSwipe.tracking || event.touches.length !== 1) {
        resetHomeDestinationSwipe();
        return;
      }
      const touch = event.touches[0];
      const deltaX = touch.clientX - homeDestinationSwipe.startX;
      const deltaY = touch.clientY - homeDestinationSwipe.startY;
      const distanceX = Math.abs(deltaX);
      const distanceY = Math.abs(deltaY);

      if (homeDestinationSwipe.axis === "pending") {
        if (
          distanceX < HOME_DESTINATION_SWIPE_DIRECTION_LOCK_PX &&
          distanceY < HOME_DESTINATION_SWIPE_DIRECTION_LOCK_PX
        ) return;
        if (distanceY > distanceX * HOME_DESTINATION_SWIPE_HORIZONTAL_RATIO) {
          resetHomeDestinationSwipe();
          return;
        }
        if (distanceX <= distanceY * HOME_DESTINATION_SWIPE_HORIZONTAL_RATIO) return;
        homeDestinationSwipe.axis = "horizontal";
      }

      setHomeDestinationSwipeOffset(deltaX);
      if (event.cancelable) event.preventDefault();
    }, { passive: false, capture: true });

    document.addEventListener("touchend", (event) => {
      if (!homeDestinationSwipe.tracking || event.changedTouches.length !== 1) {
        resetHomeDestinationSwipe();
        return;
      }
      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - homeDestinationSwipe.startX;
      const deltaY = touch.clientY - homeDestinationSwipe.startY;
      const elapsed = Math.max(1, Date.now() - homeDestinationSwipe.startedAt);
      const distanceX = Math.abs(deltaX);
      const velocity = distanceX / elapsed;
      const isDeliberate =
        distanceX >= HOME_DESTINATION_SWIPE_MIN_PX ||
        (
          distanceX >= HOME_DESTINATION_SWIPE_FLICK_MIN_PX &&
          velocity >= HOME_DESTINATION_SWIPE_FLICK_VELOCITY
        );
      const isHorizontal =
        distanceX > Math.abs(deltaY) * HOME_DESTINATION_SWIPE_HORIZONTAL_RATIO;
      resetHomeDestinationSwipe();
      if (
        elapsed > HOME_DESTINATION_SWIPE_MAX_MS ||
        !isDeliberate ||
        !isHorizontal
      ) return;
      const moved = moveToAdjacentHomeDestination(deltaX < 0 ? 1 : -1);
      if (moved) event.preventDefault();
    }, { passive: false, capture: true });

    document.addEventListener("touchcancel", resetHomeDestinationSwipe, { passive: true, capture: true });

    homeFeedReturnHomeBtn?.addEventListener("click", returnToHomeDiscoveryMain);
    brandHome.addEventListener("click", returnToHomeDiscoveryMain);

    function cityPickerOptionMarkup(city) {
      const safeCity = escapeHtml(city);
      const selected = !userLocationOutsideMarkets && city === citySelect?.value;
      const summary = city === ALL_CITIES && cityDiscoveryStatsByName.size
        ? [...cityDiscoveryStatsByName.values()].reduce((total, item) => ({ dancers: total.dancers + item.dancers, venues: total.venues + item.venues }), { dancers: 0, venues: 0 })
        : cityDiscoveryStatsByName.get(city);
      // A cached summary can arrive after the current directory was refreshed.
      const stats = summary && selected && displayedCityTotal?.city === city
        ? { ...summary, dancers: displayedCityTotal.count } : summary;
      const statsLabel = stats
        ? `${stats.dancers.toLocaleString()} ${stats.dancers === 1 ? "dancer" : "dancers"} · ${stats.venues.toLocaleString()} ${stats.venues === 1 ? "club" : "clubs"}`
        : "";
      return `<button class="venue-picker-option city-picker-option" type="button" role="option" data-city-picker-value="${safeCity}" aria-selected="${selected}"><span class="discovery-option-check" aria-hidden="true"></span><span class="venue-picker-option-name">${safeCity}</span>${statsLabel ? `<span class="city-picker-stats">${escapeHtml(statsLabel)}</span>` : ""}</button>`;
    }
