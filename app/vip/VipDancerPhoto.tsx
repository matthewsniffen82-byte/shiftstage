"use client";

import { useEffect, useRef, useState } from "react";
import { readBrowserAuthSession, fetchSessionMedia } from "@/src/lib/dancr/browser-session";
import { dancerGridLoading, deferMediaLoad, gridPhotoSources, revealGridPhoto } from "@/src/lib/defer-media-load";
import type { VipDancer } from "@/src/lib/dancr/vip-types";

export default function VipDancerPhoto({ dancer, width, height, eager = false, gridIndex }: { dancer: Pick<VipDancer, "stage_name" | "photoUrl">; width: number; height: number; eager?: boolean; gridIndex?: number }) {
  const placeholder = useRef<HTMLSpanElement>(null);
  // A filter or reorder can change priority without changing the portrait.
  // Keep an authorized download or its existing blob alive through that move.
  const { lazy, priority } = gridIndex === undefined ? { lazy: !eager, priority: eager } : dancerGridLoading(gridIndex);
  const load = useRef({ lazy, priority });
  load.current = { lazy, priority };
  const [photo, setPhoto] = useState<{ source: string; blobUrl: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const protectedPhoto = /^\/api\/internal\/(?:avatar|photo)\//.test(dancer.photoUrl ?? "");
  useEffect(() => {
    setPhoto(null); setFailed(false);
    if (!protectedPhoto || !dancer.photoUrl) return;
    const photoUrl = dancer.photoUrl;
    const session = readBrowserAuthSession();
    if (!session?.accessToken) return;
    const controller = new AbortController();
    let objectUrl = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopWaiting = deferMediaLoad(placeholder.current, () => {
      timer = setTimeout(() => { setFailed(true); controller.abort(); }, 15000);
      void fetchSessionMedia(photoUrl, session, controller.signal, load.current.priority)
        .then(blob => {
          if (controller.signal.aborted) return;
          if (!blob) { setFailed(true); return; }
          objectUrl = URL.createObjectURL(blob);
          setPhoto({ source: photoUrl, blobUrl: objectUrl });
        })
        .catch(() => { if (!controller.signal.aborted) setFailed(true); })
        .finally(() => clearTimeout(timer));
    }, { eager: !load.current.lazy });
    return () => { stopWaiting(); controller.abort(); clearTimeout(timer); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [dancer.photoUrl, protectedPhoto]);
  const src = protectedPhoto ? photo && photo.source === dancer.photoUrl && photo.blobUrl : dancer.photoUrl;
  if (!src || failed) return <span ref={placeholder} style={{ display: "block", width, height }} aria-hidden="true" />;
  const deferred = gridIndex !== undefined && !protectedPhoto && lazy;
  return <img key={`${src}:${deferred}`} {...gridPhotoSources(src, undefined, deferred)} alt="" width={width} height={height} ref={revealGridPhoto} data-vip-photo=""
    loading={lazy && !protectedPhoto ? "lazy" : "eager"} fetchPriority={priority ? "high" : "auto"}
    decoding="async" referrerPolicy="no-referrer"
    onError={() => setFailed(true)} />;
}
