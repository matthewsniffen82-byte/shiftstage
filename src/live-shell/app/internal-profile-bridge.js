    // An Internal roster hosts this same discovery viewer in an isolated frame.
    // Scoped profile data stays in memory and is never added to public discovery.
    const internalProfileFrameId = window.parent !== window
      ? new URLSearchParams(window.location.search).get("internal_profile") || "" : "";
    let internalRosterProfile = null;
    let internalProfileRevision = "";
    let internalProfileMediaIncomplete = false;
    let internalProfileLoadSequence = 0;
    let internalProfileTargetId = "";
    let dashboardCardId = "";
    let internalProfileToken = "";
    let internalVipVenueId = "";
    let internalProfileMediaController = new AbortController();
    let internalTableRequest = null;
    let internalVipRequest = null;

    let internalProfileActivity = {};
    const internalProfileMedia = new Map();
    let vipProfilePrefetch = null;
    let publicProfilePrefetch = null;

    // Restore the saved accent after browser recoloring without changing the
    // shape of the pin, tab underline or Request button in this reusable frame.
    function setInternalProfilePaint(accent, labelAccent) {
      const branded = /^#[0-9a-f]{6}$/i.test(accent);
      if (branded) document.body.dataset.internalProfileBranded = "true";
      else delete document.body.dataset.internalProfileBranded;
      function paint(id, color) {
        const matrix = document.getElementById(id);
        if (!matrix) return;
        const [r, g, b] = [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16) / 255);
        matrix.setAttribute("values", `0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 1 0`);
      }
      paint("internal-profile-brand-color", branded ? accent : "#6d28ff");
      // A staff label must not recolor the actions, metrics or media tabs.
      if (!branded && typeof labelAccent === "string" && /^#[0-9a-f]{6}$/i.test(labelAccent)) {
        document.body.dataset.internalProfileLabel = "true";
        document.body.style.setProperty("--profile-label-accent", labelAccent);
        paint("internal-profile-label-color", labelAccent);
      } else {
        delete document.body.dataset.internalProfileLabel;
        document.body.style.removeProperty("--profile-label-accent");
      }
    }

    const vipProfileUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    function prepareVipPhotoRow(entry, ids, session) {
      if (!Array.isArray(ids) || window.navigator?.connection?.saveData) return;
      const { profileId, venueId, controller, previews } = entry;
      const photos = [...new Set(ids.slice(0, 3))].filter(id => vipProfileUuid.test(id));
      if (!photos.length) return;
      // The scoped avatar endpoint resolves the current approved crop itself.
      // Start it with the row, then adopt the blob only after the profile read.
      const avatar = profileMediaPath("avatar", profileId, 320, venueId);
      previews.set(avatar, fetchProfileMedia(avatar, session, controller.signal, "high").catch(() => null));
      const row = photos.length > 1 && fetchProfileMedia(profileMediaPath("photo-row", profileId, 0, venueId), session, controller.signal, "high", true)
        .catch(() => null);
      for (const id of photos) {
        const path = profileMediaPath("photo", id, 640, venueId, profileId);
        previews.set(path, row ? row.then(form => form?.get(id)) : fetchProfileMedia(path, session, controller.signal, "high").catch(() => null));
      }
    }

    function requestVipProfile(profileId, venueId, previewPhotoIds) {
      const session = authSession;
      if (!vipProfileUuid.test(profileId || "") || !vipProfileUuid.test(venueId || "") || !session?.accessToken) return Promise.reject(new Error("Profile unavailable."));
      const cached = vipProfilePrefetch;
      if (cached?.profileId === profileId && cached.venueId === venueId && cached.accessToken === session.accessToken
        && cached.expiresAt > Date.now() && !cached.controller.signal.aborted) return cached.promise;
      cached?.controller.abort();
      const controller = new AbortController();
      const headers = { authorization: `Bearer ${session.accessToken}` };
      if (session.refreshToken) headers["x-dancr-refresh-token"] = session.refreshToken;
      const entry = { profileId, venueId, accessToken: session.accessToken, controller, previews: new Map(), expiresAt: Date.now() + 15000 };
      const timeout = window.setTimeout(() => controller.abort(), 15000);
      controller.signal.addEventListener("abort", () => {
        window.clearTimeout(timeout);
        entry.previews.clear();
      }, { once: true });
      entry.promise = fetch(`/api/internal/profile/${encodeURIComponent(profileId)}?vipVenueId=${encodeURIComponent(venueId)}`, { headers, cache: "no-store", signal: controller.signal, priority: "high" })
        .then(response => response.ok ? response.json() : null)
        .then(payload => {
          if (controller.signal.aborted || authSession?.accessToken !== session.accessToken || payload?.profile?.id !== profileId) throw new Error("Profile unavailable.");
          entry.ready = true;
          return payload.profile;
        }).catch(error => { controller.abort(); if (vipProfilePrefetch === entry) vipProfilePrefetch = null; throw error; })
        .finally(() => { if (!entry.previews.size) window.clearTimeout(timeout); });
      vipProfilePrefetch = entry;
      // Start the tapped card's first row alongside the profile. Only the
      // fresh profile response can promote a matching preview to a visible URL.
      prepareVipPhotoRow(entry, previewPhotoIds, session);
      return entry.promise;
    }

    function profileInitialPhotoUrl(value) {
      if (typeof value !== "string" || !/^(?:https?:\/\/|blob:https?:\/\/)/.test(value) || /[\u0000-\u0020]/.test(value)) return "";
      try {
        const url = new URL(value);
        return url.protocol !== "blob:" || url.origin === window.location.origin ? url.href : "";
      } catch { return ""; }
    }

    function internalProfileMatches(reference) {
      return internalRosterProfile && [internalRosterProfile.id, internalRosterProfile.slug, internalRosterProfile.name]
        .includes(String(reference || "").trim()) ? internalRosterProfile : null;
    }

    function profileMediaPath(kind, id, width, venueId, dancerId) {
      const params = new URLSearchParams();
      if (width) params.set("width", String(width));
      if (venueId) {
        params.set("vipVenueId", venueId);
        if (kind !== "avatar" && dancerId) params.set("dancerId", dancerId);
      }
      return `/api/internal/${kind}/${id}${params.size ? `?${params}` : ""}`;
    }

    async function fetchProfileMedia(path, session, signal, priority, row = false) {
      const headers = { authorization: `Bearer ${session.accessToken}` };
      if (session.refreshToken) headers["x-dancr-refresh-token"] = session.refreshToken;
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal.addEventListener("abort", cancel, { once: true });
      const timeout = window.setTimeout(cancel, row ? 2500 : 15000);
      try {
        const response = await fetch(path, { headers, cache: "no-store", signal: controller.signal, priority });
        if (!response.ok) throw new Error("Media unavailable.");
        const media = row ? await response.formData() : await response.blob();
        if (controller.signal.aborted || authSession?.accessToken !== session.accessToken) throw new Error("Media unavailable.");
        return media;
      } finally {
        window.clearTimeout(timeout);
        signal.removeEventListener("abort", cancel);
      }
    }

    function guestProfileMediaUrl(kind, id, token, revision = "", width = 0) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return "";
      const url = new URL(profileMediaPath(kind, id, width, internalVipVenueId, internalProfileTargetId), window.location.origin);
      url.searchParams.set("token", token);
      url.searchParams.set("revision", revision);
      return url.toString();
    }

    async function internalProfileMediaUrl(kind, id, token, revision = "", width = 0, priority = "auto") {
      if (token) return guestProfileMediaUrl(kind, id, token, revision, width);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return "";
      const path = profileMediaPath(kind, id, width, internalVipVenueId, internalProfileTargetId);
      // Staff media uses their existing venue session, never a public storage URL.
      const key = `${path}:${revision}`;
      if (!internalProfileMedia.has(key)) {
        const session = authSession;
        if (!session?.accessToken) return "";
        const scope = internalProfileMediaController;
        const preview = vipProfilePrefetch?.accessToken === session.accessToken && vipProfilePrefetch.previews.get(path);
        if (preview) vipProfilePrefetch.previews.delete(path);
        const fresh = () => fetchProfileMedia(path, session, scope.signal, priority);
        const download = preview ? preview.then(blob => {
          if (scope.signal.aborted || authSession?.accessToken !== session.accessToken) return null;
          return blob || fresh();
        }) : fresh();
        const request = download
          .then(blob => blob && !scope.signal.aborted && authSession?.accessToken === session.accessToken ? URL.createObjectURL(blob) : "")
          .catch(() => { if (internalProfileMedia.get(key) === request) internalProfileMedia.delete(key); return ""; });
        internalProfileMedia.set(key, request);
      }
      return internalProfileMedia.get(key);
    }

    async function readPublicProfile(slug, signal) {
      const response = await fetch(`/api/public/dancers/${encodeURIComponent(slug)}`, {
        cache: "no-store", credentials: "same-origin", signal,
      });
      return response.ok ? response.json() : null;
    }

    function cancelPublicProfilePress() {
      if (!publicProfilePrefetch) return;
      window.clearTimeout(publicProfilePrefetch.timer);
      publicProfilePrefetch.controller.abort();
      publicProfilePrefetch = null;
    }

    // One short-lived read on a real press. Only a matching click can adopt it.
    // Rendering, recording a view and loading media still require an open.
    function preparePublicProfile(profileId, slug) {
      if (internalProfileTargetId || window.navigator?.connection?.saveData
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(profileId || "")
        || typeof slug !== "string" || slug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return;
      cancelPublicProfilePress();
      const controller = new AbortController();
      const request = readPublicProfile(slug, controller.signal).then(payload => {
        if (publicProfilePrefetch?.controller === controller && payload?.ok && payload.profile?.id === profileId && payload.profile.verified === true) {
          publicProfilePrefetch.ready = true;
        }
        return payload;
      }).catch(() => {
        if (publicProfilePrefetch?.controller === controller) cancelPublicProfilePress();
        return null;
      });
      const timer = window.setTimeout(cancelPublicProfilePress, 1500);
      publicProfilePrefetch = { profileId, slug, controller, request, timer };
    }

    function vipProfileRequestState(request) {
      return request && typeof request.added === "boolean" && typeof request.disabled === "boolean"
        ? { added: request.added, disabled: request.disabled, message: String(request.message || "").slice(0, 500) } : null;
    }

    function vipCardMetrics(summary) {
      const { followerCount, profileViewsToday } = summary || {};
      if (![followerCount, profileViewsToday].every(value => Number.isSafeInteger(value) && value >= 0)) return null;
      return { followerCount, profileViewsToday, metricsUnavailable: false };
    }

    function setProfileMetricsPending(pending) {
      // Reserve each number's exact place until the scoped read supplies it.
      for (const number of document.querySelectorAll("#profileModal .profile-activity-metrics dd")) {
        number.style.visibility = pending && number.textContent === "—" ? "hidden" : "";
      }
    }

    function setProfileCardPending(pending, summary) {
      // Only the card and local queue are available before the scoped read.
      // Keep Back available and prevent opening unverified media or actions.
      document.querySelectorAll("#modalImage, #modalGallery, #profileModal .profile-modal-media-tabs, #profileModal .profile-options, #profileModal [data-open-venue]")
        .forEach(node => { node.inert = pending; });
      // A link without a thumbnail says nothing about approved photos.
      const empty = document.querySelector("#profileModal .profile-featured-empty");
      if (empty) empty.style.visibility = pending ? "hidden" : "";
      setProfileMetricsPending(pending);
      if (pending) {
        modalMediaEmpty.hidden = true;
        if (summary && [summary.photoCount, summary.videoCount].every(value => Number.isSafeInteger(value) && value >= 0)) {
          syncProfileMediaTabCounts(summary.photoCount, summary.videoCount);
        } else {
          // Keep the same space as the Home tabs while the totals are unknown.
          modalMediaPhotoCount.hidden = modalMediaTvCount.hidden = false;
          modalMediaPhotoCount.textContent = modalMediaTvCount.textContent = "…";
        }
      }
    }

    // Draw only the fields the dashboard already displayed. The card is never
    // registered as a profile, so it cannot authorize actions, analytics or media.
    function openDashboardCard(profileId, card, photoUrl, isPublic) {
      if (internalProfileFrameId !== "viewer" || !card || internalRosterProfile || dashboardCardId
        || internalProfileTargetId !== profileId || internalProfileToken || internalVipVenueId) return;
      const name = typeof card.stageName === "string" && card.stageName.trim();
      if (!name) return;
      dashboardCardId = profileId;
      const tapped = profileInitialPhotoUrl(photoUrl);
      const primary = isPublic && profileInitialPhotoUrl(card.primaryPhotoUrl);
      const photo = primary || tapped;
      // A card portrait is not evidence of the saved avatar crop.
      const avatar = profileInitialPhotoUrl(card.avatarUrl);
      const crop = /^(\d+(?:\.\d+)?)% (\d+(?:\.\d+)?)%$/.exec(card.avatarPosition || "");
      const pending = {
        id: profileId, name, city: selectedCity(), venue: typeof card.venueName === "string" ? card.venueName : "",
        internalRoster: true, dashboardCardPending: true, publicCardPending: isPublic,
        hidden: true, isPublic: false, metricsUnavailable: true, scheduled: card.workingNow === true,
        mainPhotoUrl: photo, avatarPhotoUrl: avatar, galleryPhotoUrls: photo ? [photo] : [],
        mainPhotoSrcSet: primary && typeof card.primaryPhotoSrcSet === "string" ? card.primaryPhotoSrcSet : "",
        avatarPhotoSrcSet: isPublic && avatar && typeof card.avatarSrcSet === "string" ? card.avatarSrcSet : "",
        avatarPhotoFocalX: crop ? Number(crop[1]) : 50, avatarPhotoFocalY: crop ? Number(crop[2]) : 50,
        ...(!isPublic && { tableRequest: card.tableRequest, rosterStatus: card.rosterStatus, performanceScore: card.performanceScore }),
      };
      document.body.dataset.internalProfileAudience = isPublic ? "public" : "staff";
      if (photo) document.body.style.setProperty("--profile-opening-photo", `url('${safeCssUrl(tapped || photo)}')`);
      openProfileModal(profileId, { dashboardCard: pending });
      prepareOpeningCard(card, avatar);
    }

    function displayDashboardProfile(profileId) {
      const fillCard = dashboardCardId === profileId;
      if (fillCard) {
        modalCity.style.visibility = "";
        modalProfileAvatar.style.visibility = "";
        if (!internalRosterProfile.mainPhotoUrl) document.body.style.removeProperty("--profile-opening-photo");
      }
      const videosReady = openProfileModal(profileId, { fillCard });
      if (fillCard) {
        dashboardCardId = "";
        setProfileCardPending(false);
      }
      return videosReady;
    }

    function openVipProfileCard(profileId, venueId, card, photo) {
      // Use the homepage modal from the first frame. Only copy fields already
      // on the tapped card. No private gallery or analytics until authorization.
      const name = typeof card?.stageName === "string" && card.stageName.trim();
      if (!name || internalRosterProfile || vipProfilePrefetch?.profileId !== profileId
        || vipProfilePrefetch.venueId !== venueId || vipProfilePrefetch.accessToken !== authSession?.accessToken) return;
      const working = card.workingNow === true;
      const avatar = profileInitialPhotoUrl(card.avatar?.url);
      internalRosterProfile = {
        id: profileId, name, city: selectedCity(), venue: typeof card.venueName === "string" ? card.venueName : "",
        internalRoster: true, internalGuestProfile: true, vipProfile: true, vipCardPending: true,
        hidden: true, isPublic: false, is_public: false, metricsUnavailable: true,
        ...vipCardMetrics(card.summary),
        avatarPhotoUrl: avatar, avatarPhotoFocalX: card.avatar?.focalX, avatarPhotoFocalY: card.avatar?.focalY,
        openingPhotoCount: card.summary?.photoCount,
        // The VIP endpoint always suppresses private table activity.
        requestsTonight: 0,
        scheduled: working, mainPhotoUrl: photo, galleryPhotoUrls: photo ? [photo] : [],
      };
      document.body.dataset.internalProfileAudience = "guest";
      if (photo) document.body.style.setProperty("--profile-opening-photo", `url('${safeCssUrl(photo)}')`);
      openProfileModal(profileId);
      prepareOpeningCard(card, avatar);
    }

    function prepareOpeningCard(card, avatar) {
      setProfileCardPending(true, card.summary);
      // Show the authorized roster's city with the name. A request without
      // roster details must never flash the viewer's default city.
      const city = typeof card.city === "string" && card.city.trim();
      if (city) modalCity.textContent = city;
      modalCity.style.visibility = city ? "" : "hidden";
      modalProfileAvatar.style.visibility = avatar ? "" : "hidden";
      if (typeof card.workingNow !== "boolean") {
        const shift = document.querySelector("#profileModal .profile-shift-card");
        if (shift) shift.style.visibility = "hidden";
        // The known photo now lives inside the pending status row.
        if (avatar) modalProfileAvatar.style.visibility = "visible";
      }
      document.documentElement.classList.add("internal-profile-ready");
    }

    // Customer cards use the same warm viewer, but only the public profile API
    // can supply their content. They never enter the staff media path.
    async function openPublicProfileMessage(event, signal) {
      if (signal?.aborted || internalProfileFrameId !== "viewer" || event.origin !== window.location.origin || event.source !== window.parent
        || event.data?.type !== "mydancr:public-profile-open"
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(event.data.profileId || "")
        || (!event.data.vipVenueId && (typeof event.data.slug !== "string" || !event.data.slug || event.data.slug.length > 200))) return;
      const { profileId, slug, vipVenueId } = event.data;
      const nextVipRequest = vipProfileRequestState(event.data.vipRequest);
      if (vipVenueId) {
        if (internalProfileTargetId && (internalProfileTargetId !== profileId || internalVipVenueId !== vipVenueId
          || vipProfilePrefetch?.accessToken !== authSession?.accessToken)) closeInternalProfileFrame(false);
        // Queue updates retain the open media and do not repeat the profile read.
        if (internalRosterProfile?.id === profileId && !internalRosterProfile.vipCardPending && internalVipVenueId === vipVenueId && !internalProfileMediaIncomplete
          && vipProfilePrefetch?.accessToken === authSession?.accessToken) {
          internalVipRequest = nextVipRequest;
          syncVipProfileRequestUi();
          if (document.body.dataset.internalProfilePresented) notifyProfileShown(profileId);
          return;
        }
        internalProfileTargetId = profileId;
        internalVipVenueId = vipVenueId;
        document.body.dataset.internalVipProfile = "true";
        internalVipRequest = nextVipRequest;
        const target = ++internalProfileLoadSequence;
        const initialPhotoUrl = profileInitialPhotoUrl(event.data.initialPhotoUrl);
        const read = requestVipProfile(profileId, vipVenueId, event.data.previewPhotoIds);
        // If the press already completed the read, paint the full profile
        // once instead of building and immediately replacing a partial card.
        if (!vipProfilePrefetch?.ready) openVipProfileCard(profileId, vipVenueId, event.data.vipCard, initialPhotoUrl);
        const profile = await read;
        if (target !== internalProfileLoadSequence) return;
        // Visit and request cards may not have had a roster preview list.
        if (vipProfilePrefetch && !vipProfilePrefetch.previews.size && profile.photos?.length > 1) {
          const main = profile.photos.find(photo => photo.is_primary) || profile.photos[0];
          prepareVipPhotoRow(vipProfilePrefetch, [main.id, ...profile.photos.filter(p => p !== main).map(p => p.id)], authSession);
        }
        const avatar = event.data.vipCard?.avatar;
        const initialAvatarUrl = avatar?.revision && avatar.revision === profile.avatarRevision ? avatar.url : "";
        return openInternalProfileMessage({ origin: event.origin, source: event.source, data: { type: "mydancr:internal-profile-open",
          profile: { ...profile, initialPhotoUrl, initialAvatarUrl }, vipVenueId, vipSummary: event.data.vipCard?.summary, vipRequest: internalVipRequest } });
      }
      const revision = `public:${profileId}:${slug}`;
      if (internalProfileRevision === revision) {
        internalVipRequest = nextVipRequest;
        syncVipProfileRequestUi();
        return;
      }
      if (internalProfileTargetId && dashboardCardId !== profileId) closeInternalProfileFrame(false);
      internalProfileTargetId = profileId;
      internalProfileRevision = revision;
      internalVipVenueId = vipVenueId || "";
      internalVipRequest = nextVipRequest;
      const sequence = ++internalProfileLoadSequence;
      const press = publicProfilePrefetch?.profileId === profileId && publicProfilePrefetch.slug === slug ? publicProfilePrefetch : null;
      if (press) {
        window.clearTimeout(press.timer);
        publicProfilePrefetch = null;
        internalProfileMediaController = press.controller;
      } else cancelPublicProfilePress();
      const controller = internalProfileMediaController;
      const timeout = window.setTimeout(() => controller.abort(), 15000);
      try {
        const read = press?.request || readPublicProfile(slug, controller.signal);
        const payload = await read;
        if (sequence !== internalProfileLoadSequence) return;
        const source = payload?.profile;
        if (controller.signal.aborted || !payload?.ok || source?.id !== profileId || source.verified !== true) throw new Error("Profile unavailable.");
        const city = String(source.city || selectedCity()).trim();
        if (!discoveryMarket(city)) markets[city] = { stats: { dancers: 0, shifts: 0, venues: 0 }, dancers: [], venues: [] };
        if (![...citySelect.options].some(option => option.value === city)) {
          const option = document.createElement("option");
          option.value = city; option.textContent = city; citySelect.append(option);
        }
        internalRosterProfile = {
          ...mapLiveDancer(source, isWorkingTonight(source, city), 0, {}),
          dashboardProfile: true,
          vipProfile: Boolean(internalVipRequest),
        };
        citySelect.value = city;
        // Start with the confirmed saved state already loaded by the dashboard.
        // These flags only paint controls; every action still uses its normal API.
        const actions = event.data.actions || {};
        setProfileFollowed(city, internalRosterProfile.name, actions.following === true);
        if (actions.following === true && actions.notificationsEnabled === true) enableProfileNotifications(city, internalRosterProfile.name);
        else disableProfileNotifications(city, internalRosterProfile.name);
        goingTonightSavedByProfile[internalRosterProfile.name] = actions.going === true;
        document.body.dataset.internalProfileAudience = "public";
        delete document.body.dataset.internalVenueBrand;
        delete document.body.dataset.venueGuestColor;
        document.body.style.removeProperty("--venue-guest-accent");
        document.body.style.removeProperty("--venue-guest-on-accent");
        document.body.style.removeProperty("--profile-media-tab-indicator-image");
        document.body.style.removeProperty("--internal-profile-accent");
        document.body.style.removeProperty("--internal-profile-on-accent");
        document.body.style.removeProperty("--internal-request-ink");
        setInternalProfilePaint();
        const videosReady = displayDashboardProfile(profileId);
        // The public image can still be decoding when the dashboard hands off
        // the animation. Keep the card beneath it, just like the staff viewer.
        const cardPhoto = profileInitialPhotoUrl(event.data.initialPhotoUrl);
        if (cardPhoto && internalRosterProfile.mainPhotoUrl) {
          document.body.style.setProperty("--profile-opening-photo", `url('${safeCssUrl(cardPhoto)}')`);
        }
        document.documentElement.classList.add("internal-profile-ready");
        await presentProfile(internalRosterProfile, sequence, [videosReady]);
      } catch (error) {
        if (sequence === internalProfileLoadSequence) throw error;
      } finally {
        window.clearTimeout(timeout);
      }
    }

    // Staff and VIP video tiles need only an authorized poster. Keep the full files
    // off the gallery's connection until a clip is actually selected.
    // Decode offscreen before revealing the avatar or first row of tiles.
    async function decodeProfileThumbnail(url, srcSet) {
      if (!url || !window.Image?.prototype?.decode) return true;
      const image = new window.Image();
      if (srcSet) {
        image.sizes = "96px";
        image.srcset = srcSet;
      }
      image.src = url;
      try { await image.decode(); return true; } catch { return false; }
    }

    function notifyProfileShown(profileId) {
      window.parent.postMessage({ type: "mydancr:internal-profile-shown", profileId }, window.location.origin);
    }

    // Only the confirmed Home modal crosses the frame boundary. Resolve the
    // opening row independently of later pages, video files and poster workers.
    async function presentProfile(profile, sequence, critical, rowReady) {
      if (document.body.dataset.internalProfilePresented) return;
      const current = () => sequence === internalProfileLoadSequence && internalRosterProfile === profile;
      const prepare = async () => {
        await rowReady;
        if (!current()) return;
        const row = [...document.querySelectorAll("#modalGallery [data-profile-photo-index] img")].slice(0, 3);
        const portrait = document.querySelector("#profileModal .profile-featured-photo");
        const images = [portrait, ...row].filter(image => image?.decode);
        await Promise.allSettled(images.map(image => image.decode()));
      };
      // A broken asset or slow secondary metric must not strand a verified
      // profile. Never start this budget before the scoped read succeeds.
      let timer;
      try {
        const ready = Promise.all([
          ...critical, prepare(),
          profile.dashboardProfile && decodeProfileThumbnail(profile.avatarPhotoUrl, profile.avatarPhotoSrcSet),
        ]);
        await Promise.race([ready, new Promise(resolve => { timer = window.setTimeout(resolve, 900); })]);
      } finally {
        window.clearTimeout(timer);
      }
      if (!current() || document.body.dataset.internalProfilePresented) return;
      document.body.dataset.internalProfilePresented = "true";
      setProfileMetricsPending(false);
      notifyProfileShown(profile.id);
      recordProfileOpen(profile, profile.city);
    }

    // Group the first three tiles without ever holding the profile or its
    // controls. A slow download gets at most 80ms to join a ready sibling.
    function thumbnailPaint(sequence, firstRow, paint) {
      const pending = new Set(firstRow);
      let timer, queued = false;
      const flush = () => {
        if (timer !== undefined) window.clearTimeout(timer);
        timer = undefined;
        pending.clear();
        if (queued || sequence !== internalProfileLoadSequence) return;
        queued = true;
        window.requestAnimationFrame(() => {
          queued = false;
          if (sequence === internalProfileLoadSequence) paint();
        });
      };
      return id => {
        pending.delete(id);
        if (!pending.size) flush();
        else timer ??= window.setTimeout(flush, 80);
      };
    }

    async function prepareSessionProfileVideos(viewed, clips, sequence) {
      const session = authSession;
      const current = () => sequence === internalProfileLoadSequence && authSession?.accessToken === session?.accessToken;
      // A likes or pin update must not blank posters that are still approved.
      const previousPosters = new Map(viewed.internalVideos.map(video => [video.id, video.posterUrl]));
      const videos = clips.map(clip => ({
        id: clip.id, caption: clip.caption, durationSeconds: clip.duration_seconds || 0, likeCount: clip.like_count || 0,
        isPinned: clip.is_pinned === true, publishedAt: clip.published_at, hasPoster: clip.has_poster,
        posterUrl: clip.has_poster ? previousPosters.get(clip.id) || "" : "",
        loadVideoUrl: async () => {
          if (!current()) return "";
          const url = await internalProfileMediaUrl("video", clip.id, "");
          return current() ? url : "";
        },
      })).sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
      viewed.internalVideos = videos;
      viewed.internalVideosRequest = Promise.resolve({ ok: true, videos });
      // Match Home's six eager posters. Protected URLs need explicit requests,
      // so defer the lazy rows until the Videos tab is actually selected.
      const needsPoster = video => video.hasPoster && !video.posterUrl;
      const posters = videos.slice(0, 6).filter(needsPoster);
      const firstRow = videos.slice(0, 3).filter(needsPoster);
      const paintPosters = thumbnailPaint(sequence, firstRow, () => {
        if (!current() || !modalGallery.profileTvVideos?.includes(videos[0])) return;
        renderProfileMediaLibrary();
        window.requestAnimationFrame(observeProfileMediaSentinel);
      });
      let next = 0;
      const loadPoster = async () => {
        while (current() && next < posters.length) {
          const video = posters[next++];
          const url = await internalProfileMediaUrl("video-poster", video.id, "", "", 0, "low");
          if (firstRow.includes(video) && current()) await decodeProfileThumbnail(url);
          if (!current()) return;
          video.posterUrl = url;
          internalProfileMediaIncomplete ||= !url;
          if (modalGallery.profileTvVideos?.includes(video)) {
            paintPosters(video);
            const viewer = document.getElementById("profileTvViewer");
            if (url && viewer && !viewer.hidden && viewer.profileTvVideos?.includes(video)) {
              syncProfileTvVideoLoading(viewer, Number(viewer.dataset.videoIndex || 0));
            }
          }
        }
      };
      const eager = Promise.all([loadPoster(), loadPoster()]);
      modalGallery.loadRemainingPosters = videos.length <= 6 ? null : () => {
        if (!current()) return;
        modalGallery.loadRemainingPosters = null;
        return eager.then(() => {
          if (!current()) return;
          posters.push(...videos.slice(6).filter(needsPoster));
          return Promise.all([loadPoster(), loadPoster()]);
        });
      };
      if (modalGallery.dataset.mediaTab === "video" && internalRosterProfile === viewed) void modalGallery.loadRemainingPosters?.();
      await eager;
    }

    async function openInternalProfileMessage(event, signal) {
      if (signal?.aborted || !internalProfileFrameId || event.origin !== window.location.origin || event.source !== window.parent
        || event.data?.type !== "mydancr:internal-profile-open"
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(event.data?.profile?.id || "")
        || (internalProfileFrameId !== "viewer" && event.data.profile.id !== internalProfileFrameId)) return;
      const source = event.data.profile;
      if (!Array.isArray(source.photos) || !Array.isArray(source.videos) || !Array.isArray(source.socialLinks)) return;
      const token = typeof event.data.token === "string" ? event.data.token : "";
      if (internalProfileTargetId && (internalProfileTargetId !== source.id || internalProfileToken !== token)) closeInternalProfileFrame(false);
      internalVipVenueId = typeof event.data.vipVenueId === "string" ? event.data.vipVenueId : "";
      internalVipRequest = internalVipVenueId ? event.data.vipRequest || null : null;
      // The live card already applied every queue change while the read ran.
      if (!internalRosterProfile?.vipCardPending) syncVipProfileRequestUi();
      internalProfileTargetId = source.id;
      internalProfileToken = token;
      document.body.dataset.internalProfileAudience = token || internalVipVenueId ? "guest" : "staff";
      // Carry the authorized club identity into this isolated profile document.
      // The venue identity stays scoped to this profile document.
      document.body.dataset.internalVenueBrand = typeof source.venueSlug === "string" ? source.venueSlug : "";
      delete document.body.dataset.venueGuestColor;
      document.body.style.removeProperty("--venue-guest-accent");
      document.body.style.removeProperty("--venue-guest-on-accent");
      // Only the authorized profile's saved accent can color its tabs and location pin.
      const mediaAccent = typeof source.internalAccent === "string" ? source.internalAccent.trim() : "";
      setInternalProfilePaint(mediaAccent, !token && !internalVipVenueId ? source.labelAccent : null);
      if (/^#[0-9a-f]{6}$/i.test(mediaAccent)) {
        document.body.style.setProperty("--profile-media-tab-indicator-image", `linear-gradient(${mediaAccent}, ${mediaAccent})`);
        document.body.style.setProperty("--internal-profile-accent", mediaAccent);
        const channels = mediaAccent.slice(1).match(/../g).map(value => parseInt(value, 16) / 255)
          .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
        const luminance = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
        document.body.style.setProperty("--internal-profile-on-accent", luminance > .179 ? "#050507" : "#ffffff");
        document.body.style.setProperty("--internal-request-ink", luminance > .179 ? "brightness(0)" : "none");
      } else {
        document.body.style.removeProperty("--profile-media-tab-indicator-image");
        document.body.style.removeProperty("--internal-profile-accent");
        document.body.style.removeProperty("--internal-profile-on-accent");
        document.body.style.removeProperty("--internal-request-ink");
      }
      internalTableRequest = token && event.data.request ? {
        tableLabel: String(event.data.request.tableLabel || "our table").slice(0, 60),
        busy: event.data.request.busy === true, message: String(event.data.request.message || ""),
        status: source.requestStatus, requestId: source.requestId, confirmed: event.data.request.confirmed === true,
      } : null;
      const { requestsTonight, requestStatus, requestId, tableRequest, rosterStatus, performanceScore, ...profileContent } = source;
      const requestContext = !token && tableRequest && ["pending", "acknowledged", "arrived", "closed"].includes(tableRequest.state)
        ? { id: String(tableRequest.id || ""), state: tableRequest.state, tableLabel: String(tableRequest.tableLabel || "Table").slice(0, 60), sample: tableRequest.sample === true } : null;
      const rosterContext = !token && ["Club roster only", "Public MyDancr only", "Both", "Affiliated", "Internal only", "External only", "Internal + External"].includes(rosterStatus) ? rosterStatus : null;
      const scoreContext = !token ? internalProfileScoreContext(performanceScore) : null;
      internalProfileActivity = { requestsTonight, requestStatus, requestId, tableRequest: requestContext, rosterStatus: rosterContext, performanceScore: scoreContext };
      const revision = JSON.stringify([profileContent, token, internalVipVenueId, Date.parse(source.workingUntil || "") > Date.now()]);
      if (internalRosterProfile) {
        internalRosterProfile.requestsTonight = requestsTonight;
        internalRosterProfile.requestStatus = requestStatus;
        internalRosterProfile.requestId = requestId;
        internalRosterProfile.tableRequest = requestContext;
        internalRosterProfile.rosterStatus = rosterContext;
        internalRosterProfile.performanceScore = scoreContext;
        syncInternalProfileRequestUi();
      }
      if (revision === internalProfileRevision && !internalProfileMediaIncomplete) {
        if (document.body.dataset.internalProfilePresented) notifyProfileShown(source.id);
        return;
      }
      internalProfileRevision = revision;
      const sequence = ++internalProfileLoadSequence;
      const city = String(source.city || selectedCity()).trim();
      // A private profile only needs its own city context, not a directory fetch.
      if (!discoveryMarket(city)) markets[city] = { stats: { dancers: 0, shifts: 0, venues: 0 }, dancers: [], venues: [] };
      if (![...citySelect.options].some(option => option.value === city)) {
        const option = document.createElement("option");
        option.value = city; option.textContent = city; citySelect.append(option);
      }
      const rosterOnly = internalVipVenueId && source.is_public === false;
      const cardMetrics = internalVipVenueId && source.is_public === true && vipCardMetrics(event.data.vipSummary);
      const external = rosterOnly ? null : cardMetrics || discoveryMarket(city)?.dancers?.find(item => item.id === source.id && isApprovedPublicProfile(item));
      const photoDetails = (photo, imageUrl) => ({
        id: photo.id, imageUrl,
        reviewStatus: "approved", isPrimary: photo.is_primary === true,
        isPinned: photo.is_pinned === true, sortOrder: photo.sort_order || 0, likeCount: photo.like_count || 0,
      });
      const mainPhoto = source.photos.find(photo => photo.is_primary) || source.photos[0];
      const gallery = source.photos.filter(photo => photo.id !== mainPhoto?.id);
      const photoOrder = mainPhoto ? [mainPhoto.id, ...gallery.map(photo => photo.id)] : [];
      const firstPhotos = new Set(photoOrder.slice(0, 3));
      const eagerPhotos = new Set(photoOrder.length <= PROFILE_MEDIA_PAGE_SIZE ? photoOrder : photoOrder.slice(0, 6));
      const photoMedia = async photo => {
        // Reuse watermarked display variants instead of downloading full masters
        // for the main card and every thumbnail. Guest images remain streamable.
        const priority = firstPhotos.has(photo.id) ? "high" : eagerPhotos.has(photo.id) ? "auto" : "low";
        const result = photoDetails(photo, await internalProfileMediaUrl("photo", photo.id, token, "", 640, priority));
        result.imageSrcSet = token ? (await Promise.all([320, 640, 1280].map(async width =>
          `${await internalProfileMediaUrl("photo", photo.id, token, "", width)} ${width}w`))).join(", ") : "";
        return result;
      };
      // The parent has already authorized this exact profile. Show its identity
      // immediately; even the main photo must not hold the viewer closed.
      const avatarRequest = internalProfileMediaUrl("avatar", source.id, token, source.avatarRevision, 320, "high");
      const primaryRequest = mainPhoto ? photoMedia(mainPhoto) : Promise.resolve(null);
      const previous = internalRosterProfile;
      const initialPhotoUrl = profileInitialPhotoUrl(source.initialPhotoUrl);
      const previousPhotos = new Map(previous?.submittedPhotos?.map(photo => [photo.id, photo]));
      const photos = source.photos.flatMap(photo => {
        const loaded = previousPhotos.get(photo.id);
        if (loaded?.imageUrl) return [{ ...loaded, ...photoDetails(photo, loaded.imageUrl) }];
        return photo === mainPhoto && initialPhotoUrl && (!previous || previous.vipCardPending)
          ? [photoDetails(photo, initialPhotoUrl)] : [];
      });
      internalProfileMediaIncomplete = false;
      const working = Date.parse(source.workingUntil || "") > Date.now();
      internalRosterProfile = {
        ...external, ...previous, id: source.id, slug: source.slug || external?.slug || "", name: source.stage_name, city,
        internalRoster: true, internalGuestProfile: Boolean(token || internalVipVenueId), vipProfile: Boolean(internalVipVenueId), vipCardPending: false, status: "Verified", photoStatus: "Approved",
        ...internalProfileActivity,
        // These flags remain private even though this authorized viewer can display the profile.
        hidden: true, isPublic: false, is_public: false,
        metricsUnavailable: external ? external.metricsUnavailable : previous?.metricsUnavailable ?? true,
        avatarPhotoFocalX: source.avatarPhotoFocalX ?? 50, avatarPhotoFocalY: source.avatarPhotoFocalY ?? 50,
        avatarRevision: source.avatarRevision, mediaAvatarUrl: "",
        avatarPhotoUrl: !previous?.vipCardPending && previous?.avatarRevision === source.avatarRevision ? previous?.avatarPhotoUrl || "" : "",
        avatarPhotoSrcSet: "", mainPhotoUrl: (photos.find(photo => photo.isPrimary) || photos[0])?.imageUrl || "", mainPhotoSrcSet: "",
        galleryPhotoUrls: photos.map(photo => photo.imageUrl), galleryPhotoSrcSets: [],
        galleryPhotoIds: photos.map(photo => photo.id), galleryPhotoLikeCounts: photos.map(photo => photo.likeCount),
        galleryPhotoPins: photos.map(photo => photo.isPinned), submittedPhotos: photos,
        internalVideos: previous?.internalVideos || [],
        socials: Object.fromEntries(source.socialLinks.map(link => [link.platform, link.url])),
        submittedSocials: [], socialLinks: source.socialLinks,
        venue: source.venueName, venueSlug: source.venueSlug || "", scheduled: working, tonight: working, liveTonight: working,
        time: working ? "Working now" : "Not working now", locationStatus: working ? "club_confirmed" : "self_reported",
        checkedInAt: working ? external?.checkedInAt || new Date(Date.now() - 1000).toISOString() : "",
        checkedOutAt: "", endedAt: "", workingStatus: working ? "club_confirmed" : "self_reported",
        locationVerificationExpiresAt: source.workingUntil || "",
        activeDeal: null, activeDeals: [], dealAttributionToken: "", dealAttributionTokens: {},
      };
      const viewed = internalRosterProfile;
      const loadedPhotos = new Map(photos.map(photo => [photo.id, photo]));
      // The homepage has the full gallery at open. Reserve the same positions
      // from the authorized list while individual private pictures arrive.
      modalGallery.profilePendingPhotoIds = photoOrder.length ? photoOrder : null;
      let photosLoading = source.photos.length > 0;
      // A visible card can stay in place while its protected images decode.
      // Use the same bounded frame as the thumbnails for ready replacements.
      let pendingPortrait = null, refreshAvatar = false;
      const publishPhotos = () => {
        if (sequence !== internalProfileLoadSequence) return;
        if (pendingPortrait) {
          setProfileMainPhoto(viewed.mainPhotoUrl, viewed.mainPhotoSrcSet, pendingPortrait);
          pendingPortrait = null;
        }
        if (refreshAvatar) {
          syncAvatar();
          refreshAvatar = false;
        }
        const gallery = photoOrder.map(id => loadedPhotos.get(id)).filter(photo => photo?.imageUrl);
        viewed.submittedPhotos = gallery;
        viewed.galleryPhotoUrls = gallery.map(photo => photo.imageUrl);
        viewed.galleryPhotoIds = gallery.map(photo => photo.id);
        viewed.galleryPhotoLikeCounts = gallery.map(photo => photo.likeCount);
        viewed.galleryPhotoPins = gallery.map(photo => photo.isPinned);
        viewed.galleryPhotoSrcSets = gallery.map(photo => photo.imageSrcSet || "");
        modalGallery.profilePhotoItems = profilePhotoGalleryItems(viewed, -1);
        if (!photosLoading) modalGallery.profilePendingPhotoIds = null;
        const count = modalGallery.profilePendingPhotoIds?.length || modalGallery.profilePhotoItems.length;
        modalGallery.profileVisiblePhotoCount = Math.min(count, Math.max(PROFILE_MEDIA_PAGE_SIZE, modalGallery.profileVisiblePhotoCount || 0));
        renderProfileMediaLibrary();
        const videoCount = modalGallery.profileTvVideos?.length || 0;
        syncProfileMediaTabCounts(count, videoCount);
        // The guest's first card may have only a portrait. Keep their selected
        // tab unless the authorized library has media only on the other tab.
        if (modalGallery.dataset.mediaTab === "photo" && !count && videoCount) setProfileMediaTab("video", false);
        if (modalGallery.dataset.mediaTab === "video" && !videoCount && count) setProfileMediaTab("photo", false);
        if (source.summaryOnly) {
          // The card supplies one photo, not the totals for either library.
          modalMediaPhotoCount.hidden = modalMediaTvCount.hidden = false;
          modalMediaPhotoCount.textContent = modalMediaTvCount.textContent = "…";
        }
        // An avatar-only request can have approved photos in flight and no
        // portrait to cover the empty state until the first one decodes.
        const portraitEmpty = document.querySelector("#profileModal .profile-featured-empty");
        if (portraitEmpty) portraitEmpty.style.visibility = photosLoading && !viewed.mainPhotoUrl ? "hidden" : "";
        const empty = document.getElementById("modalMediaEmpty");
        if (empty && modalGallery.dataset.mediaTab !== "video") {
          empty.hidden = source.summaryOnly === true || gallery.length > 0;
          empty.textContent = photosLoading ? "Loading photos…" : source.photos.length
            ? "Photos couldn’t load. Close and reopen the profile to try again." : "No approved profile photos yet.";
        }
        window.requestAnimationFrame(observeProfileMediaSentinel);
      };
      let avatarPending = true;
      let primaryPending = Boolean(mainPhoto);
      const staffProfile = !viewed.internalGuestProfile;
      // A same-revision roster update can arrive before the protected crop.
      // Never carry the opening image across an avatar change or withdrawal.
      const crop = staffProfile || viewed.vipProfile ? profileInitialPhotoUrl(source.initialAvatarUrl) : "";
      const sameCrop = previous?.avatarRevision === source.avatarRevision && previous?.openingAvatar === crop;
      viewed.openingAvatar = !previous || previous.vipCardPending || sameCrop ? crop : "";
      // A URL (including an authenticated blob) can arrive before it decodes.
      // Only retain a thumbnail still present in this authorized photo list.
      const portraitPreview = photos.find(photo => photo.id === mainPhoto?.id)?.imageUrl;
      const firstRow = !token ? photoOrder.slice(0, 3).filter(id => !loadedPhotos.has(id)) : [];
      // Group ready thumbnails when the portrait is already visible. Never
      // hold up the first usable staff photo for a slower neighbour.
      const paintPhotos = thumbnailPaint(sequence, viewed.vipProfile || portraitPreview ? firstRow : [], () => {
        if (photosLoading) publishPhotos();
      });
      const syncAvatar = () => {
        const avatar = document.getElementById("modalProfileAvatar");
        if (!avatar) return;
        // Only fall back to the portrait after the avatar request has failed.
        const url = viewed.avatarPhotoUrl || viewed.openingAvatar || (avatarPending ? "" : viewed.mainPhotoUrl);
        // A photo or video may already be open. Update only its avatar,
        // preserving playback, scroll position and the active controls.
        viewed.mediaAvatarUrl = url;
        viewed.mediaAvatarPending = !url && (avatarPending || primaryPending);
        for (const slot of document.querySelectorAll("[data-profile-media-avatar]")) {
          if (slot.dataset.profileMediaAvatar !== viewed.id) continue;
          const border = slot.querySelector("[data-dancer-avatar-border]");
          if (!border) continue;
          const image = border.querySelector("img");
          slot.style.visibility = viewed.mediaAvatarPending ? "hidden" : "";
          if (!url) { image?.remove(); continue; }
          const face = image || document.createElement("img");
          face.alt = "";
          face.style.objectPosition = avatarPhotoPosition(viewed.avatarPhotoFocalX, viewed.avatarPhotoFocalY);
          if (face.getAttribute("src") !== url) face.src = url;
          if (!image) {
            face.addEventListener("error", () => face.remove(), { once: true });
            border.append(face);
          }
        }
        const initials = avatar.querySelector("[data-dancer-avatar-border]");
        // A tap can beat the card's own lazy image. Reserve its space and
        // reveal initials only if both image requests finish without a photo.
        avatar.style.visibility = viewed.mediaAvatarPending ? "hidden" : "";
        if (!url && (previous?.mainPhotoUrl || previous?.avatarPhotoUrl || previous?.openingAvatar || crop)) {
          avatar.classList.remove("has-photo");
          avatar.style.removeProperty("background-image");
          if (initials) initials.textContent = viewed.name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
        }
        if (!url) return;
        avatar.classList.add("has-photo");
        const image = `url('${safeCssUrl(url)}')`;
        const fallback = viewed.openingAvatar;
        avatar.style.backgroundImage = fallback && fallback !== url
          ? `${image}, url('${safeCssUrl(fallback)}')` : image;
        avatar.style.setProperty("--custom-photo-position", avatarPhotoPosition(viewed.avatarPhotoFocalX, viewed.avatarPhotoFocalY));
        if (initials) initials.textContent = "";
      };
      const avatarReady = avatarRequest.then(async avatarPhotoUrl => {
        if (sequence !== internalProfileLoadSequence) return;
        if (avatarPhotoUrl && avatarPhotoUrl !== viewed.avatarPhotoUrl && (staffProfile || viewed.vipProfile || portraitPreview)) {
          const decoded = await decodeProfileThumbnail(avatarPhotoUrl);
          if (sequence !== internalProfileLoadSequence) return;
          if (!decoded) avatarPhotoUrl = "";
        }
        avatarPending = false;
        internalProfileMediaIncomplete ||= !avatarPhotoUrl;
        viewed.avatarPhotoUrl = avatarPhotoUrl || "";
        if (viewed.vipProfile && viewed.openingAvatar && photosLoading) {
          refreshAvatar = true;
          paintPhotos();
        } else syncAvatar();
      });
      const loadPhoto = async photo => {
        const isPrimary = photo.id === mainPhoto?.id;
        const result = await (isPrimary ? primaryRequest : photoMedia(photo));
        if (sequence !== internalProfileLoadSequence) return;
        // Keep the tapped portrait and its thumbnail painted while the browser
        // decodes the protected replacement. Other tiles never wait for it.
        let decodedPortrait;
        if (isPrimary && portraitPreview && result?.imageUrl !== portraitPreview && result?.imageUrl?.startsWith("blob:") && window.Image) {
          const image = new window.Image();
          image.src = result.imageUrl;
          try {
            await image.decode?.();
            if (image.complete && image.naturalWidth > 0) decodedPortrait = image;
          } catch {
            // Keep the card image if the larger version cannot be decoded.
            if (sequence === internalProfileLoadSequence) {
              internalProfileMediaIncomplete = true;
              primaryPending = false;
            }
            return;
          }
          if (sequence !== internalProfileLoadSequence) return;
        }
        internalProfileMediaIncomplete ||= !result?.imageUrl;
        if (isPrimary) primaryPending = false;
        if (!result?.imageUrl) {
          if (isPrimary) syncAvatar();
          return;
        }
        if (!isPrimary && firstRow.includes(photo.id)) {
          await decodeProfileThumbnail(result.imageUrl);
          if (sequence !== internalProfileLoadSequence) return;
        }
        loadedPhotos.set(photo.id, result);
        if (isPrimary) {
          viewed.mainPhotoUrl = result.imageUrl;
          viewed.mainPhotoSrcSet = result.imageSrcSet || "";
          if (portraitPreview && decodedPortrait) {
            pendingPortrait = decodedPortrait;
            // Avoid switching the avatar to the large portrait and then to
            // the dedicated crop a frame later.
            if (!viewed.avatarPhotoUrl && !avatarPending) refreshAvatar = true;
          } else {
            if (!viewed.avatarPhotoUrl) syncAvatar();
            if (!portraitPreview) setModalPhoto(portraitClass(-1), viewed.mainPhotoUrl);
            setProfileMainPhoto(viewed.mainPhotoUrl, viewed.mainPhotoSrcSet, decodedPortrait);
          }
        }
        paintPhotos(photo.id);
      };
      const openingPhotos = [];
      const startPhoto = photo => {
        const read = loadPhoto(photo);
        if (firstPhotos.has(photo.id)) openingPhotos.push(read);
        return read;
      };
      let nextPhoto = 0;
      const loadGallery = async () => {
        while (sequence === internalProfileLoadSequence && nextPhoto < gallery.length) {
          await startPhoto(gallery[nextPhoto++]);
        }
      };
      // Guest URLs are local strings. Staff and VIP photos each need an
      // authorized download, so leave bandwidth for the portrait and avatar.
      const photosReady = Promise.all([
        mainPhoto ? startPhoto(mainPhoto) : null,
        ...(token ? gallery.map(startPhoto) : Array.from({ length: Math.min(gallery.length, 3) }, loadGallery)),
      ]).then(() => { photosLoading = false; publishPhotos(); });
      const imagesReady = Promise.all([avatarReady, photosReady]);
      let mediaReady;
      if (!token) {
        mediaReady = Promise.all([imagesReady, prepareSessionProfileVideos(viewed, source.videos, sequence)]);
      } else {
        // Table guests get scoped playback URLs here, without downloading files.
        const videos = source.videos.map(video => ({
          id: video.id, videoUrl: guestProfileMediaUrl("video", video.id, token),
          posterUrl: video.has_poster ? guestProfileMediaUrl("video-poster", video.id, token) : "",
          caption: video.caption, durationSeconds: video.duration_seconds || 0, likeCount: video.like_count || 0,
          isPinned: video.is_pinned === true, publishedAt: video.published_at,
        }));
        internalProfileMediaIncomplete ||= videos.some((video, index) => !video.videoUrl || (source.videos[index].has_poster && !video.posterUrl));
        viewed.internalVideos = videos.filter(video => video.videoUrl).sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
        mediaReady = imagesReady;
      }
      citySelect.value = city;
      if (!previous) {
        displayDashboardProfile(source.id);
        if (viewed.mainPhotoUrl) {
          // Keep the authorized card visible under the full photo until it decodes.
          document.body.style.setProperty("--profile-opening-photo", `url('${safeCssUrl(viewed.mainPhotoUrl)}')`);
        }
      } else {
        // A roster poll can change likes, request counts or availability. Keep
        // the selected tab, playing video and scroll position intact.
        syncInternalProfileDetails(previous, viewed);
        if (previous.vipCardPending) {
          // Keep the same slot when the approved main acquires its media ID.
          if (mainPhoto && portraitPreview) {
            const first = modalGallery.querySelector('[data-profile-photo-index="0"]');
            if (first?.dataset.photoUrl === portraitPreview) first.dataset.stableMediaKey = `photo:${mainPhoto.id}`;
          }
          setProfileCardPending(false);
          if (!working) void refreshOpenProfileWorkingAlert();
        }
        if (previous.mainPhotoUrl && !photos.some(photo => photo.imageUrl === previous.mainPhotoUrl)) {
          document.body.style.removeProperty("--profile-opening-photo");
          setModalPhoto(portraitClass(-1), viewed.mainPhotoUrl);
          setProfileMainPhoto(viewed.mainPhotoUrl, viewed.mainPhotoSrcSet);
        }
      }
      // Publish the authorized video list with the photos, without a second
      // loading/empty/ready cycle or waiting for an unrelated image download.
      modalGallery.profileTvVideos = viewed.internalVideos;
      modalGallery.profileTvProfileName = viewed.name;
      modalGallery.profileVisibleVideoCount = Math.min(viewed.internalVideos.length, Math.max(PROFILE_MEDIA_PAGE_SIZE, modalGallery.profileVisibleVideoCount || 0));
      syncAvatar();
      publishPhotos();
      const identityCity = document.getElementById("modalCity");
      // Reserve the city line so the name stays put as the guest summary fills in.
      if (identityCity) identityCity.style.visibility = source.summaryOnly === true ? "hidden" : "";
      if (rosterOnly) {
        if (!viewed.metricsUnavailable) syncInternalProfilePublicMetrics({ metricsUnavailable: true });
      } else if (external) syncInternalProfilePublicMetrics(external);
      const pendingMetrics = !rosterOnly && !external && !!viewed.slug && !source.summaryOnly;
      setProfileMetricsPending(source.summaryOnly === true || pendingMetrics);
      const metricsReady = pendingMetrics && loadInternalProfilePublicMetrics(viewed, sequence).finally(() => {
        if (sequence === internalProfileLoadSequence) setProfileMetricsPending(false);
      });
      document.documentElement.classList.add("internal-profile-ready");
      // Hidden frames can suspend requestAnimationFrame. Commit the first row
      // explicitly before handing off, without waiting for the entire gallery.
      const rowReady = token || photoOrder.length <= 3 ? photosReady : Promise.all(openingPhotos).then(() => {
        if (photosLoading && !document.body.dataset.internalProfilePresented && !source.summaryOnly) publishPhotos();
      });
      const entrance = !source.summaryOnly && presentProfile(viewed, sequence, [avatarReady, metricsReady], rowReady);
      if (viewed.openingAvatar) {
        void decodeProfileThumbnail(crop).then(decoded => {
          if (decoded || sequence !== internalProfileLoadSequence || viewed.avatarPhotoUrl) return;
          viewed.openingAvatar = "";
          syncAvatar();
        });
      }
      await Promise.all([mediaReady, entrance]);
    }

    function syncInternalProfileDetails(previous, profile) {
      const name = document.getElementById("modalName");
      if (name && name.textContent !== profile.name) name.textContent = profile.name;
      const identityBadge = document.getElementById("modalIdentityBadge");
      if (identityBadge) identityBadge.innerHTML = window.MydancrIdentityBadge?.markup(profile.identityVerified, true) || "";
      const city = document.getElementById("modalCity");
      if (city && city.textContent !== profile.city) city.textContent = profile.city;
      if (previous.vipCardPending) {
        const modal = document.getElementById("profileModal");
        if (modal) modal.dataset.venueBrand = profile.venueSlug;
        // Fill in the real destination without rebuilding the Request button,
        // name, portrait, or metrics. A visit card can lack a shift entirely.
        const shift = document.querySelector("#profileModal .profile-shift-card");
        if (shift && (shift.style.visibility === "hidden" || previous.scheduled !== profile.scheduled || previous.venue !== profile.venue)) {
          shift.outerHTML = shiftsMarkup(profile, shiftStatus(profile), { city: profile.city });
          const portraitCopy = modal?.querySelector(".profile-portrait-copy");
          if (portraitCopy) syncProfilePortraitAvatar(portraitCopy);
        } else if (profile.scheduled) {
          const destination = shift?.querySelector("[data-open-venue]");
          if (destination) destination.dataset.openVenue = profile.venueSlug || profile.venue;
        }
        document.querySelectorAll(".profile-modal-avatar, .profile-featured-column").forEach(node => { node.dataset.workingNow = String(profile.scheduled); });
      } else if (previous.scheduled !== profile.scheduled || previous.venue !== profile.venue || previous.locationVerificationExpiresAt !== profile.locationVerificationExpiresAt) {
        const body = document.getElementById("modalBody");
        if (body) {
          body.innerHTML = profileModalGridMarkup(profile, { city: profile.city });
          syncProfilePortraitDetails();
        }
        document.querySelectorAll(".profile-modal-avatar, .profile-featured-column").forEach(node => { node.dataset.workingNow = String(profile.scheduled); });
      }
      syncInternalProfileRequestUi();
    }

    async function loadInternalProfilePublicMetrics(profile, sequence) {
      if (!profile.slug) return;
      try {
        const response = await fetch(`/api/public/dancers/${encodeURIComponent(profile.slug)}`, { signal: internalProfileMediaController.signal });
        const payload = response.ok ? await response.json() : null;
        if (sequence !== internalProfileLoadSequence || payload?.profile?.id !== profile.id) return;
        syncInternalProfilePublicMetrics(payload.profile);
      } catch { /* Internal-only profiles can remain unavailable to public metrics. */ }
    }

    function syncInternalProfilePublicMetrics(external) {
      if (!internalRosterProfile) return;
      internalRosterProfile.followerCount = external.followerCount;
      internalRosterProfile.profileViewsToday = external.profileViewsToday;
      internalRosterProfile.metricsUnavailable = external.metricsUnavailable;
      // A late count must not replace the activity bar or move the portrait
      // controls again after the opening transition.
      const followers = document.getElementById("modalFollowerCount");
      const label = document.getElementById("modalFollowerLabel");
      const views = document.getElementById("modalProfileViews");
      if (followers) {
        const count = followerNumber(internalRosterProfile, internalRosterProfile.city);
        const text = external.metricsUnavailable ? "—" : count.toLocaleString();
        const title = count === 1 ? "Follower" : "Followers";
        if (followers.textContent !== text) followers.textContent = text;
        if (label && label.textContent !== title) label.textContent = title;
      }
      if (views) {
        const text = external.metricsUnavailable ? "—" : profileViewsToday(internalRosterProfile, internalRosterProfile.city).toLocaleString();
        if (views.textContent !== text) views.textContent = text;
      }
    }

    function internalProfileRequestActionsMarkup(profile) {
      if (!internalTableRequest) return "";
      const sent = ["pending", "acknowledged"].includes(internalTableRequest.status);
      const confirmed = sent && internalTableRequest.confirmed;
      const label = internalTableRequest.busy ? sent ? "Cancelling…" : "Sending…" : confirmed ? "Request sent" : sent ? "Cancel" : "Request";
      const accessibleLabel = internalTableRequest.busy || confirmed ? label : `${sent ? "Cancel request" : "Request"} at ${internalTableRequest.tableLabel}`;
      const content = confirmed ? `<span class="internal-request-sent-label">${escapeHtml(label)}</span>`
        : sent || internalTableRequest.busy ? escapeHtml(label)
        : `<span class="internal-request-label">${escapeHtml(label)}</span><span aria-hidden="true">›</span>`;
      return `<div class="internal-profile-request">
        <div class="modal-actions profile-actions-compact profile-venue-actions"><button type="button" class="action-btn profile-action-icon-control" aria-label="${escapeHtml(accessibleLabel)}" data-internal-table-request ${sent ? "data-request-sent" : ""} ${confirmed || internalTableRequest.busy || (sent ? !internalTableRequest.requestId : !profile.scheduled) ? "disabled" : ""} aria-busy="${internalTableRequest.busy}">${content}</button></div>
        <p role="status" class="internal-profile-request-status">${escapeHtml(internalTableRequest.message || (internalTableRequest.status === "acknowledged" ? "Seen by club staff." : sent ? "Sent to club staff. Availability is confirmed by staff." : ""))}</p>
      </div>`;
    }

    function vipProfileRequestActionsMarkup(profile) {
      if (!profile?.vipProfile || !internalVipRequest) return "";
      const { added, disabled } = internalVipRequest;
      return `<div class="vip-profile-queue">
        <button type="button" class="action-btn vip-profile-queue-action" data-vip-profile-request
          ${disabled ? "disabled" : ""} aria-pressed="${Boolean(added)}" aria-live="polite">${added ? "Requested" : "Request"}</button>
        <p role="status" class="internal-profile-request-status">${escapeHtml(internalVipRequest.message)}</p>
      </div>`;
    }

    function syncVipProfileRequestUi() {
      const actions = document.querySelector(".vip-profile-queue");
      if (!actions || !internalRosterProfile?.vipProfile) return;
      const feedback = document.querySelector("#profileModal > .internal-profile-request-status")
        || actions.querySelector(".internal-profile-request-status");
      if (!internalVipRequest) {
        feedback?.remove();
        actions.remove();
        return;
      }
      // Keep the same button focused as the dashboard confirms each selection.
      const button = actions.querySelector("[data-vip-profile-request]");
      const { added, disabled, message } = internalVipRequest;
      button.disabled = disabled;
      button.setAttribute("aria-pressed", String(added));
      button.textContent = added ? "Requested" : "Request";
      if (feedback) feedback.textContent = message;
    }

    function sendVipProfileRequest() {
      if (!internalRosterProfile?.vipProfile || !internalVipRequest || internalVipRequest.disabled) return;
      window.parent.postMessage({ type: "mydancr:vip-profile-request", profileId: internalRosterProfile.id,
        selected: !internalVipRequest.added }, window.location.origin);
    }

    function internalProfileTableRequestMarkup(profile) {
      const request = profile?.internalRoster && !profile.internalGuestProfile ? profile.tableRequest : null;
      const label = { pending: "New request", acknowledged: "Seen by staff", arrived: "Arrived at table", closed: "Request closed" }[request?.state];
      if (!label) return "";
      return `<div class="internal-profile-table-context" data-state="${escapeHtml(request.state)}" role="status"><span>${escapeHtml(request.tableLabel)}</span><strong>${request.sample ? "Sample · " : ""}${label}</strong></div>`;
    }

    function internalProfileRosterStatusMarkup(profile) {
      const label = profile?.internalRoster && !profile.internalGuestProfile ? profile.rosterStatus : null;
      if (!["Club roster only", "Public MyDancr only", "Both", "Affiliated", "Internal only", "External only", "Internal + External"].includes(label)) return "";
      return `<div class="internal-profile-roster-status" role="status">${escapeHtml(label)}</div>`;
    }

    function internalProfileScoreContext(score) {
      if (!score || !["tonight", "7d", "14d", "30d", "all"].includes(score.period)
        || (score.value !== null && (!Number.isInteger(score.value) || score.value < 0 || score.value > 100))
        || typeof score.early !== "boolean") return null;
      return { value: score.value, period: score.period, early: score.early };
    }

    function internalProfilePerformanceScoreMarkup(profile) {
      const score = profile?.internalRoster && !profile.internalGuestProfile ? internalProfileScoreContext(profile.performanceScore) : null;
      if (!score) return "";
      const period = { tonight: "Tonight", "7d": "7 days", "14d": "14 days", "30d": "30 days", all: "All time" }[score.period];
      return `<div class="internal-profile-performance-score" role="status"><span>Overall score</span><strong>${score.value === null ? "—" : `${score.value}<span> /100</span>`}</strong><small>${period}${score.value === null ? " · Not enough data" : score.early ? " · Early data" : ""}</small></div>`;
    }

    function syncInternalProfileRequestUi() {
      const score = document.querySelector(".internal-profile-performance-score");
      const scoreMarkup = internalProfilePerformanceScoreMarkup(internalRosterProfile);
      if (score) score.outerHTML = scoreMarkup;
      else if (scoreMarkup) document.querySelector("#profileModal .profile-portrait-context")?.insertAdjacentHTML("afterbegin", scoreMarkup);
      const rosterStatus = document.querySelector(".internal-profile-roster-status");
      const rosterMarkup = internalProfileRosterStatusMarkup(internalRosterProfile);
      if (rosterStatus) rosterStatus.outerHTML = rosterMarkup;
      else if (rosterMarkup) document.querySelector("#profileModal .profile-portrait-context")?.insertAdjacentHTML("afterbegin", rosterMarkup);
      const context = document.querySelector(".internal-profile-table-context");
      const contextMarkup = internalProfileTableRequestMarkup(internalRosterProfile);
      if (context) context.outerHTML = contextMarkup;
      else if (contextMarkup) document.querySelector("#profileModal .profile-portrait-context")?.insertAdjacentHTML("afterbegin", contextMarkup);
      const count = document.getElementById("internalRequestsTonight");
      if (count) count.textContent = Number.isSafeInteger(internalRosterProfile.requestsTonight) && internalRosterProfile.requestsTonight >= 0 ? internalRosterProfile.requestsTonight.toLocaleString() : "—";
      const actions = document.querySelector(".internal-profile-request");
      if (actions) {
        actions.outerHTML = internalProfileRequestActionsMarkup(internalRosterProfile);
        syncProfilePortraitDetails();
      }
    }

    function sendInternalTableRequest() {
      if (!internalRosterProfile || !internalTableRequest || internalTableRequest.busy || internalTableRequest.confirmed) return;
      const cancel = ["pending", "acknowledged"].includes(internalTableRequest.status);
      if (cancel ? !internalTableRequest.requestId : !internalRosterProfile.scheduled) return;
      internalTableRequest.busy = true;
      internalTableRequest.message = "";
      syncInternalProfileRequestUi();
      window.parent.postMessage({ type: cancel ? "mydancr:internal-table-cancel" : "mydancr:internal-table-request", profileId: internalRosterProfile.id, ...(cancel ? { requestId: internalTableRequest.requestId } : {}) }, window.location.origin);
    }

    function closeInternalProfileFrame(notifyParent = true) {
      cancelPublicProfilePress();
      vipProfilePrefetch?.controller.abort();
      vipProfilePrefetch = null;
      if (!internalProfileFrameId) return;
      const profileId = internalProfileTargetId;
      internalProfileLoadSequence += 1;
      delete document.body.dataset.internalProfilePresented;
      if (dashboardCardId || internalRosterProfile) setProfileCardPending(false);
      dashboardCardId = "";
      internalRosterProfile = null;
      internalTableRequest = null;
      internalVipRequest = null;
      internalProfileTargetId = "";
      delete document.body.dataset.internalVipProfile;
      delete document.body.dataset.internalVenueBrand;
      document.body.style.removeProperty("--profile-opening-photo");
      const avatar = document.getElementById("modalProfileAvatar");
      if (avatar) {
        avatar.style.visibility = "";
        avatar.style.backgroundImage = "";
      }
      document.body.style.removeProperty("--profile-media-tab-indicator-image");
      document.body.style.removeProperty("--internal-profile-accent");
      document.body.style.removeProperty("--internal-profile-on-accent");
      document.body.style.removeProperty("--internal-request-ink");
      setInternalProfilePaint();
      internalProfileToken = "";
      internalVipVenueId = "";
      internalProfileRevision = "";
      internalProfileMediaIncomplete = false;
      internalProfileMediaController.abort();
      internalProfileMediaController = new AbortController();
      internalProfileMedia.forEach(promise => { void promise.then(url => { if (url) URL.revokeObjectURL(url); }); });
      internalProfileMedia.clear();
      modalGallery.profileTvLoadRequest = null;
      modalGallery.dataset.profileMediaProfile = "";
      modalGallery.profileMediaScope = "";
      modalGallery.loadRemainingPosters = null;
      modalGallery.profilePhotoItems = [];
      modalGallery.profilePendingPhotoIds = null;
      modalGallery.profileTvVideos = [];
      if (profileId && notifyParent) window.parent.postMessage({ type: "mydancr:internal-profile-close", profileId }, window.location.origin);
    }

    function startInternalProfileAuth(mode) {
      if (!internalProfileFrameId || !internalRosterProfile) return false;
      window.parent.postMessage({ type: "mydancr:internal-profile-auth", profileId: internalRosterProfile.id, mode }, window.location.origin);
      return true;
    }

    function syncInternalProfileCardSize() {
      if (!internalProfileFrameId || window.parent === window) return;
      const modal = document.getElementById("profileModal");
      if (!modal) return;
      // In an iframe, svh resolves to the frame's height, which grows when the
      // phone's browser bars collapse. Resolve the shared homepage size in the
      // parent document so its portrait remains identical to a normal profile.
      const size = getComputedStyle(document.documentElement).getPropertyValue("--dancr-scroll-card-height").trim();
      if (!size) return;
      let measure;
      try {
        const host = window.parent.document;
        measure = host.createElement("div");
        measure.setAttribute("aria-hidden", "true");
        measure.style.cssText = "all:initial;position:fixed;visibility:hidden;pointer-events:none;width:0;min-height:0;max-height:none;padding:0;border:0;margin:0;box-sizing:content-box";
        measure.style.height = size;
        host.body.appendChild(measure);
        const height = measure.getBoundingClientRect().height;
        if (Number.isFinite(height) && height > 0) modal.style.setProperty("--dancr-scroll-card-height", `${height}px`);
      } catch {
        // A standalone or unavailable host retains the shared CSS fallback.
      } finally {
        measure?.remove();
      }
    }

    function initializeInternalProfileFrame() {
      if (!internalProfileFrameId) return;
      // Prepare the viewer code alongside its CSS, without reading any dancer data.
      void loadShellStyles("profile").catch(() => {});
      if (canWarmAdjacentVideo()) void loadLiveShellFeature("profile").catch(() => {});
      const profileModal = document.getElementById("profileModal");
      if (profileModal && !profileModal.querySelector(".internal-profile-powered-by")) {
        const credit = document.createElement("footer");
        credit.className = "internal-profile-powered-by";
        credit.innerHTML = '<a href="https://www.mydancr.com" target="_blank" rel="noopener noreferrer"><span>Powered by MyDancr</span><span>www.mydancr.com</span></a>';
        profileModal.append(credit);
      }
      syncInternalProfileCardSize();
      window.addEventListener("resize", syncInternalProfileCardSize);
      document.addEventListener("click", event => {
        if (event.target instanceof Element && event.target.closest("[data-internal-table-request]")) sendInternalTableRequest();
        if (event.target instanceof Element && event.target.closest("[data-vip-profile-request]")) sendVipProfileRequest();
      });
      window.addEventListener("message", event => {
        if (event.origin !== window.location.origin || event.source !== window.parent) return;
        if (event.data?.type === "mydancr:public-profile-prefetch" && internalProfileFrameId === "viewer") {
          preparePublicProfile(event.data.profileId, event.data.slug);
          return;
        }
        if (event.data?.type === "mydancr:public-profile-cancel") {
          cancelPublicProfilePress();
          return;
        }
        if (event.data?.type === "mydancr:vip-profile-prefetch" && internalProfileFrameId === "viewer") {
          if (!internalProfileTargetId) void requestVipProfile(event.data.profileId, event.data.vipVenueId, event.data.previewPhotoIds).catch(() => {});
          return;
        }
        if (event.data?.type === "mydancr:internal-profile-clear") {
          closeProfileModal();
          return;
        }
        if (event.origin === window.location.origin && event.source === window.parent && event.data?.type === "mydancr:internal-profile-auth-error") {
          showToast(event.data.message);
          return;
        }
        if (event.data?.type === "mydancr:vip-profile-state") {
          if (internalProfileFrameId !== "viewer" || !internalVipVenueId || event.data.vipVenueId !== internalVipVenueId
            || event.data.profileId !== internalProfileTargetId || !authSession?.accessToken
            || vipProfilePrefetch?.accessToken !== authSession.accessToken) return;
          // A tap during authorization is reflected in the first render.
          internalVipRequest = vipProfileRequestState(event.data.vipRequest);
          if (internalRosterProfile) syncVipProfileRequestUi();
          return;
        }
        const targetId = event.data?.profileId || event.data?.profile?.id;
        if (targetId && targetId !== internalProfileTargetId) syncInternalProfileCardSize();
        // Paint the tapped card even if the scoped profile reader is still downloading.
        const publicOpen = event.data?.type === "mydancr:public-profile-open";
        const staffCard = event.data?.type === "mydancr:dashboard-profile-card";
        // A completed press already has the stats and gallery. Paint once, like Home.
        const publicReady = publicProfilePrefetch?.ready && publicProfilePrefetch.profileId === targetId
          && publicProfilePrefetch.slug === event.data.slug;
        if (staffCard || (publicOpen && !publicReady && !event.data.vipVenueId && event.data.dashboardCard)) {
          if (internalProfileFrameId !== "viewer" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId || "")) return;
          if (internalProfileTargetId && internalProfileTargetId !== targetId) closeInternalProfileFrame(false);
          internalProfileTargetId = targetId;
          openDashboardCard(targetId, staffCard ? event.data.card : event.data.dashboardCard, event.data.initialPhotoUrl, publicOpen);
          if (staffCard) return;
        }
        // Clearing the frame must also invalidate a read queued behind the feature script.
        const signal = internalProfileMediaController.signal;
        const opening = publicOpen ? openPublicProfileMessage(event, signal) : openInternalProfileMessage(event, signal);
        void opening.catch(() => {
          const profileId = event.data?.profileId || event.data?.profile?.id;
          if (profileId !== internalProfileTargetId) return;
          internalProfileRevision = "";
          window.parent.postMessage({ type: "mydancr:internal-profile-error", profileId }, window.location.origin);
        });
      });
      window.addEventListener("pagehide", () => {
        closeInternalProfileFrame();
      }, { once: true });
      window.parent.postMessage({ type: "mydancr:internal-profile-ready" }, window.location.origin);
    }
