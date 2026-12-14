"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { mountDashboardDisplay } from "../../src/lib/dancr/venue-guest-display";

export default function DashboardAndroidPaint() {
  const pathname = usePathname();
  useEffect(() => {
    if (!/^\/(dashboard|admin|vip|pickups|internal|dancers|guides|nfc)(\/|$)/.test(pathname) || pathname.startsWith("/internal/club/")) return;
    return mountDashboardDisplay(document);
  }, [pathname]);
  return null;
}
