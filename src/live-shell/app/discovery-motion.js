
    // The shell and its deferred profile actions share the same motion settings.
    globalThis.MyDancrDiscoveryMotion = (() => {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      const running = new WeakMap();
      const lineups = new WeakMap();
      const directories = new WeakMap();
      let previousWorking;
      let inbox;
      let profileCard;
      let clubOpening;

      function play(element, frames, duration, options = {}) {
        if (!element?.animate || reduced?.matches || document.hidden) return;
        running.get(element)?.cancel();
        const animation = element.animate(frames, { duration, easing: "ease-out", ...options });
        running.set(element, animation);
        return animation;
      }

      function working(scope, count) {
        const previous = previousWorking;
        previousWorking = { scope, count };
        if (previous?.scope !== scope || count <= previous.count || reduced?.matches) return;
        // The status filters are reconciled later in this same render.
        window.requestAnimationFrame(() => {
          if (previousWorking.scope !== scope || previousWorking.count !== count) return;
          const targets = '#homeLiveWorking, #results [data-dancer-directory-filter="now"] .dancer-directory-filter-count, #discoveryTabs [data-tab="dancers"] .tab-count';
          document.querySelectorAll(targets).forEach(node => {
            play(node, [{}, { textShadow: "0 0 4px #22c55e, 0 0 10px #22c55e", offset: .3 }, {}], 250);
          });
        });
      }

      function clubs(container) {
        // Stable media reconciliation retains the club node on refresh, even
        // when an empty lineup becomes populated or its top five reorder.
        container.querySelectorAll(".club-brand-card").forEach(card => {
          const previous = lineups.get(card);
          const current = new Set();
          card.querySelectorAll(".venue-lineup-profile[data-dancer-id]").forEach(avatar => {
            const id = avatar.dataset.dancerId;
            current.add(id);
            if (id && previous && !previous.has(id)) play(avatar, [{ opacity: 0 }, { opacity: 1 }], 200);
          });
          lineups.set(card, current);
        });
      }

      function cancelClubProfile() {
        // Back and tab changes reuse the animated container for the next list.
        clubOpening?.cancel();
        clubOpening = undefined;
      }

      function clubProfile(container, from) {
        cancelClubProfile();
        if (reduced?.matches || document.hidden) return;
        const hero = container.querySelector(".venue-detail .club-brand-hero");
        if (!hero) return;
        clubOpening = window.MyDancrActionFeedback?.profileTransition?.(container, from);
        // Match the dancer entrance. Animate the action groups so disabled
        // buttons retain their own opacity and the back button stays visible.
        for (const [selector, delay] of [
          [".club-brand-name", 0],
          [".club-brand-address, .club-brand-location", 80],
          [".club-card-entry, .club-secondary-actions", 170]
        ]) {
          hero.querySelectorAll(selector).forEach(node => {
            play(node, [{ opacity: 0 }, { opacity: 1 }], 210, { delay, fill: "backwards" });
          });
        }
      }

      // Measure once before reconciliation, and only for a changed filter or city.
      // Pagination, image loads and background refreshes leave the grid still.
      function resultsChange(container, tab, city, filter, venue) {
        const key = JSON.stringify([city, filter, venue]);
        const previous = directories.get(container);
        directories.set(container, { tab, key });
        if (previous?.tab !== tab || previous.key === key || reduced?.matches || document.hidden) return;
        function visibleCards() {
          const cards = new Map();
          for (const card of container.querySelectorAll(":scope > .home-dancer-grid-card, :scope > .club-brand-card")) {
            const bounds = card.getBoundingClientRect();
            if (bounds.top >= window.innerHeight) break;
            if (bounds.bottom <= 0 || !bounds.width) continue;
            const id = card.dataset.publicDancerId || card.dataset.profileReference || card.dataset.discoveryKey;
            if (id) cards.set(id, { card, bounds });
          }
          return cards;
        }
        const before = visibleCards();
        return () => {
          const after = visibleCards();
          after.forEach(({ card, bounds }, id) => {
            const old = before.get(id)?.bounds;
            const dx = old ? old.left - bounds.left : 0;
            const dy = old ? old.top - bounds.top : 10;
            if (old && Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
            play(card, [
              { translate: `${dx}px ${dy}px`, opacity: old ? .65 : 0 },
              { translate: "0 0", opacity: 1 }
            ], old ? 240 : 190);
          });
        };
      }

      function tvCount(badge) {
        play(badge, [{}, { textShadow: "0 0 4px #fff, 0 0 10px rgb(255 255 255 / .65)", offset: .35 }, {}], 260);
      }

      function notifications(button, account, items, badge) {
        const previous = inbox;
        inbox = { account, ids: new Set(items.map(item => item.id)) };
        if (previous?.account !== account || button.hidden) return;
        if (!items.some(item => item.id && !item.readAt && !previous.ids.has(item.id))) return;
        if (badge && !badge.hidden) play(badge, [
          { scale: ".8" }, { scale: "1.16", offset: .45 }, { scale: "1" }
        ], 220);
        play(button.querySelector("svg"), [
          { rotate: "0deg" }, { rotate: "-10deg" }, { rotate: "7deg" }, { rotate: "-3deg" }, { rotate: "0deg" }
        ], 240);
      }

      function profile(backdrop, card) {
        const closing = card === undefined;
        const origin = closing ? profileCard : card;
        profileCard = closing ? null : card;
        const previous = running.get(backdrop);
        running.delete(backdrop);
        backdrop.classList.remove("is-returning");
        backdrop.inert = false;
        if (!origin?.isConnected || reduced?.matches || !backdrop.animate || document.hidden) {
          previous?.cancel();
          return;
        }
        const animation = window.MyDancrActionFeedback?.profileTransition?.(backdrop, origin.getBoundingClientRect(), closing, { opening: previous });
        if (!animation) return;
        running.set(backdrop, animation);
        if (!closing) return;

        // Release focus, media, and scroll lock synchronously. Only the visual
        // exit survives removal of .show and a quick reopen cancels it.
        backdrop.inert = true;
        backdrop.classList.add("is-returning");
        animation.onfinish = animation.oncancel = () => {
          if (running.get(backdrop) !== animation) return;
          running.delete(backdrop);
          backdrop.classList.remove("is-returning");
          backdrop.inert = false;
          animation.cancel();
        };
      }

      return { working, clubs, clubProfile, cancelClubProfile, resultsChange, tvCount, notifications, profile };
    })();
