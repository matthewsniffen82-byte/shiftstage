"use client";
import AccountTermsNotice from "../components/AccountTermsNotice";

import Link from "next/link";
import { DashboardCloseButton } from "../components/DashboardCloseButton";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PasswordField } from "@/app/components/PasswordField";
import { fetchBrowserJson } from "@/src/lib/browser-json";
import { BROWSER_AUTH_SESSION_KEY, captureBrowserAuthSessionGuard, persistBrowserAuthSession, rememberVipDashboard } from "@/src/lib/dancr/browser-session";
import { readSession, requestDashboardJson, revokeDashboardSession, type StoredDashboardSession } from "@/app/dashboard/dashboard-session";
import type { VipInvitation } from "@/src/lib/dancr/vip-types";
import { ACCESS_TERMS_HREF, ACCESS_TERMS_VERSION, VIP_ACCESS_PARAGRAPHS } from "@/src/lib/dancr/access-terms";
import dynamic from "next/dynamic";
import { USER_TERMS_HREF, USER_TERMS_VERSION } from "@/src/lib/dancr/user-terms-version";
import { vipPlannerPath, vipPasswordSetupPath } from "@/src/lib/dancr/vip-entry";
import "./vip-premium.css";

const VipDashboard = dynamic(() => import("./VipDashboard"), { loading: () => <main className="vip-shell vip-dashboard-shell"><div className="vip-container vip-loading" role="status">Opening your VIP lounge…</div></main> });

