"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { readSession, requestCustomerProfileJson } from "@/app/dashboard/dashboard-session";
import type { LoadState } from "@/app/dashboard/dashboard-types";

const Preferences = dynamic(() => import("../dashboard/CustomerDashboardPanels").then(module => module.CustomerPreferencesPanel), {
  loading: () => <p className="dashboard-loading" role="status">Loading notification preferences…</p>,
});

export default function VipNotificationPreferences({ accountId }: { accountId?: string | null }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [profile, setProfile] = useState<LoadState["profile"]>();

  useEffect(() => {
    function revealPreferences() {
      const panel = disclosure.current;
      if (!panel || window.location.hash !== "#" + panel.id) return;
      panel.open = true;
      panel.scrollIntoView({ block: "start" });
    }
    revealPreferences();
    window.addEventListener("hashchange", revealPreferences);
    return () => window.removeEventListener("hashchange", revealPreferences);
  }, []);

  useEffect(() => {
    if (!attempt) return;
    const controller = new AbortController();
    const { signal } = controller;
    void requestCustomerProfileJson({ cache: "no-store", signal, timeoutMs: 15000 }).then(data => {
      if (signal.aborted) return;
      const matches = accountId && data.profile?.userId === accountId && readSession()?.account?.id === accountId;
      setProfile(matches ? data.profile : null);
    }).catch(() => {
      if (!signal.aborted) setProfile(null);
    });
    return () => controller.abort();
  }, [accountId, attempt]);

  // Keep the form mounted on collapse so an in-progress save can finish.
  return <details ref={disclosure} id="vip-notification-preferences" className="dashboard-account-controls vip-notification-preferences" onToggle={event => {
    if (event.currentTarget.open && !attempt) setAttempt(1);
  }}>
    <summary>Notification preferences</summary>
    {attempt > 0 && (profile === undefined ? <p className="dashboard-loading" role="status">Loading notification preferences…</p>
      : profile === null ? <div>
        <p role="alert">Couldn’t load notification preferences.</p>
        <button className="dashboard-retry" type="button" data-dancr-action="secondary" onClick={() => { setProfile(undefined); setAttempt(value => value + 1); }}>Try again</button>
      </div>
      : <Preferences vipMode profile={profile} onProfileChange={setProfile} />)}
  </details>;
}
