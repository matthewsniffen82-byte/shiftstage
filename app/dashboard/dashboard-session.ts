import {
  BROWSER_AUTH_SESSION_KEY,
  clearBrowserAuthSession,
  isCurrentBrowserSession,
  persistBrowserAuthSession,
  persistRefreshedBrowserAuthSession,
  readBrowserAuthSession,
  revokeBrowserAuthSession,
  vipDashboardHref,
} from "../../src/lib/dancr/browser-session.ts";
import { safeErrorMetadata } from "../../src/lib/security/safe-error-metadata.ts";
import { connectionFailureMessage, isReadRequest, responseFailureMessage, unconfirmedChangeMessage } from "../../src/lib/dancr/request-feedback.ts";
import { uploadFormData } from "./upload-form-data.ts";

export type DashboardSessionAccount = {
  id?: string | null;
  displayName?: string | null;
  email?: string | null;
  role?: string;
  accountState?: string;
};

export type StoredDashboardSession = {
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  account?: DashboardSessionAccount | null;
  [key: string]: unknown;
};

export const DASHBOARD_SESSION_KEY = BROWSER_AUTH_SESSION_KEY;

let dancerEditor: { owner: string | null; venueId: string | null } | null = null;
export function setDancerMediaEditorVenue(venueId: string | null) {
  dancerEditor = { owner: readSession()?.account?.id || null, venueId };
}
export function readDancerMediaEditorVenue() {
  return dancerEditor?.owner === readSession()?.account?.id ? dancerEditor?.venueId || null : null;
}

export function readSession(): StoredDashboardSession | null {
  return readBrowserAuthSession() as StoredDashboardSession | null;
}

// Older bookmarks and notification links can still target the Guest dashboard.
export function redirectVipFromGuestDashboard() {
  const session = readBrowserAuthSession();
  const vip = vipDashboardHref(session);
  if (!vip) return false;
  const { pathname, search, hash } = window.location;
  const preferences = hash === "#customer-notification-preferences" || (hash === "#customer-alerts" && !search);
  const support = hash === "#customer-support" || hash === "#customer-support-section";
  const account = hash.startsWith("#customer-account") || hash === "#customer-settings";
  const alert = new URLSearchParams(search).get("alert");
  const target = alert && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(alert)
    ? vip + (vip.includes("?") ? "&" : "?") + "alert=" + alert + "#vip-updates"
    : vip + (support ? "#vip-support" : preferences ? "#vip-notification-preferences" : account ? "#vip-account" : "");
  // A private email link is completed only after its recipient reaches the dashboard.
  try {
    const key = "mydancr:email-arrival";
    const marker = window.sessionStorage.getItem(key);
    const arrival = marker && JSON.parse(marker);
    if (arrival?.accountId === session?.account?.id && arrival?.to === pathname + search + hash) {
      window.sessionStorage.setItem(key, JSON.stringify({ ...arrival, to: target }));
    }
  } catch { /* Storage may be disabled. Keep the visitor in VIP. */ }
  window.location.replace(target);
  return true;
}

export function storedSessionAccount(session: StoredDashboardSession | null): DashboardSessionAccount | null {
  const account = session?.account;
  if (!account || typeof account !== "object") return null;

  const id = typeof account.id === "string" ? account.id : null;
  const displayName = typeof account.displayName === "string" ? account.displayName.trim() : "";
  const email = typeof account.email === "string" ? account.email : null;
  const role = typeof account.role === "string" ? account.role : undefined;
  const accountState = typeof account.accountState === "string" ? account.accountState : undefined;
  if (!id && !displayName && !email && !role && !accountState) return null;

  return {
    id,
    displayName: displayName || null,
    email,
    role,
    accountState,
  };
}

