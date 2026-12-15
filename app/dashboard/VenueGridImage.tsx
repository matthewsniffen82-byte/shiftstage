"use client";

import { useLayoutEffect, useRef, useState, type Ref } from "react";

type Props = {
  src?: string | null;
  srcSet?: string;
  sizes?: string;
  pending?: boolean;
  lazy?: boolean;
  priority?: boolean;
  pendingRef?: Ref<HTMLSpanElement>;
};

function imageIdentity(src: string) {
  try {
    const url = new URL(src, "https://media.invalid");
    // Renewed private-image capabilities still refer to the same photo.
    if (url.pathname.startsWith("/storage/v1/object/sign/")) url.searchParams.delete("token");
    if (url.pathname === "/api/media/dancer-photo" && url.searchParams.has("preview")) url.searchParams.set("preview", "authorized");
    return url.href;
  } catch { return src; }
}

function LoadedGridImage({ src, srcSet, sizes, lazy, priority }: Props & { src: string }) {
  const image = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState<"loading" | "error" | { src: string; srcSet?: string }>("loading");
  // A signed URL renewal should not start another download of a visible
  // portrait. A different photo or revision gets a new component below.
  const state = typeof loaded === "object" ? "ready" : loaded;
  const displayed = typeof loaded === "object" ? loaded.src : src;
  const candidates = typeof loaded === "object" ? loaded.srcSet : srcSet;
  useLayoutEffect(() => {
    // Cached images can finish before React attaches the load handler.
    if (image.current?.complete) setLoaded(image.current.naturalWidth > 0 ? { src: displayed, srcSet: candidates } : "error");
  }, [displayed, candidates]);
  return <>
    <img ref={image} src={displayed} srcSet={candidates} sizes={sizes} alt="" decoding="async"
      loading={lazy ? "lazy" : "eager"} fetchPriority={priority ? "high" : "auto"}
      data-venue-image-state={state} style={{ visibility: state === "ready" ? undefined : "hidden" }}
      onLoad={() => setLoaded({ src: displayed, srcSet: candidates })} onError={() => setLoaded("error")} />
    {state === "error" && <span className="venue-grid-image-unavailable">Photo unavailable</span>}
  </>;
}

export default function VenueGridImage({ src, srcSet, pending = false, pendingRef, ...props }: Props) {
  if (!src) return pending
    ? <span ref={pendingRef} data-venue-image-state="loading" aria-label="Photo loading" />
    : <span className="venue-grid-image-unavailable">Photo unavailable</span>;
  // A replacement source gets its own readiness state; ordinary refreshes keep
  // the loaded image mounted, just as the homepage grid does.
  const variants = srcSet?.replace(/\S+(?=\s+\d+(?:w|x)\b)/g, imageIdentity) || "";
  return <LoadedGridImage key={`${imageIdentity(src)}\u0000${variants}`} src={src} srcSet={srcSet} {...props} />;
}
