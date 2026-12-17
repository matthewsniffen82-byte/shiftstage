import { versionedStaticAssetUrl } from "./static-asset-cache.mjs";

const STYLE_PATTERN = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;

// Only contiguous, unconditional links may share a bundle. Never move a
// stylesheet across a directory replacement, a deferred sheet or an inline rule.
export const homeStyleGroups = {
  "/outputs/home-group-brand.css": ["dancr-brand-tokens.v1", "dancr-palette.v1", "dancr-button-system.v1"],
  "/outputs/home-group-forms.css": ["venue-brand-themes", "dancr-feedback.v1", "dancr-account-forms.v1"],
  "/outputs/home-group-media.css": ["dancr-auth.v1", "dancr-checkboxes.v1", "profile-media-owner-controls", "profile-media-card-feed"],
  "/outputs/home-group-actions.css": ["dancer-main-photo", "profile-actions-compact"],
  "/outputs/home-group-clubs.css": ["club-logos", "club-brand-cards", "mobile-social-strip", "third-party-social-link-warning", "profile-video-scroll-controls"],
};

export function bundleHomeStyles(html) {
  for (const [bundle, names] of Object.entries(homeStyleGroups)) {
    const links = names.map(name => {
      const href = 'href="/' + name.replaceAll(".", "\\.") + '\\.css(?:\\?[^"]*)?"';
      return '<link (?:' + href + ' rel="stylesheet"|rel="stylesheet" ' + href + ')>';
    });
    html = html.replace(new RegExp(links.join("\\s*")), `<link rel="stylesheet" href="${bundle}">`);
  }
  return html;
}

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
