"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import { DashboardSection } from "./DashboardShared";
import { VenueDashboardIcon } from "./VenueDashboardIdentity";
import "./venue-guests.css";

const VenueCustomersPanel = dynamic(() => import("./VenueCustomersPanel"));

export default function VenueContactsSection({ venueId, refreshKey, active, timezone }: {
  venueId: string; refreshKey?: string | null; active: boolean; timezone: string;
}) {
  const [opened, setOpened] = useState(false);
  const [visited, setVisited] = useState(false);
  return <DashboardSection
    id="venue-customers"
    hidden={!active}
    helpContext="venue-contacts"
    title="Contacts &amp; marketing"
    description="View shared contacts and marketing permissions."
    icon={<VenueDashboardIcon section="contacts" />}
    toggleAffordance="chevron"
    onOpenChange={open => {
      setOpened(open);
      if (open) setVisited(true);
    }}
  >
    {visited && <div className="venue-guests-workspace">
      <div className="venue-guest-tab-panel">
        <VenueCustomersPanel refreshKey={`${venueId}:${refreshKey || ""}`} active={active && opened} timezone={timezone} />
      </div>
    </div>}
  </DashboardSection>;
}
