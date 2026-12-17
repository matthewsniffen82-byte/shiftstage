"use client";
import RefreshButton from "../components/RefreshButton";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readSession, requestDashboardJson } from "./dashboard-session";
import { CLUB_PRIVACY_CHANGED_EVENT, type CustomerClubPrivacy, type ClubUpdatePreference } from "@/src/lib/dancr/customer-club-privacy";
import { VENUE_SHARING_CONSENT_VERSION } from "@/src/lib/dancr/venue-customers";
import { VENUE_UPDATE_CONSENT_VERSION } from "@/src/lib/dancr/venue-update-preferences";

type Change =
  | { action: "stop_sharing"; venueId: string }
  | { action: "stop_updates"; subscriptionId: string }
  | { action: "start_sharing"; venueId: string; sharing: true; consent: true; consentVersion: string; name: string; city: string; email: string | null }
  | { action: "start_updates"; venueId: string; channel: "email" | "text"; consent: true; consentVersion: string; consentId: string; subscriptionId?: string; destination: string };

export default function CustomerClubPrivacyPanel({ accountId }: { accountId: string }) {
  const [open, setOpen] = useState(false), [clubs, setClubs] = useState<CustomerClubPrivacy[]>([]);
  const [loaded, setLoaded] = useState(false), [hasMore, setHasMore] = useState(false), [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [status, setStatus] = useState("");
  const [email, setEmail] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ key: string; id: string } | null>(null);
  const [failedChoice, setFailedChoice] = useState("");
  const pending = useRef<AbortController | null>(null);
  const current = (request: AbortController) => !request.signal.aborted && pending.current === request && readSession()?.account?.id === accountId;

  async function load(nextPage = 0) {
    if (pending.current || readSession()?.account?.id !== accountId) return;
    const request = new AbortController(); pending.current = request;
    setBusy(true); setError(""); setFailedChoice("");
    try {
      const data = await requestDashboardJson(`/api/customer/club-privacy?page=${nextPage}`, {
        expectedRole: "customer", signal: request.signal, timeoutMs: 20_000, cache: "no-store",
      });
      if (!current(request)) return;
      setClubs(existing => nextPage ? [...existing, ...data.clubs.filter((club: CustomerClubPrivacy) => !existing.some(item => item.venue_id === club.venue_id))] : data.clubs);
      setHasMore(data.hasMore); setEmail(data.verifiedEmail); setPhone(data.verifiedPhone); setPage(nextPage); setLoaded(true);
    } catch (reason) { if (current(request)) setError(reason instanceof Error ? reason.message : "Unable to load club privacy."); }
    finally { if (pending.current === request) { pending.current = null; setBusy(false); } }
  }

  useEffect(() => {
    if (open) { setConfirm(null); setLoaded(false); setClubs([]); setStatus(""); void load(); }
    const refresh = () => { if (open) void load(); };
    window.addEventListener(CLUB_PRIVACY_CHANGED_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      pending.current?.abort(); pending.current = null;
      window.removeEventListener(CLUB_PRIVACY_CHANGED_EVENT, refresh); window.removeEventListener("focus", refresh);
    };
  }, [open, accountId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function change(venueId: string, key: string, body: Change) {
    if (pending.current || readSession()?.account?.id !== accountId) return;
    const request = new AbortController(); pending.current = request;
    setBusy(true); setError(""); setStatus("");
    try {
      const sharing = body.action === "start_sharing";
      const data = await requestDashboardJson(sharing ? "/api/customer/venue-sharing" : "/api/customer/club-privacy", {
        method: "POST", expectedRole: "customer", timeoutMs: 20_000, signal: request.signal,
        headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      if (!current(request)) return;
      setClubs(items => items.map(club => {
        if (club.venue_id !== venueId) return club;
        switch (body.action) {
          case "start_sharing":
            return { ...club, share: { ...data.share, consentedAt: data.share.consented_at } };
          case "stop_sharing":
            return { ...club, share: null };
          case "start_updates":
            return { ...club, subscriptions: [...club.subscriptions.filter(item => item.id !== data.subscription.id), data.subscription] };
          case "stop_updates":
            return { ...club, subscriptions: club.subscriptions.map(item => item.id === body.subscriptionId
              ? { ...item, withdrawnAt: new Date().toISOString() } : item) };
        }
      }));
      setConfirm(null);
      setStatus({
        start_sharing: "Contact sharing enabled.", stop_sharing: "Contact sharing stopped.",
        start_updates: "Club updates enabled for this contact.", stop_updates: "Club updates stopped for this contact.",
      }[body.action]);
      window.dispatchEvent(new Event(CLUB_PRIVACY_CHANGED_EVENT));
    } catch (reason) {
      if (current(request)) {
        setFailedChoice(key);
        setError(reason instanceof Error ? reason.message : "Unable to save this choice.");
      }
    }
    finally { if (pending.current === request) { pending.current = null; setBusy(false); } }
  }

  const retry = error ? <div className="customer-privacy-retry" role="alert">
    <p>{error}</p>
    <RefreshButton label="Reload preferences" busy={busy} type="button" disabled={busy} onClick={() => void load()}>Reload preferences</RefreshButton>
  </div> : null;

  function permission(club: CustomerClubPrivacy, kind: "sharing" | "email" | "text", item?: ClubUpdatePreference) {
    const venueId = club.venue_id;
    const sharing = kind === "sharing";
    const title = sharing ? "Shared contact details" : kind === "email" ? "Email updates" : "Text updates";
    const share = sharing ? club.share : null;
    const checked = sharing ? !!share : !!item && !item.withdrawnAt;
    const destination = item?.destination ?? (kind === "text" ? phone : email?.toLowerCase());
    const key = [venueId, kind, item?.id, destination].join(":");
    const editing = !checked && confirm?.key === key;
    const unavailable = checked ? "" : !club.active ? "This club is unavailable."
      : sharing && !club.following ? "Follow this club to share your details."
      : !email && (kind !== "text" || !phone) ? "Confirm your account email first."
      : item && !item.canRestart ? "You can only stop updates for this contact here."
      : "";
    function toggle() {
      if (busy) return;
      setError(""); setStatus("");
      setConfirm(checked || editing ? null : { key, id: crypto.randomUUID() });
      if (share) void change(venueId, key, { action: "stop_sharing", venueId });
      else if (checked && item) void change(venueId, key, { action: "stop_updates", subscriptionId: item.id });
    }
    function enable(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      if (!editing || !confirm || unavailable || form.get("consent") !== "on") return;
      if (sharing) {
        void change(venueId, key, { action: "start_sharing", sharing: true, venueId, email, consent: true,
          name: String(form.get("name") ?? ""), city: String(form.get("city") ?? ""), consentVersion: VENUE_SHARING_CONSENT_VERSION });
      } else {
        void change(venueId, key, { action: "start_updates", venueId, channel: kind, subscriptionId: item?.id,
          destination: destination || String(form.get("phone") ?? ""), consent: true, consentId: confirm.id, consentVersion: VENUE_UPDATE_CONSENT_VERSION });
      }
    }
    return <div className="customer-privacy-choice" key={key}>
      <div>
        <strong>{title}</strong>
        {share ? <><p>{share.name} · {share.email}{share.city ? ` · ${share.city}` : ""}</p>
          <small>Shared {dateLabel(share.consentedAt)}</small></> : null}
        {!sharing && destination ? <p>{destination}</p> : null}
        {item ? <small>{item.withdrawnAt ? `Stopped ${dateLabel(item.withdrawnAt)}` : `Opted in ${dateLabel(item.consentedAt)}`}</small> : null}
        {unavailable ? <p>{unavailable}</p> : null}
      </div>
      <button type="button" role="switch" aria-checked={checked} disabled={busy || !!unavailable}
        aria-label={`${title} for ${club.venue_name}${!sharing && destination ? ` at ${destination}` : ""}`}
        onClick={toggle}>
        <span className="customer-switch-track" aria-hidden="true"><i /></span>
        <span aria-hidden="true">{checked ? "On" : "Off"}</span>
      </button>
      {editing && !unavailable ? <form className="account-form customer-privacy-confirm" onSubmit={enable} aria-label={`Confirm ${title.toLowerCase()} for ${club.venue_name}`}>
        {sharing ? <>
          <label>Your name<input name="name" required minLength={2} maxLength={100} autoComplete="name" disabled={busy} /></label>
          <label>Account email<input type="email" value={email || ""} readOnly /></label>
          <label>City (optional)<input name="city" maxLength={100} autoComplete="address-level2" disabled={busy} /></label>
        </> : kind === "text" && !destination ? <label>Your mobile number
          <input name="phone" type="tel" autoComplete="tel" maxLength={40} required disabled={busy} />
          <small>Include the country code outside the US.</small>
        </label> : null}
        <label className="customer-privacy-consent">
          <input type="checkbox" name="consent" required disabled={busy} />
          <span>{sharing
            ? `I agree to share my name, account email and city with ${club.venue_name} for its customer list. This does not subscribe me to marketing.`
            : `${kind === "text" ? "This is my mobile number. " : ""}I agree to receive marketing ${kind === "text" ? "texts" : "emails"} from ${club.venue_name}, including news, events and offers.`}</span>
        </label>
        {!sharing ? <p>Updates are optional and aren’t required for entry or a ride. Stop them here anytime.{kind === "text" ? " Message frequency varies. Message and data rates may apply." : ""}</p> : null}
        <div className="customer-privacy-actions">
          <button type="button" disabled={busy} onClick={toggle}>Cancel</button>
          <button type="submit" disabled={busy}>{sharing ? "Share my details" : `Turn on ${kind} updates`}</button>
        </div>
      </form> : null}
      {failedChoice === key ? retry : null}
    </div>;
  }

  return <details className="customer-account-disclosure customer-club-privacy" id="customer-account-privacy" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Club contact permissions</summary>
    {open ? <div className="customer-privacy-content">
      {loaded && clubs.length > 0 ? <p>Turn on each permission separately. You can turn it off at any time.</p> : null}
      {busy ? <p role="status">Updating preferences…</p> : null}
      {!failedChoice ? retry : null}
      {status ? <p role="status">{status}</p> : null}
      {loaded ? <>
        {!email ? <p className="customer-privacy-note">Confirm your account email to manage email permissions.</p> : null}
        {clubs.map(club => <section className="customer-privacy-club" key={club.venue_id} aria-labelledby={`privacy-${club.venue_id}`}>
          <h3 id={`privacy-${club.venue_id}`}>{club.venue_name}</h3>
          {permission(club, "sharing")}
          {(["email", "text"] as const).map(channel => {
            const choices = club.subscriptions.filter(item => item.channel === channel);
            const contact = channel === "email" ? email?.toLowerCase() : phone;
            const addChoice = !choices.length || (contact && !choices.some(item => item.destination === contact));
            return [...choices.map(item => permission(club, channel, item)), addChoice ? permission(club, channel) : null];
          })}
        </section>)}
        {!clubs.length ? <p>No club contact permissions to manage. Follow a club to see it here.</p> : null}
        {hasMore ? <button type="button" disabled={busy} onClick={() => void load(page + 1)}>Show more clubs</button> : null}
      </> : null}
      {loaded && clubs.length > 0 ? <details className="customer-privacy-about">
        <summary>About these permissions</summary>
        <p>Following adds updates to Alerts. Direct club emails and texts require a separate opt-in.</p>
        <p>Unfollowing or stopping contact sharing removes your shared follower details. Guest-list and ride records stay with the club. Email and text choices stay separate.</p>
      </details> : null}
    </div> : null}
  </details>;
}

function dateLabel(value: string) { return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); }
