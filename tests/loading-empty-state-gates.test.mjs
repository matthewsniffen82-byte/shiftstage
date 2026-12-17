import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [
  liveShell,
  dancerTvStudio,
  dancerNfcPanel,
  venueNfcPanel,
  venueTeamPanel,
  adminNfcPanel,
] = await Promise.all([
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DancerTvStudio.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DancerNfcPanel.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/VenueNfcTagPanel.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/VenueTeamPanel.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/admin/AdminNfcInventoryPanel.tsx", import.meta.url), "utf8"),
]);

test("secondary account panels do not claim data is empty while requests are loading", () => {
  assert.match(
    dancerTvStudio,
    /\{!uploadOnly && \(isLoading \|\| approvedVideos\.length\) \? <section className="tv-video-manager">/,
  );
  assert.doesNotMatch(dancerTvStudio, /No videos submitted yet\./);
  assert.match(
    dancerNfcPanel,
    /const affiliationRoster = activeAffiliations\.length \? \([\s\S]*?\) : null;/,
  );
  assert.doesNotMatch(dancerNfcPanel, /No venue has verified your profile yet\./);
  assert.match(
    venueNfcPanel,
    /const isRosterLoading = isLoading && !workingOnly && !activeAffiliations\.length;[\s\S]*?\{!loadError && !isRosterLoading && !rosterEntries\.length \? <DashboardEmptyState[\s\S]*?No affiliated dancers yet/,
  );
  assert.match(
    venueTeamPanel,
    /const \[isLoading, setIsLoading\] = useState\(true\);[\s\S]*?\{!activity\s+\? isLoading \? "Loading activity\u2026" : "Activity is unavailable\.[\s\S]*?No club team changes have been recorded yet\./,
  );
  assert.match(
    adminNfcPanel,
    /const \[isLoading, setIsLoading\] = useState\(true\);[\s\S]*?\{!isLoading && !tags\.length \? <p>No check-in tags have been assigned\.<\/p>/,
  );
});

test("legacy dashboard notifications and support distinguish loading, error, and empty states", () => {
  assert.match(
    liveShell,
    /let liveNotificationsState = authSession\?\.accessToken \? "loading" : "idle";[\s\S]*?if \(liveNotificationsState === "loading"\)[\s\S]*?Loading notifications…[\s\S]*?if \(liveNotificationsState === "error"\)[\s\S]*?Notifications could not be loaded\. Reopen notifications to try again\.[\s\S]*?No notifications yet\./,
  );
  assert.match(
    liveShell,
    /let liveSupportThreadsState = authSession\?\.accessToken \? "loading" : "idle";[\s\S]*?if \(liveSupportThreadsState === "loading"\)[\s\S]*?Loading support conversations…[\s\S]*?if \(liveSupportThreadsState === "error"\)[\s\S]*?Support conversations are temporarily unavailable\.[\s\S]*?No support conversations yet\./,
  );
  assert.match(
    liveShell,
    /async function loadLiveNotifications\(\)[\s\S]*?liveNotificationsState = "loading";[\s\S]*?liveNotificationsState = "ready";[\s\S]*?liveNotificationsState = "error";/,
  );
  assert.match(
    liveShell,
    /async function loadLiveSupportThreads\(\)[\s\S]*?liveSupportThreadsState = "loading";[\s\S]*?liveSupportThreadsState = "ready";[\s\S]*?liveSupportThreadsState = "error";/,
  );
});

test("legacy customer dashboard uses loading placeholders until saved data settles", () => {
  assert.match(
    liveShell,
    /let liveCustomerDashboardState = authSession\?\.accessToken[\s\S]*?async function loadLiveCustomerDashboardData\(\)[\s\S]*?liveCustomerDashboardState = "loading";[\s\S]*?liveCustomerDashboardState = loaded \? "ready" : "error";/,
  );
  assert.match(
    liveShell,
    /const dashboardLoading = liveCustomerDashboardState === "loading";[\s\S]*?Loading your saved dancers, clubs, and private alerts…[\s\S]*?Loading followed dancers working now…[\s\S]*?Loading favorite clubs…/,
  );
  assert.match(
    liveShell,
    /dashTonightViewAll\.hidden = dashboardLoading \|\| dashboardError[\s\S]*?dashVenueViewAll\.hidden = dashboardLoading \|\| dashboardError/,
  );
});
