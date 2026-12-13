(function (root) {
  "use strict";
  if (root.MydancrIdentityBadge) return;
  const explanation = "Identity and age 18+ verified through Ondato.";
  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="m12 1.5 2.9 1.9 3.4.3 1.3 3.2 2.4 2.5-.8 3.4.3 3.4-2.9 1.9-1.8 2.9-3.5-.3-3.3.8-2.5-2.4-3.2-1.3-.3-3.4L1.5 12l1.9-2.9.3-3.4 3.2-1.3L9.4 2l2.6-.5Z"/><path d="m7.5 12 3 3 6-6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function markup(verified, profile = false) {
    if (verified !== true) return "";
    return `<button type="button" class="dancer-identity-badge${profile ? " is-profile" : ""}" data-identity-verified-badge aria-label="ID verified. Learn about verification" aria-haspopup="dialog" title="${explanation}">${icon}</button>`;
  }
  // The same badge controls are mounted by the directory, club embed and
  // standalone profile. Keep one native dialog per explanation across renders.
  const dialogs = new Map();
  let opener;
  function show(button, requests) {
    const id = requests ? "in-club-request" : "dancer-identity";
    let dialog = dialogs.get(id);
    if (!dialog) {
      const title = requests ? "Request in Club" : "ID verified";
      const description = requests
        ? "When you arrive, tap the MyDancr sticker at your table with your phone. Choose this dancer and send a request to club staff. Availability can change."
        : explanation;
      dialog = root.document.createElement("dialog");
      dialog.className = "dancer-identity-explanation";
      dialog.setAttribute("aria-labelledby", `${id}-title`);
      dialog.setAttribute("aria-describedby", `${id}-description`);
      dialog.innerHTML = `${requests ? "" : icon}<h2 id="${id}-title">${title}</h2><p id="${id}-description">${description}</p><form method="dialog"><button type="submit" autofocus>Got it</button></form>`;
      dialog.addEventListener("keydown", event => { if (event.key === "Escape") event.stopPropagation(); });
      dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
      dialog.addEventListener("close", () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); });
      root.document.body.append(dialog);
      dialogs.set(id, dialog);
    }
    opener = button;
    if (!dialog.open) dialog.showModal();
  }
  root.document.addEventListener("click", event => {
    const button = event.target.closest?.("[data-identity-verified-badge], [data-in-club-requests]");
    if (!button) return;
    // Keep the surrounding card and delegated navigation analytics untouched.
    event.preventDefault();
    event.stopImmediatePropagation();
    const expiresAt = button.dataset?.inClubRequests;
    if (expiresAt && !(Date.parse(expiresAt) > Date.now())) {
      button.hidden = true;
      return;
    }
    show(button, expiresAt !== undefined);
  }, true);
  root.MydancrIdentityBadge = Object.freeze({ markup });
})(window);
