"use client";
import { useState, type ReactNode } from "react";
import { formatVipDate, type VipRequest } from "@/src/lib/dancr/vip-types";
import { vipCalendar } from "@/src/lib/dancr/vip-calendar";
import VipDancerPhoto from "./VipDancerPhoto";

type RequestActions = {
  busy?: boolean; venueName?: string; featured?: boolean;
  renderDancers?: (request: VipRequest, startIndex: number) => ReactNode;
  onPrepareDancer?: (request: VipRequest, memberId: string) => void;
  onOpenDancer?: (request: VipRequest, dancer: VipRequest["dancers"][number], photoUrl?: string, sourceCard?: HTMLElement) => void;
  onReview?: (request: VipRequest, status: string) => Promise<void>;
  onRepeat?: (request: VipRequest) => void;
  onEdit?: (request: VipRequest) => void;
  onWithdraw?: (request: VipRequest) => Promise<boolean>;
};
export default function VipRequests({ requests, emptyMessage, confirmed, ...actions }: RequestActions & { requests: VipRequest[]; emptyMessage?: string; confirmed?: string[] }) {
  // A long list of visits shares the same opening photo budget as a single Home grid.
  let nextIndex = 0;
  return <div className="vip-request-list">{requests.length ? requests.map(request => {
    const startIndex = nextIndex;
    nextIndex += request.dancers.length;
    return <RequestCard key={request.id} request={request} startIndex={startIndex} highlight={confirmed?.includes(request.id)} {...actions} />;
  }) : <p className="vip-empty">{emptyMessage || (actions.onReview ? "No visit requests yet." : "No requests yet. Your requests and club responses will appear here.")}</p>}</div>;
}

function RequestedDancers({ request, showCards, startIndex, onPrepareDancer, onOpenDancer }: { request: VipRequest; showCards: boolean; startIndex: number; onPrepareDancer?: RequestActions["onPrepareDancer"]; onOpenDancer?: RequestActions["onOpenDancer"] }) {
  if (!showCards) {
    return <p><strong>Requested dancers</strong><br />{request.dancers.map(dancer => dancer.stageName).join(", ")}</p>;
  }
  if (!request.dancers.length) return <p>No dancers requested for this visit.</p>;
  return <>
    <strong id={`vip-requested-${request.id}`}>Requested dancers</strong>
    <ul className="vip-request-dancers" aria-labelledby={`vip-requested-${request.id}`}>
      {request.dancers.map((dancer, index) => {
        const { id, stageName } = dancer;
        if (dancer.photoUrl === null) return <li key={id} className="vip-request-name">{stageName}</li>;
        const photoUrl = dancer.photoUrl ?? `/api/internal/avatar/${id}?width=320&vipVenueId=${request.venue_id}`;
        const portrait = <>
          <span className="vip-avatar" aria-hidden="true">
            <VipDancerPhoto dancer={{ stage_name: stageName, photoUrl }} width={180} height={320} gridIndex={startIndex + index} />
          </span>
          <span className="vip-dancer-copy"><strong>{stageName}</strong></span>
        </>;
        return <li key={id} className="vip-dancer">{onOpenDancer
          ? <button type="button" className="vip-profile-link" aria-label={`Open ${stageName} profile`}
              onPointerEnter={() => onPrepareDancer?.(request, id)} onPointerDown={() => onPrepareDancer?.(request, id)} onFocus={() => onPrepareDancer?.(request, id)}
              onClick={event => onOpenDancer(request, dancer, event.currentTarget.querySelector("img")?.currentSrc, event.currentTarget)}>{portrait}</button>
          : portrait}</li>;
      })}
    </ul>
  </>;
}

