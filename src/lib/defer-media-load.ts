// Match homeDancerGridCard and stableGridVisibility in the discovery shell.
export function dancerGridLoading(index: number) {
  return { priority: index < 3, lazy: index >= 12 };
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
  let started = false;
  const observer = new Observer(entries => {
    if (started || !entries.some(entry => entry.isIntersecting)) return;
    started = true;
    observer.disconnect();
    load();
  }, { rootMargin: "1200px 0px" });
  observer.observe(element);
  return () => { started = true; observer.disconnect(); };
}
