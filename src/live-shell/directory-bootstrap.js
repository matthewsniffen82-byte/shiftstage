    // This executes only in the authorized home document. No gate, account,
    // embed, or shared-link visit should speculate about a destination.
    (() => {
      try {
        if (window !== window.top || location.pathname !== "/" || location.search || location.hash
          || document.prerendering || document.visibilityState === "hidden"
          || localStorage.getItem("dancrAuthSessionV1")
          || sessionStorage.getItem("mydancrPublicDiscoveryRefreshV1")) return;
        const city = sessionStorage.getItem("mydancrLastDiscoveryCity") || "Las Vegas";
        if (!["Las Vegas", "Miami", "Atlanta", "New York"].includes(city)) return;
        const visit = crypto.randomUUID();
        let viewer = localStorage.getItem("mydancrDiscoveryViewerV1");
        if (!/^[a-f0-9-]{36}$/i.test(viewer || "")) {
          viewer = crypto.randomUUID();
          localStorage.setItem("mydancrDiscoveryViewerV1", viewer);
        }
        const query = new URLSearchParams({ city, filter: "now", part: "dancers", cards: "1" }).toString();
        const controller = new AbortController();
        const pending = {
          query, visit, viewer, controller,
          response: fetch("/api/public/discovery?" + query, {
            cache: "no-store", priority: "high", signal: controller.signal,
            headers: { Accept: "application/json", "x-discovery-session": viewer, "x-discovery-visit": visit }
          }).catch(() => null)
        };
        window.mydancrOpeningGrid = pending;
        window.setTimeout(() => {
          controller.abort();
          if (window.mydancrOpeningGrid === pending) delete window.mydancrOpeningGrid;
        }, 12000);
      } catch { /* Unavailable storage or fetch leaves normal discovery in charge. */ }
    })();
