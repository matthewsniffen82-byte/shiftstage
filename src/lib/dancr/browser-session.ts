export type BrowserSessionRole = "customer" | "dancer" | "venue" | "admin";

export type BrowserAuthSession = {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  account?: {
    role?: BrowserSessionRole;
    displayName?: string | null;
    email?: string | null;
    accountState?: string;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
};

export const BROWSER_AUTH_SESSION_KEY = "dancrAuthSessionV1";
const vipVenueId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function vipDashboardHref(session: BrowserAuthSession | null) {
  const vip = session?.vipNavigation as { accountId?: unknown; venueId?: unknown; returnTo?: unknown } | undefined;
  if (session?.accessToken && session.account?.role === "customer" && session.account.id && vip && vip.accountId === session.account.id) {
    if (typeof vip.venueId === "string" && vipVenueId.test(vip.venueId)) {
      return `/vip?venueId=${vip.venueId}`;
    }
    // A pending invitation is private. Never copy its token into a settings link.
    if (vip.returnTo === "/vip" || (typeof vip.returnTo === "string" && /^\/vip\/invite\/vip_[A-Za-z0-9_-]{48}$/.test(vip.returnTo))) {
      return "/vip";
    }
  }
  return "";
}

export function customerNotificationPreferencesHref(session: BrowserAuthSession | null) {
  const vip = vipDashboardHref(session);
  return vip ? vip + "#vip-notification-preferences" : "/dashboard/customer#customer-notification-preferences";
}

// Navigation preference only. VIP APIs still verify current venue membership.
// Save it after a successful VIP read, without replacing refreshed credentials.
export function rememberVipDashboard(accountId: unknown, venueId: unknown) {
  if (typeof window === "undefined" || typeof accountId !== "string" || !accountId) return false;
  if (venueId !== "" && (typeof venueId !== "string" || !vipVenueId.test(venueId))) return false;
  try {
    const snapshot = window.localStorage.getItem(BROWSER_AUTH_SESSION_KEY);
    const current = parseBrowserAuthSession(snapshot);
    if (!current?.accessToken || current.account?.role !== "customer" || current.account.id !== accountId) return false;
    if (venueId) current.vipNavigation = { accountId, venueId };
    else delete current.vipNavigation;
    const next = JSON.stringify(current);
    if (window.localStorage.getItem(BROWSER_AUTH_SESSION_KEY) !== snapshot) return false;
    if (next !== snapshot) window.localStorage.setItem(BROWSER_AUTH_SESSION_KEY, next);
    return true;
  } catch { return false; }
}

// Orders asynchronous sign-in results; this is not an authorization check.
export function captureBrowserAuthSessionGuard(): () => boolean {
  try {
    const expected = window.localStorage.getItem(BROWSER_AUTH_SESSION_KEY);
    return () => {
      try { return window.localStorage.getItem(BROWSER_AUTH_SESSION_KEY) === expected; }
      catch { return false; }
    };
  } catch {
    return () => false;
  }
}

export function readBrowserAuthSession(): BrowserAuthSession | null {
  if (typeof window === "undefined") return null;
  clearRetiredBrowserAccountCaches();

  try {
    return parseBrowserAuthSession(window.localStorage.getItem(BROWSER_AUTH_SESSION_KEY));
  } catch {
    return null;
  }
}

function parseBrowserAuthSession(raw: string | null): BrowserAuthSession | null {
  const parsed = JSON.parse(raw || "null");
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed as BrowserAuthSession
    : null;
}

export function readBrowserAccessToken(expectedRole?: BrowserSessionRole) {
  const session = readBrowserAuthSession();
  if (expectedRole && session?.account?.role !== expectedRole) return "";
  return typeof session?.accessToken === "string" ? session.accessToken : "";
}

export function persistBrowserAuthSession(session: unknown) {
  if (
    typeof window === "undefined" ||
    !session ||
    typeof session !== "object" ||
    Array.isArray(session)
  ) {
    return false;
  }

  const next = session as BrowserAuthSession;
  if (typeof next.accessToken !== "string" || !next.accessToken) return false;

  try {
    let previousAccountId: unknown;
    try { previousAccountId = parseBrowserAuthSession(window.localStorage.getItem(BROWSER_AUTH_SESSION_KEY))?.account?.id; } catch { /* Replace corrupt sessions on sign-in. */ }
    if (previousAccountId !== next.account?.id) clearVipDrafts();
    const previousPushAccount = window.localStorage.getItem("mydancr:push-account");
    if (previousPushAccount && previousPushAccount !== next.account?.id) void clearCustomerPushDevice();
    window.localStorage.setItem(BROWSER_AUTH_SESSION_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export type BrowserSessionRequest = { accessToken?: string; refreshToken?: string };

// Re-authorize a deferred read only for the same active principal and club.
// This guard supplements the API's authorization of each individual request.
function sameMediaPrincipal(before: BrowserAuthSession, after: BrowserAuthSession | null) {
  const venue = (session: BrowserAuthSession) => (session.vipNavigation as { venueId?: string } | undefined)?.venueId;
  return Boolean(after?.accessToken && before.account?.id === after.account?.id
    && before.account?.role === after.account?.role && before.account?.accountState === after.account?.accountState
    && venue(before) === venue(after)
    && (before.account?.id || (before.accessToken === after.accessToken && before.refreshToken === after.refreshToken)));
}

export async function fetchSessionMedia(
  url: string, original: BrowserAuthSession, signal: AbortSignal, priority: boolean,
  read = readBrowserAuthSession, request = fetch,
) {
  if (!/^\/api\/internal\/(?:avatar|photo|video)\//.test(url)) throw new Error("Invalid media path.");
  for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
    const current = read();
    if (!current?.accessToken || !sameMediaPrincipal(original, current)) return null;
    const headers: Record<string, string> = { authorization: `Bearer ${current.accessToken}` };
    if (current.refreshToken) headers["x-dancr-refresh-token"] = current.refreshToken;
    const response = await request(url, { headers, cache: "no-store", priority: priority ? "high" : "auto", signal });
    const blob = response.ok ? await response.blob() : null;
    const latest = read();
    if (signal.aborted || !latest || !sameMediaPrincipal(original, latest)) return null;
    if (latest.accessToken === current.accessToken && latest.refreshToken === current.refreshToken) return blob;
  }
  return null;
}

export function isCurrentBrowserSession(expected?: BrowserSessionRequest | null) {
  const current = readBrowserAuthSession();
  return Boolean(expected?.accessToken && current?.accessToken === expected.accessToken
    && (current.refreshToken || "") === (expected.refreshToken || ""));
}

export function persistRefreshedBrowserAuthSession(session: unknown, expected?: BrowserSessionRequest | null) {
  if (typeof window === "undefined" || !session || typeof session !== "object" || Array.isArray(session)) return false;

  const next = session as BrowserAuthSession;
  if (typeof next.accessToken !== "string" || !next.accessToken) return false;

  try {
    const snapshot = window.localStorage.getItem(BROWSER_AUTH_SESSION_KEY);
    const current = parseBrowserAuthSession(snapshot);
    if (!expected?.accessToken || !current || current.accessToken !== expected.accessToken
      || (current.refreshToken || "") !== (expected.refreshToken || "")) return false;
    const serialized = JSON.stringify({
      ...current,
      accessToken: next.accessToken,
      refreshToken: typeof next.refreshToken === "string" ? next.refreshToken : current.refreshToken,
      expiresAt: typeof next.expiresAt === "number" ? next.expiresAt : current.expiresAt,
    });
    const previousPushAccount = window.localStorage.getItem("mydancr:push-account");
    // Keep account metadata from the same snapshot as the checked credentials.
    // Compare again before writing; these checks are not a lock across tabs.
    if (window.localStorage.getItem(BROWSER_AUTH_SESSION_KEY) !== snapshot) return false;
    window.localStorage.setItem(BROWSER_AUTH_SESSION_KEY, serialized);
    // Preserve successful-save cleanup; a rejected refresh must not clear the
    // push identity belonging to a newer sign-in.
    if (previousPushAccount && previousPushAccount !== current.account?.id) void clearCustomerPushDevice();
    return true;
  } catch {
    return false;
  }
}

export function clearBrowserAuthSession() {
  if (typeof window === "undefined") return false;

  try {
    clearRetiredBrowserAccountCaches();
    clearVipDrafts();
    void clearCustomerPushDevice();
    window.localStorage.removeItem(BROWSER_AUTH_SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}

// Standalone email pages save the session before loading the dashboard.
// On arrival, discard only data that belongs to a previous sign-in.
export function clearPreviousEmailSessionData(accountId: string) {
  if (!accountId || readBrowserAuthSession()?.account?.id !== accountId) return;
  clearVipDrafts(accountId);
  try {
    const pushAccount = window.localStorage.getItem("mydancr:push-account");
    if (pushAccount && pushAccount !== accountId) void clearCustomerPushDevice();
  } catch { /* Push storage is optional. */ }
}

function clearVipDrafts(keepAccountId?: string) {
  try {
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index) || "";
      if (key.startsWith("mydancr:vip-draft:v1:") && (!keepAccountId || key !== "mydancr:vip-draft:v1:" + keepAccountId)) {
        window.localStorage.removeItem(key);
      }
    }
  } catch { /* Draft storage is optional. */ }
}

function clearRetiredBrowserAccountCaches() {
  try {
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index) || "";
      if (key.startsWith("dancrAccountEmail:") || key.startsWith("mydancr:admin-content-reviews:")) {
        window.localStorage.removeItem(key);
      }
    }
  } catch { /* Storage denial must not prevent account cleanup. */ }
}

async function clearCustomerPushDevice() {
  try {
    window.localStorage.removeItem("mydancr:push-account");
    if (!("serviceWorker" in window.navigator)) return;
    for (const scope of ["/push/web/", "/push/onesignal/"]) {
      const registration = await window.navigator.serviceWorker.getRegistration(scope);
      if (!registration?.scope.endsWith(scope) || window.localStorage.getItem("mydancr:push-account")) continue;
      registration.active?.postMessage({ type: "MYDANCR_PUSH_ACCOUNT", accountId: null });
      const subscription = await registration.pushManager.getSubscription();
      if (!window.localStorage.getItem("mydancr:push-account")) await subscription?.unsubscribe();
    }
  } catch { /* Best-effort native cleanup also works when the push SDK is not loaded. */ }
}

export async function revokeBrowserAuthSession() {
  const session = readBrowserAuthSession();
  clearBrowserAuthSession();

  const accessToken = typeof session?.accessToken === "string" ? session.accessToken : "";
  if (!accessToken) return true;

  const headers: Record<string, string> = {
    authorization: `Bearer ${accessToken}`,
  };
  if (typeof session?.refreshToken === "string" && session.refreshToken) {
    headers["x-dancr-refresh-token"] = session.refreshToken;
  }

  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch("/api/auth", {
      method: "DELETE",
      headers,
      cache: "no-store",
      credentials: "same-origin",
      keepalive: true,
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}