export function storedSessionIsFresh(session: StoredDashboardSession | null) {
  const expiresAt = Number(session?.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt > Math.floor(Date.now() / 1000) + 120;
}

export function persistResponseSession(
  data: { session?: StoredDashboardSession; account?: StoredDashboardSession["account"] } | null | undefined,
  requestHeaders?: Record<string, string> | null,
  refreshAccount = false,
) {
  if (!data?.session?.accessToken && !(refreshAccount && data?.account)) return;
  const current = readSession();
  if (!current?.accessToken) return;
  // Do not restore credentials from a request that predates a shared-session change.
  if (requestHeaders && (requestHeaders.authorization !== `Bearer ${current.accessToken}`
    || (requestHeaders["x-dancr-refresh-token"] || "") !== (current.refreshToken || ""))) return;
  persistBrowserAuthSession({ ...current, ...data?.session, ...(refreshAccount && data?.account ? { account: data.account } : {}) });
}

export function persistDashboardSession(session: StoredDashboardSession) {
  return persistBrowserAuthSession(session);
}

export function clearDashboardSession() {
  return clearBrowserAuthSession();
}

export function revokeDashboardSession() {
  return revokeBrowserAuthSession();
}

export function dashboardAuthHeaders(session: StoredDashboardSession | null): Record<string, string> | null {
  if (!session?.accessToken) return null;
  return {
    authorization: `Bearer ${session.accessToken}`,
    ...(session.refreshToken ? { "x-dancr-refresh-token": String(session.refreshToken) } : {}),
  };
}

export function readDashboardAccessToken(expectedRole?: string) {
  const session = readSession();
  if (expectedRole && session?.account?.role !== expectedRole) return "";
  return typeof session?.accessToken === "string" ? session.accessToken : "";
}

export function currentDashboardAuthHeaders(expectedRole?: string): Record<string, string> | null {
  const session = readSession();
  if (expectedRole && session?.account?.role !== expectedRole) return null;
  return dashboardAuthHeaders(session);
}

export function persistRefreshedDashboardSession(session: unknown, expected?: StoredDashboardSession | null) {
  persistRefreshedBrowserAuthSession(session, expected);
}

export function dashboardLoadErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Unable to load dashboard.";
  if (/sign in required/i.test(message)) {
    return "Your sign-in expired. Sign in again to continue.";
  }
  return message;
}

export type DashboardJsonRequestOptions = Omit<RequestInit, "headers"> & {
  onUploadProgress?: (percent: number) => void;
  timeoutMs?: number;
  expectedRole?: string;
  fallbackMessage?: string;
  headers?: Record<string, string>;
  acceptResponse?: (response: Response, data: unknown) => boolean;
};

export class DashboardDataRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DashboardDataRequestError";
    this.status = status;
  }
}

export async function requestDashboardJson(
  path: string,
  options: DashboardJsonRequestOptions = {},
) {
  const {
    acceptResponse,
    expectedRole,
    fallbackMessage,
    headers: requestHeaders,
    timeoutMs,
    onUploadProgress,
    ...requestInit
  } = options;
  const authHeaders = currentDashboardAuthHeaders(expectedRole);
  if (!authHeaders) throw new DashboardDataRequestError("Sign in required.", 401);
  if (dancerEditor?.venueId && dancerEditor.owner === readSession()?.account?.id
    && (/^\/api\/dancer\/(photos|avatar|tv\/videos|media\/pin)(?:[/?]|$)/.test(path) || path.startsWith("/api/media-batches"))) {
    authHeaders["x-dancer-media-venue"] = requestHeaders?.["x-dancer-media-venue"] || dancerEditor.venueId;
  }

  const reading = isReadRequest(requestInit.method);
  const controller = timeoutMs ? new AbortController() : null;
  const cancel = () => controller?.abort(requestInit.signal?.reason);
  if (requestInit.signal?.aborted) cancel();
  else requestInit.signal?.addEventListener("abort", cancel, { once: true });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = timeoutMs ? new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      reject(new DashboardDataRequestError(reading ? "Loading took too long. Please try again." : unconfirmedChangeMessage, 408));
      controller?.abort();
    }, timeoutMs);
  }) : null;

  const request = async () => {
    const response = onUploadProgress && requestInit.method === "POST" && requestInit.body instanceof FormData
      ? await uploadFormData(path, requestInit.body, {
        signal: controller?.signal || requestInit.signal,
        headers: { ...requestHeaders, ...authHeaders },
        onProgress: onUploadProgress,
      }) : await fetch(path, {
      ...requestInit,
      ...(controller ? { signal: controller.signal } : {}),
      headers: { ...requestHeaders, ...authHeaders },
    }).catch((error: unknown) => {
      if (!(error instanceof TypeError) || requestInit.signal?.aborted || controller?.signal.aborted) throw error;
      throw new DashboardDataRequestError(connectionFailureMessage(reading), 0);
    });
    const data = await response.json().catch(() => null);
    const accountRead = path === "/api/account" && (!requestInit.method || requestInit.method === "GET");
    const sessionRejected = response.status === 401 || (accountRead && (
      response.status === 404 || (response.ok && data?.ok === true && data.account?.accountState === "deleted")
    ));
    if (sessionRejected) {
      // A late failure must not sign out a newer login or refreshed session.
      if (!controller?.signal.aborted && !requestInit.signal?.aborted && isCurrentBrowserSession({
        accessToken: authHeaders.authorization.slice(7),
        refreshToken: authHeaders["x-dancr-refresh-token"],
      })) clearBrowserAuthSession();
      throw new DashboardDataRequestError("Your sign-in expired. Sign in again to continue.", 401);
    }
    const accepted = (response.ok && data?.ok) || Boolean(acceptResponse?.(response, data));
    if (!accepted) {
      throw new DashboardDataRequestError(responseFailureMessage(response, data, reading, fallbackMessage), response.status);
    }
    if (!controller?.signal.aborted && !requestInit.signal?.aborted) {
      persistResponseSession(data, authHeaders, path === "/api/account" && (!requestInit.method || requestInit.method === "GET"));
      if (requestInit.method && requestInit.method !== "GET" && path.startsWith("/api/dancer/") && typeof window !== "undefined") {
        window.dispatchEvent(new Event("mydancr:dancer-media-changed"));
      }
    }
    return data;
  };
  try {
    return await (deadline ? Promise.race([request(), deadline]) : request());
  } finally {
    clearTimeout(timeout);
    requestInit.signal?.removeEventListener("abort", cancel);
  }
}