export default function VipClient({ token = "", initialVenueId = "" }: { token?: string; initialVenueId?: string }) {
  const [session, setSession] = useState<StoredDashboardSession | null>(null);
  const [ready, setReady] = useState(false);
  const [invitation, setInvitation] = useState<VipInvitation | null>(null);
  const [inviteError, setInviteError] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [signupTermsAccepted, setSignupTermsAccepted] = useState(false);
  const [mode, setMode] = useState<"choose" | "login" | "signup" | "reset_password">("login");
  const [emailStep, setEmailStep] = useState<"signup" | "reset_password" | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [name, setName] = useState("");
  const [status, setStatus] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [setupCheck, setSetupCheck] = useState<"loading" | "ready" | "opening" | "error">("loading");
  const [setupAttempt, setSetupAttempt] = useState(0);
  const lock = useRef(false); const mounted = useRef(false);
  const customer = session?.account?.role === "customer";

  useEffect(() => {
    mounted.current = true;
    setSession(readSession()); setReady(true);
    const changed = (event: StorageEvent) => {
      if (event.key !== BROWSER_AUTH_SESSION_KEY && event.key !== null) return;
      setSession(readSession()); setPassword(""); setName(""); setStatus(""); setError(""); setTermsAccepted(false); setEmailStep(null); setSignupTermsAccepted(false);
    };
    window.addEventListener("storage", changed);
    return () => { mounted.current = false; window.removeEventListener("storage", changed); };
  }, []);

  useEffect(() => {
    setInvitation(null); setInviteError(""); setTermsAccepted(false); setEmailStep(null); setPassword(""); setSignupTermsAccepted(false);
    if (!token) return;
    const controller = new AbortController();
    setMode("choose");
    fetchBrowserJson("/api/vip/invitation", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }), signal: controller.signal, cache: "no-store" }, 25_000)
      .then(({ response, data }) => {
        if (!response.ok || !data?.ok || !data.invitation) throw new Error(data?.error || "Unable to open invitation.");
        if (!controller.signal.aborted) setInvitation(data.invitation);
      })
      .catch(failure => { if (!controller.signal.aborted) setInviteError(failure.message); });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    setSetupCheck("loading");
    if (!customer || !token || !invitation) return;
    const controller = new AbortController();
    const accountId = session?.account?.id;
    requestDashboardJson("/api/account", { expectedRole: "customer", cache: "no-store", timeoutMs: 20000, signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted || readSession()?.account?.id !== accountId) return;
        if (data.passwordSetupComplete !== true || data.passwordLoginComplete !== true) {
          setSetupCheck("opening");
          window.location.replace(vipPasswordSetupPath(`/vip/invite/${token}`));
        } else setSetupCheck("ready");
      })
      .catch(() => { if (!controller.signal.aborted && readSession()?.account?.id === accountId) setSetupCheck("error"); });
    return () => controller.abort();
  }, [customer, token, invitation, session?.account?.id, session?.accessToken, setupAttempt]);

  useEffect(() => {
    if (!resendSeconds) return;
    const timer = window.setTimeout(() => setResendSeconds(value => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  function chooseMode(next: typeof mode) {
    setMode(next); setEmailStep(null); setPassword(""); setError(""); setStatus(""); setSignupTermsAccepted(false);
  }
  function emailRedirect(reset = false) {
    const redirect = new URL("/auth/callback", window.location.origin);
    const returnTo = token ? `/vip/invite/${encodeURIComponent(token)}` : "/vip";
    redirect.searchParams.set("return_to", reset ? "/account/reset-password" : returnTo);
    if (reset) { redirect.searchParams.set("type", "recovery"); redirect.searchParams.set("vip_return_to", returnTo); }
    return redirect.toString();
  }
  function invitationEmailRequest() {
    return { token, email, action: "start", userTermsAccepted: signupTermsAccepted, userTermsVersion: USER_TERMS_VERSION };
  }

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setStatus("");
    try { await action(); } catch (failure) { if (mounted.current) setError(message(failure)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  function authenticate(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (mode === "signup" && !signupTermsAccepted) throw new Error("Please read and accept the User Terms.");
      const unchanged = captureBrowserAuthSessionGuard();
      const invitationEmail = token && mode === "signup" ? invitationEmailRequest() : null;
      const { response, data } = await fetchBrowserJson(invitationEmail ? "/api/vip/confirmation" : "/api/auth", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(invitationEmail || { mode, role: "customer", loginArea: "vip", email, password, emailRedirectTo: emailRedirect(mode === "reset_password") }) }, 25_000);
      if (!mounted.current) return;
      if (!unchanged()) throw new Error("Your sign-in changed in another window. Refresh to continue.");
      if (!response.ok || !data.ok) throw new Error(data.error || "Unable to sign in.");
      if (!data.session?.accessToken) {
        if (mode !== "signup" && mode !== "reset_password") throw new Error("Sign-in could not be completed. Please try again.");
        setEmailStep(mode); setResendSeconds(60); setPassword(""); return;
      }
      if (!data.account?.id || data.account?.role !== "customer") throw new Error("Use your VIP account with the invited email for VIP access.");
      if (!persistBrowserAuthSession({ ...data.session, account: data.account,
        vipNavigation: { accountId: data.account.id, returnTo: token ? `/vip/invite/${token}` : "/vip" } })) throw new Error("Unable to save your sign-in in this browser.");
      setSession(readSession()); setPassword(""); setTermsAccepted(false); setSetupAttempt(value => value + 1);
    });
  }
  function resendEmail() {
    if (!emailStep || resendSeconds || busy) return;
    void run(async () => {
      const unchanged = captureBrowserAuthSessionGuard();
      const invitationEmail = token && emailStep === "signup" ? invitationEmailRequest() : null;
      const { response, data } = await fetchBrowserJson(invitationEmail ? "/api/vip/confirmation" : "/api/auth", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(invitationEmail || { mode: "reset_password", role: "customer", email, emailRedirectTo: emailRedirect(true) }),
      }, 25_000);
      if (!mounted.current || !unchanged()) return;
      if (!response.ok || !data.ok) {
        if (response.status === 429) setResendSeconds(Math.min(600, Math.max(60, Number(response.headers.get("retry-after")) || 60)));
        throw new Error(data.error || "Unable to send another email. Please try again.");
      }
      setResendSeconds(60); setStatus(data.message || (emailStep === "signup" ? "Check your inbox for your confirmation email." : "Check your inbox for your reset email."));
    });
  }
  async function signOut() {
    await run(async () => { await revokeDashboardSession(); if (mounted.current) { setSession(null); setTermsAccepted(false); } });
  }
  function accept(event: FormEvent) {
    event.preventDefault(); void run(async () => {
      if (!termsAccepted) throw new Error("Please read and accept the VIP & Table Access Terms to activate VIP access.");
      const result = await requestDashboardJson("/api/vip/invitation", { expectedRole: "customer", method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, name, termsAccepted, termsVersion: ACCESS_TERMS_VERSION, userTermsAccepted: termsAccepted, userTermsVersion: USER_TERMS_VERSION }), timeoutMs: 20000 });
      if (mounted.current) {
        const destination = vipPlannerPath(result.venueId);
        rememberVipDashboard(session?.account?.id, result.venueId);
        window.location.assign(destination);
      }
    });
  }
  if (ready && customer && session?.accessToken && !token) {
    return <><AccountTermsNotice key={session.account?.id} accountId={session.account?.id || ""} vip /><VipDashboard key={session.account?.id || session.account?.email} account={session.account || {}} initialVenueId={initialVenueId} onSignOut={signOut} signingOut={busy} accountError={error} /></>;
  }
  return <main className="vip-shell vip-auth-shell" data-global-navigation-swipe="ignore"><div className="vip-container">
    <header className="vip-header"><DashboardCloseButton />{session?.accessToken && <div className="vip-actions"><button type="button" disabled={busy} onClick={() => void signOut()}>Sign out</button></div>}</header>
    <div className="vip-hero">
      <span className="vip-eyebrow">{token ? "Private invitation" : "Private access"}</span>
      <h1>{invitation ? <>You’re invited to <span className="vip-invited-club">{invitation.venueName}</span></> : token ? "VIP invitation" : mode === "reset_password" ? "Reset your password" : "VIP sign in"}</h1>
      {invitation && <p>Invited email · <strong>{invitation.maskedEmail}</strong></p>}
    </div>
    <section className="vip-panel vip-entry-card" data-invitation={invitation ? true : undefined}>
    {status && <p className="vip-feedback" role="status">{status}</p>}{error && <p className="vip-feedback vip-error" role="alert">{error}</p>}
    {!ready ? <p role="status">Opening your lounge…</p> : token && !invitation ? <section className="vip-entry-content"><p role={inviteError ? "alert" : "status"}>{inviteError || "Checking your private invitation…"}</p>
      {inviteError && <p>Open the latest link from your club. If it has expired, ask the club for a new invitation.</p>}
      <Link href="/vip">Go to VIP sign in</Link></section>
    : !session?.accessToken && emailStep ? <section className="vip-entry-content vip-email-step" aria-labelledby="vip-email-heading">
      <h2 id="vip-email-heading">
        <svg className="vip-email-mark" aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="4.5" width="20" height="15" rx="3" />
          <path d="m3 7 9 6.5L21 7" />
        </svg>
        Check your email
      </h2>
      <p>
        {emailStep === "signup" ? "If this address matches your invitation, we’ll send a confirmation link to" : "If you have a MyDancr account, we’ll send a reset link to"}{" "}
        <strong className="vip-email-address" dir="ltr">{email}</strong>
      </p>
      {emailStep === "signup" ? <>
        <p>Tap <strong>Confirm email</strong> in the latest message to finish setting up your VIP account.</p>
        {invitation?.expiresAt && <small>Your invitation expires {new Date(invitation.expiresAt).toLocaleDateString()}. Resending doesn’t extend the deadline.</small>}
      </> : <p>After choosing a new password, you’ll return here to finish VIP access.</p>}
      <small>Didn’t receive it? Check your spam folder.</small>
      <button type="button" className="vip-primary" disabled={busy || resendSeconds > 0} onClick={resendEmail}>{busy ? "Sending…" : resendSeconds ? `Resend email in ${resendSeconds}s` : "Resend email"}</button>
      <button type="button" data-dancr-action="secondary" disabled={busy} onClick={() => chooseMode("login")}>Sign in instead</button>
      <button type="button" className="vip-text-button" data-dancr-action="tertiary" disabled={busy} onClick={() => { setEmail(""); chooseMode(emailStep); }}>Use a different email</button>
    </section>
    : !session?.accessToken && invitation && mode === "choose" ? <section className="vip-entry-content vip-account-choice">
      <h2>Get VIP access</h2>
      <p>Plan a visit and request dancers at this club.</p>
      <button type="button" className="vip-primary" onClick={() => chooseMode("signup")}>Create VIP account</button>
      <button type="button" onClick={() => chooseMode("login")}>Sign in</button>
      <small>Already a member? Use your MyDancr password.</small>
    </section>
    : !session?.accessToken ? <section className="vip-entry-content vip-auth">{invitation && <h2>{mode === "signup" ? "Confirm your email" : mode === "reset_password" ? "Reset your password" : "Sign in to continue"}</h2>}
      {mode === "reset_password" ? <p>Enter your VIP email. We’ll send you a link to choose a new password.</p>
        : !invitation && <p>Use your invited VIP account.</p>}
      <form onSubmit={authenticate}><label>Email<input type="email" autoComplete="email" placeholder={mode === "signup" ? "you@example.com" : undefined} value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} disabled={busy} /></label>
        {mode === "login" && <PasswordField label="Password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required disabled={busy} />}
        {mode === "signup" && <small>We’ll send you a link to finish creating your account.</small>}
        {mode === "signup" && <label className="vip-terms-consent"><input type="checkbox" checked={signupTermsAccepted} onChange={event => setSignupTermsAccepted(event.target.checked)} required disabled={busy} /><span>I agree to the <Link href={USER_TERMS_HREF} target="_blank" rel="noreferrer">User Terms</Link>. <Link href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</Link></span></label>}
        <button className="vip-primary" data-sign-in-action={mode === "login" || undefined} aria-busy={busy || undefined} disabled={busy} type="submit">{busy ? "Please wait…" : mode === "signup" ? "Send confirmation link" : mode === "reset_password" ? "Send reset link" : "Sign in"}</button>
      </form>
      <div className="vip-auth-help">
        {invitation && mode !== "reset_password" && <button className="vip-text-button" type="button" data-dancr-action="tertiary" disabled={busy} data-step-back="" onClick={() => chooseMode("choose")}>Back to VIP options</button>}
        {mode !== "signup" && <button className="vip-text-button" type="button" data-dancr-action="tertiary" disabled={busy}
          data-step-back={mode === "reset_password" ? "" : undefined}
          onClick={() => chooseMode(mode === "reset_password" ? "login" : "reset_password")}>
          {mode === "reset_password" ? "Back to sign in" : "Forgot password?"}
        </button>}
      </div>
    </section> : !customer ? <section className="vip-entry-content"><h2>Use your invited VIP account</h2><p>You’re signed in to a different account type. Sign out, then use the email that received your VIP invitation.</p></section>
    : token && invitation && setupCheck !== "ready" ? <section className="vip-entry-content vip-auth vip-password-setup">
      {setupCheck === "error" ? <><p role="alert">We couldn’t check your account setup. Please try again.</p><button className="dashboard-retry vip-primary" onClick={() => setSetupAttempt(value => value + 1)}>Try again</button></> : <p role="status">{setupCheck === "opening" ? "Opening your password form…" : "Checking your account setup…"}</p>}
    </section>
    : token && invitation ? <section className="vip-entry-content vip-auth"><h2>Activate your VIP access</h2><p>Signed in as {session.account?.email}.</p><form onSubmit={accept}><label>Name for the guest list<input type="text" value={name} onChange={event => setName(event.target.value)} maxLength={80} autoComplete="name" required disabled={busy} /></label>
      <div className="vip-privacy-copy" id="vip-access-notice">
        {VIP_ACCESS_PARAGRAPHS.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
        <Link href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</Link>
      </div>
      <label className="vip-terms-consent"><input type="checkbox" checked={termsAccepted} onChange={event => setTermsAccepted(event.target.checked)} required disabled={busy} aria-describedby="vip-access-notice" /><span>I’m 18 or older and agree to the <Link href={USER_TERMS_HREF} target="_blank" rel="noreferrer">User Terms</Link> and <Link href={ACCESS_TERMS_HREF} target="_blank" rel="noreferrer">VIP &amp; Table Access Terms</Link>.</span></label>
      <button type="submit" className="vip-primary" disabled={busy || !termsAccepted}>{busy ? "Activating…" : "Activate VIP access"}</button></form><small>{invitation.expiresAt ? `Link expires ${new Date(invitation.expiresAt).toLocaleDateString()}.` : "Available until VIP access is activated, unless revoked or replaced."}</small></section>
    : null}
    </section>
    <footer className="vip-footer"><span>MyDancr VIP</span><Link href="/privacy">Privacy Policy</Link></footer>
  </div></main>;
}
function message(error: unknown) { return error instanceof Error ? error.message : "Something went wrong. Please try again."; }
