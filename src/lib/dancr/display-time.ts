// Booking and attendance records are instants. Use the venue's time zone
// when supplied and the viewer's local time for device-only schedules.
export function formatEventTime(value: string | Date, timeZone?: string | null, showZone = true) {
  const { day, time } = eventTimeParts(value, timeZone, showZone);
  return time ? day + " · " + time : day;
}

export function eventTimeParts(value: string | Date, timeZone?: string | null, showZone = true) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return { day: "Time unavailable", time: "" };
  const format = (zone?: string) => {
    const day = date.toLocaleDateString("en-US", { timeZone: zone, month: "short", day: "numeric", year: "numeric" });
    const time = date.toLocaleTimeString("en-US", {
      timeZone: zone, hour: "numeric", minute: "2-digit", timeZoneName: showZone ? "short" : undefined,
    });
    return { day, time };
  };
  try { return format(timeZone || undefined); }
  catch { return format("UTC"); }
}

export function formatUpdatedTime(timestamp: number, now: number) {
  const minutes = Math.floor((now - timestamp) / 60_000);
  if (minutes < 1) return "Updated just now";
  if (minutes < 60) return "Updated " + minutes + " min ago";
  if (minutes < 1440) return "Updated " + Math.floor(minutes / 60) + " hr ago";
  return "Updated " + new Date(timestamp).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
