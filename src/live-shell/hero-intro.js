
    // Listen before the preloaded artwork is parsed, independently of the
    // deferred discovery app. Only an actual landing can use this entrance.
    (() => {
      const motion = window.matchMedia?.("(prefers-reduced-motion: no-preference)");
      if (!motion?.matches || document.documentElement.matches(
        ".internal-profile-embed, .dancer-profile-bootstrap, .venue-profile-bootstrap, .venue-preview-bootstrap"
      )) return;

      const key = "mydancrHeroSeen";
      try {
        if (window.sessionStorage.getItem(key)) return;
      } catch { /* When storage is blocked the one-shot listener is enough. */ }

      function onArtwork(event) {
        const art = event.target;
        if (!art.matches?.(".reference-hero > img.hero-art")) return;
        document.removeEventListener("load", onArtwork, true);
        document.removeEventListener("error", onArtwork, true);
        if (event.type !== "load" || !art.naturalWidth) return;

        function start() {
          if (document.hidden) {
            document.addEventListener("visibilitychange", start, { once: true });
            return;
          }
          if (!motion.matches || !art.isConnected) return;
          const lights = document.createElement("span");
          lights.className = "hero-intro";
          lights.setAttribute("aria-hidden", "true");
          const glow = lights.appendChild(document.createElement("span"));
          const finish = () => lights.remove();
          glow.addEventListener("animationend", finish, { once: true });
          glow.addEventListener("animationcancel", finish, { once: true });
          art.parentElement.appendChild(lights);
          try { window.sessionStorage.setItem(key, "1"); } catch { /* Optional. */ }
        }
        start();
      }

      document.addEventListener("load", onArtwork, true);
      document.addEventListener("error", onArtwork, true);
    })();
