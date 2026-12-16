import { versionedStaticAssetUrl } from "./static-asset-cache.mjs";

const STYLE_PATTERN = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;

export const directorySheets = {
  "/outputs/live-shell.css": "/outputs/directory-base.css",
  "/outputs/dancr-aesthetic.css": "/outputs/directory-theme.css",
  "/dancr-ui-consistency.v1.css": "/directory-controls.css",
  "/outputs/live-shell-overrides.css": "/outputs/directory-overrides.css",
};

// Preserve each link's cascade position. The complete version replaces the
// opening subset on navigation. Inserting an unordered tail would change ties.
export function directoryStyles(html) {
  return html.replace(/<link\b[^>]*href="([^"?]+)(?:\?[^"]*)?"[^>]*>/g, (tag, href) => {
    const subset = directorySheets[href];
    if (!subset || !tag.includes('rel="stylesheet"')) return tag;
    return tag.replace(versionedStaticAssetUrl(href), versionedStaticAssetUrl(subset)).replace("<link ", "<link data-directory-styles ")
      + tag.replace('rel="stylesheet"', 'data-shell-styles="panels"');
  });
}

function mainStyleTag(html) {
  const match = [...html.matchAll(STYLE_PATTERN)].find(candidate =>
    candidate[1].includes("--bg: #050507;") && candidate[1].includes("--font-ui:"));
  if (!match) throw new Error("The production home shell stylesheet could not be found.");
  return match;
}

export function extractLiveShellStyles(html) {
  return mainStyleTag(html)[1];
}

function overrideStyleTag(html) {
  const match = [...html.matchAll(STYLE_PATTERN)].find(candidate => candidate[1].trimStart().startsWith('main.stack,'));
  if (!match) throw new Error('The production home shell override stylesheet could not be found.');
  return match;
}

export function extractLiveShellOverrideStyles(html) {
  return overrideStyleTag(html)[1];
}

export function externalizeLiveShellStyles(html) {
  // Keep both sheets in their exact cascade positions. The root route adds
  // content hashes to these URLs, allowing reuse across cached page visits.
  const main = mainStyleTag(html);
  const overrides = overrideStyleTag(html);
  return html.replace(main[0], '<link rel="stylesheet" href="/outputs/live-shell.css">')
    .replace(overrides[0], '<link rel="stylesheet" href="/outputs/live-shell-overrides.css">');
}

export function inlineLiveShellStyles(html, css) {
  const match = mainStyleTag(html);
  // Preserve the exact cascade position, all declarations and the other styles.
  return html.replace(match[0], () => `<style>${css}</style>`);
}
