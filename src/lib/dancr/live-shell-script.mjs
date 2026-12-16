// These classic helpers are self-contained and always run in this order.
// Scripts that inspect document.currentScript keep their individual tags.
export const homeHelpers = [
  "dancer-identity-badge", "dancer-grid-card", "dancer-content-visibility", "club-logos",
];

export function bundleHomeHelpers(html) {
  let index = 0;
  const bundled = html.replace(/<script\b[^>]*src="\/([a-z0-9-]+)\.js[^"]*"[^>]*><\/script>/g, (tag, name) => {
    if (name !== homeHelpers[index]) return tag;
    return index++ === 0 ? '<script src="/outputs/home-helpers.js" defer></script>' : "";
  });
  return index === homeHelpers.length ? bundled : html;
}

const INLINE_SCRIPT_PATTERN = /<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script\s*>/gi;
const LIVE_APP_MARKERS = ["const markets = {", "installReferenceHomeShell();"];

export function extractLiveShellAppScript(html) {
  const match = [...html.matchAll(INLINE_SCRIPT_PATTERN)].find((candidate) => (
    LIVE_APP_MARKERS.every((marker) => (candidate[1] || "").includes(marker))
  ));
  if (!match) throw new Error("The production home shell application script could not be found.");
  return match[1] || "";
}

export function externalizeLiveShellAppScript(html, sourceUrl) {
  const appScript = extractLiveShellAppScript(html);
  const inlineTag = `<script>${appScript}</script>`;
  if (!html.includes(inlineTag)) {
    throw new Error("The production home shell application script could not be externalized.");
  }
  const externalized = html.replace(inlineTag, `<script src="${sourceUrl}" defer></script>`);
  // Discover the main script before the large inline styles and hidden panels.
  // Keep execution in its original position after the companion scripts.
  return externalized
    .replace("<head>", `<head><link rel="preload" as="script" href="${sourceUrl}">`)
    .replace(/<script src="(\/[^"]+\.js(?:\?[^"]*)?)"><\/script>/g,
      '<script src="$1" defer></script>');
}
