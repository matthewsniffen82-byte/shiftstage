
    (() => {
      const ua = navigator.userAgent || "";
      const platform = (navigator.userAgentData && navigator.userAgentData.platform) || "";
      const isAndroid = /Android/i.test(ua) || /Linux.*Mobile/i.test(ua) || /Android/i.test(platform);
      const isSamsung = /SamsungBrowser/i.test(ua);
      const root = document.documentElement;

      try {
        const initialParams = new URLSearchParams(window.location.search);
        const internalProfileRequested = window.parent !== window && initialParams.has("internal_profile");
        if (internalProfileRequested) {
          root.classList.add("internal-profile-embed");
          const referrer = document.createElement("meta");
          referrer.name = "referrer"; referrer.content = "no-referrer"; document.head.append(referrer);
        }
        if (initialParams.get("venue_preview") === "1" && initialParams.get("venue")) {
          root.classList.add("venue-preview-bootstrap");
        } else if (initialParams.get("venue")) {
          root.classList.add("venue-profile-bootstrap");
        } else if (initialParams.get("profile") && !internalProfileRequested) {
          root.classList.add("dancer-profile-bootstrap");
        }
      } catch {
        // The normal application shell remains available when URL parsing is unavailable.
      }

      if (isAndroid) root.classList.add("is-android", "android-rendering");
      if (isSamsung) root.classList.add("is-samsung-browser", "samsung-rendering");

      // The standalone directory runs without React. Use the same local white
      // swatch as the dashboard to check for actual browser image dimming.
      if ((isAndroid || isSamsung) && typeof document.createElement === "function") {
        const swatch = document.createElement("img");
        const measure = () => {
          if (document.hidden || !swatch.complete || !swatch.naturalWidth) return;
          try {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 1;
            const paint = canvas.getContext("2d");
            if (!paint) return;
            paint.drawImage(swatch, 0, 0, 1, 1);
            const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
            if (a === 255) root.toggleAttribute("data-android-dimmed", Math.max(r, g, b) < 235);
          } catch { /* Leave normal exposure in place if canvas reads are blocked. */ }
        };
        swatch.onload = measure;
        swatch.src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="white"/></svg>');
        document.addEventListener("visibilitychange", measure);
      }

      window.__dancrApplyDeviceClasses = () => {
        const body = document.body;
        if (!body) return;
        if (isAndroid) body.classList.add("is-android", "android-rendering");
        if (isSamsung) body.classList.add("is-samsung-browser", "samsung-rendering");
      };

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", window.__dancrApplyDeviceClasses, { once: true });
      } else {
        window.__dancrApplyDeviceClasses();
      }

      let dancrViewportTop = null;
      let dancrViewportFrame = 0;
      window.__dancrSyncViewportSafeTop = () => {
        const editorOpen = document.getElementById("approvedEditProfileDropdown")?.classList.contains("show");
        const viewportTop = editorOpen
          ? Math.max(0, Math.round(window.visualViewport?.offsetTop || 0))
          : 0;
        if (viewportTop === dancrViewportTop) return;
        dancrViewportTop = viewportTop;
        document.documentElement.style.setProperty("--dancr-viewport-top", `${viewportTop}px`);
      };
      window.__dancrQueueViewportSafeTop = () => {
        if (!document.getElementById("approvedEditProfileDropdown")?.classList.contains("show") || dancrViewportFrame) return;
        dancrViewportFrame = window.requestAnimationFrame(() => {
          dancrViewportFrame = 0;
          window.__dancrSyncViewportSafeTop();
        });
      };
      window.__dancrSyncViewportSafeTop();
      window.visualViewport?.addEventListener("resize", window.__dancrSyncViewportSafeTop, { passive: true });
      window.visualViewport?.addEventListener("scroll", window.__dancrQueueViewportSafeTop, { passive: true });
      window.addEventListener("orientationchange", window.__dancrSyncViewportSafeTop, { passive: true });
    })();
