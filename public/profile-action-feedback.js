/* Small, transient confirmations shared by public profiles and the discovery shell. */
(() => {
  "use strict";
  let dismissCurrent = () => {};

  function dismiss() { dismissCurrent(); }

  // Both the React profile and the discovery shell replace the icon on tap.
  // Resolve it after the render, and ignore a closed profile or a newer tap.
  function withGoingButton(button, selected, play) {
    const doc = button?.ownerDocument;
    const win = doc?.defaultView;
    if (!button?.animate || !win || doc.hidden || win.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    win.requestAnimationFrame(() => {
      if (!button.isConnected || button.getAttribute("aria-pressed") !== String(selected)) return;
      const check = button.querySelector('[data-action-icon="check"] path, [data-profile-action-icon="check"] path');
      play(check);
    });
  }

  function goingTap(button, selected) {
    withGoingButton(button, selected, check => {
      button.animate([{ scale: "1" }, { scale: selected ? "1.045" : ".97", offset: .4 }, { scale: "1" }],
        { duration: 190, easing: "ease-out" });
      if (selected) {
        check?.animate([{ strokeDasharray: "24", strokeDashoffset: "24" }, { strokeDasharray: "24", strokeDashoffset: "0" }],
          { duration: 170, easing: "ease-out" });
      }
    });
  }

  function goingConfirmed(button, increased) {
    withGoingButton(button, true, check => {
      check?.animate([
        { filter: "none" },
        { filter: "drop-shadow(0 0 3px #22c55e)", stroke: "#75f7ad", offset: .35 },
        { filter: "none" }
      ], { duration: 250, easing: "ease-out" });
      if (!increased) return;
      const count = button.querySelector(".feed-card-action-count")
        || button.closest(".profile-modal, .public-profile-shell")?.querySelector('[data-profile-metric="going"] dd');
      count?.animate([
        { translate: "0 2px", opacity: .7 },
        { translate: "0 -1px", opacity: 1, scale: "1.08", offset: .45 },
        { translate: "0 0", opacity: 1, scale: "1" }
      ], { duration: 220, easing: "ease-out" });
    });
  }

  function show(anchor, message, fallbackToViewport = false) {
    dismiss();
    const doc = anchor?.ownerDocument || (typeof document !== "undefined" ? document : null);
    if (!doc) return;
    const win = doc.defaultView;
    const rect = anchor?.isConnected && anchor.getClientRects().length ? anchor.getBoundingClientRect() : null;
    const besideButton = rect && rect.bottom > 0 && rect.top < win.innerHeight;
    if (!besideButton && !fallbackToViewport) return;
    const notice = doc.createElement("span");
    notice.className = besideButton ? "profile-action-feedback" : "profile-action-feedback profile-action-feedback-viewport";
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-atomic", "true");
    (doc.fullscreenElement || doc.body).appendChild(notice);
    notice.textContent = message;
    if (besideButton) {
      const size = notice.getBoundingClientRect();
      const left = rect.left >= size.width + 16 ? rect.left - size.width - 8 : rect.right + 8;
      notice.style.left = `${Math.max(8, Math.min(left, win.innerWidth - size.width - 8))}px`;
      notice.style.top = `${Math.max(8, Math.min(rect.top + (rect.height - size.height) / 2, win.innerHeight - size.height - 8))}px`;
    }
    const remove = () => {
      win.clearTimeout(timer);
      doc.removeEventListener("scroll", remove, true);
      win.removeEventListener("resize", remove);
      win.removeEventListener("pagehide", remove);
      notice.remove();
      if (dismissCurrent === remove) dismissCurrent = () => {};
    };
    const timer = win.setTimeout(remove, 1800);
    if (besideButton) doc.addEventListener("scroll", remove, true);
    win.addEventListener("resize", remove);
    win.addEventListener("pagehide", remove);
    dismissCurrent = remove;
  }

  const api = { show, dismiss, goingTap, goingConfirmed };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.MyDancrActionFeedback = api;
})();
