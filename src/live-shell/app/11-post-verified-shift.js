

    function postVerifiedShift() {
      openUnifiedDashboard("dancer", "dancer-schedule");
    }

    function venueDetails(venue, city) {
      const venueCity = venue.city || city;
      const state = venue.state || stateByCity[venueCity] || "";
      return {
        ...venue,
        city: venueCity,
        state,
        distanceLabel: venueDistanceLabel(venue),
        address: venue.address || "",
        hours: venue.hours || ""
      };
    }

    function venueOperatingStatus(hours, city = selectedCity(), now = new Date(), openDays, weeklyHours) {
      // Compact card copy; full opening ranges remain available on club profiles.
      const cardSummary = (week, today, current, open, activeIndex) => {
        const active = week[activeIndex], names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        const clock = value => `${Math.floor(value / 60) % 12 || 12}${value % 60 ? ":" + String(value % 60).padStart(2, "0") : ""} ${value < 720 ? "AM" : "PM"}`;
        const cardLabel = open ? "Open" : "Closed";
        let cardHoursLabel = open ? active.mode === "24-hours" ? "24 hours" : `Closes ${clock(active.end)}` : "";
        if (!open) for (let offset = 0; offset <= 7; offset++) {
          const index = (today + offset) % 7, next = week[index];
          if (next.mode === "closed" || offset === 0 && next.start <= current) continue;
          cardHoursLabel = `Opens ${offset ? names[index] + " " : ""}${clock(next.start)}`;
          break;
        }
        return { cardLabel, cardHoursLabel };
      };
      if (Array.isArray(weeklyHours) && weeklyHours.length === 7) {
        const clock = value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value || "") ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : null;
        const valid = weeklyHours.every(day => day && (day.mode === "closed" || day.mode === "24-hours"
          || (day.mode === "custom" && clock(day.opensAt) !== null && clock(day.closesAt) !== null && day.opensAt !== day.closesAt)));
        if (!valid) return { state: "unknown", label: "Hours unavailable", hoursLabel: "" };
        const local = cityWallClock(now, city), today = local.getUTCDay(), yesterday = (today + 6) % 7;
        const current = local.getUTCHours() * 60 + local.getUTCMinutes();
        const day = weeklyHours[today], previous = weeklyHours[yesterday];
        const todayOpen = day.mode === "24-hours" || (day.mode === "custom" && current >= clock(day.opensAt)
          && (clock(day.closesAt) < clock(day.opensAt) || current < clock(day.closesAt)));
        const overnight = previous.mode === "custom" && clock(previous.closesAt) < clock(previous.opensAt) && current < clock(previous.closesAt);
        const index = !todayOpen && overnight ? yesterday : today, active = weeklyHours[index];
        const format = time => `${Number(time.slice(0, 2)) % 12 || 12}:${time.slice(3)} ${Number(time.slice(0, 2)) < 12 ? "AM" : "PM"}`;
        const sameEveryDay = weeklyHours.every(item => item.mode === weeklyHours[0].mode && item.opensAt === weeklyHours[0].opensAt && item.closesAt === weeklyHours[0].closesAt);
        const hoursLabel = (sameEveryDay ? "" : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][index] + " · ")
          + (active.mode === "closed" ? "Closed" : active.mode === "24-hours" ? "24 hours" : `${format(active.opensAt)} – ${format(active.closesAt)}`);
        return { state: todayOpen || overnight ? "open" : "closed", label: todayOpen || overnight ? "Open" : "Closed", hoursLabel,
          ...cardSummary(weeklyHours.map(day => ({ mode: day.mode, start: clock(day.opensAt) || 0, end: clock(day.closesAt) || 0 })), today, current, todayOpen || overnight, index) };
      }
      const allDay = /^24\s+hours$/i.test(String(hours || "").trim());
      let hoursLabel = allDay ? "24 hours" : displayShiftTime(hours);
      const parts = String(hours || "").split(/\s*(?:-|–|—|\bto\b)\s*/i);
      if (!hoursLabel || (!allDay && parts.length !== 2)) {
        return {
          state: "unknown",
          label: "Hours unavailable",
          hoursLabel: ""
        };
      }
      const start = allDay ? 0 : parseClockMinutes(parts[0]);
      const end = allDay ? 0 : parseClockMinutes(parts[1]);
      if (start === null || end === null) {
        return {
          state: "unknown",
          label: "Hours unavailable",
          hoursLabel: ""
        };
      }
      if (start === end) hoursLabel = "24 hours";
      const cityNow = cityWallClock(now, city);
      const currentMinutes = (cityNow.getUTCHours() * 60) + cityNow.getUTCMinutes();
      const days = Array.isArray(openDays) ? openDays : [0, 1, 2, 3, 4, 5, 6];
      const openingDay = end < start && currentMinutes < end ? (cityNow.getUTCDay() + 6) % 7 : cityNow.getUTCDay();
      const isOpen = days.includes(openingDay) && (end <= start
        ? currentMinutes >= start || currentMinutes < end : currentMinutes >= start && currentMinutes < end);
      if (days.length < 7) {
        const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        hoursLabel = `${[1, 2, 3, 4, 5, 6, 0].filter(day => days.includes(day)).map(day => names[day]).join(", ")} · ${hoursLabel}`;
      }
      return {
        state: isOpen ? "open" : "closed",
        label: isOpen ? "Open" : "Closed",
        hoursLabel,
        ...cardSummary(Array.from({ length: 7 }, (_, day) => ({ mode: !days.includes(day) ? "closed" : start === end ? "24-hours" : "custom", start: start === end ? 0 : start, end })), cityNow.getUTCDay(), currentMinutes, isOpen, openingDay)
      };
    }

    function profileCard(profile, index, options = {}) {
      const isPending = profile.status === "Pending";
      const statusBadge = isPending ? '<span class="badge pending">Pending</span>' : "";
      const upcomingLabel = upcomingCardLabel(profile);
      const workingTonight = isWorkingTonight(profile);
      const locationBadge = !isPending ? profileLocationStatusBadge(profile) : "";
      const distanceLabel = profileCardDistanceLabel(profile);
      const scheduleMarkup = isPending
        ? '<div class="pill-row"><span class="pill muted">Schedule locked</span></div>'
        : workingTonight
          ? `<div class="schedule-row is-tonight">${clockIconMarkup()}<span class="card-schedule-text tonight"><span class="schedule-time">${escapeHtml(displayPublicShiftTime(profile.time, profile))}</span></span></div>`
          : profile.scheduled
            ? `<div class="schedule-row is-upcoming">${clockIconMarkup()}<span class="card-schedule-text upcoming"><span class="schedule-time">${escapeHtml(displayPublicShiftTime(profile.time, profile))}</span></span></div>`
            : '<div class="meta no-shifts no-shifts-state"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4M16 2v4M3.5 9h17M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/></svg><span>No schedule posted</span></div>';
      const clubMarkup = !isPending && profile.scheduled
        ? `<div class="meta card-venue-line ${workingTonight ? "is-tonight" : "is-upcoming"}">${venueIconMarkup()}<span class="card-venue-name card-venue-link" role="link" tabindex="0" data-card-venue="${escapeHtml(profile.venue)}" aria-label="Open ${escapeHtml(profile.venue)} club page">${escapeHtml(profile.venue)}</span>${distanceLabel ? `<span class="card-distance">• ${escapeHtml(distanceLabel)}</span>` : ""}</div>`
        : "";
      const portraitPhotoUrl = isPending ? customPhotoUrl(profile, 0) : publicProfilePhotoUrl(profile);
      const portraitPhotoAttrs = customPhotoAttrs(
        portraitPhotoUrl,
        isPending ? "" : profilePhotoSrcSet(profile, portraitPhotoUrl)
      );
      const profileHref = profile.slug ? `/dancers/${encodeURIComponent(profile.slug)}` : `#profile-${slugify(profile.name)}`;
      const profileCardBody = `
        <div class="portrait ${portraitClass(index)}${portraitPhotoAttrs.className}"${portraitPhotoAttrs.style}>
          <div class="card-badges">
            ${statusBadge}
          </div>
          ${options.feedActions && !isPending ? `<span class="card-profile-destination" aria-hidden="true"><svg class="card-profile-symbol" viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="15" height="15" rx="3"></rect><circle cx="11" cy="9.5" r="2.25"></circle><path d="M7.25 16c.35-2.15 1.65-3.35 3.75-3.35s3.4 1.2 3.75 3.35"></path></svg><svg class="card-profile-chevron" viewBox="0 0 12 20"><path d="m3 3 6 7-6 7"></path></svg></span>` : ""}
        </div>
        <div class="profile-body">
          <div class="card-info-stack">
            <h3><span class="card-stage-name">${escapeHtml(profile.name)}</span></h3>
            ${locationBadge}
            ${clubMarkup}
          </div>
          ${scheduleMarkup}
        </div>
      `;
      if (options.feedActions && !isPending) {
        const isFollowed = isFollowingProfile(citySelect.value, profile.id || profile.name);
        const isNotified = isNotificationOn(citySelect.value, profile.id || profile.name);
        const isGoing = !!goingTonightSavedByProfile[profile.shiftId || profile.id || profile.name];
        const canMarkGoing = Boolean(workingTonight && profile.shiftId);
        const goingActionMarkup = canMarkGoing
          ? `<button class="feed-card-action ${isGoing ? "is-active" : ""}" type="button" data-feed-action="going" data-shift-id="${escapeHtml(profile.shiftId || "")}" data-profile="${escapeHtml(profile.id || profile.name)}" data-shift-state="tonight" aria-pressed="${isGoing}">${homeFeedGoingActionMarkup(profile, isGoing)}</button>`
          : "";
        return `
          <article data-public-dancer-id="${escapeOptionValue(profile.id || "")}" class="card dancer-card home-feed-card" data-profile="${escapeHtml(profile.id || profile.name)}">
            <a class="dancer-card-link" href="${escapeHtml(profileHref)}" aria-label="Open ${escapeHtml(profile.name)} profile">
              ${profileCardBody}
            </a>
            <div class="feed-card-actions${canMarkGoing ? "" : " without-going"}" aria-label="${escapeHtml(profile.name)} actions">
              <button class="feed-card-action ${isFollowed ? "is-active" : ""}" type="button" data-feed-action="follow" data-profile="${escapeHtml(profile.id || profile.name)}" aria-pressed="${isFollowed}">${actionButtonLabel(isFollowed ? "check" : "personPlus", isFollowed ? "Following" : "Follow")}</button>
              <button class="feed-card-action ${isNotified ? "is-active" : ""}" type="button" data-feed-action="notify" data-profile="${escapeHtml(profile.id || profile.name)}" aria-pressed="${isNotified}">${actionButtonLabel(isNotified ? "check" : "bell", isNotified ? "Notifications On" : "Notify")}</button>
              ${goingActionMarkup}
            </div>
          </article>
        `;
      }
      return `
        <a data-public-dancer-id="${escapeOptionValue(isPending ? "" : profile.id || "")}" class="card dancer-card ${isPending ? "pending" : ""}" href="${escapeHtml(profileHref)}" data-profile="${escapeHtml(profile.id || profile.name)}" aria-label="${escapeHtml(profile.name)} profile">
          ${profileCardBody}
        </a>
      `;
    }

    function venueInitials(name) {
      return String(name || "")
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part.charAt(0))
        .join("")
        .toUpperCase();
    }

    function venueAccent(name) {
      const palette = ["#7eeaff", "#c4b5fd", "#f0abfc", "#86efac", "#fda4af"];
      const index = [...String(name || "")]
        .reduce((totalValue, character) => totalValue + character.charCodeAt(0), 0);
      return palette[index % palette.length];
    }

    function venueVisualAttrs(venue) {
      const venueCoverUrl = String(venue.coverImageUrl || "").trim();
      const attrs = customPhotoAttrs(venueCoverUrl, venue.coverImageSrcSet);
      const hasVenueCover = Boolean(attrs.style);
      const sourceClass = hasVenueCover ? " has-venue-cover" : " is-venue-artwork";
      return {
        attrs: {
          ...attrs,
          className: `${attrs.className}${sourceClass}`
        },
        visualUrl: hasVenueCover ? venueCoverUrl : "",
        source: hasVenueCover ? "venue_cover" : "artwork"
      };
    }

    function venueLogoMarkup(venue, className, options = {}) {
      const logoImageUrl = String(venue?.logoImageUrl || "").trim();
      if (!logoImageUrl) return "";
      // Fit the complete artwork, excluding empty upload margins, without cropping the logo.
      const nativeLogoAttrs = nativeResponsivePhotoAttrs(logoImageUrl, venue?.logoImageSrcSet);
      const sourceAttrs = nativeLogoAttrs || `src="${escapeOptionValue(logoImageUrl)}"`;
      const imageWidth = Math.max(0, Number(venue?.logoImageWidth) || 0);
      const imageHeight = Math.max(0, Number(venue?.logoImageHeight) || 0);
      const dimensions = imageWidth && imageHeight
        ? ` width="${imageWidth}" height="${imageHeight}"`
        : "";
      return `<span class="${className}-shell club-logo-shell" aria-hidden="true"><img class="${className}" data-club-logo-fit="artwork" crossorigin="anonymous" ${sourceAttrs} sizes="(max-width: 720px) 82vw, 620px"${dimensions} alt="" loading="${options.eager ? "eager" : "lazy"}" decoding="async" data-image-state="loading"></span>`;
    }

    function venueLineupMarkup(venue, city, options = {}) {
      // Public discovery already orders dancers by the venue's rolling Overall
      // Performance score. Keep that order when selecting the live top five.
      const liveProfiles = (Array.isArray(options.profiles)
        ? options.profiles
        : venueDancers(city, venue.name, venue.id))
        .filter((profile) => isWorkingTonight(profile, city));
      const classPrefix = options.mobile ? "home-venue-discovery" : "venue-card";
      const hasSummary = Number.isSafeInteger(venue.workingNowCount) && venue.workingNowCount >= 0;
      const total = hasSummary ? venue.workingNowCount : liveProfiles.length;
      const rosterMessage = options.rosterState?.message ?? (!hasSummary && hasMoreDiscovery(citySelect.value) ? "Loading dancers…" : "");
      if (rosterMessage) {
        return `<span class="${classPrefix}-lineup club-lineup is-empty" role="status"><span class="venue-lineup-empty-text">${escapeHtml(rosterMessage)}</span></span>`;
      }
      if (!liveProfiles.length) {
        return `<span class="${classPrefix}-lineup club-lineup is-empty" role="status"><span class="venue-lineup-empty-text">${total > 0 ? "Dancer lineup unavailable" : "No dancers checked in"}</span></span>`;
      }
      const visibleLimit = 5;
      const profiles = liveProfiles.slice(0, visibleLimit);
      const avatars = profiles.map((profile) => {
        const avatarUrl = publicAvatarPhotoUrl(profile);
        const nativePhotoAttrs = nativeResponsivePhotoAttrs(
          avatarUrl,
          publicAvatarPhotoSrcSet(profile),
          96
        );
        const avatarInitial = `<span class="venue-lineup-avatar-initial">${escapeHtml(String(profile.name || "").trim().charAt(0).toUpperCase())}</span>`;
        const avatarPhoto = avatarUrl && nativePhotoAttrs
          ? `<img class="venue-lineup-avatar-photo" ${nativePhotoAttrs} sizes="32px" width="64" height="64" style="object-position: ${avatarPhotoPosition(
              profile.avatarPhotoFocalX ?? profile.mainPhotoFocalX,
              profile.avatarPhotoFocalY ?? profile.mainPhotoFocalY
            )}" alt="" aria-hidden="true" loading="${options.eager ? "eager" : "lazy"}" fetchpriority="${options.eager ? "high" : "auto"}" decoding="async" draggable="false" data-image-state="loading">${avatarInitial}`
          : avatarInitial;
        return `<button type="button" class="${classPrefix}-lineup-avatar venue-lineup-profile" data-public-dancer-id="${escapeOptionValue(profile.id || "")}" data-venue-dancer-profile data-grid-profile-action="${escapeOptionValue(profileReferenceValue(profile))}" data-dancer-id="${escapeOptionValue(profile.id || "")}" data-dancer-avatar data-working-now="true" aria-label="Open ${escapeHtml(profile.name)}, working now"><span data-dancer-avatar-border aria-hidden="true">${avatarPhoto}</span><span data-working-now-indicator aria-hidden="true">NOW</span></button>`;
      }).join("");
      const liveLabel = `${total} ${total === 1 ? "dancer" : "dancers"} working now`;
      const liveCount = `<span class="club-lineup-label ${classPrefix}-lineup-label" aria-hidden="true"><strong>${total}</strong><span>now</span></span>`;
      const avatarStack = `<span class="club-lineup-avatars ${classPrefix}-lineup-avatars">${avatars}</span>`;
      return `<span class="${classPrefix}-lineup club-lineup" role="group" aria-label="${liveLabel}">${liveCount}${avatarStack}</span>`;
    }

    function venueCardQrMarkup(venue) {
      if (!venue?.id) return "";
      if (venue.activeDeal?.id) {
        const config = {
          deal: venue.activeDeal,
          deals: venue.activeDeals,
          venueId: venue.id,
          venueSlug: venue.slug,
          venueName: venue.name,
          sourceType: "club_page"
        };
        const offerCount = venue.activeDeals?.length || 1;
        return `<button class="venue-card-deal-action free-entry-cta" type="button" data-club-deal-cta="${encodeDealPass(config)}" aria-label="View Free Entry">${freeEntryButtonLabel()}</button>`;
      }
      return "";
    }

    function venueCard(venue, index = 0) {
      const city = venue.city || citySelect.value;
      const details = venueDetails(venue, city, { demoDistance: true });
      const operatingStatus = venueOperatingStatus(details.hours, city, undefined, details.openDays, details.weeklyHours);
      const initials = venueInitials(venue.name);
      const safeName = escapeHtml(venue.name);
      const venueValue = escapeOptionValue(venue.id || venue.name);
      const venueHref = venueExperienceHref(venue, city);
      const logoMarkup = venueLogoMarkup(venue, "venue-card-logo");
      const workingNow = venueDancers(city, venue.name, venue.id)
        .filter((profile) => isWorkingTonight(profile, city));
      const followsVenue = isFollowingVenue(city, venue.id || venue.name);
      const directionsMarkup = venueDirectionsMarkup({
        venue,
        className: "venue-card-directions venue-directions-btn club-secondary-action",
        city
      });
      return `
        <article data-venue-brand="${escapeOptionValue(venue.slug || "")}" class="card venue venue-card club-brand-card" data-discovery-key="${venueValue}" data-analytics-venue-id="${escapeOptionValue(venue.isDashboardPreview ? "" : venue.id || "")}" data-analytics-source="venue_scroll_card" aria-label="${safeName} club details">
          <div class="club-card-status club-operating-status" data-operating-state="${operatingStatus.state}"><strong>${escapeHtml(operatingStatus.cardLabel || operatingStatus.label)}</strong>${operatingStatus.cardHoursLabel ? `<span>· ${escapeHtml(operatingStatus.cardHoursLabel)}</span>` : ""}</div>
          <a class="club-brand-visual venue-card-link" href="${venueHref}" data-open-venue-profile="${venueValue}" data-venue-visual-source="logo" aria-label="Open ${safeName}'s full club profile">
            ${logoMarkup}<span class="club-logo-fallback" aria-hidden="true">${escapeHtml(initials)}</span>
          </a>
          <div class="club-card-information">
            <div class="club-card-copy">
              <h3 class="club-brand-name">${safeName}</h3>
              <div class="club-brand-location">${escapeHtml(details.city)}${details.state ? `, ${escapeHtml(details.state)}` : ""}${details.distanceLabel ? ` · ${escapeHtml(details.distanceLabel)}` : ""}</div>
              ${venueLineupMarkup(venue, city, { profiles: workingNow, eager: index < 2 })}
            </div>
            <div class="club-card-entry">${venueCardQrMarkup(venue)}</div>
          </div>
          <div class="club-secondary-actions" aria-label="${safeName} quick actions">
            ${directionsMarkup}
            <a class="club-secondary-action venue-card-page-action" href="${venueHref}" data-open-venue-profile="${venueValue}" aria-label="Open ${safeName}'s full club profile" title="Club homepage">${actionButtonLabel("clubProfile", "Club Page")}</a>
            <button class="club-secondary-action venue-card-follow ${followsVenue ? "is-active" : ""}" type="button" data-venue-follow="${venueValue}" data-account-action="venue-follow" aria-label="${followsVenue ? `Unfollow ${safeName}` : `Follow ${safeName}`}" title="${followsVenue ? "Following" : "Follow"}" aria-pressed="${followsVenue}">${actionButtonLabel(followsVenue ? "clubCheck" : "clubPlus", followsVenue ? "Following" : "Follow")}</button>
            <button class="club-secondary-action venue-detail-share" type="button" data-share-venue="${venueValue}" data-share-city="${escapeOptionValue(city)}" aria-haspopup="dialog" aria-expanded="false" aria-label="Share ${safeName} club profile" title="Share">${actionButtonLabel("share", "Share")}</button>
          </div>
        </article>
      `;
    }

    function venueDancers(city, venueName, selectedVenueId = "") {
      // Club summaries belong to the selected directory, including All cities.
      const selectedMarket = discoveryMarket(citySelect.value);
      const market = selectedMarket?.pagination?.scopeKey === JSON.stringify(["clubs", ""]) ? selectedMarket : discoveryMarket(city);
      const venueId = selectedVenueId || market.venues?.find((venue) => venue.name === venueName)?.id;
      return market.dancers
        .filter((profile) => isApprovedPublicProfile(profile) && (venueId && profile.venueId ? profile.venueId === venueId : profile.venue === venueName))
        .map((profile) => withTrendingRank(profile, city));
    }

    function venueDancerGridMarkup(profiles, city, label) {
      return `
        <div class="venue-dancer-grid home-dancer-grid home-dancer-three-column" aria-label="${escapeHtml(label)}">
          ${profiles.map((profile, index) => homeDancerGridCard(profile, city, true, index, false)).join("")}
        </div>
      `;
    }

    function venueRosterState(venue, city, profiles) {
      const page = discoveryMarket(city)?.pagination;
      const matching = page?.scopeKey === JSON.stringify(["now", venue.id]);
      const complete = matching && !page.nextCursor && !page.error;
      const pending = liveDiscoveryIsLoading(city) || liveMarketRefreshes.has(city) || Boolean(page?.loading);
      const total = matching && Number.isSafeInteger(page.statusCounts?.now) && page.statusCounts.now >= 0
        ? page.statusCounts.now : null;
      return {
        count: complete ? profiles.length : total,
        retry: Boolean(matching && page.refreshFailed) || (!matching && !pending),
        message: matching && page.refreshFailed ? "Couldn’t update this lineup. Showing the last known roster."
          : complete ? "" : matching && page.nextCursor && !page.error && !pending
          ? profiles.length ? "" : "More dancers are available below."
          : pending ? "Loading dancers…" : matching && page.error ? "Some dancers could not load." : "Dancers could not load. Tap Refresh to try again."
      };
    }

    function venueDetailPage(venue) {
      const city = venue.city || citySelect.value;
      const details = venueDetails(venue, city);
      const address = String(details.address || "").trim();
      let streetAddress = address;
      let postalCode = String(details.postalCode || details.zipCode || "").trim();
      // Split only a matching city/state suffix; keep the original for directions.
      if (details.city && details.state) {
        const escapePattern = value => String(value).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const separator = "(?:\\s*,\\s*|\\s+)";
        const suffix = new RegExp(`(?:^|${separator})${escapePattern(details.city)}${separator}${escapePattern(details.state)}(?:\\s+(\\d{5}(?:-\\d{4})?))?(?:\\s*,?\\s+(?:US|USA|United States))?$`, "i");
        const match = address.match(suffix);
        if (match) {
          streetAddress = address.slice(0, match.index).trim();
          postalCode = match[1] || postalCode;
        }
      }
      const locality = [details.city, [details.state, postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      const operatingStatus = venueOperatingStatus(details.hours, city, undefined, details.openDays, details.weeklyHours);
      const logoMarkup = venueLogoMarkup(venue, "venue-detail-logo", { eager: true });
      // All cities owns its own paged roster; a city's separate cache may be empty.
      const rosterCity = citySelect.value;
      const localProfiles = venueDancers(rosterCity, venue.name, venue.id);
      const tonight = localProfiles
        .filter((profile) => isWorkingTonight(profile))
        .sort((a, b) => dancerGridPosition(a) - dancerGridPosition(b));
      const roster = venueRosterState(venue, rosterCity, tonight);
      const followsVenue = isFollowingVenue(city, venue.id || venue.name);
      const venueValue = escapeOptionValue(venue.id || venue.name);
      const activitySections = [
        `
          <section class="venue-activity-section is-working${tonight.length || roster.count > 0 ? "" : " is-empty"}" aria-labelledby="venue-working-now">
            <div class="venue-roster-heading">
              <h3 class="section-title" id="venue-working-now"><span>Working Now${roster.count === null ? "" : ` · ${roster.count}`}</span></h3>
              ${roster.retry ? discoveryRefreshButtonMarkup() : ""}
            </div>
            <p class="roster-participation-note">Additional dancers may be working at each club.</p>
            ${roster.message || !tonight.length
              ? `<p class="venue-roster-message" role="status">${escapeHtml(roster.message || "No dancers checked in right now")}</p>`
              : ""}
            ${tonight.length
              ? venueDancerGridMarkup(tonight, city, `Working now at ${details.name}`)
              : ""}
            ${discoveryMarket(rosterCity)?.pagination?.scopeKey === JSON.stringify(["now", venue.id]) ? discoveryPaginationMarkup(rosterCity) : ""}
          </section>
        `
      ].filter(Boolean).join("");
      if (venue.id && !venue.isDashboardPreview) recordVenuePageEvent({ venueId: venue.id, eventType: "page_view", source: "venue_page" });

      return `
        <div data-stable-media-key="venue-detail:${escapeOptionValue(venue.id || venue.name)}" data-analytics-venue-id="${escapeOptionValue(venue.isDashboardPreview ? "" : venue.id || "")}" data-analytics-source="venue_detail" class="venue-detail" data-venue-brand="${escapeOptionValue(venue.slug || "")}" role="dialog" aria-modal="true" aria-labelledby="venueDetailName">
          <article class="venue-hero club-brand-hero">
            <div class="club-hero-controls">
              <button class="close-btn venue-detail-close" type="button" data-close-venue-profile aria-label="Back to previous view from ${escapeHtml(details.name)} club profile">
                <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 5-7 7 7 7M5 12h14"></path></svg>
              </button>
              <div class="club-operating-status" aria-label="Opening hours" data-operating-state="${operatingStatus.state}">
                <strong>${escapeHtml(operatingStatus.label)}</strong>
                ${operatingStatus.hoursLabel ? `<span><span aria-hidden="true">·</span> ${escapeHtml(operatingStatus.hoursLabel)}</span>` : ""}
              </div>
            </div>
            <div class="club-brand-visual" data-venue-visual-source="logo" role="img" aria-label="${escapeHtml(details.name)} logo">
              ${logoMarkup}<span class="club-logo-fallback" aria-hidden="true">${escapeHtml(venueInitials(details.name))}</span>
            </div>
            <div class="club-card-information">
              <div class="club-card-copy">
                <h2 id="venueDetailName" class="club-brand-name">${escapeHtml(details.name)}</h2>
                ${streetAddress ? `<p class="club-brand-address">${escapeHtml(streetAddress)}</p>` : ""}
                <div class="club-brand-location">${escapeHtml(locality)}${details.distanceLabel ? ` · ${escapeHtml(details.distanceLabel)}` : ""}</div>
              </div>
              <div class="club-card-entry">${venueOfferMarkup(venue)}</div>
            </div>
            <div class="club-secondary-actions" aria-label="Club actions">
              ${venueDirectionsMarkup({ venue, className: "venue-address-directions club-secondary-action", city })}
              <button class="follow-venue-btn club-secondary-action ${followsVenue ? "is-following" : ""}" type="button" data-venue-follow="${venueValue}" data-account-action="venue-follow" aria-label="${followsVenue ? "Unfollow" : "Follow"} ${escapeHtml(details.name)}" aria-pressed="${followsVenue}">${actionButtonLabel(followsVenue ? "clubCheck" : "clubPlus", followsVenue ? "Following" : "Follow")}</button>
              <button class="venue-detail-share club-secondary-action" type="button" data-share-venue="${venueValue}" data-share-city="${escapeOptionValue(city)}" aria-haspopup="dialog" aria-expanded="false" aria-label="Share ${escapeHtml(details.name)} club profile">${actionButtonLabel("share", "Share")}</button>
            </div>
          </article>
          <div class="venue-detail-exploration">
            ${activitySections}
          </div>
        </div>
      `;
    }

    function profileReferenceValue(profile) {
      return String(profile?.slug || profile?.id || profile?.name || "").trim();
    }

    function findDirectoryProfile(profiles, reference, includePending = false) {
      // Check visibility only on matches. IDs and slugs still win over stage names.
      const allowed = item => includePending || isApprovedPublicProfile(item);
      const byId = profiles.find(item => item?.id && String(item.id) === reference);
      if (byId) return allowed(byId) ? byId : null;
      const slugMatches = profiles.filter(item => item?.slug && item.slug === reference && allowed(item));
      if (slugMatches.length) return slugMatches.length === 1 ? slugMatches[0] : null;
      const matches = profiles.filter(item => item?.name === reference && allowed(item));
      return matches.length === 1 ? matches[0] : null;
    }

    function findProfile(reference, options = {}) {
      const includePending = Boolean(options.includePending);
      const normalizedReference = String(reference || "").trim();
      if (!normalizedReference) return null;
      const internal = internalProfileMatches(normalizedReference);
      if (internal) return internal;
      const profile = findDirectoryProfile(discoveryMarket(citySelect.value).dancers, normalizedReference, includePending);
      if (profile) return profile.status === "Pending" ? profile : withTrendingRank(profile, citySelect.value);
      // A TV result outside the grid is scoped to the open modal only.
      const tvDancer = profileModal.tvDancer;
      return tvDancer ? findDirectoryProfile([tvDancer], normalizedReference) : null;
    }

    function modalVideoPlaybackIcon(paused) {
      return paused
        ? '<svg class="profile-modal-media-control-icon" viewBox="0 0 24 24" aria-hidden="true"><path class="is-fill" d="m9 7 8 5-8 5Z"></path></svg>'
        : '<svg class="profile-modal-media-control-icon" viewBox="0 0 24 24" aria-hidden="true"><path class="is-fill" d="M7 6h3v12H7zM14 6h3v12h-3z"></path></svg>';
    }

    function clearModalVideoPlaybackFeedback() {
      if (modalVideoPlaybackFeedbackTimer) window.clearTimeout(modalVideoPlaybackFeedbackTimer);
      modalVideoPlaybackFeedbackTimer = 0;
      modalVideoPlaybackFeedback.classList.remove("show");
    }

    function showModalVideoPlaybackFeedback(paused) {
      clearModalVideoPlaybackFeedback();
      modalVideoPlaybackFeedback.innerHTML = modalVideoPlaybackIcon(paused);
      modalVideoPlaybackFeedback.classList.add("show");
      modalVideoPlaybackFeedbackTimer = window.setTimeout(() => {
        modalVideoPlaybackFeedback.classList.remove("show");
        modalVideoPlaybackFeedbackTimer = 0;
      }, 850);
    }

    function modalVideoSoundIcon(muted) {
      const soundWaves = muted
        ? '<path d="m17 9 4 6"></path><path d="m21 9-4 6"></path>'
        : '<path d="M16 9.5a4 4 0 0 1 0 5"></path><path d="M18.5 7a7.5 7.5 0 0 1 0 10"></path>';
      return `<svg class="profile-modal-media-control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10H4Z"></path>${soundWaves}</svg>`;
    }

    function clearModalVideoControlsHideTimer() {
      if (!modalVideoControlsHideTimer) return;
      window.clearTimeout(modalVideoControlsHideTimer);
      modalVideoControlsHideTimer = 0;
    }

    function setModalVideoControlsVisible(visible, options = {}) {
      clearModalVideoControlsHideTimer();
      modalVideoControls.classList.toggle("is-visible", visible);
      modalImage.classList.toggle("is-video-controls-visible", visible);
      const video = activeModalVideo();
      if (!visible || !options.autoHide || !video || video.paused) return;
      modalVideoControlsHideTimer = window.setTimeout(() => {
        modalVideoControls.classList.remove("is-visible");
        modalImage.classList.remove("is-video-controls-visible");
        modalVideoControlsHideTimer = 0;
      }, 1800);
    }

    function clearModalVideoPreview() {
      clearModalVideoControlsHideTimer();
      clearModalVideoPlaybackFeedback();
      activeModalVideo()?.stopAutoplayRecovery?.();
      modalImage.querySelector(".modal-media-video-preview")?.remove();
      modalImage.classList.remove("is-video-media", "is-video-controls-visible");
      delete modalImage.dataset.activeVideoIndex;
      modalVideoControls.hidden = true;
      modalVideoControls.classList.remove("is-visible");
      modalVideoPlayback.innerHTML = modalVideoPlaybackIcon(true);
      modalVideoPlayback.setAttribute("aria-label", "Play TV video");
      modalVideoSound.innerHTML = modalVideoSoundIcon(modalProfileVideoMuted);
      modalVideoSound.setAttribute("aria-label", modalProfileVideoMuted ? "Turn TV video sound on" : "Turn TV video sound off");
      modalVideoProgress.value = "0";
      modalVideoProgress.max = "0.1";
      modalVideoProgress.style.setProperty("--profile-video-progress", "0%");
      modalVideoProgress.setAttribute("aria-valuetext", "0:00 of 0:00");
      modalVideoTime.textContent = "0:00 / 0:00";
    }

    function activeModalVideo() {
      return modalImage.querySelector(".modal-media-video-preview > video");
    }

    function toggleModalVideoPlayback() {
      const video = activeModalVideo();
      if (!video) return;
      if (video.paused) {
        delete video.dataset.userPaused;
        showModalVideoPlaybackFeedback(false);
        setModalVideoControlsVisible(true, { autoHide: true });
        void video.play().catch(() => {
          showModalVideoPlaybackFeedback(true);
          syncModalVideoControls();
          setModalVideoControlsVisible(true);
        });
        return;
      }
      video.dataset.userPaused = "true";
      video.pause();
      showModalVideoPlaybackFeedback(true);
      setModalVideoControlsVisible(true);
    }

    function syncModalVideoControls() {
      const video = activeModalVideo();
      if (!video || modalImage.dataset.activeMediaType !== "video") {
        modalVideoControls.hidden = true;
        setModalVideoControlsVisible(false);
        return;
      }
      const videos = Array.isArray(modalGallery.profileTvVideos) ? modalGallery.profileTvVideos : [];
      const item = videos[Number(modalImage.dataset.activeVideoIndex)] || {};
      const duration = Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : Math.max(0, Number(item.durationSeconds) || 0);
      const currentTime = Math.min(Math.max(0, video.currentTime || 0), Math.max(0, duration));
      modalProfileVideoMuted = video.muted;
      modalVideoControls.hidden = false;
      modalVideoPlayback.innerHTML = modalVideoPlaybackIcon(video.paused);
      modalVideoPlayback.setAttribute("aria-label", video.paused ? "Play TV video" : "Pause TV video");
      modalVideoSound.innerHTML = modalVideoSoundIcon(video.muted);
      modalVideoSound.setAttribute("aria-label", video.muted ? "Turn TV video sound on" : "Turn TV video sound off");
      modalVideoProgress.max = String(Math.max(0.1, duration));
      modalVideoProgress.value = String(currentTime);
      const progressPercent = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
      modalVideoProgress.style.setProperty("--profile-video-progress", `${progressPercent}%`);
      const timeLabel = `${formatProfileTvDuration(currentTime)} of ${formatProfileTvDuration(duration)}`;
      modalVideoProgress.setAttribute("aria-valuetext", timeLabel);
      modalVideoTime.textContent = `${formatProfileTvDuration(currentTime)} / ${formatProfileTvDuration(duration)}`;
      if (video.paused) setModalVideoControlsVisible(true);
    }

    function syncProfileMediaTabCounts(photoCount = 0, videoCount = 0) {
      const mediaCounts = [
        { button: modalMediaPhotoTab, badge: modalMediaPhotoCount, count: Math.max(0, Number(photoCount) || 0), label: "Photos" },
        { button: modalMediaTvTab, badge: modalMediaTvCount, count: Math.max(0, Number(videoCount) || 0), label: "Videos" }
      ];
      mediaCounts.forEach(({ button, badge, count, label }) => {
        button.disabled = count === 0;
        button.setAttribute("aria-label", count ? `${label}, ${count} available` : `${label} unavailable`);
        button.title = count ? `${label} (${count})` : `${label} unavailable`;
        badge.textContent = String(count);
        badge.hidden = false;
      });
    }

    function setProfileMediaTab(requestedTab, selectPhoto = true) {
      const tab = requestedTab === "video" && !modalMediaTvTab.disabled
        ? "video"
        : !modalMediaPhotoTab.disabled
          ? "photo"
          : !modalMediaTvTab.disabled
            ? "video"
            : "photo";
      modalGallery.dataset.mediaTab = tab;
      if (tab === "video") modalGallery.loadRemainingPosters?.();
      modalGallery.setAttribute("aria-labelledby", tab === "video" ? modalMediaTvTab.id : modalMediaPhotoTab.id);
      [modalMediaPhotoTab, modalMediaTvTab].forEach((button) => {
        const active = button.dataset.profileMediaTab === tab;
        button.classList.toggle("active", active);
        button.setAttribute("aria-selected", String(active));
      });
      const selector = tab === "video"
        ? ".thumb[data-profile-tv-index]"
        : ".thumb:not([data-profile-tv-index])";
      const visibleThumbs = [...modalGallery.querySelectorAll(selector)];
      modalMediaEmpty.hidden = visibleThumbs.length > 0;
      modalMediaEmpty.textContent = tab === "video"
        ? "No approved MyDancr TV videos yet."
        : "No approved profile photos yet.";
      const selected = visibleThumbs.find((thumb) => thumb.classList.contains("active")) || visibleThumbs[0];
      if (selectPhoto && selected && tab === "photo") selectModalMediaThumb(selected);
      if (tab === "video") clearModalVideoPreview();
      window.requestAnimationFrame(observeProfileMediaSentinel);
    }

    function syncModalMediaNavigation(kind, index, total) {
      if (modalMediaPosition) {
        modalMediaPosition.textContent = `${kind === "video" ? "TV" : "Photo"} ${Math.max(0, index) + 1} of ${Math.max(1, total)}`;
      }
      if (modalMediaPrevious) modalMediaPrevious.disabled = index <= 0;
      if (modalMediaNext) modalMediaNext.disabled = index >= total - 1;
    }

    function setProfileMainPhoto(photoUrl, photoSrcSet = "", decodedPortrait = null) {
      const previousPhoto = modalImage.querySelector(".profile-featured-photo");
      const hasPhoto = Boolean(safeCssUrl(photoUrl));
      if (hasPhoto) {
        // A protected portrait may already be decoded. Mount that exact image
        // atomically instead of resetting the visible one to transparent.
        const upgrade = !photoSrcSet && decodedPortrait?.src === photoUrl;
        const image = upgrade ? decodedPortrait : previousPhoto || document.createElement("img");
        image.className = "profile-featured-photo";
        image.alt = `${modalName.textContent.trim() || "Dancer"} main profile photo`;
        image.decoding = "async";
        image.fetchPriority = "high";
        image.sizes = "(max-width: 759px) 100vw, (max-width: 1180px) 54vw, 638px";
        if (upgrade) image.dataset.imageState = "ready";
        else if (image.getAttribute("src") !== photoUrl) image.dataset.imageState = "loading";
        if (photoSrcSet) image.srcset = photoSrcSet;
        else image.removeAttribute("srcset");
        if (image.getAttribute("src") !== photoUrl) image.src = photoUrl;
        if (!previousPhoto) modalImage.prepend(image);
        else if (upgrade) previousPhoto.replaceWith(image);
      } else previousPhoto?.remove();
      modalImage.hidden = !hasPhoto;
      modalImage.dataset.mainPhotoUrl = hasPhoto ? photoUrl : "";
      modalImage.setAttribute("aria-label", `Open ${modalName.textContent.trim() || "Dancer"} main photo`);
    }

    function setModalPhoto(photoClass, photoUrl = "", requestedIndex = null) {
      clearModalVideoPreview();
      const safeUrl = safeCssUrl(photoUrl);
      const parsedRequestedIndex = Number(requestedIndex);
      const hasRequestedIndex = requestedIndex !== null && requestedIndex !== "" && Number.isInteger(parsedRequestedIndex);
      modalImage.className = `modal-image ${photoClass}${safeUrl ? " has-custom-photo" : ""}`;
      if (safeUrl) {
        modalImage.style.setProperty("--custom-photo", `url('${safeUrl}')`);
      } else {
        modalImage.style.removeProperty("--custom-photo");
      }
      const thumbs = [...modalGallery.querySelectorAll(".thumb")];
      thumbs.forEach((thumb) => {
        const isPhotoThumb = !thumb.hasAttribute("data-profile-tv-index");
        const isActive = isPhotoThumb && (hasRequestedIndex
          ? Number(thumb.dataset.profilePhotoIndex) === parsedRequestedIndex
          : thumb.dataset.photo === photoClass && (thumb.dataset.photoUrl || "") === (photoUrl || ""));
        thumb.classList.toggle("active", isActive);
        thumb.setAttribute("aria-pressed", String(isActive));
        if (isActive) {
          thumb.setAttribute("aria-current", "true");
        } else {
          thumb.removeAttribute("aria-current");
        }
      });
      const photoThumbs = thumbs.filter((thumb) => !thumb.hasAttribute("data-profile-tv-index"));
      const activePhotoThumb = photoThumbs.find((thumb) => thumb.classList.contains("active"));
      const activePhotoIndex = Math.max(0, hasRequestedIndex
        ? parsedRequestedIndex
        : Number(activePhotoThumb?.dataset.profilePhotoIndex || 0));
      const totalPhotos = Math.max(1, modalGallery.profilePhotoItems?.length || photoThumbs.length);
      modalImage.dataset.activePhotoIndex = String(activePhotoIndex);
      modalImage.dataset.activeMediaType = "photo";
      modalMediaExpand.hidden = true;
      profilePhotoViewerImage?.setAttribute(
        "aria-label",
        `Dancer photos. Photo ${activePhotoIndex + 1} of ${totalPhotos}. Scroll up or down to change photos.`
      );
      syncModalMediaNavigation("photo", activePhotoIndex, totalPhotos);
    }

    function setModalVideo(item, profileName, videos, index) {
      if (!item?.videoUrl && !item?.loadVideoUrl) return false;
      if (item.loadVideoUrl || profileModal.classList.contains("profile-split-layout")) {
        openProfileTvViewer(item, profileName, videos, index);
        return true;
      }
      clearModalVideoPreview();
      modalImage.className = "modal-image is-video-media";
      modalImage.dataset.activeMediaType = "video";
      modalImage.dataset.activeVideoIndex = String(index);
      modalMediaExpand.hidden = false;
      modalImage.style.removeProperty("--custom-photo");

      const preview = document.createElement("div");
      preview.className = "modal-media-video-preview";
      const video = document.createElement("video");
      video.src = item.videoUrl;
      video.autoplay = true;
      video.loop = true;
      video.muted = modalProfileVideoMuted;
      video.defaultMuted = modalProfileVideoMuted;
      video.playsInline = true;
      video.preload = "metadata";
      const posterUrl = profileVideoPosterUrl(item);
      if (posterUrl) video.poster = posterUrl;
      video.setAttribute("autoplay", "");
      video.setAttribute("aria-hidden", "true");
      ["loadedmetadata", "durationchange", "timeupdate", "volumechange"].forEach((eventName) => {
        video.addEventListener(eventName, syncModalVideoControls);
      });
      video.addEventListener("play", () => {
        syncModalVideoControls();
        setModalVideoControlsVisible(true, { autoHide: true });
      });
      video.addEventListener("pause", () => {
        syncModalVideoControls();
        setModalVideoControlsVisible(true);
      });
      preview.appendChild(video);
      modalImage.appendChild(preview);
      modalVideoControls.hidden = false;
      setModalVideoControlsVisible(true);
      syncModalVideoControls();
      video.stopAutoplayRecovery = window.MyDancrVideoAutoplay.mount(video, {
        isActive: () => video === activeModalVideo() && profileBackdrop.classList.contains("show") && video.dataset.userPaused !== "true",
        play: async () => {
          if (video.dataset.autoplayMuted === "true") video.muted = true;
          try { await video.play(); }
          catch (error) {
            if (error?.name === "AbortError" || video !== activeModalVideo() || document.visibilityState === "hidden" || video.dataset.userPaused === "true") return;
            if (!video.muted) {
              video.dataset.autoplayMuted = "true";
              video.muted = video.defaultMuted = true;
              video.setAttribute("muted", "");
              await video.play();
            }
          }
        },
      });

      const thumbs = [...modalGallery.querySelectorAll(".thumb")];
      thumbs.forEach((thumb) => {
        const isActive = Number(thumb.dataset.profileTvIndex) === index;
        thumb.classList.toggle("active", isActive);
        thumb.setAttribute("aria-pressed", String(isActive));
        if (isActive) {
          thumb.setAttribute("aria-current", "true");
          modalGallery.scrollTo({
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
            left: thumb.offsetLeft - (modalGallery.clientWidth - thumb.offsetWidth) / 2
          });
        } else {
          thumb.removeAttribute("aria-current");
        }
      });
      const activeIndex = Math.max(0, thumbs.findIndex((thumb) => thumb.classList.contains("active")));
      modalImage.dataset.activeMediaType = "video";
      modalImage.dataset.activeVideoIndex = String(index);
      modalImage.dataset.activePhotoIndex = String(activeIndex);
      modalImage.setAttribute(
        "aria-label",
        `${profileName} profile video autoplaying muted, media ${activeIndex + 1} of ${Math.max(1, thumbs.length)}. Tap the video to play or pause. Use the full-screen button for immersive playback or swipe left or right to change media.`
      );
      syncModalMediaNavigation("video", index, videos.length);
      return true;
    }

    function selectModalMediaThumb(thumb, options = {}) {
      if (!thumb) return false;
      if (thumb.hasAttribute("data-profile-tv-index")) {
        const videos = Array.isArray(modalGallery.profileTvVideos) ? modalGallery.profileTvVideos : [];
        const videoIndex = Number(thumb.dataset.profileTvIndex);
        const item = videos[videoIndex];
        if (!item) return false;
        return setModalVideo(item, modalGallery.profileTvProfileName || "Dancer", videos, videoIndex);
      }
      const photoIndex = Number(thumb.dataset.profilePhotoIndex);
      setModalPhoto(
        thumb.dataset.photo,
        thumb.dataset.photoUrl || "",
        Number.isInteger(photoIndex) ? photoIndex : null
      );
      if (options.syncViewer) syncProfilePhotoViewerImage();
      return true;
    }

    function profileMediaCardScrollInset(scroller) {
      return parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
    }

    function profileMediaCardScrollIndex(scrollTop, offsets, inset = 0) {
      if (!offsets.length) return 0;
      const target = Number(scrollTop || 0) + Number(inset || 0);
      return offsets.reduce((closest, offset, index) =>
        Math.abs(offset - target) < Math.abs(offsets[closest] - target) ? index : closest, 0);
    }

    function profilePhotoCardScrollIndex(scrollTop, offsets, viewportHeight, scrollHeight) {
      if (!offsets.length) return 0;
      if (scrollTop > 0 && scrollTop + viewportHeight >= scrollHeight - 1) return offsets.length - 1;
      return offsets.reduce((active, offset, index) => offset <= scrollTop + 1 ? index : active, 0);
    }

    function sizeProfilePhotoCard(slide, width, height) {
      sizeProfileMediaCard(slide, width, height);
    }

    function sizeProfileMediaCard(slide, width, height, source = "photo") {
      if (!slide || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
      if (source === "poster" && slide.dataset.mediaRatioSource === "video") return;
      slide.dataset.mediaRatioSource = source;
      const ratio = `${width} / ${height}`;
      if (slide.style.getPropertyValue("--profile-media-card-ratio") === ratio) return;
      const feed = slide.closest(".profile-photo-viewer-image, .profile-tv-viewer-stage");
      const anchor = [...(feed?.querySelectorAll("[data-profile-photo-card], [data-profile-tv-viewer-index]") || [])].reverse()
        .find((card) => card.offsetTop <= feed.scrollTop + 1);
      const before = anchor?.offsetTop || 0;
      slide.style.setProperty("--profile-media-card-ratio", ratio);
      slide.dataset.mediaControls = width / height >= .8 ? "below" : "overlay";
      if (anchor && anchor.offsetTop !== before) feed.scrollTo({ top: feed.scrollTop + anchor.offsetTop - before, behavior: "instant" });
    }

    function profileMediaCardControls(overlay) {
      if (!overlay.profileMediaCardControls) {
        overlay.profileMediaCardControls = [...overlay.querySelectorAll(
          ".profile-photo-viewer-footer, .profile-tv-viewer-footer, .profile-media-control-tools, .profile-tv-playback-feedback"
        )];
      }
      return overlay.profileMediaCardControls;
    }

    function mountProfileMediaCardControls(overlay, slide = null) {
      const host = slide || overlay.querySelector(".profile-photo-viewer-shell, .profile-tv-viewer-shell");
      if (!host) return;
      profileMediaCardControls(overlay).forEach((control) => {
        if (control.parentElement !== host) host.appendChild(control);
      });
    }

    function mountProfileMediaCardHeader(overlay, scroller = null) {
      const host = scroller || overlay.querySelector(".profile-photo-viewer-shell, .profile-tv-viewer-shell");
      if (!host) return;
      let header = overlay.querySelector(".profile-media-card-header");
      if (!header) {
        header = document.createElement("div");
        header.className = "profile-media-card-header";
        const heading = document.createElement("div");
        heading.className = "profile-media-card-heading";
        header.appendChild(heading);
      }
      header.querySelector(".profile-media-card-heading").textContent = overlay.dataset.profileMediaHeading || "Profile media";
      host.prepend(header);
    }

    function appendProfileMediaBackButton(slide, onBack) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "profile-media-card-back";
      button.setAttribute("aria-label", "Back to dancer profile");
      button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M19 12H5m7-7-7 7 7 7"></path></svg>';
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        onBack();
      });
      slide.appendChild(button);
    }

    function syncProfilePhotoViewerImage() {
      if (!profilePhotoViewerImage || profilePhotoViewer?.hidden) return;
      const activePhotoIndex = Math.max(0, Number(modalImage?.dataset.activePhotoIndex || 0));
      scrollProfilePhotoViewerTo(activePhotoIndex);
      if (profilePhotoViewerStatus) profilePhotoViewerStatus.textContent = "";
    }

    function bindProfileMediaCardTap(slide, media, mediaType, item, playback) {
      const mediaId = String(item.id || "");
      const gesture = window.MyDancrActionFeedback?.profileMediaTap;
      if (!mediaId || !gesture || document.body?.dataset?.internalProfileAudience === "staff") {
        if (playback) media.addEventListener("click", playback);
        return;
      }
      const heart = document.createElement("span");
      heart.className = "tv-like-heart";
      heart.innerHTML = actionIconMarkup("heart");
      heart.setAttribute("aria-hidden", "true");
      slide.appendChild(heart);
      media.addEventListener("dblclick", (event) => event.preventDefault());
      media.addEventListener("click", () => gesture(media, () => {
        if (mediaType === "video") clearProfileTvPlaybackFeedback();
        const state = publicMediaLikeState(mediaType, mediaId, item.likeCount);
        if (state.liked || state.pending) return;
        const status = slide.querySelector(".profile-photo-viewer-status, .profile-tv-viewer-status");
        void togglePublicMediaLike(mediaType, mediaId, status);
      }, playback));
    }

    function renderProfilePhotoViewerSlides() {
      if (!profilePhotoViewerImage) return 0;
      const items = Array.isArray(modalGallery.profilePhotoItems) ? modalGallery.profilePhotoItems : [];
      const profileName = modalName.textContent.trim() || "Dancer";
      // A private gallery can grow during a swipe. Keep the matching slides,
      // including focus and controls, in their current DOM positions.
      const existing = [...profilePhotoViewerImage.querySelectorAll("[data-profile-photo-viewer-index]")];
      if (!existing.length) {
        mountProfileMediaCardControls(profilePhotoViewer);
        mountProfileMediaCardHeader(profilePhotoViewer);
        profilePhotoViewerImage.innerHTML = "";
      }
      existing.slice(items.length).forEach(slide => slide.remove());
      items.forEach((item, index) => {
        const old = existing[index];
        if (old && old.dataset.viewerPhotoId === item.id) {
          const image = old.querySelector(".profile-photo-viewer-slide-image");
          const label = `${profileName} photo ${index + 1} of ${items.length}`;
          old.setAttribute("aria-label", label);
          image.setAttribute("aria-label", label);
          image.dataset.profilePhotoUrl = String(item.photoUrl || "").trim();
          return;
        }
        const slide = document.createElement("section");
        slide.dataset.viewerPhotoId = item.id || "";
        slide.className = "profile-photo-viewer-slide";
        slide.dataset.profilePhotoCard = "true";
        slide.dataset.profilePhotoViewerIndex = String(index);
        slide.setAttribute("aria-label", `${profileName} photo ${index + 1} of ${items.length}`);
        const image = document.createElement("div");
        image.className = `profile-photo-viewer-slide-image ${item.photoClass || ""}${item.photoUrl ? " has-custom-photo" : ""}`;
        image.dataset.profilePhotoUrl = String(item.photoUrl || "").trim();
        image.setAttribute("role", "img");
        image.setAttribute("aria-label", `${profileName} photo ${index + 1} of ${items.length}`);
        slide.appendChild(image);
        bindProfileMediaCardTap(slide, image, "photo", item);
        appendProfileMediaBackButton(slide, closeProfilePhotoViewer);
        if (old) old.replaceWith(slide);
        else profilePhotoViewerImage.appendChild(slide);
        mountProfilePhotoCardControls(slide, item, index, profileName);
        const thumb = modalGallery.querySelector(`[data-profile-photo-index="${index}"] img`);
        if (thumb?.naturalWidth && thumb?.naturalHeight) sizeProfilePhotoCard(slide, thumb.naturalWidth, thumb.naturalHeight);
      });
      if (!existing.length) mountProfileMediaCardHeader(profilePhotoViewer, profilePhotoViewerImage);
      return items.length;
    }

    function mountProfilePhotoCardControls(slide, item, index, profileName) {
      // Each photo owns stable controls. Moving one glass layer between cards
      // leaves the incoming photo bare during Safari's momentum scrolling.
      profileMediaCardControls(profilePhotoViewer).forEach((template) => {
        const control = template.cloneNode(true);
        [control, ...control.querySelectorAll("[id]")].forEach((node) => node.removeAttribute("id"));
        control.removeAttribute("data-profile-photo-control-template");
        control.hidden = false;
        slide.appendChild(control);
        template.dataset.profilePhotoControlTemplate = "true";
      });
      const status = slide.querySelector(".profile-photo-viewer-status");
      if (status) status.textContent = "";
      const profile = findProfile(profilePhotoViewer.dataset.publicDancerId || profileName);
      renderProfileMediaIdentity(slide.querySelector(".profile-photo-viewer-copy"), profile, profileName, closeProfilePhotoViewer);
      const bind = (selector, handler) => {
        const button = slide.querySelector(selector);
        button?.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!button.closest(".profile-media-control-options")) closeProfileMediaOptions(profilePhotoViewer);
          handler(button);
        });
        return button;
      };
      const follow = bind("[data-profile-photo-follow]", (button) => {
        if (requireCustomerAccountForProfileAction(button)) void saveProfileFollow(button);
      });
      follow.dataset.profile = profilePhotoViewer.dataset.publicDancerId || profileName;
      follow.innerHTML = actionIconMarkup("personPlus");
      follow.setAttribute("aria-label", `Follow ${profileName}`);
      if (profile) syncHomeFeedActionButtons(profile, profile.city || citySelect.value);
      bind("[data-profile-media-fullscreen]", () => {
        setProfilePhotoFullscreen(!profilePhotoViewer.classList.contains("is-media-fullscreen"), index);
      });
      const like = bind(".profile-photo-viewer-like", () => void togglePublicMediaLike("photo", String(item.id || ""), status));
      preparePublicMediaLikeButton(like, "photo", String(item.id || ""), item.likeCount);
      bind(".profile-photo-viewer-share", () => void shareProfilePhoto(index, status));
      const photoId = String(item.id || "");
      const targetType = isReportableContentId(photoId) ? "profile_photo" : "dancer_profile";
      const targetId = targetType === "profile_photo" ? photoId : String(modalGallery.dataset.profileMediaProfile || "");
      const report = bind(".profile-photo-viewer-report", (button) => openContentReportDialog({
        button, status, targetType, targetId,
        targetLabel: targetType === "profile_photo" ? `${profileName} profile photo ${index + 1}` : profileName,
        title: "Report photo", quickReasons: true
      }));
      if (report) report.dataset.reportDefaultLabel = "Report photo";
      prepareContentReportButton(report, targetType, targetId, "Report photo");
    }

    function closeProfileMediaOptions(overlay) {
      overlay?.querySelectorAll(".profile-media-control-options[open]").forEach((menu) => { menu.open = false; });
    }

    function profileMediaIdentityMarkup(profile, profileName) {
      const city = profile ? profileDiscoveryCity(profile) : "";
      const workingNow = Boolean(profile && !profile.internalRoster && isWorkingTonight(profile, city));
      // The portrait may already be available while the approved crop is still downloading.
      const internal = profile?.internalRoster;
      const avatar = internal ? profile.avatarPhotoUrl || profile.openingAvatar || profile.mediaAvatarUrl
        : profile ? publicAvatarPhotoUrl(profile) : "";
      const avatarSources = !internal && profile ? publicAvatarPhotoSrcSet(profile) : "";
      const privateFace = internal ? `data-profile-media-avatar="${escapeHtml(profile.id)}"${profile.mediaAvatarPending && !avatar ? ' style="visibility:hidden"' : ""}` : "";
      const position = avatarPhotoPosition(profile?.avatarPhotoFocalX ?? profile?.mainPhotoFocalX, profile?.avatarPhotoFocalY ?? profile?.mainPhotoFocalY);
      const config = workingNow ? dancerProfileClubDealConfig(profile) : null;
      const venue = workingNow && profile.venue ? `
        <div class="profile-media-club-row">
          <a class="profile-media-venue" href="${escapeHtml(venueExperienceHref({ slug: profile.venueSlug, name: profile.venue }, city))}" aria-label="Open ${escapeHtml(profile.venue)} club profile">${actionIconMarkup("pin")}<span>${escapeHtml(profile.venue)}</span></a>
          ${config ? `<button class="profile-media-entry" type="button" data-club-deal-cta="${encodeDealPass(config)}" data-feed-live-qr="true" aria-label="View Free Entry for ${escapeHtml(profile.venue)}">${freeEntryButtonLabel()}</button>` : ""}
        </div>` : "";
      return `
        <button class="profile-media-identity" type="button" data-profile-media-back aria-label="Back to ${escapeHtml(profileName)} profile">
          <span class="profile-media-avatar" data-dancer-avatar ${privateFace} ${workingNow ? 'data-working-now="true"' : ""} aria-hidden="true"><span data-dancer-avatar-border>${escapeHtml(profileName.charAt(0).toLocaleUpperCase())}${avatar ? `<img src="${escapeHtml(avatar)}" srcset="${escapeHtml(avatarSources)}" sizes="48px" width="48" height="48" alt="" loading="lazy" decoding="async" style="object-position:${escapeHtml(position)}">` : ""}</span></span>
          <span class="profile-media-identity-text"><strong>${escapeHtml(profileName)}</strong>${city ? `<span class="profile-media-identity-meta">${escapeHtml(city)}</span>` : ""}</span>
        </button>
        <div class="profile-media-context"><span class="profile-media-schedule${workingNow ? " is-now" : ""}">${workingNow ? "Working Now" : "Not working now"}</span>${venue}</div>`;
    }

    function renderProfileMediaIdentity(copy, profile, profileName, onBack) {
      if (!copy) return;
      copy.innerHTML = profileMediaIdentityMarkup(profile, profileName);
      copy.querySelector("[data-profile-media-back]")?.addEventListener("click", onBack);
      copy.querySelector(".profile-media-venue")?.addEventListener("click", (event) => {
        // Preserve native link navigation before the viewer cancels background clicks.
        event.stopPropagation();
      });
      const avatar = copy.querySelector(".profile-media-avatar img");
      avatar?.addEventListener("error", () => avatar.remove(), { once: true });
    }

    function profileMediaFullscreenController(overlay, align) {
      if (overlay.profileFullscreenController) return overlay.profileFullscreenController;
      overlay.profileFullscreenController = window.MyDancrMediaFullscreen.createController(overlay, {
        onChange(active, actionIndex) {
          if (overlay === profilePhotoViewer && actionIndex !== undefined) syncProfilePhotoViewerPosition(actionIndex);
          overlay.classList.toggle("is-media-fullscreen", active);
          overlay.querySelectorAll("[data-profile-media-fullscreen], [data-profile-tv-fullscreen]").forEach((button) => {
            button.setAttribute("aria-pressed", String(active));
            button.setAttribute("aria-label", active ? "Exit full-screen media" : "View media full screen");
          });
          align();
        },
        onLayout: align,
      });
      return overlay.profileFullscreenController;
    }

    function disposeProfileMediaFullscreen(overlay) {
      overlay?.profileFullscreenController?.dispose();
      if (overlay) delete overlay.profileFullscreenController;
    }

    function setProfilePhotoFullscreen(active, index = Number(profilePhotoViewer.dataset.profilePhotoIndex || 0)) {
      if (profilePhotoViewer.hidden) return;
      syncProfilePhotoViewerPosition(index);
      void profileMediaFullscreenController(profilePhotoViewer, () => {
        scrollProfilePhotoViewerTo(Number(profilePhotoViewer.dataset.profilePhotoIndex || 0), { instant: true });
      }).set(active);
    }
