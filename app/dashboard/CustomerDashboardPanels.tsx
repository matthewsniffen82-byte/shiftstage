"use client";
import { dashboardBadge, switchDashboardTab } from "../components/dashboard-ui";
import { DancerIdentityBadge } from "../components/DancerIdentityBadge";
import { useDashboardHelpArea } from "../components/dashboard-help-scope";
import { useVisibleAutoRefresh } from "../components/useVisibleAutoRefresh";
import { dancerGridLoading, gridPhotoSources, revealGridPhoto } from "@/src/lib/defer-media-load";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import profileActionFeedback from "@/public/profile-action-feedback";
import { homeDiscoveryHref } from "@/src/lib/dancr/navigation";
import { versionedStaticAssetUrl } from "@/src/lib/dancr/static-asset-cache.mjs";
import { verifiedVenueLogoUrl } from "@/src/lib/dancr/venue-branding";
import { venueOperatingStatus } from "@/src/lib/dancr/venue-operating-status";
import { CUSTOMER_FOLLOW_ALERTS, CUSTOMER_FOLLOW_EMAIL_CONSENT_TEXT, CUSTOMER_EMAIL_CONSENT_VERSION, customerNotificationSettings, type CustomerNotificationKey } from "@/src/lib/dancr/customer-notification-preferences";
import VenueCustomerSharing from "./VenueCustomerSharing";
import { customerPushDeviceEnabled, customerPushSupportMessage, disableCustomerPush, enableCustomerPush, type CustomerNotificationDelivery } from "@/src/lib/dancr/customer-push";
import { CustomerDashboardIcon } from "./CustomerDashboardIdentity";
import { DEVICE_SAVED_DEALS_CHANGED_EVENT, removeDeviceSavedClubDeal } from "@/src/lib/dancr/customer-device-deals";
import { readSession, requestCustomerProfileJson, requestDashboardJson } from "./dashboard-session";
import type { CustomerDancerFollow, CustomerSavedState, SavedDancerSummary, SavedShiftSummary, SavedVenueSummary, CustomerVenueFollow, CustomerGoingSignal, LoadState, SavedImageSummary } from "./dashboard-types";
import { CustomerProfileViewer } from "./CustomerProfileViewer";
import { customerDirectionsHref, customerDancerHref, customerVenueHref, customerInitials } from "./DashboardShared";
import { customerDashboardDestination, type CustomerView, type CustomerSavedFilter } from "./customer-dashboard-view";
import { chooseDiscoveryCity, CUSTOMER_DISCOVERY_CITY_KEY, customerNightSummary } from "@/src/lib/dancr/customer-night";
import { CLUB_PRIVACY_CHANGED_EVENT } from "@/src/lib/dancr/customer-club-privacy";
const customerDashboardCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

function customerFollowedDancerCity(item: CustomerDancerFollow) {
  const dancer = item.dancer;
  return String(dancer?.city || dancer?.nextShift?.venue.city || "").trim() || "City not listed";
}

function groupFollowedDancersByCity(items: CustomerDancerFollow[]) {
  const grouped = new Map<string, { city: string; follows: CustomerDancerFollow[] }>();

  for (const item of items) {
    const city = customerFollowedDancerCity(item);
    const key = city.toLocaleLowerCase("en-US");
    const group = grouped.get(key) || { city, follows: [] };
    group.follows.push(item);
    grouped.set(key, group);
  }

  return Array.from(grouped.values())
    .map((group) => ({
      ...group,
      follows: group.follows.slice().sort((left, right) => customerDashboardCollator.compare(
        String(left.dancer?.stageName || ""),
        String(right.dancer?.stageName || ""),
      )),
    }))
    .sort((left, right) => {
      if (left.city === "City not listed") return 1;
      if (right.city === "City not listed") return -1;
      return customerDashboardCollator.compare(left.city, right.city);
    });
}

function customerFollowedVenueCity(item: CustomerVenueFollow) {
  return String(item.venue?.city || "").trim() || "City not listed";
}

function groupFollowedVenuesByCity(items: CustomerVenueFollow[]) {
  const grouped = new Map<string, { city: string; follows: CustomerVenueFollow[] }>();

  for (const item of items) {
    const city = customerFollowedVenueCity(item);
    const key = city.toLocaleLowerCase("en-US");
    const group = grouped.get(key) || { city, follows: [] };
    group.follows.push(item);
    grouped.set(key, group);
  }

  return Array.from(grouped.values())
    .map((group) => ({
      ...group,
      follows: group.follows.slice().sort((left, right) => customerDashboardCollator.compare(
        String(left.venue?.name || ""),
        String(right.venue?.name || ""),
      )),
    }))
    .sort((left, right) => {
      if (left.city === "City not listed") return 1;
      if (right.city === "City not listed") return -1;
      return customerDashboardCollator.compare(left.city, right.city);
    });
}

export function CustomerDashboardNav({ active, onNavigate, alertCount = 0 }: {
  active: CustomerView;
  onNavigate: (view: CustomerView) => void;
  alertCount?: number;
}) {
  const links = [
    { id: "night", label: "My Night", icon: "customer-going" },
    { id: "saved", label: "Saved", icon: "customer-followed-clubs" },
    { id: "alerts", label: "Alerts", icon: "customer-alerts" },
    { id: "account", label: "Account", icon: "customer-account" },
  ] as const;
  return <nav className="customer-workspace-nav" aria-label="Customer dashboard">
    {links.map(item => <button key={item.id} type="button" aria-current={active === item.id ? "page" : undefined}
      aria-controls={`customer-view-${item.id}`} onClick={() => onNavigate(item.id)}>
      <CustomerDashboardIcon section={item.icon} /><span>{item.label}</span>
      {item.id === "alerts" && alertCount > 0 ? <span className="customer-nav-count" aria-label={`${alertCount} unread alerts`}>{dashboardBadge(alertCount)}</span> : null}
    </button>)}
  </nav>;
}

function CustomerSurface({ id, title, description, count, children }: { id: string; title: string; description?: string; count?: number; children: ReactNode }) {
  return <section className="customer-surface" id={id} tabIndex={-1} aria-labelledby={`${id}-title`}>
    <header className="customer-surface-heading"><div><h2 id={`${id}-title`}>{title}</h2>{description ? <p>{description}</p> : null}</div>{count !== undefined ? <span className="customer-count">{count}</span> : null}</header>
    {children}
  </section>;
}

function CustomerExplore() {
  const [city, setCity] = useState("Las Vegas");
  const [cities, setCities] = useState<Array<{ value: string; label: string }>>([]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/public/cities", { signal: controller.signal }).then(response => response.ok ? response.json() : null).then(data => {
      if (controller.signal.aborted || !Array.isArray(data?.cities)) return;
      const available = data.cities.filter((item: { value?: unknown; label?: unknown }) => typeof item.value === "string" && typeof item.label === "string");
      setCities(available);
      let remembered: string | null = null;
      try { remembered = window.localStorage.getItem(CUSTOMER_DISCOVERY_CITY_KEY); } catch { /* City selection also works without storage. */ }
      setCity(current => chooseDiscoveryCity(available.map((item: { value: string }) => item.value), remembered, current));
    }).catch(() => { /* Discovery links remain available if the city list cannot load. */ });
    return () => controller.abort();
  }, []);
  return <div className="customer-explore">
    <h2>Plan your night</h2>
    {cities.length ? <label><span>City</span><select aria-label="Choose a city" value={city} onChange={event => {
      setCity(event.target.value);
      try { window.localStorage.setItem(CUSTOMER_DISCOVERY_CITY_KEY, event.target.value); } catch { /* Optional device preference. */ }
    }}>{cities.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label> : null}
    <div className="customer-card-actions"><Link href={homeDiscoveryHref("dancers", city)}>Find dancers</Link><Link href={homeDiscoveryHref("venues", city)}>Explore clubs</Link></div>
  </div>;
}

