"use client";
import { DashboardEmptyState } from "../components/DashboardEmptyState";
import { confirmDashboardAction } from "../components/dashboard-dialog";
import RefreshButton from "../components/RefreshButton";
import { useDashboardHelpArea } from "../components/dashboard-help-scope";

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { readSession, requestDashboardJson } from "./dashboard-session";
import type { VenueVipState, VipRequest } from "@/src/lib/dancr/vip-types";
import { notifyVenueOperationsChanged } from "@/src/lib/dancr/venue-operations";
import VipRequests from "../vip/VipRequests";
import VenueVipDancerCards from "./VenueVipDancerCards";
import "../vip/vip.css";
import "./venue-vip.css";

const sections = [["members", "VIP guests"], ["invitations", "Invitations"]] as const;
type VipSection = typeof sections[number][0];

export default function VenueVipPanel({ shortcut, refreshKey, active = true }: { shortcut?: { id: string; history?: boolean } | null; refreshKey?: string | null; active?: boolean }) {
  const [state, setState] = useState<VenueVipState | null>(null);
  const [section, setSection] = useState<VipSection | "requests">("requests");
  const manage = section !== "requests";
  useDashboardHelpArea(section === "requests" ? "venue-vip" : `venue-vip-${section}`, active);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [memberTotal, setMemberTotal] = useState<number | null>(null);
  const inviteEmail = useRef<HTMLInputElement>(null);
  const inviteButton = useRef<HTMLButtonElement>(null);
  const focusInvite = useRef(false);
  const [page, setPage] = useState(0); const [email, setEmail] = useState("");
  const [inviteNickname, setInviteNickname] = useState("");
  const [invitationSent, setInvitationSent] = useState(false);
  const [link, setLink] = useState(""); const [linkId, setLinkId] = useState(""); const [status, setStatus] = useState(""); const [error, setError] = useState("");
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(false);
  const [pendingOnly, setPendingOnly] = useState(true);
  const [searchInput, setSearchInput] = useState(""); const [memberSearch, setMemberSearch] = useState("");
  const [memberPage, setMemberPage] = useState(0);
  const [editingMember, setEditingMember] = useState<{ id: string; nickname: string } | null>(null);
  const mounted = useRef(false); const lock = useRef(false); const sequence = useRef(0);
  const loaded = useRef(false);
  const reading = useRef(false);
  const readError = useRef("");
  const view = useRef({ page: 0, search: "", memberPage: 0, pendingOnly: true });
  const load = useCallback(async (nextPage = 0, nextSearch = "", nextMemberPage = 0, nextPendingOnly = false, background = false) => {
    if (background && reading.current) return;
    reading.current = true;
    const current = ++sequence.current; const accountId = readSession()?.account?.id;
    if (!background) setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(nextPage), memberSearch: nextSearch, memberPage: String(nextMemberPage), status: nextPendingOnly ? "pending" : "all" });
      const data = await requestDashboardJson(`/api/venue/vip?${params}`, { expectedRole: "venue", cache: "no-store", timeoutMs: 20000 });
      if (mounted.current && sequence.current === current && readSession()?.account?.id === accountId) {
        view.current = { page: nextPage, search: nextSearch, memberPage: nextMemberPage, pendingOnly: nextPendingOnly };
        loaded.current = true;
        const previousError = readError.current;
        if (previousError) setError(previous => previous === previousError ? "" : previous);
        readError.current = "";
        setState(data); setPage(nextPage); setMemberSearch(nextSearch); setMemberPage(nextMemberPage); setPendingOnly(nextPendingOnly);
        if (!nextSearch) setMemberTotal(data.memberCount);
      }
    } catch (failure) {
      if (!mounted.current || sequence.current !== current || readSession()?.account?.id !== accountId) return;
      if (failure && typeof failure === "object" && "status" in failure && [401, 403].includes(Number(failure.status))) {
        loaded.current = false; setState(null); setMemberTotal(null); setLink(""); setEditingMember(null);
      }
      readError.current = failure instanceof Error ? failure.message : "Unable to load VIP access.";
      setError(readError.current);
    }
    finally { if (mounted.current && sequence.current === current) { reading.current = false; setLoading(false); } }
  }, []);
  const lastShortcut = useRef<typeof shortcut>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; reading.current = false; sequence.current += 1; }; }, []);
  useEffect(() => {
    if (!active || lock.current) return;
    if (shortcut && lastShortcut.current !== shortcut) {
      lastShortcut.current = shortcut;
      setSection("requests"); setError("");
      void load(0, view.current.search, view.current.memberPage, true);
    } else void load(view.current.page, view.current.search, view.current.memberPage, view.current.pendingOnly, loaded.current);
  }, [load, refreshKey, active, shortcut]);
  useEffect(() => {
    if (section === "invitations" && inviteOpen && focusInvite.current) { focusInvite.current = false; inviteEmail.current?.focus(); }
  }, [section, inviteOpen]);

  async function action(body: Record<string, unknown>, success: string) {
    if (lock.current) return false;
    const accountId = readSession()?.account?.id;
    lock.current = true; reading.current = false; sequence.current += 1; setBusy(true); setError(""); setStatus("");
    const invitationAction = ["invite", "resend_invitation", "share_invitation"].includes(String(body.action));
    if (invitationAction) { setLink(""); setLinkId(""); }
    try {
      const data = await requestDashboardJson("/api/venue/vip", { expectedRole: "venue", method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 30000 });
      if (!mounted.current || readSession()?.account?.id !== accountId) return false;
      if (invitationAction) {
        if (body.action === "invite") { setEmail(""); setInviteNickname(""); setInvitationSent(data.emailDelivered === true); }
        setLink(data.invitationUrl); setLinkId(data.invitationId || "");
        setStatus(body.action === "share_invitation" ? "New private link ready to share. The previous link has been replaced." : data.emailDelivered ? "Invitation sent. You can also copy the private link below." : "Invitation created. Email could not be sent; copy and share the private link below.");
      } else { setStatus(success); if (body.action === "revoke_invitation") setLink(""); }
      if (body.action === "set_nickname") {
        setState(current => current ? { ...current, members: current.members.map(member => member.id === body.id ? { ...member, nickname: String(body.nickname).trim() } : member) } : current);
      }
      if (body.action === "revoke_member") setMemberTotal(current => current == null ? current : Math.max(0, current - 1));
      notifyVenueOperationsChanged();
      await load(page, memberSearch, memberPage, pendingOnly);
      return true;
    } catch (failure) { if (mounted.current && readSession()?.account?.id === accountId) setError(failure instanceof Error ? failure.message : "Unable to update VIP access."); return false; }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus("Private link copied.");
    } catch {
      setStatus("Unable to copy automatically. Select the private invitation link and copy it manually.");
    }
  }
  async function shareLink() {
    if (!link) return;
    try {
      if (navigator.share) await navigator.share({ title: "Your MyDancr VIP invitation", url: link });
      else await copyLink();
    } catch (failure) { if (!(failure instanceof Error && failure.name === "AbortError")) setStatus("Select and copy the private link above."); }
  }
  function invite(event: FormEvent) { event.preventDefault(); if (!invitationSent) void action({ action: "invite", email, nickname: inviteNickname }, ""); }
  async function review(request: VipRequest, status: string) {
    await action({ action: "request_status", id: request.id, expectedStatus: request.status, expectedUpdatedAt: request.updated_at || request.created_at, status }, `Request ${status}. The VIP has been notified.`);
  }
  async function saveNickname(event: FormEvent) {
    event.preventDefault();
    if (!editingMember) return;
    if (await action({ action: "set_nickname", id: editingMember.id, nickname: editingMember.nickname }, editingMember.nickname.trim() ? "Nickname saved." : "Nickname removed.")) setEditingMember(null);
  }
  function searchMembers(event: FormEvent) {
    event.preventDefault(); setError(""); setEditingMember(null); void load(page, searchInput.trim(), 0, pendingOnly);
  }
  function openInvitation() {
    if (section === "invitations" && inviteOpen) inviteEmail.current?.focus();
    else focusInvite.current = true;
    setSection("invitations"); setInviteOpen(true); setInvitationSent(false);
  }
  function moveTab(event: KeyboardEvent<HTMLButtonElement>, current: VipSection) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = sections.findIndex(([id]) => id === current);
    const next = event.key === "Home" ? 0 : event.key === "End" ? sections.length - 1
      : (index + (event.key === "ArrowRight" ? 1 : -1) + sections.length) % sections.length;
    const id = sections[next][0]; setSection(id);
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#venue-vip-tab-${id}`)?.focus();
  }
  const counts = { members: memberTotal, invitations: state?.invitations.length };
  return <div className="venue-vip">
    <div className="vip-row venue-vip-header"><h2 id="venue-vip-heading">VIP access</h2><div className="vip-actions">
      {!manage && !error && <RefreshButton label="Refresh VIP access" busy={loading} type="button" className="venue-vip-refresh" disabled={busy || loading} onClick={() => { setError(""); void load(page, memberSearch, memberPage, pendingOnly); }} />}
      <button ref={inviteButton} type="button" className="vip-primary" aria-expanded={section === "invitations" && inviteOpen} aria-controls="venue-vip-invite-form" disabled={busy} onClick={openInvitation}>Invite guest</button>
    </div></div>
    <button type="button" className="secondary" data-step-back={manage ? "" : undefined} aria-expanded={manage} aria-controls="venue-vip-management" onClick={() => setSection(manage ? "requests" : "members")}>{manage ? "Back to VIP requests" : "Manage VIP access"}</button>
    <div id="venue-vip-management" hidden={!manage}><div className="venue-vip-tabs" role="tablist" aria-label="VIP access">
      {sections.map(([id, label]) => <button key={id} type="button" role="tab" id={`venue-vip-tab-${id}`} aria-controls={`venue-vip-panel-${id}`} aria-selected={section === id} tabIndex={section === id ? 0 : -1} onClick={() => setSection(id)} onKeyDown={event => moveTab(event, id)}>
        {label}{counts[id] != null && <span className="venue-vip-count" aria-label={`${counts[id]} ${label.toLowerCase()}`}>{counts[id]}</span>}
      </button>)}
    </div></div>
    {status && <p className="vip-feedback" role="status">{status}</p>}{error && <p className="vip-feedback vip-error dashboard-error" role="alert">{error}
      <button className="dashboard-retry" type="button" disabled={loading || busy} onClick={() => { setError(""); void load(page, memberSearch, memberPage, pendingOnly); }}>Try again</button>
    </p>}
    {!state && !error && <p role="status" className={loading ? "dashboard-loading" : undefined}>{loading ? "Loading VIP access…" : "Refresh to load VIP access."}</p>}
    <section className="venue-vip-tab-panel venue-vip-requests" id="venue-vip-panel-requests" aria-label="VIP requests" hidden={manage} tabIndex={0}>
    {state && <>
      <div className="venue-vip-request-filters" role="group" aria-label="Filter visit requests">
        <button type="button" disabled={busy || loading} aria-pressed={pendingOnly} onClick={() => { setError(""); void load(0, memberSearch, memberPage, true); }}>Pending requests</button>
        <button type="button" disabled={busy || loading} aria-pressed={!pendingOnly} onClick={() => { setError(""); void load(0, memberSearch, memberPage, false); }}>All statuses</button>
      </div>
      <VipRequests requests={state.requests} onReview={review} busy={busy || loading} renderDancers={(request, startIndex) => <VenueVipDancerCards dancers={request.dancers} startIndex={startIndex} />} emptyMessage={page > 0 ? "No requests on this page. Return to newer requests." : pendingOnly ? "No pending requests. Check All statuses for previous visits." : "No visit requests yet."} />
      <div className="vip-actions">{page > 0 && <button type="button" disabled={busy || loading} onClick={() => void load(page - 1, memberSearch, memberPage, pendingOnly)}>Newer requests</button>}{state.hasMore && <button type="button" disabled={busy || loading} onClick={() => void load(page + 1, memberSearch, memberPage, pendingOnly)}>Older requests</button>}</div>
    </>}
    </section>
    <section className="venue-vip-tab-panel" id="venue-vip-panel-invitations" role="tabpanel" aria-labelledby="venue-vip-tab-invitations" hidden={section !== "invitations"} tabIndex={0}>
    <div className="venue-vip-invite" id="venue-vip-invite-form" hidden={!inviteOpen}>
      <div className="vip-row"><h3>Invite a guest</h3><button type="button" data-close-control="" aria-label="Close invitation form" disabled={busy} onClick={() => { setInviteOpen(false); inviteButton.current?.focus(); }}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div>
      <p>Invite guests to request visits and dancers.</p>
      <form className="vip-invite-form" onSubmit={invite}>
        <label>Guest email<input ref={inviteEmail} type="email" required maxLength={254} value={email} onChange={event => { setEmail(event.target.value); setInvitationSent(false); }} placeholder="guest@example.com" disabled={busy} /></label>
        <label>Private nickname (optional)<input type="text" maxLength={80} value={inviteNickname} onChange={event => { setInviteNickname(event.target.value); setInvitationSent(false); }} placeholder="How you know this guest" disabled={busy} /></label>
        <button type="submit" className="vip-primary" disabled={busy || invitationSent}>{busy ? "Please wait…" : invitationSent ? "Invitation sent" : "Send invitation"}</button>
      </form>
      <small>Invitation available until accepted, unless revoked or replaced. Nicknames are private to your club&apos;s owners and managers.</small>
      <details><summary>How invitations work</summary><small>Links work only for the invited email. New or resent links replace old ones. Each visit needs owner or manager approval.</small></details>
    </div>

    {link && <div className="vip-link-result"><label>Private invitation link<input readOnly value={link} onFocus={event => event.target.select()} /></label><button type="button" onClick={() => void copyLink()}>Copy private link</button><button type="button" onClick={() => void shareLink()}>Share invitation</button></div>}
    {state && <>
      <h3>Pending invitations</h3><ul className="vip-access-list venue-vip-invitations">{state.invitations.map(invitation => <li key={invitation.id}><span>{invitation.nickname ? <><strong>{invitation.nickname}</strong><small>{invitation.email}</small></> : invitation.email}<small>{invitation.expires_at ? `Expires ${new Date(invitation.expires_at).toLocaleDateString()}` : "Available until accepted"}</small></span><div className="vip-actions venue-vip-invitation-actions" role="group" aria-label={`Invitation actions for ${invitation.nickname || invitation.email}`}><button type="button" disabled={busy || loading} onClick={() => void action({ action: "resend_invitation", id: invitation.id }, "")}>Resend email</button>
        {link && linkId === invitation.id ? <button type="button" disabled={busy || loading} onClick={() => void shareLink()}>Share invitation</button> : <button type="button" disabled={busy || loading} onClick={() => void action({ action: "share_invitation", id: invitation.id }, "")}>New share link</button>}
        <button data-dancr-action="danger" type="button" className="venue-vip-revoke-invitation" disabled={busy || loading} onClick={() => void action({ action: "revoke_invitation", id: invitation.id }, "Invitation revoked.")}>Revoke invitation</button></div></li>)}</ul>{!state.invitations.length && <DashboardEmptyState title="No pending invitations">Choose Invite guest to send one.</DashboardEmptyState>}
    </>}
    </section>
    <section className="venue-vip-tab-panel" id="venue-vip-panel-members" role="tabpanel" aria-labelledby="venue-vip-tab-members" hidden={section !== "members"} tabIndex={0}>
    {state && <>
        <form className="vip-member-search" role="search" aria-label="Search VIP accounts" onSubmit={searchMembers}>
          <label>Find a VIP<input type="search" maxLength={80} value={searchInput} onChange={event => setSearchInput(event.target.value)} placeholder="Guest name or nickname" disabled={busy} /></label>
          <button type="submit" disabled={busy || loading}>Search</button>
          {(searchInput || memberSearch) && <button type="button" disabled={busy || loading} onClick={() => { setSearchInput(""); setError(""); setEditingMember(null); void load(page, "", 0, pendingOnly); }}>Clear search</button>}
        </form>
        {memberSearch && <p className="vip-member-results" role="status">{state.memberCount} {state.memberCount === 1 ? "VIP matches" : "VIPs match"} “{memberSearch}”</p>}
        <ul className="vip-access-list" aria-busy={loading || undefined}>{state.members.map(member => <li key={member.id}>
          <span><strong>{member.nickname || member.display_name}</strong>{member.nickname && <small>{member.display_name}</small>}</span>
          <details className="venue-vip-menu" data-compact-menu><summary className="dashboard-menu-trigger" aria-label={`More options for ${member.nickname || member.display_name}`}><span className="dashboard-menu-dots" aria-hidden="true">•••</span></summary><div>
            <button type="button" disabled={busy || loading} aria-label={`${member.nickname ? "Edit" : "Add"} nickname for ${member.display_name}`} onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); setEditingMember({ id: member.id, nickname: member.nickname || "" }); }}>{member.nickname ? "Edit nickname" : "Add nickname"}</button>
            <button data-dancr-action="danger" type="button" disabled={busy || loading} onClick={async event => { const details = event.currentTarget.closest("details"); if (await confirmDashboardAction(`Remove VIP access for ${member.nickname || member.display_name}? Existing requests will remain available for review.`, "Remove VIP access", true)) { details?.removeAttribute("open"); void action({ action: "revoke_member", id: member.id }, "VIP access removed. Existing requests are still available in Requests."); } }}>Remove VIP access</button>
          </div></details>
          {editingMember?.id === member.id && <form className="vip-nickname-form" onSubmit={saveNickname}>
            <label>Private nickname for {member.display_name}<input autoFocus type="text" maxLength={80} value={editingMember.nickname} onChange={event => setEditingMember({ id: member.id, nickname: event.target.value })} disabled={busy} /></label>
            <small>Club only. The VIP cannot see or change this nickname.</small>
            <div className="vip-actions"><button data-dancr-action="tertiary" type="button" disabled={busy} onClick={() => setEditingMember(null)}>Cancel</button><button type="submit" disabled={busy || loading}>Save nickname</button></div>
          </form>}
        </li>)}</ul>
        {!state.members.length && <DashboardEmptyState title={memberSearch ? "No matching VIPs" : "No VIPs yet"}>{memberPage > 0 ? "No VIPs on this page. Return to the previous page." : memberSearch ? "No VIPs match this search." : "Your invited guests will appear here after activating their account."}</DashboardEmptyState>}
        <div className="vip-actions">
          {memberPage > 0 && <button type="button" disabled={busy || loading} onClick={() => { setEditingMember(null); void load(page, memberSearch, memberPage - 1, pendingOnly); }}>Previous VIPs</button>}
          {state.membersHasMore && <button type="button" disabled={busy || loading} onClick={() => { setEditingMember(null); void load(page, memberSearch, memberPage + 1, pendingOnly); }}>More VIPs</button>}
        </div>
    </>}
    </section>
  </div>;
}
