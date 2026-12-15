import type { VipDancer, VipDashboardView, VipRequest } from "./vip-types";

export const VIP_DESTINATIONS: Array<{ id: VipDashboardView; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "plan", label: "Plan visit" },
  { id: "requests", label: "Requests" },
  { id: "account", label: "Account" },
];
export type VipDraft = { selected: string[]; date: string; time: string };
export type VipDancerFilter = "all" | "working" | "selected" | "previous" | "following";
export const emptyVipDraft = (): VipDraft => ({ selected: [], date: "", time: "" });

export function vipProfileSlug(dancer: VipDancer): string {
  const match = dancer.profileHref?.match(/^\/dancers\/([^/?#]+)(?:\?venue=[0-9a-f-]+)?$/i);
  if (!match) return "";
  try { return decodeURIComponent(match[1]); } catch { return ""; }
}

export function isVipFollowing(dancer: VipDancer): boolean {
  return dancer.following === true;
}

export function isVipRequestable(dancer: VipDancer | null | undefined): boolean {
  return dancer?.working_now === true && dancer.canRequest !== false;
}

export function vipRequestDraft(request: VipRequest, timeZone = request.timezone): VipDraft {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(request.starts_at));
  const part = (key: string) => parts.find(item => item.type === key)?.value || "";
  return { selected: request.dancers.map(dancer => dancer.id), date: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}` };
}

export function vipDestination(hash: string): VipDashboardView {
  const id = hash.replace(/^#vip-/, "");
  if (id === "notification-preferences") return "account";
  if (id === "dancers") return "plan";
  return VIP_DESTINATIONS.find(destination => destination.id === id)?.id || "overview";
}

export function filterVipDancers(dancers: VipDancer[], search: string, filter: VipDancerFilter, selected: string[]) {
  const terms = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return dancers.filter(dancer => isVipRequestable(dancer)
    && (filter !== "selected" || selected.includes(dancer.id))
    && (filter !== "following" || isVipFollowing(dancer))
    && (filter !== "previous" || dancer.previouslyRequested)
    && terms.every(term => dancer.stage_name.toLocaleLowerCase().includes(term)))
    .sort((a, b) => Number(b.working_now) - Number(a.working_now) || a.stage_name.localeCompare(b.stage_name, "en", { sensitivity: "base", numeric: true }));
}

export function reconcileVipDraft(draft: VipDraft, dancers: VipDancer[]) {
  const ids = new Set(dancers.filter(isVipRequestable).map(dancer => dancer.id));
  return { ...draft, selected: draft.selected.filter(id => ids.has(id)) };
}
