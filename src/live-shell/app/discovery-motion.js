
    // The shell and its deferred profile actions share the same motion settings.
    globalThis.MyDancrDiscoveryMotion = (() => {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      const running = new WeakMap();
      const lineups = new WeakMap();
      let previousWorking;
      let inbox;
      let profileCard;

      function play(element, frames, duration) {
        if (!element?.animate || reduced?.matches || document.hidden) return;
        running.get(element)?.cancel();
        const animation = element.animate(frames, { duration, easing: "ease-out" });
        running.set(element, animation);
        return animation;
      }

      function follow(button) {
        play(button, [{ scale: "1" }, { scale: "1.08", offset: .4 }, { scale: "1" }], 190);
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

      function notifications(button, account, items) {
        const previous = inbox;
        inbox = { account, ids: new Set(items.map(item => item.id)) };
        if (previous?.account !== account || button.hidden) return;
        if (!items.some(item => item.id && !item.readAt && !previous.ids.has(item.id))) return;
        play(button.querySelector("svg"), [
          { rotate: "0deg" }, { rotate: "-10deg" }, { rotate: "7deg" }, { rotate: "-3deg" }, { rotate: "0deg" }
        ], 240);
      }

      function profile(backdrop, card) {
        const closing = card === undefined;
        const origin = closing ? profileCard : card;
        profileCard = closing ? null : card;
        running.get(backdrop)?.cancel();
        backdrop.classList.remove("is-returning");
        backdrop.inert = false;
        if (!origin?.isConnected || reduced?.matches || !backdrop.animate || document.hidden) return;
        const from = origin.getBoundingClientRect();
        const to = backdrop.getBoundingClientRect();
        if (!from.width || !from.height || !to.width || !to.height ||
            from.bottom <= to.top || from.top >= to.bottom || from.right <= to.left || from.left >= to.right) return;

        // Scale uniformly and crop to the tapped rectangle to avoid stretching
        // the portrait on wide screens. The card itself never moves.
        const scale = Math.max(from.width / to.width, from.height / to.height);
        const dx = from.left - to.left + (from.width - to.width) / 2;
        const dy = from.top - to.top + (from.height - to.height) / 2;
        const x = Math.max(0, (to.width - from.width / scale) / 2);
        const y = Math.max(0, (to.height - from.height / scale) / 2);
        const compact = {
          translate: `${dx}px ${dy}px`, scale: String(scale),
          clipPath: `inset(${y}px ${x}px round 24px)`, opacity: .25
        };
        const full = { translate: "0px 0px", scale: "1", clipPath: "inset(0px 0px round 0px)", opacity: 1 };
        if (!closing) {
          play(backdrop, [compact, full], 240);
          return;
        }

        // Release focus, media, and scroll lock synchronously. Only the visual
        // exit survives removal of .show and a quick reopen cancels it.
        backdrop.inert = true;
        backdrop.classList.add("is-returning");
        const exit = play(backdrop, [full, compact], 180);
        exit.onfinish = exit.oncancel = () => {
          if (running.get(backdrop) !== exit) return;
          backdrop.classList.remove("is-returning");
          backdrop.inert = false;
        };
      }

      return { follow, working, clubs, notifications, profile };
    })();