export function CustomerPanel({
  isLoading,
  accountSavedUnavailable,
  onSavedChange,
  saved: confirmedSaved,
  onViewChange,
  initialSection,
  alertsContent,
  accountContent,
  alertCount,
}: {
  initialSection?: string;
  onViewChange?: (view: CustomerView) => void;
  alertsContent?: ReactNode;
  accountContent?: ReactNode;
  alertCount?: number;
  isLoading: boolean;
  accountSavedUnavailable: boolean;
  onSavedChange: (update: (saved: CustomerSavedState) => CustomerSavedState) => void;
  saved?: LoadState["saved"];
}) {
  const [optimisticSavedChange, setOptimisticSavedChange] = useState<((current: CustomerSavedState) => CustomerSavedState) | null>(null);
  const saved = confirmedSaved && optimisticSavedChange ? optimisticSavedChange(confirmedSaved) : confirmedSaved;
  const now = useCustomerMinuteClock();
  const [plansExpanded, setPlansExpanded] = useState(false);
  const initial = customerDashboardDestination("", initialSection);
  const [view, setView] = useState<CustomerView>(initial.view);
  useEffect(() => { onViewChange?.(view); }, [onViewChange, view]);
  const [savedFilter, setSavedFilter] = useState<CustomerSavedFilter>(initial.filter);
  useDashboardHelpArea(view === "saved" ? `customer-saved-${savedFilter}` : `customer-${view}`);
  const [city, setCity] = useState("");
  const workspaceRef = useRef<HTMLDivElement>(null);
  const navigationFrameRef = useRef(0);

  const hasPasses = Boolean(saved?.dealRedemptions?.length);
  function focusDestination(id: string, scroll = false) {
    window.cancelAnimationFrame(navigationFrameRef.current);
    navigationFrameRef.current = window.requestAnimationFrame(() => {
      const target = document.getElementById(id);
      if (!target || !workspaceRef.current?.contains(target)) return;
      let parent: HTMLElement | null = target;
      while (parent && parent !== workspaceRef.current) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
        parent = parent.parentElement;
      }
      if (scroll) target.scrollIntoView({ block: "start" });
      target.focus({ preventScroll: true });
    });
  }
  useEffect(() => {
    const sync = () => {
      const destination = customerDashboardDestination(window.location.hash, initialSection);
      setView(destination.view);
      setSavedFilter(destination.filter);
      if (window.location.hash) focusDestination(window.location.hash.slice(1), true);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => { window.removeEventListener("hashchange", sync); window.cancelAnimationFrame(navigationFrameRef.current); };
  }, [initialSection, isLoading]);

  // Saved passes can arrive after the rest of My Night.
  useEffect(() => {
    if (hasPasses && window.location.hash === "#customer-passes") focusDestination("customer-passes", true);
  }, [hasPasses]);

  function navigate(next: CustomerView) {
    setView(next);
    const savedId = savedFilter === "dancers" ? "customer-followed-dancers" : savedFilter === "clubs" ? "customer-followed-clubs" : "customer-saved-deals";
    window.history.replaceState(null, "", `#${next === "saved" ? savedId : `customer-${next}`}`);
    switchDashboardTab(workspaceRef.current?.querySelector<HTMLElement>(".customer-workspace-nav") ?? null, view, next, `customer-view-${next}`);
  }
  function chooseSaved(next: CustomerSavedFilter) {
    setSavedFilter(next);
    window.history.replaceState(null, "", `#${next === "dancers" ? "customer-followed-dancers" : next === "clubs" ? "customer-followed-clubs" : "customer-saved-deals"}`);
  }
  const [pendingAction, setPendingAction] = useState("");
  const [actionStatus, setActionStatus] = useState("");
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);

  useVisibleAutoRefresh({
    active: !isLoading && (view === "night" || view === "saved"),
    scopeKey: view,
    refresh: async (signal, isCurrent) => {
      if (actionInFlightRef.current) return;
      const version = actionSequenceRef.current;
      const data = await requestDashboardJson("/api/customer/saved", { signal, cache: "no-store", expectedRole: "customer", timeoutMs: 15000 });
      if (!isCurrent() || actionInFlightRef.current || version !== actionSequenceRef.current || !data.saved) return;
      onSavedChange(current => current.follows === confirmedSaved?.follows && current.venueFollows === confirmedSaved?.venueFollows
        && current.goingSignals === confirmedSaved?.goingSignals && current.planEntryDeals === confirmedSaved?.planEntryDeals && current.dealRedemptions === confirmedSaved?.dealRedemptions
        ? { ...current, ...data.saved } : current);
    },
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      profileActionFeedback.clearNotices();
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionAbortRef.current = null;
      actionInFlightRef.current = false;
    };
  }, []);

  function beginCustomerAction(actionKey: string) {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = ++actionSequenceRef.current;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    setPendingAction(actionKey);
    setActionStatus("");
    return { requestId, controller };
  }

  function isCurrentCustomerAction(requestId: number, controller: AbortController) {
    return mountedRef.current && !controller.signal.aborted && requestId === actionSequenceRef.current;
  }

  function finishCustomerAction(requestId: number) {
    if (requestId !== actionSequenceRef.current) return;
    actionAbortRef.current = null;
    actionInFlightRef.current = false;
    if (mountedRef.current) {
      setPendingAction("");
      setOptimisticSavedChange(null);
    }
  }

  async function runCustomerAction(
    actionKey: string,
    path: string,
    body: Record<string, unknown>,
    apply: (current: CustomerSavedState) => CustomerSavedState,
    successMessage: string,
    restore?: () => Promise<void>,
  ) {
    const action = beginCustomerAction(actionKey);
    if (!action) return;
    const isFollow = typeof body.following === "boolean";
    const accountId = readSession()?.account?.id;
    profileActionFeedback.dismiss(actionKey);
    const { requestId, controller } = action;
    setOptimisticSavedChange(() => apply);
    try {
      const result = await requestDashboardJson(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        expectedRole: "customer",
        fallbackMessage: "Unable to update your dashboard.",
        signal: controller.signal,
      });
      if (!isCurrentCustomerAction(requestId, controller)) return;
      if (body.saved === true && (result.persisted !== true || result.saved !== true)) throw new Error("Couldn’t restore this deal.");
      if (isFollow && result.following !== body.following) throw new Error("Could not confirm follow status.");
      onSavedChange(apply);
      if (isFollow) profileActionFeedback.show(undefined, successMessage, true, {
        key: actionKey,
        undo: restore && accountId ? async () => {
          if (!mountedRef.current || accountId !== readSession()?.account?.id || actionInFlightRef.current) throw new Error();
          await restore();
        } : undefined,
      });
      else if (body.saved) profileActionFeedback.toast(successMessage);
      else setActionStatus(successMessage);
      if (path === "/api/customer/venue-follows") window.dispatchEvent(new Event(CLUB_PRIVACY_CHANGED_EVENT));
    } catch (error) {
      if (isCurrentCustomerAction(requestId, controller)) {
        const message = error instanceof Error ? error.message : "Unable to update your dashboard.";
        if (body.saved || body.following === true) profileActionFeedback.toast(message, { tone: "error" });
        else setActionStatus(message);
      }
    } finally {
      finishCustomerAction(requestId);
    }
  }

  function updateVenueFollow(venueId: string, following: boolean) {
    const previous = saved?.venueFollows?.find(item => (item.venueId || item.venue?.id) === venueId);
    return runCustomerAction(
      `venue-${venueId}`,
      "/api/customer/venue-follows",
      { venueId, following, notificationsEnabled: following },
      (current) => ({
        ...current,
        venueFollows: following
          ? (current.venueFollows || []).map((item) => item.venueId === venueId ? { ...item, notificationsEnabled: true } : item)
          : (current.venueFollows || []).filter((item) => item.venueId !== venueId),
      }),
      following ? "Following club." : "Club unfollowed.",
      !following && previous ? () => runCustomerAction(
        `venue-${venueId}`, "/api/customer/venue-follows",
        { venueId, following: true, notificationsEnabled: previous.notificationsEnabled === true },
        current => ({ ...current, venueFollows: [previous, ...(current.venueFollows || []).filter(item => (item.venueId || item.venue?.id) !== venueId)] }),
        "Following club.",
      ) : undefined,
    );
  }

  function unfollowDancer(dancerId: string) {
    const previous = saved?.follows?.find(item => (item.dancerId || item.dancer?.id) === dancerId);
    return runCustomerAction(
      `dancer-${dancerId}`,
      "/api/customer/follows",
      { dancerId, following: false, notificationsEnabled: false },
      (current) => ({
        ...current,
        follows: (current.follows || []).filter((item) => String(item.dancerId || item.dancer?.id || "") !== dancerId),
      }),
      "Dancer unfollowed.",
      previous ? () => runCustomerAction(
        `dancer-${dancerId}`, "/api/customer/follows",
        { dancerId, following: true, notificationsEnabled: previous.notificationsEnabled === true },
        current => ({ ...current, follows: [previous, ...(current.follows || []).filter(item => (item.dancerId || item.dancer?.id) !== dancerId)] }),
        "Following dancer.",
      ) : undefined,
    );
  }

  function cancelGoing(shiftId: string) {
    return runCustomerAction(
      `going-${shiftId}`,
      "/api/customer/going",
      { shiftId, going: false },
      (current) => ({
        ...current,
        goingSignals: (current.goingSignals || []).filter((item) => item.shiftId !== shiftId),
      }),
      "Removed from I’m Going.",
    );
  }

  async function removeSavedDeal(dealId: string) {
    const bookmark = saved?.dealSaves?.find((item) => item.dealId === dealId);
    if (!bookmark) return;
    const accountId = readSession()?.account?.id;
    const action = beginCustomerAction(`deal-${dealId}`);
    if (!action) return;
    const { requestId, controller } = action;
    setOptimisticSavedChange(() => (current: CustomerSavedState) => ({
      ...current,
      dealSaves: (current.dealSaves || []).filter((item) => item.dealId !== dealId),
    }));
    try {
      if (!bookmark.deviceOnly) {
        const result = await requestDashboardJson("/api/customer/deal-saves", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ dealId, saved: false }),
          expectedRole: "customer",
          fallbackMessage: "Unable to remove this saved Club Deal. Please try again.",
          signal: controller.signal,
        });
        if (!isCurrentCustomerAction(requestId, controller)) return;
        if (result.persisted !== true || result.saved !== false) {
          throw new Error("Unable to remove this saved Club Deal from your account. Please try again.");
        }
        onSavedChange((current) => ({
          ...current,
          dealSaves: (current.dealSaves || []).filter((item) => item.dealId !== dealId),
        }));
      }
      let restoreDevice: (() => void) | undefined;
      try {
        restoreDevice = removeDeviceSavedClubDeal(window.localStorage, dealId);
      } catch {
        throw new Error(bookmark.deviceOnly
          ? "Browser storage blocked removing this deal. Allow site storage and try again."
          : "Removed from your account, but the device copy could not be removed. Allow site storage and try again.");
      }
      if (bookmark.deviceOnly) onSavedChange((current) => ({
        ...current,
        dealSaves: (current.dealSaves || []).filter((item) => item.dealId !== dealId),
      }));
      window.dispatchEvent(new Event(DEVICE_SAVED_DEALS_CHANGED_EVENT));
      const restore = (current: CustomerSavedState) => ({
        ...current,
        dealSaves: [bookmark, ...(current.dealSaves || []).filter(item => item.dealId !== dealId)],
      });
      profileActionFeedback.toast("Deal removed", {
        key: `deal-${dealId}`,
        undo: async () => {
          if (!mountedRef.current || !accountId || readSession()?.account?.id !== accountId || actionInFlightRef.current) throw new Error();
          if (bookmark.deviceOnly) {
            if (!restoreDevice) throw new Error();
            restoreDevice();
            onSavedChange(restore);
            window.dispatchEvent(new Event(DEVICE_SAVED_DEALS_CHANGED_EVENT));
            profileActionFeedback.toast("Deal restored");
            return;
          }
          await runCustomerAction(`deal-${dealId}`, "/api/customer/deal-saves", {
            dealId, saved: true, sourceType: bookmark.sourceType, dancerId: bookmark.dancerId,
          }, restore, "Deal restored");
        },
      });
    } catch (error) {
      if (isCurrentCustomerAction(requestId, controller)) setActionStatus(error instanceof Error ? error.message : "Unable to remove this saved Club Deal.");
    } finally {
      finishCustomerAction(requestId);
    }
  }

  async function openDirections(venue: SavedVenueSummary, dancerId?: string | null) {
    const venueId = String(venue.id || "");
    if (!venueId) {
      setActionStatus("Club directions are unavailable.");
      return;
    }
    const action = beginCustomerAction(`directions-${venueId}`);
    if (!action) return;
    const { requestId, controller } = action;
    try {
      await requestDashboardJson("/api/customer/directions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ venueId, dancerIds: dancerId ? [dancerId] : [] }),
        expectedRole: "customer",
        fallbackMessage: "Unable to open directions.",
        signal: controller.signal,
      });
      if (!isCurrentCustomerAction(requestId, controller)) return;
      window.location.assign(customerDirectionsHref(venue));
    } catch (error) {
      if (isCurrentCustomerAction(requestId, controller)) setActionStatus(error instanceof Error ? error.message : "Unable to open directions.");
    } finally {
      finishCustomerAction(requestId);
    }
  }

  const cities = Array.from(new Set([
    ...(saved?.follows || []).map(customerFollowedDancerCity),
    ...(saved?.venueFollows || []).map(customerFollowedVenueCity),
    ...(saved?.dealSaves || []).map(item => item.venue.city || "City not listed"),
  ])).sort(customerDashboardCollator.compare);
  const selectedCity = cities.includes(city) ? city : "";
  const filteredSaved = selectedCity ? {
    ...saved,
    follows: saved?.follows?.filter(item => customerFollowedDancerCity(item) === selectedCity),
    venueFollows: saved?.venueFollows?.filter(item => customerFollowedVenueCity(item) === selectedCity),
    dealSaves: saved?.dealSaves?.filter(item => (item.venue.city || "City not listed") === selectedCity),
  } : saved;
  const workingFollows = (saved?.follows || []).filter(item => item.dancer?.slug && item.dancer.nextShift?.status === "posted" && customerShiftLabel(item.dancer.nextShift) === "Working now");
  const night = customerNightSummary(saved, now);
  const nextShift = night.plans[0]?.shift;
  const wallet = saved?.dealRedemptions?.length
    ? <div id="customer-pass-wallet"><CustomerPassWallet deals={saved.dealRedemptions} /></div>
    : !isLoading && <p id="customer-passes" className="customer-empty-passes" tabIndex={-1}>You don’t have any QR passes yet.</p>;
  const savedKey = savedFilter === "dancers" ? "follows" : savedFilter === "clubs" ? "venueFollows" : "dealSaves";
  const noCityMatches = Boolean(selectedCity && saved?.[savedKey]?.length && !filteredSaved?.[savedKey]?.length);
  return <CustomerProfileViewer saved={confirmedSaved} onSavedChange={onSavedChange}><div className="customer-workspace" ref={workspaceRef}>
    <CustomerDashboardNav active={view} onNavigate={navigate} alertCount={alertCount} />
    {actionStatus ? <p className="customer-action-status" role="status">{actionStatus}</p> : null}
    <section id="customer-view-night" className="customer-view" hidden={view !== "night"} aria-label="My Night" tabIndex={-1}>
      {isLoading ? <p className="customer-loading-state" role="status">Loading your night…</p> : null}
      {!accountSavedUnavailable ? <>
        {night.passes.length ? wallet : null}

        {night.plans.length ? <details className="customer-night-disclosure customer-plans" id="customer-plans-list" open={plansExpanded} onToggle={event => setPlansExpanded(event.currentTarget.open)}>
          <summary><span>Your plans{nextShift && <small className="customer-next-plan">{nextShift.venue.name} · {customerShiftLabel(nextShift)}</small>}</span><span>{night.plans.length}</span></summary>
          <div id="customer-going" className="customer-plans-content" tabIndex={-1}>
            <CustomerNightPanel entryDeals={saved?.planEntryDeals} isLoading={isLoading} onCancelGoing={cancelGoing} onDirections={openDirections} pendingAction={pendingAction} signals={night.plans} />
            <p className="customer-plans-note">I’m Going is a plan, not a confirmed booking.</p>
          </div>
        </details> : null}

        {workingFollows.length ? <CustomerSurface id="customer-working-now" title="Working Now" description="Dancers you follow, checked in now." count={workingFollows.length}>
          <div className="customer-saved-card-grid customer-followed-dancer-grid">{workingFollows.map((item, index) => <FollowedDancerGridCard key={item.dancerId || item.dancer!.id} dancer={item.dancer!} gridIndex={index} onUnfollow={() => void unfollowDancer(String(item.dancerId || item.dancer!.id))} pending={Boolean(pendingAction)} unfollowing={pendingAction === `dancer-${item.dancerId || item.dancer!.id}`} />)}</div>
        </CustomerSurface> : null}
        <CustomerExplore />
        {!night.passes.length ? wallet : null}
      </> : <p className="customer-loading-state">Your night is unavailable. Use Try again above to reload your saved activity.</p>}
    </section>
    <section id="customer-view-saved" className="customer-view" hidden={view !== "saved"} aria-label="Saved" tabIndex={-1}>
      <div className="customer-view-heading"><h2>Saved</h2><p>Dancers and clubs you follow, plus your saved deals.</p></div>
      <div className="customer-saved-toolbar">
        <div className="customer-saved-filters" role="group" aria-label="Saved items">
          {(["dancers", "clubs", "deals"] as const).map((filter, index) => <button type="button" key={filter} aria-pressed={savedFilter === filter} aria-controls={filter === "dancers" ? "customer-followed-dancers" : filter === "clubs" ? "customer-followed-clubs" : "customer-saved-deals"} onClick={() => chooseSaved(filter)}>{["Dancers", "Clubs", "Deals"][index]}<span>{[filteredSaved?.follows?.length, filteredSaved?.venueFollows?.length, filteredSaved?.dealSaves?.length][index] || 0}</span></button>)}
        </div>
        {cities.length > 1 ? <label className="customer-city-filter">City<select value={selectedCity} onChange={event => setCity(event.target.value)}><option value="">All cities</option>{cities.map(value => <option value={value} key={value}>{value}</option>)}</select></label> : null}
      </div>
      {noCityMatches && <div className="customer-empty-state compact"><p>No saved {savedFilter} in {selectedCity}.</p><button type="button" className="account-action-button" onClick={() => setCity("")}>Show all cities</button></div>}
      <div id="customer-followed-dancers" hidden={noCityMatches || savedFilter !== "dancers"} tabIndex={-1}>
        {!accountSavedUnavailable ? <CustomerFollowedDancersPanel isLoading={isLoading} onUnfollowDancer={unfollowDancer} pendingAction={pendingAction} saved={filteredSaved} /> : <p role="status">Your followed dancers could not be loaded. Try again above.</p>}
      </div>
      <div id="customer-followed-clubs" hidden={noCityMatches || savedFilter !== "clubs"} tabIndex={-1}>
        {view === "saved" && savedFilter === "clubs" ? <link rel="stylesheet" href={versionedStaticAssetUrl("/outputs/saved-venue-cards.css")} precedence="saved-clubs" /> : null}
        {!accountSavedUnavailable ? <CustomerFollowedClubsPanel isLoading={isLoading} onDirections={openDirections} onVenueFollowChange={updateVenueFollow} pendingAction={pendingAction} saved={filteredSaved} /> : <p role="status">Clubs you follow could not be loaded. Try again above.</p>}
      </div>
      <div id="customer-saved-deals" hidden={noCityMatches || savedFilter !== "deals"} tabIndex={-1}>
        {isLoading && !saved?.dealSaves?.length ? <p className="customer-loading-state">Loading your saved deals…</p> : <CustomerDealPassPanel onDirections={openDirections} onRemoveSavedDeal={removeSavedDeal} pendingAction={pendingAction} savedDeals={filteredSaved?.dealSaves || []} accountSavedUnavailable={accountSavedUnavailable} />}
      </div>
    </section>
    <section id="customer-view-alerts" className="customer-view" hidden={view !== "alerts"} aria-label="Alerts" tabIndex={-1}>{alertsContent}</section>
    <section id="customer-view-account" className="customer-view" hidden={view !== "account"} aria-label="Account" tabIndex={-1}>{accountContent}</section>
  </div></CustomerProfileViewer>;
}

