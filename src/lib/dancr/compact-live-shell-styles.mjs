import postcss from "postcss";

// Restrict only selectors whose mandatory prefix targets a secondary view.
// Keep generic visibility rules, layer order, variables, animations and any
// mixed selector list. A match inside :not(), :has() or :is() proves nothing.
const secondary = /#(?:profileBackdrop|profileModal|profilePhotoViewer|profileTvViewer|customerDashboard|venueDashboard|adminDashboard|dancerDashboard|authPage|dancerSignupPage)\b|#approved[A-Z]|\.(?:profile-(?:modal|portrait|photo-viewer|tv-viewer|media-|split-layout)|approved-|dancer-dashboard|admin-(?:shell|dashboard|approval)|dashboard-(?:shell|grid|head)|home-venue-discovery-|venue-profile-overlay)/;

function removeAuthorNotes(root) {
  // Preserve licenses and comments inside selectors/values. Standalone
  // author notes need only travel with the full stylesheet.
  root.walkComments(comment => {
    if (!/^!|@license|copyright/i.test(comment.text)) comment.remove();
  });
}

export function directoryStyleSubset(css) {
  const root = postcss.parse(css);
  removeAuthorNotes(root);
  root.walkRules(rule => {
    if (rule.selectors.every(selector => {
      // Never take TV player or its media rules out of the initial cascade.
      if (/home-tv|video|tv-viewer|profileTvViewer/i.test(selector)) return false;
      const prefix = selector.split(":", 1)[0].split("[", 1)[0];
      // The Clubs feed and its cards use the full panel styles.
      return secondary.test(prefix) ||
        /\.(?:home-discovery-feed|venue-card)\b/.test(prefix) ||
        /(?:#(?:setupChecklist|setupChecklistWrap|customer-dashboard|profileShareChoiceOverlay)|\.(?:internal-profile-embed|public-profile-shell|venue-detail|venue-dancer-grid))(?![\w-])/.test(prefix);
    })) rule.remove();
  });
  root.walkAtRules(rule => { if (!rule.nodes?.length && /^(media|supports|container)$/i.test(rule.name)) rule.remove(); });
  return compactLiveShellStyles(root.toString());
}

// Build-time formatting and exact duplicate removal; never rewrite selectors or values.
export function compactLiveShellStyles(css, { omitAuthorNotes = false } = {}) {
  const root = postcss.parse(css);
  if (omitAuthorNotes) removeAuthorNotes(root);
  // An identical later rule in the same container always wins. Keep the last
  // occurrence, preserving the cascade relative to intervening overrides.
  const deduplicate = container => {
    const seen = new Set();
    for (const node of [...(container.nodes || [])].reverse()) {
      if (node.type === "rule") {
        const key = node.toString().replace(/\r\n?/g, "\n");
        if (seen.has(key)) node.remove();
        else seen.add(key);
      } else if (node.type === "atrule" && /^(media|supports|container)$/i.test(node.name)) deduplicate(node);
    }
  };
  root.walk(node => {
    node.raws.before = "";
    if (node.type === "decl") node.raws.between = ":";
    else if (node.type === "rule" || node.type === "atrule") {
      if (node.nodes) node.raws.between = "";
      node.raws.after = "";
      node.raws.semicolon = false;
    }
  });
  root.raws.after = "";
  deduplicate(root);
  return root.toString();
}
