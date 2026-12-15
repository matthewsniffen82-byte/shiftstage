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
  settle();
  return () => {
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
  }, { rootMargin: "600px 0px" });
  observer.observe(element);
  return () => { started = true; observer.disconnect(); };
}