export async function requestOptionalDashboardJson<T>(
  path: string,
  fallback: T,
  options: DashboardJsonRequestOptions = {},
): Promise<any> {
  try {
    return await requestDashboardJson(path, {
      cache: "no-store",
      ...options,
    });
  } catch (error) {
    if (options.signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
    console.warn("Dashboard panel did not load", {
      path,
      ...safeErrorMetadata(error),
    });
    return fallback;
  }
}

export function requestAccountJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/account", {
    ...options,
    fallbackMessage: options.fallbackMessage || "Unable to update account.",
  });
}

export function requestDancerProfileJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/dancer/profile", {
    ...options,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update dancer profile.",
  });
}

export function requestDancerAvatarJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/dancer/avatar", {
    ...options,
    acceptResponse: options.acceptResponse || isRejectedDancerPhotoModerationResponse,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update dancer avatar.",
  });
}

export function requestCustomerProfileJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/customer/profile", {
    ...options,
    expectedRole: "customer",
    fallbackMessage: options.fallbackMessage || "Unable to update customer profile.",
  });
}

export function requestDancerProfileVisibilityJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/dancer/profile/visibility", {
    ...options,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update profile visibility.",
  });
}

export function requestDancerFinanceJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/dancer/finance", {
    ...options,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update payouts.",
  });
}

export function requestDancerVenueVerificationJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/dancer/venue-verification", {
    ...options,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update club verification.",
  });
}

export function requestVenueDancerVerificationsJson(
  verificationToken = "",
  options: DashboardJsonRequestOptions = {},
) {
  const query = verificationToken ? `?token=${encodeURIComponent(verificationToken)}` : "";
  return requestDashboardJson(`/api/venue/dancer-verifications${query}`, {
    ...options,
    expectedRole: "venue",
    fallbackMessage: options.fallbackMessage || "Unable to update dancer verification.",
  });
}

export function requestDancerShiftsJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/dancer/shifts", {
    ...options,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update dancer shifts.",
  });
}

export function requestDancerShiftCheckInJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/dancer/shifts/check-in", {
    ...options,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update the club check-in.",
  });
}

export function requestDancerTvVideosJson(options: DashboardJsonRequestOptions = {}, statusOnly = false) {
  return requestDashboardJson(statusOnly ? "/api/dancer/tv/videos?view=status" : "/api/dancer/tv/videos", {
    timeoutMs: 30_000,
    ...options,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update MyDancr TV videos.",
  });
}

export function requestDancerTvVideoJson(videoId: string, options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson(`/api/dancer/tv/videos/${encodeURIComponent(videoId)}`, {
    timeoutMs: 30_000,
    ...options,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update MyDancr TV video.",
  });
}

export function requestVenueTvVideosJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/venue/tv/videos", {
    ...options,
    expectedRole: "venue",
    fallbackMessage: options.fallbackMessage || "Unable to load club videos.",
  });
}

export function requestVenueDashboardJson(
  period: "tonight" | "7d" | "30d" | "all",
  options: DashboardJsonRequestOptions & { view?: "operations" | "analytics" } = {},
) {
  const { view, ...requestOptions } = options;
  return requestDashboardJson(`/api/venue/dashboard?period=${encodeURIComponent(period)}${view ? `&view=${view}` : ""}`, {
    ...requestOptions,
    expectedRole: "venue",
    fallbackMessage: options.fallbackMessage || "Unable to refresh live club data.",
  });
}

export function requestVenueTeamJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/venue/team", {
    ...options,
    expectedRole: "venue",
    fallbackMessage: options.fallbackMessage || "Unable to update club team access.",
  });
}

export async function requestDancerMediaPin(mediaType: "photo" | "video", mediaId: string, pinned: boolean, signal?: AbortSignal) {
  const data = await requestDashboardJson("/api/dancer/media/pin", {
    method: "PATCH", headers: { "content-type": "application/json" },
    body: JSON.stringify({ mediaType, mediaId, pinned }), signal,
    expectedRole: "dancer", fallbackMessage: "Unable to save the pin. Try again.",
  });
  if (data?.media?.id !== mediaId || data.media.isPinned !== pinned) {
    throw new Error("Unable to confirm the pin. Refresh and try again.");
  }
  return data.media as { id: string; isPinned: boolean };
}

