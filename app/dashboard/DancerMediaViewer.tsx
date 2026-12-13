"use client";

import StableVideo from "../components/StableVideo";

import { useEffect, useRef, useState, type ReactNode } from "react";

export default function DancerMediaViewer({ kind, label, imageUrl, videoUrl, onClose, actions, busy = false }: {
  kind: "photo" | "video";
  label: string;
  imageUrl?: string | null;
  videoUrl?: string | null;
  onClose: () => void;
  actions?: ReactNode;
  busy?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const available = Boolean(kind === "photo" ? imageUrl : videoUrl) && !failed;

  useEffect(() => {
    const dialog = dialogRef.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return <dialog
    ref={dialogRef}
    className="dancer-media-viewer"
    aria-label={`${label} preview`}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    onKeyDown={(event) => event.stopPropagation()}
  >
    <header>
      <strong>{label}</strong>
      <button data-close-control="" aria-label="Close media preview" disabled={busy} onClick={onClose} type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </header>
    {available ? kind === "photo"
      ? <img alt={label} src={imageUrl!} onError={() => setFailed(true)} />
      : <div className="dancer-media-viewer-video" aria-busy={!videoReady}>
        <StableVideo autoPlay muted controls playsInline preload="auto" poster={imageUrl || undefined} src={videoUrl!}
          aria-label={label}
          onLoadedData={() => setVideoReady(true)} onCanPlay={() => setVideoReady(true)} onPlaying={() => setVideoReady(true)}
          onWaiting={() => setVideoReady(false)} onError={() => setFailed(true)} />
        {!videoReady ? <p className="dancer-media-viewer-loading" role="status">Loading video…</p> : null}
      </div>
      : <p role="status">Preview unavailable. Close and try again.</p>}
    {actions ? <div className="dancer-preview-actions">{actions}</div> : null}
    <style>{`
      dialog.dancer-media-viewer { box-sizing:border-box; width:min(520px,calc(100vw - 24px)); max-height:calc(100dvh - 24px); margin:auto; padding:12px; border:1px solid var(--dancr-color-border); border-radius:18px; background:var(--dancr-color-surface-card); color:#fff; }
      .dancer-media-viewer::backdrop { background:#000d; }
      .dancer-media-viewer > header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:10px; }
      .dancer-media-viewer > header > strong { font-size:16px; }
      html body.dancr-button-system .dancer-media-viewer > header > button { display:grid; place-items:center; width:44px !important; height:44px !important; min-width:44px !important; min-height:44px !important; padding:0 !important; border-radius:50% !important; }
      .dancer-media-viewer > header > button svg { width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; }
      .dancer-media-viewer > img { display:block; width:100%; max-height:calc(100dvh - 104px); object-fit:contain; border-radius:8px; background:#000; }
      .dancer-media-viewer-video { position:relative; width:100%; height:min(70dvh,640px); max-height:calc(100dvh - 116px); overflow:hidden; border-radius:8px; background:#000; }
      .dancer-media-viewer-video > video { display:block; width:100%; height:100%; object-fit:contain; }
      .dancer-media-viewer-video > .dancer-media-viewer-loading { position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); margin:0; padding:8px 12px; border-radius:20px; background:#000c; color:#fff; font-size:13px; line-height:1.4; text-align:center; pointer-events:none; }
      .dancer-media-viewer > p { margin:12px 0; font-size:14px; line-height:1.5; }
      dialog.dancer-media-viewer[open]:has(.dancer-preview-actions) { display:flex; flex-direction:column; overflow-y:auto; }
      .dancer-media-viewer:has(.dancer-preview-actions) > :is(img,.dancer-media-viewer-video) { min-height:100px; flex-shrink:1; }
      .dancer-media-viewer > .dancer-preview-actions { display:grid; gap:8px; padding-top:12px; flex:none; }
      .dancer-preview-actions .dancer-saved-photo-crop { display:grid; gap:8px; }
      .dancer-preview-actions button { min-height:44px; width:100%; white-space:normal; }
      .dancer-preview-actions p { margin:0; overflow-wrap:anywhere; }
    `}</style>
  </dialog>;
}
