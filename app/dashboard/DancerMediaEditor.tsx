"use client";
import { useEffect, useRef, type ReactNode } from "react";
import type { ProfileUploadKind } from "./DancerProfileUploadContext";
import DancerMediaUploadRules from "./DancerMediaUploadRules";
import type { MediaBatchDraftCounts } from "./DancerMediaBatchSubmission";
import type { MediaRequirementProgress } from "./DancerMediaRequirements";
import "./dancer-media-editor.css";

type MediaEditorProps = {
  children: ReactNode;
  footer?: ReactNode;
  requirementProgress?: MediaRequirementProgress;
} & ({ inline: true } | {
  inline?: false;
  open: boolean; kind: ProfileUploadKind; busy: boolean; onClose: () => void;
  onKindChange: (kind: ProfileUploadKind) => void; clubContext?: ReactNode;
  draftCounts?: MediaBatchDraftCounts | null;
});

export default function DancerMediaEditor(props: MediaEditorProps) {
  const { children, footer, requirementProgress } = props;
  const open = !props.inline && props.open;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!open) { element.close(); return; }
    const focus = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    if (!element.open) {
      element.showModal();
      element.querySelector<HTMLElement>("#dancer-media-editor-title")?.focus({ preventScroll: true });
    }
    document.body.style.overflow = "hidden";
    return () => { element.close(); document.body.style.overflow = overflow; if (focus?.isConnected) focus.focus({ preventScroll: true }); };
  }, [open]);
  if (props.inline) return <div className="dancer-media-library-dialog dancer-media-editor dancer-setup-media">
    {children}
    {footer}
  </div>;
  const { kind, busy, onClose, onKindChange, clubContext, draftCounts } = props;
  return <dialog ref={dialog} className="dancer-media-library-dialog dancer-media-editor" aria-labelledby="dancer-media-editor-title"
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); if (!busy) onClose(); }}>
    <header className="dancer-media-library-heading">
      <h3 id="dancer-media-editor-title" tabIndex={-1}>My Media</h3>
      <button type="button" className="dancer-media-editor-close" data-close-control="" aria-label="Close My Media" disabled={busy} onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg></button>
    </header>
    <div className="dancer-media-editor-navigation">
      {clubContext}
      <div className="dancer-media-editor-tabs" role="tablist" aria-label="Media type">
        {(["photos", "videos"] as const).map(tab => <button key={tab} type="button" role="tab" id={`media-tab-${tab}`}
          aria-selected={kind === tab} aria-controls={`media-panel-${tab}`} tabIndex={kind === tab ? 0 : -1}
          onKeyDown={event => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
            event.preventDefault(); const next = event.key === "Home" ? "photos" : event.key === "End" ? "videos" : tab === "photos" ? "videos" : "photos";
            onKindChange(next); dialog.current?.querySelector<HTMLButtonElement>(`#media-tab-${next}`)?.focus();
          } }} onClick={() => onKindChange(tab)}>
          {tab === "photos" ? "Photos" : "Videos"}
          {draftCounts?.[tab] ? <> <span className="dancer-media-tab-count">{draftCounts[tab]} new</span></> : null}
        </button>)}
      </div>
    </div>
    <div className="dancer-media-library-content">
      <p className="dancer-media-library-hint">{kind === "photos" ? "Tap a photo to view it. Use the three dots for options or + to add more." : "Tap a video to play. Choose + to add more."}</p>
      <DancerMediaUploadRules kind={kind === "photos" ? "photo" : "video"} progress={requirementProgress} />
      {children}
    </div>
    {footer ? <footer className="dancer-media-editor-footer">{footer}</footer> : null}
  </dialog>;
}
