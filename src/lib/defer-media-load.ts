// Match homeDancerGridCard and stableGridVisibility in the discovery shell.
export function dancerGridLoading(index: number) {
  return { priority: index < 3, lazy: index >= 6 };
}

// Native lazy loading alone can start requests many screens below the grid.
// Keep the source off the image until the same preload window as Home.
export function gridPhotoSources(src: string, srcSet: string | undefined, deferred: boolean) {
  return deferred
    ? { "data-grid-src": src, "data-grid-srcset": srcSet }
    : { src, srcSet };
}

export function activateGridPhoto(image: HTMLImageElement) {
  const src = image.dataset?.gridSrc;
  if (!src) return;
  return deferMediaLoad(image, () => {
    if (image.dataset.gridSrc !== src) return;
    image.loading = "eager";
    if (image.dataset.gridSrcset) image.srcset = image.dataset.gridSrcset;
    image.src = src;
    delete image.dataset.gridSrcset;
    delete image.dataset.gridSrc;
  });
}

// Keep the card's dimensions and label in place until its native image can
// paint. A cached image may already have finished before React attaches.
export function revealGridPhoto(image: HTMLImageElement | null) {
  if (!image) return;
  const settle = () => {
    const ready = image.complete && image.naturalWidth > 0;
    image.style.visibility = ready ? "" : "hidden";
    if (image.hasAttribute("data-vip-photo")) {
      if (ready) image.dataset.vipPhotoReady = "true";
      else delete image.dataset.vipPhotoReady;
    }
  };
  image.addEventListener("load", settle);
  image.addEventListener("error", settle);
  const stopWaiting = activateGridPhoto(image);
  settle();
  return () => {
    stopWaiting?.();
    image.removeEventListener("load", settle);
    image.removeEventListener("error", settle);
  };
}

// A long roster needs one observer, not one per offscreen portrait. Drop the
// entire pool when the final element loads or its component unmounts.
type MediaPool = {
  observer: IntersectionObserver;
  pending: Map<Element, Set<() => void>>;
};
const pools = new WeakMap<typeof IntersectionObserver, MediaPool>();

// Delay the authenticated fetch itself, rather than only the eventual blob img.
export function deferMediaLoad(
  element: Element | null,
  load: () => void,
  { eager = false, Observer = globalThis.IntersectionObserver } = {},
) {
  if (eager || !element || !Observer) {
    load();
    return () => {};
  }
  let pool = pools.get(Observer);
  if (!pool) {
    const pending: MediaPool["pending"] = new Map();
    const observer = new Observer(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        pending.get(entry.target)?.forEach(start => start());
      }
    }, { rootMargin: "480px 0px" });
    pool = { observer, pending };
    pools.set(Observer, pool);
  }
  const { observer, pending } = pool;
  const callbacks = pending.get(element) || new Set<() => void>();
  const cancel = () => {
    if (!callbacks.delete(start) || callbacks.size) return;
    pending.delete(element);
    if (pending.size) observer.unobserve(element);
    else {
      observer.disconnect();
      pools.delete(Observer);
    }
  };
  const start = () => { cancel(); load(); };
  callbacks.add(start);
  if (!pending.has(element)) {
    pending.set(element, callbacks);
    observer.observe(element);
  }
  return cancel;
}