export function requestDancerPhotosJson(options: DashboardJsonRequestOptions = {}) {
  const requestOptions = {
    ...options,
    acceptResponse: options.acceptResponse || isRejectedDancerPhotoModerationResponse,
    expectedRole: "dancer",
    fallbackMessage: options.fallbackMessage || "Unable to update dancer photos.",
  } satisfies DashboardJsonRequestOptions;
  if (options.method === "POST" && options.body instanceof FormData) {
    // Capture the queue item's scope before loading the transfer code. A later
    // editor selection must never retarget a reservation or its finalization.
    const owner = readSession()?.account?.id;
    if (!owner) return Promise.reject(new DashboardDataRequestError("Sign in required.", 401));
    const venueId = options.headers?.["x-dancer-media-venue"] || readDancerMediaEditorVenue();
    return import("./direct-photo-upload").then(({ directPhotoUpload }) => directPhotoUpload(requestOptions, requestDashboardJson, {
      owner, venueId, sessionKey: DASHBOARD_SESSION_KEY,
      isCurrent() {
        const account = readSession()?.account;
        return account?.id === owner && account.role === "dancer" && (Boolean(venueId) || !readDancerMediaEditorVenue());
      },
    }));
  }
  return requestDashboardJson("/api/dancer/photos", requestOptions);
}

function isRejectedDancerPhotoModerationResponse(response: Response, data: unknown) {
  if (response.status !== 422 || !data || typeof data !== "object") return false;
  return "decision" in data && data.decision === "rejected";
}

type DashboardFileRequestOptions = {
  expectedRole: string;
  refreshPath: string;
  fallbackMessage: string;
  signal?: AbortSignal;
};

async function requestDashboardFile(path: string, options: DashboardFileRequestOptions) {
  const signalOptions = options.signal ? { signal: options.signal } : {};
  await requestDashboardJson(options.refreshPath, {
    cache: "no-store",
    expectedRole: options.expectedRole,
    fallbackMessage: options.fallbackMessage,
    ...signalOptions,
  });
  const authHeaders = currentDashboardAuthHeaders(options.expectedRole);
  if (!authHeaders) throw new DashboardDataRequestError("Sign in required.", 401);

  const response = await fetch(path, { headers: authHeaders, ...signalOptions });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new DashboardDataRequestError(
      data?.error || data?.message || options.fallbackMessage,
      response.status,
    );
  }
  return response.blob();
}

export function requestDancerFinanceStatement(month: string, options: { signal?: AbortSignal } = {}) {
  return requestDashboardFile(`/api/dancer/finance/statement?month=${encodeURIComponent(month)}`, {
    expectedRole: "dancer",
    refreshPath: "/api/dancer/finance?access=1",
    fallbackMessage: "Unable to download dancer commission statement.",
    ...options,
  });
}

export function requestVenueFinanceStatement(month: string, options: { signal?: AbortSignal } = {}) {
  return requestDashboardFile(`/api/venue/finance/statement?month=${encodeURIComponent(month)}`, {
    expectedRole: "venue",
    refreshPath: "/api/venue/finance?access=1",
    fallbackMessage: "Unable to download club statement.",
    ...options,
  });
}

export function requestVenueNfcTagsJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/venue/nfc-tags", {
    ...options,
    expectedRole: "venue",
    fallbackMessage: options.fallbackMessage || "Unable to load assigned check-in tags.",
  });
}

export function requestVenueNfcSupportJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/venue/nfc-support", {
    ...options,
    expectedRole: "venue",
    fallbackMessage: options.fallbackMessage || "Unable to request tap-sticker support.",
  });
}

export function requestAgentCommissionsJson(options: DashboardJsonRequestOptions = {}) {
  return requestDashboardJson("/api/agent/commissions", {
    ...options,
    fallbackMessage: options.fallbackMessage || "Unable to load agent commissions.",
  });
}

export async function requestAgentCommissionStatement() {
  await requestDashboardJson("/api/agent/commissions?access=1", {
    cache: "no-store",
    fallbackMessage: "Unable to verify sales agent access.",
  });
  const authHeaders = currentDashboardAuthHeaders();
  if (!authHeaders) throw new DashboardDataRequestError("Sign in required.", 401);

  const response = await fetch("/api/agent/commissions?format=csv", {
    headers: authHeaders,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new DashboardDataRequestError(
      data?.error || data?.message || "Unable to download the statement.",
      response.status,
    );
  }
  return response.blob();
}
