export const dashboardIconPaths = {
  account: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM5 21v-2a7 7 0 0 1 14 0v2",
  overview: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  results: "M4 20h17M6 16v-5M12 16V8M18 16V4",
};

// Only cap compact badges. The accessible label and full reports retain the count.
export function dashboardBadge(count: number | null | undefined) {
  return count == null ? "—" : count > 99 ? "99+" : String(count);
}

// Keep history local to this mounted navigation. Explicit deep links handle
// their own focus and must never be overridden by a saved scroll position.
const positions = new WeakMap<HTMLElement, Map<string, number>>();
export function switchDashboardTab(nav: HTMLElement | null, from: string, to: string, panelId?: string) {
  if (!nav || !nav.isConnected) return;
  const saved = positions.get(nav) ?? new Map<string, number>();
  saved.set(from, window.scrollY);
  positions.set(nav, saved);
  window.requestAnimationFrame(() => {
    if (!nav.isConnected) return;
    const panel = panelId ? document.getElementById(panelId) : null;
    if (panelId && (!panel || panel.hidden)) return;
    // Club uses a tablist, where arrow-key focus stays on the selected tab.
    if (!nav.matches('[role="tablist"]')) panel?.focus({ preventScroll: true });
    // A sticky navigation bar is already in view even halfway down a long list.
    const top = from === to ? 0 : saved.get(to) ?? 0;
    if (window.scrollY !== top) window.scrollTo({ top, behavior: "instant" });
  });
}
