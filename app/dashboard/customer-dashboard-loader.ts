import {
  dashboardLoadErrorMessage,
  DashboardDataRequestError,
  requestAccountJson,
  requestDashboardJson,
  requestOptionalDashboardJson,
} from "./dashboard-session.ts";

type CustomerPanel = "account" | "accountError" | "saved" | "savedError" | "profile" | "support" | "redirect";

// Publish each result as it arrives. Support must never
// hold the guest's account and followed profiles behind a full-page skeleton.
export async function loadCustomerDashboard(
  signal: AbortSignal,
  publish: (panel: CustomerPanel, data: any) => void,
  deferSettings = false,
) {
  const update = (panel: CustomerPanel, data: any) => {
    if (!signal.aborted) publish(panel, data);
  };
  // Refresh credentials once before starting the independent panel requests.
  try {
    const account = await requestAccountJson({ cache: "no-store", signal, timeoutMs: 15000 });
    if (signal.aborted) return;
    const accountRole = account.account?.role;
    if (accountRole === "venue" || accountRole === "dancer" || accountRole === "admin") {
      update("redirect", accountRole === "admin" ? "/admin" : `/dashboard/${accountRole}`);
      return;
    }
    if (accountRole !== "customer" || !account.account.id) {
      update("accountError", "We couldn't verify your account. Please try again.");
      return;
    }
    update("account", account.account);
  } catch (error) {
    if (signal.aborted || (error instanceof DashboardDataRequestError && [401, 403, 404].includes(error.status))) throw error;
    // Preserve the session for retry, but wait for a verified Guest before loading panels.
    update("accountError", "We couldn't refresh your account right now. Please try again.");
    return;
  }
  if (signal.aborted) return;

  const optional = async (path: string, panel: CustomerPanel, key: string) => {
    const data = await requestOptionalDashboardJson(path, {}, { signal, timeoutMs: 8000 });
    update(panel, data[key] ?? null);
  };
  await Promise.all([
    requestDashboardJson("/api/customer/saved", {
      cache: "no-store", signal, timeoutMs: 15000,
      fallbackMessage: "Unable to load your saved activity. Please try again.",
    }).then((data) => update("saved", data.saved)).catch((error) => {
      update("savedError", dashboardLoadErrorMessage(error));
    }),
    ...(deferSettings ? [] : [optional("/api/customer/profile", "profile", "profile"), optional("/api/support", "support", "threads")]),
  ]);
}
