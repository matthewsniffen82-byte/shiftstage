// Keep the source shape and opacity, but supply the validated club color
// after the browser has adjusted the underlying button background.
export function guestAccentMatrix(accent: string) {
  const [r, g, b] = [1, 3, 5].map(offset => parseInt(accent.slice(offset, offset + 2), 16) / 255);
  return `0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 1 0`;
}

type SurfacePainter = (canvas: HTMLCanvasElement, paint: CanvasRenderingContext2D, dimmed: boolean) => void;

export function mountGuestDisplay(root: HTMLDivElement | null, paintSurfaces?: SurfacePainter) {
  if (!root) return;
  const doc = root.ownerDocument;
  const samsung = doc.documentElement.matches(".is-samsung-browser");
  if (!samsung && !(paintSurfaces && doc.documentElement.matches(".is-android"))) return;
  return mountDisplay(root, "data-guest-dimmed", samsung, paintSurfaces);
}

export function mountDashboardDisplay(doc: Document) {
  if (!doc.documentElement.matches(".is-android, .is-samsung-browser")) return;
  return mountDisplay(doc.documentElement, "data-android-dimmed", true);
}

// Samsung Internet can darken images without reporting a dark color scheme.
// Measure a local white swatch, never the club's or dancer's media.
function mountDisplay(root: HTMLElement, attribute: string, checkDimming: boolean, paintSurfaces?: SurfacePainter) {
  const doc = root.ownerDocument;
  const canvas = doc.createElement("canvas");
  canvas.width = canvas.height = 1;
  let paint: CanvasRenderingContext2D | null;
  try {
    paint = canvas.getContext("2d");
  } catch {
    return;
  }
  if (!paint) return;
  paintSurfaces?.(canvas, paint, false);
  if (!checkDimming) return;

  const probe = doc.createElement("img");
  const measure = () => {
    if (!probe.complete || !probe.naturalWidth || doc.hidden) return;
    try {
      paint.clearRect(0, 0, 1, 1);
      paint.drawImage(probe, 0, 0, 1, 1);
      const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
      const dimmed = Math.max(r, g, b) < 235;
      if (a !== 255 || dimmed === root.hasAttribute(attribute)) return;
      root.toggleAttribute(attribute, dimmed);
      paintSurfaces?.(canvas, paint, dimmed);
    } catch {
      // Keep normal exposure if canvas readback is blocked.
    }
  };
  probe.onload = measure;
  probe.src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="white"/></svg>');
  doc.addEventListener("visibilitychange", measure);
  return () => {
    probe.onload = null;
    doc.removeEventListener("visibilitychange", measure);
    root.removeAttribute(attribute);
  };
}
