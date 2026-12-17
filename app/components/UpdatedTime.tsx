"use client";

import { useEffect, useState } from "react";
import { formatEventTime, formatUpdatedTime } from "@/src/lib/dancr/display-time";

export function UpdatedTime({ value }: { value: string | Date }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return <time className="dashboard-updated" dateTime={date.toISOString()} title={formatEventTime(date)}>
    {formatUpdatedTime(date.getTime(), now)}
  </time>;
}