function RequestCard({ request, startIndex, highlight, onReview, busy = false, venueName, featured, onRepeat, onEdit, onWithdraw, renderDancers, onPrepareDancer, onOpenDancer }: { request: VipRequest; startIndex: number; highlight?: boolean } & RequestActions) {
  const [confirmWithdrawal, setConfirmWithdrawal] = useState(false);
  return <article className={`vip-request${featured ? " vip-request-featured" : ""}`}>
    <div className="vip-row">
      <strong>{onReview ? request.nickname || request.guest_name : featured ? "Your night is confirmed" : "Your visit"}</strong>
      <span className={`vip-badge vip-status-${request.status}`} data-new-confirmation={highlight || undefined}>
        {!onReview && request.status === "confirmed" && <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m5 12 4.2 4.2L19 6.5" />
        </svg>}
        {request.status}
      </span>
    </div>
    {onReview && request.nickname && <small>Guest: {request.guest_name}</small>}
    <p className="vip-request-time"><time dateTime={request.starts_at}>{featured ? <><span>{new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: request.timezone }).format(new Date(request.starts_at))}</span><strong>{new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: request.timezone }).format(new Date(request.starts_at))}</strong></> : formatVipDate(request.starts_at, request.timezone)}</time><small>{request.timezone.replaceAll("_", " ")}</small></p>
    {renderDancers ? renderDancers(request, startIndex) : <RequestedDancers request={request} showCards={!onReview} startIndex={startIndex} onPrepareDancer={onPrepareDancer} onOpenDancer={onOpenDancer} />}
    {request.notes && <p className="vip-note">{request.notes}</p>}
    {request.response_note && <p className="vip-note"><strong>Club response</strong><br />{request.response_note}</p>}
    {request.status === "pending" && !onReview && <small>Awaiting club review. Dancer availability is subject to confirmation.</small>}
    {!onReview && <div className="vip-request-actions">
      {request.status === "pending" && onEdit && <button type="button" disabled={busy} onClick={() => onEdit(request)}>Edit request</button>}
      {request.status === "confirmed" && Date.parse(request.starts_at) > Date.now() && venueName && <a className="vip-link-action" data-dancr-action="secondary" download={`mydancr-visit-${request.id}.ics`} href={`data:text/calendar;charset=utf-8,${encodeURIComponent(vipCalendar(request, venueName))}`}>Add to calendar <span aria-hidden="true">↗</span></a>}
      {onRepeat && request.status !== "pending" && Date.parse(request.starts_at) <= Date.now() && <button type="button" disabled={busy} onClick={() => onRepeat(request)}>Request these dancers again</button>}
      {request.status === "pending" && onWithdraw && !confirmWithdrawal && <button type="button" data-dancr-action="tertiary" disabled={busy} onClick={() => setConfirmWithdrawal(true)}>Withdraw request</button>}
    </div>}
    {request.status === "pending" && onWithdraw && confirmWithdrawal && <div className="vip-withdraw-confirm" role="group" aria-label="Confirm withdrawal"><p>Withdraw this pending request? Your club will be notified.</p><div className="vip-actions"><button data-dancr-action="danger" type="button" disabled={busy} onClick={async () => { if (await onWithdraw(request)) setConfirmWithdrawal(false); }}>{busy ? "Withdrawing…" : "Yes, withdraw"}</button><button data-dancr-action="tertiary" type="button" disabled={busy} onClick={() => setConfirmWithdrawal(false)}>Keep request</button></div></div>}
    {onReview && ["pending", "confirmed"].includes(request.status) && <div className="vip-review">
      {request.status === "pending" && <small>Check availability and each dancer’s voluntary agreement before confirming.</small>}
      <div className="vip-actions">{request.status === "pending" ? <>
        <button type="button" className="vip-primary" disabled={busy} onClick={() => void onReview(request, "confirmed")}>Confirm request</button>
        <button data-dancr-action="danger" type="button" disabled={busy} onClick={() => void onReview(request, "declined")}>Decline</button>
      </> : <button data-dancr-action="danger" type="button" disabled={busy} onClick={() => void onReview(request, "cancelled")}>Cancel confirmed request</button>}</div>
    </div>}
  </article>;
}
