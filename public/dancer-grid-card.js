/* Shared by homepage discovery and the public venue embed. Markup slots contain
 * trusted, escaped application markup; all scalar values are escaped here. */
(function (root) {
  "use strict";
  function escape(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }
  function render(card) {
    const group = ["is-now", "is-upcoming"].includes(card.groupClass) ? card.groupClass : "is-open";
    const href = /^(\/dancers\/|#profile-)/.test(card.href)
      || /^\/embed\/venues\/[a-z0-9-]+\/dancers\/[a-z0-9-]+(?:\?[a-zA-Z0-9%=&._-]*)?$/.test(card.href) ? card.href : "#";
    const nameMarkup = card.compact
      ? `<span class="home-dancer-grid-name-text">${escape(card.name)}</span>`
      : escape(card.name);
    const availabilityMarkup = card.compact && group === "is-now"
      ? `<span class="home-dancer-grid-availability" role="img" aria-label="${escape(card.scheduleLabel)}" title="${escape(card.scheduleLabel)}"></span>`
      : "";
    const detailsMarkup = card.compact
      ? `${card.venueMarkup || card.cityMarkup || ""}${group === "is-now" && card.venueMarkup ? card.distanceMarkup || "" : ""}`
      : `${card.cityMarkup || ""}${card.venueMarkup || ""}${card.distanceMarkup || ""}<span class="home-dancer-grid-status ${group}">${escape(card.scheduleLabel)}</span>`;
    const badge = root.MydancrIdentityBadge?.markup(card.identityVerified) || "";
    const linkAttributes = `href="${escape(href)}"${card.newTab ? ' target="_blank" rel="noopener noreferrer"' : ""} aria-label="Open ${escape(card.name)}'s full profile${card.newTab ? " (opens in a new tab)" : ""}"`;
    // Keep the verification button outside navigation links. The layout wrapper
    // retains the same photo/copy grid, with separate photo and name links.
    const linkedName = badge ? `<a class="home-dancer-grid-name-link" ${linkAttributes}>${nameMarkup}</a>${badge}` : nameMarkup;
    return `<article data-venue-brand="${escape(card.venueSlug || "")}" data-public-dancer-id="${escape(card.id)}"${card.discoveryAttributes || ""} class="dancer-card home-dancer-grid-card ${group}${card.compact ? " is-compact-directory" : ""}" data-profile="${escape(card.name)}" data-profile-reference="${escape(card.reference)}" data-grid-group="${group}" aria-label="${escape(card.name)}, ${escape(card.scheduleLabel)}">
      ${badge ? '<div class="home-dancer-grid-link">' : `<a class="home-dancer-grid-link" ${linkAttributes}>`}
        ${badge ? `<a class="home-dancer-grid-photo-link" ${linkAttributes}>${card.photoMarkup || ""}</a>` : card.photoMarkup || ""}
        <span class="home-dancer-grid-copy">
          <h3 class="home-dancer-grid-name">${availabilityMarkup}${linkedName}</h3>
          ${detailsMarkup}
        </span>
      ${badge ? "</div>" : "</a>"}${card.compact ? card.quickFollowMarkup || "" : ""}${card.actionsMarkup || ""}
    </article>`;
  }
  // Patch cards in place so changing a count, placement or name does not
  // unmount every portrait and restart the grid's image loading state.
  const snapshots = new WeakMap();
  function key(node) { return node.getAttribute?.("data-public-dancer-id") || ""; }
  // One inert copy of a new card contains all its descendants. Cloning every
  // nested subtree again used to copy the same photo and icons at each depth.
  function remember(node, snapshot = node.cloneNode(true)) {
    snapshots.set(node, snapshot);
    node.childNodes.forEach((child, index) => remember(child, snapshot.childNodes[index]));
  }
  function syncNode(current, next) {
    const previous = current && snapshots.get(current);
    const changedImage = previous?.nodeName === "IMG" && next.nodeName === "IMG"
      && ["src", "srcset", "sizes", "data-grid-src", "data-grid-srcset"].some(name => previous.getAttribute(name) !== next.getAttribute(name));
    if (!previous || previous.nodeName !== next.nodeName || changedImage) {
      remember(next);
      return next;
    }
    if (previous.isEqualNode(next)) return current;
    const snapshot = next.cloneNode(true);
    if (next.nodeType === 1) {
      [...previous.attributes].forEach(({ name }) => { if (!next.hasAttribute(name)) current.removeAttribute(name); });
      [...next.attributes].forEach(({ name, value }) => { if (previous.getAttribute(name) !== value) current.setAttribute(name, value); });
      syncChildren(current, next);
    } else current.nodeValue = next.nodeValue;
    snapshots.set(current, snapshot);
    return current;
  }
  function syncChildren(current, next) {
    const existing = [...current.childNodes];
    const keyed = new Map(existing.map(node => [key(node), node]).filter(([id]) => id));
    const retained = new Set();
    [...next.childNodes].forEach((child, index) => {
      const id = key(child);
      const candidate = id ? keyed.get(id) : existing[index];
      const previous = candidate && !retained.has(candidate) && key(candidate) === id ? candidate : null;
      const node = syncNode(previous, child);
      retained.add(node);
      if (current.childNodes[index] !== node) current.insertBefore(node, current.childNodes[index] || null);
    });
    existing.forEach(node => { if (!retained.has(node) && node.parentNode === current) node.remove(); });
  }
  function update(container, markup) {
    const template = container.ownerDocument.createElement("template");
    template.innerHTML = markup;
    syncChildren(container, template.content);
  }
  // Both standalone directories use this local white swatch. The club embed
  // runs without the homepage's device bootstrap or the React dashboard.
  function watchAndroidDimming(document) {
    if (typeof document.createElement !== "function") return;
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
        if (a === 255) document.documentElement.toggleAttribute("data-android-dimmed", Math.max(r, g, b) < 235);
      } catch { /* Leave normal exposure in place if canvas reads are blocked. */ }
    };
    swatch.onload = measure;
    swatch.src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="white"/></svg>');
    document.addEventListener("visibilitychange", measure);
  }
  root.MydancrDancerGrid = Object.freeze({ render, escape, update, watchAndroidDimming });
})(window);
