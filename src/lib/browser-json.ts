/** Bound both headers and body, including on browsers without AbortSignal.any/timeout.
 * The caller decides how to recover. Never replay a tap or authentication request.
 */
export async function fetchBrowserJson(url: string, init: RequestInit, timeoutMs: number) {
  const parent = init.signal;
  if (parent?.aborted) throw new DOMException("Request canceled.", "AbortError");
  const controller = new AbortController();
  let rejectWait!: (error: Error) => void;
  const interrupted = new Promise<never>((_, reject) => { rejectWait = reject; });
  const cancel = () => {
    rejectWait(new DOMException("Request canceled.", "AbortError"));
    controller.abort();
  };
  parent?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => {
    rejectWait(new Error("The request timed out. Check your connection and try again."));
    controller.abort();
  }, timeoutMs);
  try {
    const read = async () => {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (controller.signal.aborted) {
        void response.body?.cancel().catch(() => {});
        throw new DOMException("Request canceled.", "AbortError");
      }
      const data = await response.json();
      return { response, data };
    };
    return await Promise.race([interrupted, read()]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", cancel);
  }
}
