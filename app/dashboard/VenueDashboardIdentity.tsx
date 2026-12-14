import { dashboardIconPaths } from "../components/dashboard-ui";
type VenueIcon = "tonight" | "venue" | "business" | "deals" | "roster" | "stickers" | "analytics" | "tv" | "team" | "account" | "guests" | "pickups" | "requests" | "preview" | "contacts" | "help";

export function VenueDashboardIcon({ section }: { section: VenueIcon }) {
  const paths: Record<VenueIcon, string> = {
    guests: "M8 3h8v4H8ZM6 5H4v16h16V5h-2M8 12l2 2 5-5M8 18h8",
    pickups: "m5 5-2 7v7h3v-3h12v3h3v-7l-2-7ZM3 12h18M7 9h10M7 14h1M16 14h1",
    requests: "M4 4h16v13H9l-5 4ZM8 8h8M8 12h5",
    tonight: "M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z",
    venue: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 9h1M14 9h1",
    preview: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    contacts: "M5 3h15v18H5ZM3 7h4M3 12h4M3 17h4M15 9a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM9 17a3.5 3.5 0 0 1 7 0",
    help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 1 1 4.5 2.6C12.5 12.2 12 12.5 12 14M12 17h.01",
    business: "M3 7h18v14H3ZM8 7V3h8v4M3 12h18M10 12v3h4v-3",
    deals: "M9 3h6v18H9M5 3h14a2 2 0 0 1 2 2v4a3 3 0 0 0 0 6v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4a3 3 0 0 0 0-6V5a2 2 0 0 1 2-2Z",
    roster: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM17 10l2 2 4-4",
    stickers: "M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h2v2h-2ZM20 14v6h-6v-2",
    analytics: dashboardIconPaths.results,
    tv: "M3 5h18v14H3ZM10 9l5 3-5 3Z",
    team: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM17 4a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-3.9",
    account: dashboardIconPaths.account,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[section]} /></svg>;
}
