/** Poll only visible pages, serialize reads, and invalidate reads on hide/cleanup. */
export function startVisibleAutoRefresh({
  refresh, intervalMs = 30_000, refreshOnMount = false, invalidateOn, page = document, host = window,
}: {
  refresh: (signal: AbortSignal) => Promise<void>;
  intervalMs?: number;
  refreshOnMount?: boolean;
  /** A completed mutation invalidates even an in-flight snapshot. */
  invalidateOn?: string;
  page?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  host?: Pick<Window, "setInterval" | "clearInterval" | "addEventListener" | "removeEventListener">;
}) {
  let stopped = false;
  let request: AbortController | null = null;
  const refreshVisible = async () => {
    if (stopped) return;
    if (page.visibilityState !== "visible") { request?.abort(); return; }
    if (request) return;
    const controller = new AbortController(); request = controller;
    try { await refresh(controller.signal); }
    catch { /* Keep the last successful result; retry on the next tick/return. */ }
    finally {
      request = null;
      // A return event or mutation can arrive while an aborted read is settling.
      // Replay once when visible. Ordinary ticks never queue extra work.
      if (controller.signal.aborted && !stopped && page.visibilityState === "visible") void refreshVisible();
    }
  };
  const timer = host.setInterval(() => void refreshVisible(), intervalMs);
  const onReturn = () => { void refreshVisible(); };
  const invalidate = () => {
    if (request) request.abort();
    else void refreshVisible();
  };
  if (invalidateOn) host.addEventListener(invalidateOn, invalidate);
  host.addEventListener("focus", onReturn);
  host.addEventListener("pageshow", onReturn);
  host.addEventListener("online", onReturn);
  page.addEventListener("visibilitychange", onReturn);
  if (refreshOnMount) void refreshVisible();
  return () => {
    stopped = true; request?.abort();
    host.clearInterval(timer);
    if (invalidateOn) host.removeEventListener(invalidateOn, invalidate);
    host.removeEventListener("focus", onReturn);
    host.removeEventListener("pageshow", onReturn);
    host.removeEventListener("online", onReturn);
    page.removeEventListener("visibilitychange", onReturn);
  };
}