function CustomerNightPanel({
  entryDeals = {},
  isLoading,
  onCancelGoing,
  onDirections,
  pendingAction,
  signals,
}: {
  entryDeals?: Record<string, string>;
  isLoading: boolean;
  onCancelGoing: (shiftId: string) => void;
  onDirections: (venue: SavedVenueSummary, dancerId?: string | null) => void;
  pendingAction: string;
  signals: CustomerGoingSignal[];
}) {
  const now = useCustomerMinuteClock();
  const [showAllPlans, setShowAllPlans] = useState(false);
  const plans = signals
    .filter((item) => item.shift?.status === "posted" && new Date(item.shift.endsAt).getTime() > now)
    .sort((left, right) => new Date(left.shift?.startsAt || 0).getTime() - new Date(right.shift?.startsAt || 0).getTime());

  const groups = new Map<string, { label: string; venue: SavedVenueSummary; plans: typeof plans }>();
  for (const item of plans) {
    const shift = item.shift!;
    const date = new Date(shift.startsAt);
    let label: string;
    try { label = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric", timeZone: shift.timezone || undefined }).format(date); }
    catch { label = date.toLocaleDateString(); }
    const key = `${label}:${shift.venue.id || shift.venue.slug || shift.venue.name}`;
    const group = groups.get(key) || { label, venue: shift.venue, plans: [] };
    group.plans.push(item);
    groups.set(key, group);
  }
  const outings = Array.from(groups.entries());
  return <div className="customer-night-panel" tabIndex={-1}>
    <div className="customer-night-list" id="customer-plan-groups">
      {(showAllPlans ? outings : outings.slice(0, 1)).map(([key, group]) => <section className="customer-plan-group" key={key}>
        <header>
          <div className="customer-plan-location"><span>{group.label}</span><h3>{group.venue.name || "Club"}</h3><small>{[group.venue.city, group.venue.state].filter(Boolean).join(", ")}</small></div>
          {group.venue.id && entryDeals[group.venue.id] ? <div className="customer-card-actions customer-plan-entry"><Link className="free-entry-cta" href={`/deals/transportation/${encodeURIComponent(entryDeals[group.venue.id])}?sourceType=club_page`} aria-label={`Free Entry at ${group.venue.name || "this club"}`}><span className="free-entry-label">Free Entry</span><span className="free-entry-cue" aria-hidden="true">›</span></Link></div> : null}
        </header>
        {group.plans.map(item => {
          const shift = item.shift!, dancer = shift.dancer, venue = shift.venue;
          const shiftLabel = customerShiftLabel(shift);
          const portrait = <SavedCardImage image={dancer} fallback={customerInitials(String(dancer.stageName || "Dancer"))} sizes="72px" />;
          return <article className="customer-night-card" key={item.shiftId} data-public-dancer-id={dancer.id}>
            <div className="customer-night-identity">
              {dancer.slug ? <Link className="customer-night-portrait" href={customerDancerHref(dancer)} prefetch={false} data-profile-id={dancer.id} data-profile-name={dancer.stageName}
                data-profile-city={dancer.city} data-profile-working={shiftLabel === "Working now"} data-profile-venue={venue.name}
                aria-label={`Open ${dancer.stageName || "dancer"} profile`}>{portrait}</Link> : <div className="customer-night-portrait">{portrait}</div>}
              <div className="customer-night-copy"><h3>{dancer.stageName || "Dancer"}</h3><p className="customer-night-date" data-working={shiftLabel === "Working now" || undefined}>{shiftLabel}</p></div>
            </div>
            <div className="customer-night-controls"><div className="customer-card-actions customer-night-actions">
              {dancer.slug ? <Link href={customerDancerHref(dancer)} prefetch={false} data-profile-id={dancer.id} data-profile-name={dancer.stageName}
                data-profile-city={dancer.city} data-profile-working={shiftLabel === "Working now"} data-profile-venue={venue.name}>View profile</Link> : null}
              <CustomerDirectionsButton dancerId={dancer.id} onDirections={onDirections} pending={Boolean(pendingAction)} venue={venue} />
            </div><details className="customer-card-menu" data-compact-menu name="customer-card-options"><summary className="dashboard-menu-trigger" aria-label={`Manage plan for ${dancer.stageName || "dancer"}`}><span className="dashboard-menu-dots" aria-hidden="true">•••</span></summary><div>
              {venue.slug ? <Link href={customerVenueHref(venue)}>Club page</Link> : null}
              <button className="customer-plan-cancel" type="button" disabled={Boolean(pendingAction)} aria-busy={pendingAction === `going-${item.shiftId}` || undefined} onClick={() => void onCancelGoing(item.shiftId)}>{pendingAction === `going-${item.shiftId}` ? "Cancelling…" : "Cancel Going"}</button>
            </div></details></div>
          </article>;
        })}
      </section>)}
      {!plans.length && !isLoading ? <div className="customer-empty-state"><strong>No plans yet</strong><p>Choose I’m Going on a dancer’s next shift to keep the date, club, and directions here.</p><Link href={homeDiscoveryHref("dancers")}>Find dancers</Link></div> : null}
      {isLoading ? <div className="customer-loading-state">Loading your plans…</div> : null}
    </div>
    {outings.length > 1 ? <div className="customer-card-actions customer-plans-expand"><button type="button" aria-expanded={showAllPlans} aria-controls="customer-plan-groups" onClick={() => setShowAllPlans(value => !value)}>{showAllPlans ? "Show fewer plans" : "Show all plans"}</button></div> : null}
  </div>;
}

function CustomerFollowedDancersPanel({
  isLoading,
  onUnfollowDancer,
  pendingAction,
  saved,
}: {
  isLoading: boolean;
  onUnfollowDancer: (dancerId: string) => void;
  pendingAction: string;
  saved?: LoadState["saved"];
}) {
  const followedDancers = saved?.follows || [];
  const loading = isLoading ? <div className="customer-loading-state">Loading followed dancers…</div> : null;
  if (!followedDancers.length) {
    return (
      <div className="customer-saved-panel" tabIndex={-1}>
        {loading ?? <CustomerSavedEmpty label="No followed dancers yet" href={homeDiscoveryHref("dancers")} cta="Browse dancers" />}
      </div>
    );
  }
  const followedDancerCityGroups = groupFollowedDancersByCity(followedDancers);
  let gridIndex = 0;

  return (
    <>
      <div className="customer-followed-city-list">
        {followedDancerCityGroups.map(group => (
          <section className="customer-followed-city-group" key={group.city}>
            <div className="customer-followed-city-heading">
              <h3>{group.city}</h3>
              <span>{group.follows.length} {group.follows.length === 1 ? "dancer" : "dancers"}</span>
            </div>
            <div className="customer-saved-card-grid customer-followed-dancer-grid">
              {group.follows.map(item => {
                const dancer = item.dancer;
                const dancerId = String(item.dancerId || dancer?.id || "");
                if (!dancerId) return null;
                if (!dancer?.slug || !dancer.stageName) return (
                  <article className="customer-unavailable-follow" key={dancerId}>
                    <div><strong>Unavailable dancer</strong><p>Your follow is saved. This profile is currently unavailable.</p></div>
                    <button data-follow-control="text" type="button" disabled={Boolean(pendingAction)} onClick={() => void onUnfollowDancer(dancerId)}>
                      {pendingAction === `dancer-${dancerId}` ? "Unfollowing…" : "Unfollow"}
                    </button>
                  </article>
                );
                return (
                  <FollowedDancerGridCard
                    dancer={dancer}
                    key={dancerId}
                    gridIndex={gridIndex++}
                    onUnfollow={() => void onUnfollowDancer(dancerId)}
                    pending={Boolean(pendingAction)}
                    unfollowing={pendingAction === `dancer-${dancerId}`}
                  />
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {loading}
    </>
  );
}

function CustomerFollowedClubsPanel({
  isLoading,
  onDirections,
  onVenueFollowChange,
  pendingAction,
  saved,
}: {
  isLoading: boolean;
  onDirections: (venue: SavedVenueSummary, dancerId?: string | null) => void;
  onVenueFollowChange: (venueId: string, following: boolean) => void;
  pendingAction: string;
  saved?: LoadState["saved"];
}) {
  const followedVenues = saved?.venueFollows || [];
  const loading = isLoading ? <div className="customer-loading-state">Loading clubs you follow…</div> : null;
  if (!followedVenues.length) {
    return (
      <div className="customer-saved-panel" tabIndex={-1}>
        {loading ?? <CustomerSavedEmpty label="You’re not following any clubs yet" href={homeDiscoveryHref("venues")} cta="Browse clubs" />}
      </div>
    );
  }

  // The public scroll cards supply their own surface and need the full page width.
  const followedVenueCityGroups = groupFollowedVenuesByCity(followedVenues);

  return (
    <>
      <div className="customer-followed-city-list">
        {followedVenueCityGroups.map((group, groupIndex) => (
          <section className="customer-followed-city-group" key={group.city}>
            <div className="customer-followed-city-heading">
              <h3>{group.city}</h3>
              <span>{group.follows.length} {group.follows.length === 1 ? "club" : "clubs"}</span>
            </div>
            <div className="home-discovery-feed home-venue-discovery-feed" data-venue-scroll-feed>
              {group.follows.map((item, index) => {
                const venue = item.venue;
                const venueId = String(item.venueId || venue?.id || "");
                if (!venue?.slug || !venue.name || !venueId) return null;
                return (
                  <SavedVenueCard
                    key={venueId}
                    eagerLineup={groupIndex === 0 && index < 2}
                    venueId={venueId}
                    entryDealId={saved?.clubEntryDeals?.[venueId]}
                    onDirections={onDirections}
                    onUnfollow={() => void onVenueFollowChange(venueId, false)}
                    pending={Boolean(pendingAction)}
                    removing={pendingAction === `venue-${venueId}`}
                    venue={venue}
                  />
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {loading}
    </>
  );
}

function FollowedDancerGridCard({
  dancer,
  gridIndex,
  onUnfollow,
  pending,
  unfollowing,
}: {
  dancer: SavedDancerSummary;
  gridIndex: number;
  onUnfollow: () => void;
  pending: boolean;
  unfollowing: boolean;
}) {
  const shift = dancer.nextShift;
  const isWorkingNow = shift?.status === "posted" && customerShiftLabel(shift) === "Working now";
  const venue = isWorkingNow ? shift.venue.name?.trim() : undefined;
  const dancerName = String(dancer.stageName || "Dancer");

  return (
    <article className={`customer-followed-dancer-card home-dancer-grid-card is-compact-directory ${isWorkingNow ? "is-now" : "is-open"}`}
      data-public-dancer-id={dancer.id} aria-label={`${dancerName}, ${isWorkingNow ? "Working now" : "Not working now"}`}>
      <Link
        aria-label={`Open ${dancerName} profile`}
        className="customer-followed-dancer-tile"
        href={customerDancerHref(dancer)} prefetch={false} data-profile-id={dancer.id} data-profile-name={dancer.stageName}
        data-profile-city={dancer.city} data-profile-working={isWorkingNow} data-profile-venue={venue}
      >
        <SavedCardImage
          image={dancer}
          fallback={dancerName.trim().charAt(0)}
          gridIndex={gridIndex}
          sizes="(max-width: 720px) calc((100vw - 20px) / 3), (max-width: 1280px) calc((100vw - 64px) / 3), 390px"
        />
      </Link>
      <span className="home-dancer-grid-copy">
        <strong className="home-dancer-grid-name">
          {isWorkingNow && <span className="home-dancer-grid-availability" role="img" aria-label="Working now" title="Working now" />}
          <span className="home-dancer-grid-name-text">{dancerName}</span>
          <DancerIdentityBadge verified={dancer.identityVerified} compact />
        </strong>
        {venue && venue.toLowerCase() !== "venue pending" && (
          <span className="home-dancer-grid-venue">
            <span className="venue-dot" data-action-icon="pin" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none"><path d="M12 21s6-5.3 6-11a6 6 0 0 0-12 0c0 5.7 6 11 6 11Z" /><circle cx="12" cy="10" r="2.2" /></svg>
            </span>
            <span>{venue}</span>
          </span>
        )}
      </span>
      <button className="feed-card-action home-dancer-grid-quick-follow is-active" type="button"
        data-feed-action="follow" data-icon-only-action="true" data-profile={dancer.id}
        aria-label={`Unfollow ${dancerName}`} title={`Unfollow ${dancerName}`} aria-pressed={!unfollowing}
        aria-busy={unfollowing || undefined} disabled={pending} onClick={onUnfollow}>
        <span className="action-icon action-icon-check" data-action-icon="check" aria-hidden="true">
          <VenueCardIcon icon="check" />
        </span>
      </button>
    </article>
  );
}

function SavedVenueCard({
  eagerLineup,
  venueId,
  entryDealId,
  onDirections,
  onUnfollow,
  pending,
  removing,
  venue,
}: {
  eagerLineup: boolean;
  venueId: string;
  entryDealId?: string;
  onDirections: (venue: SavedVenueSummary) => void;
  onUnfollow: () => void;
  pending: boolean;
  removing: boolean;
  venue: SavedVenueSummary;
}) {
  const status = venueOperatingStatus(venue);
  const hoursLabel = status.cardHoursLabel;
  const count = venue.activity?.workingNowCount;
  const dancers = venue.activity?.workingDancers || [];
  const visibleDancers = dancers.slice(0, 5);
  const entryClass = "feed-card-action home-card-qr-rail-action home-venue-discovery-rail-qr venue-card-primary-action venue-card-deals-action free-entry-cta";
  return (<>
    <article data-venue-brand={venue.slug} className={`venue home-discovery-feed-slide home-venue-discovery-slide club-brand-card${count ? " has-live-lineup" : ""}`} aria-label={venue.name || "Club"} onClick={event => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest('a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [contenteditable]')) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
      window.location.assign(customerVenueHref(venue));
    }}>
      <div className="club-card-status club-operating-status" data-operating-state={status.state}>
        <strong>{status.cardLabel}</strong>
        {hoursLabel ? <span aria-label="Opening hours">· {hoursLabel}</span> : null}
      </div>
      <Link className="club-brand-visual venue-card-link" href={customerVenueHref(venue)} prefetch={false} data-venue-visual-source="logo" aria-label={`Open ${venue.name}'s full club profile`}>
        <SavedVenueLogo venue={venue} />
      </Link>
      <div className="club-card-information">
      <div className="club-card-copy">
        <h3 className="club-brand-name">{venue.name}</h3>
        <span className="club-brand-location">{[venue.city, venue.state].filter(Boolean).join(", ") || "Location unavailable"}</span>
      <div className="club-card-lineup">
        {count ? <span className="home-venue-discovery-lineup club-lineup" role="group" aria-label={`${count} ${count === 1 ? "dancer" : "dancers"} working now`}>
          <span className="club-lineup-label" aria-hidden="true"><strong>{count}</strong><span>now</span></span>
          <span className="club-lineup-avatars">{visibleDancers.map(dancer => <Link key={dancer.id} className="home-venue-discovery-lineup-avatar venue-lineup-profile" href={customerDancerHref(dancer)} prefetch={false} data-profile-id={dancer.id} data-profile-name={dancer.stageName}
            data-profile-city={dancer.city} data-profile-working="true" data-profile-venue={venue.name} data-dancer-avatar data-working-now="true" aria-label={`Open ${dancer.stageName}, working now`}>
            <span data-dancer-avatar-border aria-hidden="true">
              {dancer.imageUrl ? <img className="venue-lineup-avatar-photo" src={dancer.imageUrl} srcSet={dancer.imageSrcSet || undefined} sizes="32px" width={64} height={64} style={{ objectPosition: `${dancer.imageFocalX ?? 50}% ${dancer.imageFocalY ?? 50}%` }} alt="" loading={eagerLineup ? "eager" : "lazy"} fetchPriority={eagerLineup ? "high" : "auto"} decoding="async" data-image-state="loading" onLoad={event => { event.currentTarget.dataset.imageState = "ready"; }} onError={event => { event.currentTarget.dataset.imageState = "error"; }} /> : null}
              <span className="venue-lineup-avatar-initial">{customerInitials(dancer.stageName || "Dancer")}</span>
            </span><span data-working-now-indicator aria-hidden="true">NOW</span>
          </Link>)}</span>
        </span> : <span className="home-venue-discovery-lineup club-lineup is-empty"><span className="venue-lineup-empty-text">{count === 0 ? "No dancers checked in" : "Dancer counts unavailable"}</span></span>}
      </div>
      </div>
      <div className="club-card-entry venue-card-primary-actions" aria-label={`${venue.name} primary actions`}>
        {entryDealId ? <button className={`${entryClass} is-available`} type="button" onClick={() => window.location.assign(`/deals/transportation/${encodeURIComponent(entryDealId)}?sourceType=club_page`)} aria-label={`Free Entry at ${venue.name || "this club"}`}><span className="free-entry-label">Free Entry</span><span className="free-entry-cue" aria-hidden="true">›</span></button> : <button className={`${entryClass} is-unavailable`} type="button" disabled title="Free Entry is currently unavailable" aria-label={`Free Entry unavailable at ${venue.name || "this club"}`}><span className="free-entry-label">Free Entry</span><span className="free-entry-cue" aria-hidden="true">›</span></button>}
      </div>
      </div>
      <div className="club-secondary-actions venue-card-secondary-actions" aria-label={`${venue.name} secondary actions`}>
        <button className="home-discovery-feed-directions venue-directions-btn venue-card-secondary-action venue-card-directions-action" type="button" disabled={pending} onClick={() => onDirections(venue)} aria-label={`Directions to ${venue.name}`}><span className="action-icon" data-action-icon="pin" aria-hidden="true"><VenueCardIcon icon="pin" /></span><span>Directions</span></button>
        <Link className="feed-card-action home-venue-discovery-profile-action venue-card-secondary-action venue-card-page-action" href={customerVenueHref(venue)} prefetch={false} aria-label={`Open ${venue.name}'s full club profile`} title="Club homepage"><span className="action-icon" data-action-icon="clubProfile" aria-hidden="true"><VenueCardIcon icon="club" /></span><span>Club Page</span></Link>
        <button className="feed-card-action venue-card-secondary-action venue-card-favorite-action is-active" type="button" data-venue-follow={venue.id} aria-label={`Unfollow ${venue.name || "club"}`} aria-pressed={!removing} aria-busy={removing || undefined} disabled={pending} onClick={onUnfollow}><span className="action-icon" data-action-icon={removing ? "clubPlus" : "clubCheck"} aria-hidden="true"><VenueCardIcon icon={removing ? "clubPlus" : "clubCheck"} /></span><span>{removing ? "Unfollowing…" : "Following"}</span></button>
        <SavedVenueShareButton venue={venue} />
      </div>
    </article>
    {venue.name ? <VenueCustomerSharing venueId={venueId} venueName={venue.name} disabled={pending} /> : null}
  </>);
}

function SavedVenueShareButton({ venue }: { venue: SavedVenueSummary }) {
  const busy = useRef(false);
  const [state, setState] = useState("idle");
  useEffect(() => {
    if (state !== "shared" && state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [state]);
  const label = state === "sharing" ? "Sharing club profile" : state === "shared" ? "Club profile shared" : state === "copied" ? "Club link copied" : state === "error" ? "Sharing unavailable. Try again." : `Share ${venue.name || "club"} club profile`;
  async function share() {
    if (busy.current) return;
    busy.current = true;
    setState("sharing");
    try {
      const url = new URL(customerVenueHref(venue), window.location.origin).toString();
      if (navigator.share) {
        await navigator.share({ title: `${venue.name} on MyDancr`, text: `See ${venue.name} on MyDancr.`, url });
        setState("shared");
      } else {
        await navigator.clipboard.writeText(url);
        setState("copied");
      }
    } catch (error) {
      setState(error instanceof Error && error.name === "AbortError" ? "idle" : "error");
    } finally {
      busy.current = false;
    }
  }
  const button = <button className="feed-card-action venue-card-secondary-action venue-detail-share" type="button" aria-label={label} title={label} aria-live="polite" aria-busy={state === "sharing"} disabled={state === "sharing"} onClick={() => void share()}><span className="action-icon" data-action-icon={state === "shared" || state === "copied" ? "check" : "share"} aria-hidden="true"><VenueCardIcon icon={state === "shared" || state === "copied" ? "check" : "share"} /></span><span>{state === "error" ? "Retry share" : "Share"}</span></button>;
  return state === "error" ? <>{button}<small role="status">Unable to share. Open Club Page and copy its address.</small></> : button;
}

function SavedVenueLogo({ venue }: { venue: SavedVenueSummary }) {
  const logoUrl = venue.logoImageUrl || verifiedVenueLogoUrl(venue.slug);
  const [failedUrl, setFailedUrl] = useState("");
  if (!logoUrl || failedUrl === logoUrl) {
    return <span className="club-logo-fallback">{customerInitials(venue.name || "Club")}</span>;
  }
  return <span className="home-venue-discovery-logo-shell club-logo-shell"><img className="home-venue-discovery-logo" data-club-logo-fit="artwork" src={logoUrl} srcSet={venue.logoImageSrcSet || undefined} sizes="(max-width: 720px) 82vw, 620px" width={venue.logoImageWidth || 340} height={venue.logoImageHeight || 380} alt={`${venue.name || "Club"} logo`} loading="lazy" decoding="async" onError={() => setFailedUrl(logoUrl)} /></span>;
}

function VenueCardIcon({ icon }: { icon: "club" | "share" | "pin" | "clock" | "check" | "clubCheck" | "clubPlus" }) {
  return <svg data-action-icon={icon === "pin" ? "pin" : undefined} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icon === "clubPlus" ? <path d="M3 20V7l5-3 5 3v13H3ZM6 20v-6h4v6M19 13v8M15 17h8" /> : icon === "club" ? <path d="M5 20V9l7-4 7 4v11M9 20v-6h6v6" /> : icon === "share" ? <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4" /></> : (icon === "clubCheck" || icon === "check") ? <path d="m5 12 4.2 4.2L19 6.5" /> : icon === "clock" ? <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5l3.2 2" /></> : <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>}</svg>;
}

function CustomerDirectionsButton({
  dancerId,
  iconOnly = false,
  onDirections,
  pending,
  venue,
}: {
  dancerId?: string | null;
  iconOnly?: boolean;
  onDirections: (venue: SavedVenueSummary, dancerId?: string | null) => void;
  pending: boolean;
  venue: SavedVenueSummary;
}) {
  return (
    <button
      aria-label={iconOnly ? `Directions to ${venue.name || "club"}` : "Directions"}
      title={iconOnly ? `Directions to ${venue.name || "club"}` : undefined}
      disabled={pending}
      onClick={() => void onDirections(venue, dancerId)}
      type="button"
    >
      {iconOnly ? <VenueCardIcon icon="pin" /> : "Directions"}
    </button>
  );
}

function SavedCardImage({
  image,
  fallback,
  gridIndex,
  sizes = "(max-width: 860px) calc(100vw - 72px), (max-width: 1200px) 30vw, 340px",
}: {
  image: SavedImageSummary;
  fallback: string;
  gridIndex?: number;
  sizes?: string;
}) {
  if (image.imageUrl) {
    const { priority, lazy } = dancerGridLoading(gridIndex ?? Infinity);
    const deferred = gridIndex !== undefined && lazy;
    return (
      <img
        className="customer-saved-card-image"
        key={`${image.imageUrl}:${deferred}`}
        ref={revealGridPhoto}
        decoding="async"
        loading={lazy ? "lazy" : "eager"}
        fetchPriority={priority ? "high" : "auto"}
        {...gridPhotoSources(image.imageUrl, image.imageSrcSet || undefined, deferred)}
        sizes={sizes}
        width={image.imageWidth || undefined}
        height={image.imageHeight || undefined}
        alt=""
      />
    );
  }
  return <span className="customer-saved-card-image fallback" aria-hidden="true">{fallback}</span>;
}

function CustomerSavedEmpty({ cta, href, label }: { cta: string; href: string; label: string }) {
  return (
    <div className="customer-empty-state compact">
      <strong>{label}</strong>
      <Link href={href}>{cta}</Link>
    </div>
  );
}

function CustomerDealPassPanel({
  accountSavedUnavailable,
  onDirections,
  onRemoveSavedDeal,
  pendingAction,
  savedDeals,
}: {
  accountSavedUnavailable: boolean;
  onDirections: (venue: SavedVenueSummary) => void;
  onRemoveSavedDeal: (dealId: string) => void;
  pendingAction: string;
  savedDeals: NonNullable<NonNullable<LoadState["saved"]>["dealSaves"]>;
}) {
  const [visibleDeals, setVisibleDeals] = useState(20);
  return (
    <article className="info-panel saved-deal-panel" tabIndex={-1}>
      <div className="saved-deal-head">
        <div>
          <span>Saved for later</span>
          <h2>Saved Club Deals</h2>
        </div>
        <strong>{savedDeals.length}</strong>
      </div>
      {savedDeals.length > 0 ? <p className="saved-deal-privacy-note">Saved deals are private bookmarks. Saving does not reserve, select, or redeem an offer.</p> : null}
      <div className="saved-deal-list saved-deal-bookmarks">
        {savedDeals.slice(0, visibleDeals).map((item) => (
          <article className={`saved-deal-item saved-deal-bookmark${item.deviceOnly || item.deal.isActive ? "" : " unavailable"}`} key={item.dealId}>
            <div className="saved-deal-heading">
              <span className="saved-deal-icon" aria-hidden="true"><CustomerDashboardIcon section="customer-saved-deals" /></span>
              <div className="saved-deal-copy">
                <span className="saved-deal-venue">{item.venue.name || "Club"}</span>
                <strong>{item.deal.title || "Club Deal"}</strong>
                <small className="saved-deal-availability">{item.deviceOnly ? "Saved on this device" : savedClubDealAvailability(item.deal)}</small>
              </div>
            </div>
            <details className="customer-card-menu" data-compact-menu name="customer-card-options"><summary className="dashboard-menu-trigger" aria-label={`Manage saved deal ${item.deal.title || "Club Deal"}`}><span className="dashboard-menu-dots" aria-hidden="true">•••</span></summary><div><button
              className="customer-text-action"
              type="button"
              disabled={Boolean(pendingAction)}
              onClick={() => void onRemoveSavedDeal(item.dealId)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" /></svg>
              Remove
            </button></div></details>
            <div className="customer-card-actions saved-deal-actions">
              <Link className="saved-deal-view" href={`/deals/transportation/${encodeURIComponent(item.dealId)}`}><span>View deal</span><span aria-hidden="true">›</span></Link>
              <CustomerDirectionsButton iconOnly onDirections={onDirections} pending={Boolean(pendingAction)} venue={item.venue} />
            </div>
          </article>
        ))}
        {visibleDeals < savedDeals.length && <button type="button" onClick={() => setVisibleDeals(count => count + 20)}>Show more saved deals</button>}
        {accountSavedUnavailable ? <p role="status">Account saves could not be loaded. Any deals saved on this device are shown here. Try loading your saved activity again above.</p> : null}
        {!savedDeals.length && !accountSavedUnavailable ? (
          <div className="customer-empty-state compact">
            <CustomerDashboardIcon section="customer-saved-deals" />
            <strong>No saved Club Deals yet</strong>
            <p>Save offers from club or dancer profiles for later.</p>
            <Link href={homeDiscoveryHref("venues")}>Browse Club Deals</Link>
          </div>
        ) : null}
      </div>

    </article>
  );
}

function CustomerPassWallet({ deals }: { deals: NonNullable<CustomerSavedState["dealRedemptions"]> }) {
  const now = useCustomerMinuteClock();
  const activeDeals = deals
    .filter((item) => item.status === "generated" && new Date(item.expiresAt).getTime() > now)
    .sort((left, right) => new Date(left.expiresAt).getTime() - new Date(right.expiresAt).getTime());
  const pastDeals = deals
    .filter((item) => !activeDeals.some((active) => active.id === item.id))
    .sort((left, right) => new Date(right.generatedAt).getTime() - new Date(left.generatedAt).getTime());
  const history = pastDeals.length ? <details className="past-deal-history" id={!activeDeals.length ? "customer-passes" : undefined} tabIndex={-1}><summary>Past passes <span>{pastDeals.length}</span></summary><div>{pastDeals.map(item => <Link className="customer-past-pass" key={item.id} href={`/deals/pass/${encodeURIComponent(item.redemptionToken)}`}><span><strong>{item.deal?.title || "Club Deal"}</strong><small>{item.venue?.name || "Club"}</small></span><span>{dealPassStatus(item.status, new Date(item.expiresAt).getTime() <= now)}</span></Link>)}</div></details> : null;
  if (!activeDeals.length) return history;
  return <CustomerSurface id="customer-passes" title="My QR passes" description="Your saved admission QR codes." count={activeDeals.length}>
    <div className="customer-pass-list">
      {activeDeals.map(item => <Link className="customer-pass-card" href={`/deals/pass/${encodeURIComponent(item.redemptionToken)}`} key={item.id}>
        <div className="customer-pass-icon"><CustomerDashboardIcon section="customer-saved-deals" /></div>
        <div className="customer-pass-copy"><span className="eyebrow">Ready to show</span><h3>{item.venue?.name || "Club"}</h3><p>{item.deal?.title || "Admission pass"}</p><time dateTime={item.expiresAt}>{dealExpiryLabel(item.expiresAt, now)}</time></div>
        <span className="customer-pass-cta">Show QR <span aria-hidden="true">↗</span></span>
      </Link>)}

    </div>
    {activeDeals.length ? <details className="customer-pass-help"><summary>Using your QR pass</summary><p>Tap Show QR to open your pass. Choose Save to phone to keep an image for the door. Club staff verifies your arrival method and scans the QR to confirm one admission.</p></details> : null}
    {history}
  </CustomerSurface>;
}

function savedClubDealAvailability(deal: {
  isActive: boolean;
  validDays?: string[] | null;
  validStartTime?: string | null;
  validEndTime?: string | null;
}) {
  if (!deal.isActive) return "No longer available";
  const days = (deal.validDays || []).map((day) => String(day).slice(0, 3)).filter(Boolean).join(", ");
  const start = formatSavedDealTime(deal.validStartTime);
  const end = formatSavedDealTime(deal.validEndTime);
  if (days && start && end) return `${days} · ${start}–${end}`;
  if (days) return `Valid ${days}`;
  if (start && end) return `${start}–${end}`;
  return "Active Club Deal";
}

function formatSavedDealTime(value?: string | null) {
  if (!value) return "";
  const [hourValue, minuteValue] = value.split(":");
  const hour = Number(hourValue);
  const minute = Number(minuteValue || 0);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return "";
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 || 12;
  return `${displayHour}${minute ? `:${String(minute).padStart(2, "0")}` : ""} ${suffix}`;
}

function dealPassStatus(status: string, expired: boolean) {
  if (status === "redeemed") return "Redeemed";
  if (status === "voided") return "Ended";
  if (status === "expired" || expired) return "Expired";
  return "Ready";
}

function useCustomerMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function dealExpiryLabel(expiresAt: string, now: number) {
  const remainingMinutes = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 60_000));
  if (remainingMinutes < 60) return `Expires in ${remainingMinutes} min`;
  const hours = Math.floor(remainingMinutes / 60);
  const minutes = remainingMinutes % 60;
  if (hours < 24) return `Expires in ${hours}h${minutes ? ` ${minutes}m` : ""}`;
  const days = Math.ceil(hours / 24);
  return `Expires in ${days} day${days === 1 ? "" : "s"}`;
}

function customerShiftLabel(shift: Pick<SavedShiftSummary, "startsAt" | "endsAt" | "timezone" | "checkedInAt" | "checkedOutAt">) {
  const now = Date.now();
  const startsAt = new Date(shift.startsAt).getTime();
  const endsAt = new Date(shift.endsAt).getTime();
  if (shift.checkedInAt && !shift.checkedOutAt && startsAt <= now && endsAt > now) return "Working now";
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: shift.timezone || undefined,
    }).format(new Date(shift.startsAt));
  } catch {
    return new Date(shift.startsAt).toLocaleString();
  }
}

export function CustomerPreferencesPanel({
  onProfileChange,
  profile,
  vipMode = false,
}: {
  onProfileChange?: (profile: Record<string, unknown> | null | undefined) => void;
  profile?: LoadState["profile"];
  vipMode?: boolean;
}) {
  const [settings, setSettings] = useState(() => customerNotificationSettings(profile?.notificationSettings));
  const [status, setStatus] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [savingKey, setSavingKey] = useState("");
  const [savedKey, setSavedKey] = useState("");
  const [feedbackState, setFeedbackState] = useState<"idle" | "success" | "error">("idle");
  const [pushDeviceEnabled, setPushDeviceEnabled] = useState(false);
  const [pushSupportMessage, setPushSupportMessage] = useState("");
  const delivery = (profile?.notificationDelivery || {}) as CustomerNotificationDelivery;
  const userId = String(profile?.userId || "");
  useEffect(() => {
    let active = true;
    const sync = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.userId !== userId || readSession()?.account?.id !== userId) return;
      void customerPushDeviceEnabled(userId).then(enabled => {
        if (active && readSession()?.account?.id === userId) setPushDeviceEnabled(enabled);
      });
      if (detail.profile) {
        setSettings(customerNotificationSettings(detail.profile.notificationSettings));
        onProfileChange?.(detail.profile);
      }
    };
    window.addEventListener("mydancr:push-changed", sync);
    return () => { active = false; window.removeEventListener("mydancr:push-changed", sync); };
  }, [userId, onProfileChange]);
  const mountedRef = useRef(false);
  const actionSequenceRef = useRef(0);
  const actionAbortRef = useRef<AbortController | null>(null);
  const actionInFlightRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      actionSequenceRef.current += 1;
      actionAbortRef.current?.abort();
      actionAbortRef.current = null;
      actionInFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    setSettings(customerNotificationSettings(profile?.notificationSettings));
  }, [profile]);

  useEffect(() => {
    let active = true;
    const refreshDevice = () => {
      setPushSupportMessage(customerPushSupportMessage());
      void customerPushDeviceEnabled(userId).then(enabled => { if (active) setPushDeviceEnabled(enabled); });
    };
    refreshDevice();
    window.addEventListener("focus", refreshDevice);
    return () => { active = false; window.removeEventListener("focus", refreshDevice); };
  }, [userId]);

  function beginPreferencesAction() {
    if (!mountedRef.current || actionInFlightRef.current) return null;
    actionInFlightRef.current = true;
    const requestId = ++actionSequenceRef.current;
    actionAbortRef.current?.abort();
    const controller = new AbortController();
    actionAbortRef.current = controller;
    return { requestId, controller };
  }

  function isCurrentPreferencesAction(requestId: number, controller: AbortController) {
    return mountedRef.current && !controller.signal.aborted && requestId === actionSequenceRef.current;
  }

  function finishPreferencesAction(requestId: number) {
    if (requestId !== actionSequenceRef.current) return false;
    actionAbortRef.current = null;
    actionInFlightRef.current = false;
    return mountedRef.current;
  }

  async function savePreference(key: CustomerNotificationKey, nextEnabled: boolean) {
    const session = readSession();
    if (!session?.accessToken || (userId && session.account?.id !== userId)) {
      setStatus("Sign in required.");
      return;
    }

    const action = beginPreferencesAction();
    if (!action) return;
    const { requestId, controller } = action;
    const previousSettings = settings;
    setSettings({ ...settings, [key]: nextEnabled });
    setIsSaving(true);
    setSavingKey(key);
    setSavedKey("");
    setFeedbackState("idle");
    setStatus("");
    try {
      if (key === "pushEnabled" && nextEnabled) {
        await enableCustomerPush(delivery, userId, () => {
          if (!isCurrentPreferencesAction(requestId, controller) || readSession()?.account?.id !== userId) throw new Error("Your session changed. Please try again.");
        });
      }
      const data = await requestCustomerProfileJson({
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notificationSettings: { [key]: nextEnabled }, ...(key === "followEmailEnabled" ? { emailConsentSource: "notification_preferences", emailConsentVersion: CUSTOMER_EMAIL_CONSENT_VERSION } : {}) }),
        fallbackMessage: "Unable to update notifications.",
        signal: controller.signal,
      });
      if (!isCurrentPreferencesAction(requestId, controller)) return;
      const confirmedSettings = data.profile?.notificationSettings;
      const settingWasSaved = confirmedSettings
        && typeof confirmedSettings === "object"
        && !Array.isArray(confirmedSettings)
        && (confirmedSettings as Record<string, unknown>)[key] === nextEnabled;
      if (!settingWasSaved) {
        throw new Error("Your notification setting was not confirmed. Please try again.");
      }
      setSettings(customerNotificationSettings(confirmedSettings));
      onProfileChange?.(data.profile);
      if (key === "pushEnabled") {
        if (!nextEnabled) await disableCustomerPush();
        if (isCurrentPreferencesAction(requestId, controller)) setPushDeviceEnabled(nextEnabled);
      }
      if (isCurrentPreferencesAction(requestId, controller)) {
        setSavedKey(key);
        setFeedbackState("success");
        setStatus("✓ Notification preferences saved.");
      }
    } catch (error) {
      if (key === "pushEnabled" && nextEnabled && readSession()?.account?.id === userId) await disableCustomerPush();
      if (isCurrentPreferencesAction(requestId, controller)) {
        setSettings(previousSettings);
        setFeedbackState("error");
        setStatus(error instanceof Error ? error.message : "Unable to update notifications.");
      }
    } finally {
      if (finishPreferencesAction(requestId)) { setIsSaving(false); setSavingKey(""); }
    }
  }

  return (
    <article className="info-panel customer-settings-panel customer-notification-preferences">
      <div className="customer-alert-preferences-heading">
        <div>

          <p>{vipMode ? "These settings apply across all your clubs and the dancers you follow." : "Choose updates from dancers and clubs you follow or subscribe to."}</p>
        </div>
      </div>
      <div className="customer-preference-row customer-preference-master">
        <span><strong>Follow alerts</strong><small>Pause or resume all three alert types.</small></span>
        <CustomerNotificationSwitch label="Follow alerts" checked={settings.followAlertsEnabled} disabled={isSaving} busy={savingKey === "followAlertsEnabled"} saved={savedKey === "followAlertsEnabled"} onChange={() => void savePreference("followAlertsEnabled", !settings.followAlertsEnabled)} />
      </div>
      {!settings.followAlertsEnabled ? <p className="customer-alert-preferences-copy">Follow alerts are paused. Your individual choices are kept below.</p> : null}
      <div className="customer-preference-list" aria-label="Alert types">
        {CUSTOMER_FOLLOW_ALERTS.map((alert) => (
          <div className="customer-preference-row" key={alert.key}>
            <span><strong>{alert.title}</strong><small>{alert.description}</small></span>
            <CustomerNotificationSwitch label={alert.title} checked={settings[alert.key]} disabled={isSaving} busy={savingKey === alert.key} saved={savedKey === alert.key} onChange={() => void savePreference(alert.key, !settings[alert.key])} />
          </div>
        ))}
      </div>
      <div className="customer-delivery-heading"><h3>Delivery options</h3><p>{vipMode ? "Find your alerts in Overview." : "Your alerts appear here."} Email and push are optional.</p></div>
      {!vipMode && <p className="customer-alert-preferences-copy">Club offers appear in Alerts. Manage daily offer summaries under Account → Email updates → Offers &amp; newsletters.</p>}
      <div className="customer-preference-list">
        <div className="customer-preference-row">
          <span><strong>Follow emails</strong><small>{delivery.emailAvailable ? CUSTOMER_FOLLOW_EMAIL_CONSENT_TEXT : "Email subscriptions are not available yet. You can still unsubscribe."}</small></span>
          <CustomerNotificationSwitch label="Follow emails" checked={settings.followEmailEnabled} disabled={isSaving || (!delivery.emailAvailable && !settings.followEmailEnabled)} busy={savingKey === "followEmailEnabled"} saved={savedKey === "followEmailEnabled"} onChange={() => void savePreference("followEmailEnabled", !settings.followEmailEnabled)} />
        </div>
        <div className="customer-preference-row">
          <span><strong>Push notifications</strong><small>{!delivery.pushAvailable ? "Push notifications are not available yet." : pushSupportMessage || (pushDeviceEnabled ? "Enabled on this device." : "Allow alerts from your browser, even when MyDancr is closed.")}</small></span>
          <CustomerNotificationSwitch label="Push notifications" checked={settings.pushEnabled} disabled={isSaving || ((!delivery.pushAvailable || Boolean(pushSupportMessage)) && !settings.pushEnabled)} busy={savingKey === "pushEnabled"} saved={savedKey === "pushEnabled"} onChange={() => void savePreference("pushEnabled", !settings.pushEnabled)} />
        </div>
        {settings.pushEnabled && !pushDeviceEnabled && delivery.pushAvailable && !pushSupportMessage ? <button className="customer-push-device-button" type="button" disabled={isSaving} onClick={() => void savePreference("pushEnabled", true)}>Enable push on this device</button> : null}
      </div>
      <p className="customer-alert-status" data-action-state={isSaving ? "saving" : feedbackState} role={feedbackState === "error" ? "alert" : "status"} aria-live="polite">{isSaving ? "Saving your preference…" : status || "Changes save automatically."}</p>
    </article>
  );
}

function CustomerNotificationSwitch({ label, checked, disabled, busy, saved, onChange }: { label: string; checked: boolean; disabled: boolean; busy: boolean; saved: boolean; onChange: () => void }) {
  return <button className="customer-notification-switch" data-action-state={busy ? "saving" : saved ? "success" : "idle"} type="button" role="switch" aria-label={label} aria-checked={checked} aria-busy={busy || undefined} disabled={disabled} onClick={onChange}>
    <span className="customer-switch-track" aria-hidden="true"><i /></span><span className="customer-switch-state" aria-hidden="true">{busy ? "Saving…" : saved ? "✓ Saved" : checked ? "On" : "Off"}</span>
  </button>;
}
