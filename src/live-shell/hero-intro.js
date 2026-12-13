
    // Listen before the preloaded artwork is parsed, independently of the
    // deferred discovery app. Only an actual landing can use this entrance.
    (() => {
      const motion = window.matchMedia?.("(prefers-reduced-motion: no-preference)");
      if (!motion?.matches || document.documentElement.matches(
        ".internal-profile-embed, .dancer-profile-bootstrap, .venue-profile-bootstrap, .venue-preview-bootstrap"
      )) return;

      // A new visit can start in a tab that has already shown the hero.
      // Reloads, history traversal and links within MyDancr are continuations.
      const navigation = window.performance?.getEntriesByType?.("navigation")?.[0];
      if (navigation?.type === "reload" || navigation?.type === "back_forward") return;
      const previous = document.referrer || window.navigation?.activation?.from?.url;
      if (previous?.startsWith(window.location.origin + "/")) return;

      // Fall back to once per tab when the browser can't identify reloads.
      const key = "mydancrHeroSeen";
      if (!navigation?.type) {
        try {
          if (window.sessionStorage.getItem(key)) return;
        } catch { /* The artwork listener still runs only once. */ }
      }

      let art;
      let lights;
      function stopWatchingArtwork() {
        document.removeEventListener("load", onArtwork, true);
        document.removeEventListener("error", onArtwork, true);
      }

      function finish() {
        stopWatchingArtwork();
        document.removeEventListener("visibilitychange", start);
        document.removeEventListener("visibilitychange", finish);
        window.removeEventListener("pagehide", finish);
        lights?.remove();
      }

      function onArtwork(event) {
        if (!event.target.matches?.(".reference-hero > img.hero-art")) return;
        stopWatchingArtwork();
        art = event.target;
        if (event.type !== "load" || !art.naturalWidth) return finish();
        start();
      }

      function start() {
        if (document.hidden) {
          document.addEventListener("visibilitychange", start, { once: true });
          return;
        }
        if (!motion.matches || !art.isConnected) return finish();
        lights = document.createElement("span");
        lights.className = "hero-intro";
        lights.setAttribute("aria-hidden", "true");
        const glow = lights.appendChild(document.createElement("span"));
        glow.addEventListener("animationend", finish, { once: true });
        glow.addEventListener("animationcancel", finish, { once: true });
        document.addEventListener("visibilitychange", finish, { once: true });
        art.parentElement.appendChild(lights);
        if (!navigation?.type) {
          try { window.sessionStorage.setItem(key, "1"); } catch { /* Optional. */ }
        }
      }

      // A page restored from the back/forward cache must not resume the intro.
      window.addEventListener("pagehide", finish, { once: true });
      document.addEventListener("load", onArtwork, true);
      document.addEventListener("error", onArtwork, true);
    })();
