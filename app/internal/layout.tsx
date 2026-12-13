import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../components/dashboard-surfaces.css";
import "./internal.css";
import "./internal-dashboard.css";
import "./internal-grid.css";
import "./internal-guest.css";
import "./internal-brand.css";
import "./internal-guest-colors.css";
import "@/public/venue-roster-header.css";
import "./internal-guest-android.css";
import "../dashboard/venue-operations.css";

// The roster, table links and follow-return page share a fresh document nonce.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "MyDancr • Internal", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function InternalLayout({ children }: { children: ReactNode }) { return <div className="internal-page-surface">{children}</div>; }
