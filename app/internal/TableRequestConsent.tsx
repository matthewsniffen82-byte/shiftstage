"use client";
import { useEffect, useRef } from "react";
import RequestTermsCheckbox from "../components/RequestTermsCheckbox";
import { TABLE_REQUEST_NOTICE } from "@/src/lib/dancr/access-terms";
import { newRequestTermsAcceptance, type RequestTermsAcceptance } from "@/src/lib/dancr/request-terms";

type Props = { onClose: () => void } & (
  { onAccept: (terms: RequestTermsAcceptance) => void }
  | { dancerName: string; onConfirm: () => void }
);

export default function TableRequestConsent(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    const modal = dialog.current;
    modal?.showModal();
    return () => { modal?.close(); if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus(); };
  }, []);
  const cancel = "onConfirm" in props;
  return <dialog ref={dialog} className={cancel ? "ir-consent-dialog ir-cancel-dialog" : "ir-consent-dialog"} aria-labelledby="table-consent-title" onCancel={props.onClose}>
    {cancel ? <div>
      <h2 id="table-consent-title">Cancel request for {props.dancerName || "this dancer"}?</h2>
      <div className="ir-consent-actions">
        <button type="button" data-dancr-action="tertiary" onClick={props.onClose}>Keep request</button>
        <button type="button" data-dancr-action="danger" onClick={props.onConfirm}>Cancel request</button>
      </div>
    </div> : <form onSubmit={event => { event.preventDefault(); if (new FormData(event.currentTarget).get("userTermsAccepted") === "on") props.onAccept(newRequestTermsAcceptance(true)); }}>
      <h2 id="table-consent-title">Send a table request</h2>
      <p>{TABLE_REQUEST_NOTICE}</p>
      <RequestTermsCheckbox table />
      <div className="ir-consent-actions">
        <button type="button" data-dancr-action="tertiary" data-step-back="" onClick={props.onClose}>Go back</button>
        <button type="submit">Send request</button>
      </div>
    </form>}
  </dialog>;
}
