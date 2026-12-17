import { canonicalVenueSlug } from "@/src/lib/dancr/venue-branding";
import { getVenueProfile } from "@/src/lib/dancr/public";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { versionStaticAssetReferences } from "@/src/lib/dancr/static-asset-cache.mjs";
import { venueEmbedPolicy } from "@/src/lib/security/venue-embed-policy.mjs";
import { venueEmbedAccent } from "@/src/lib/dancr/venue-embed-theme.mjs";
import { getVenueGuestColors } from "@/src/lib/dancr/venue-guest-colors";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug: requestedSlug } = await context.params;
  const slug = canonicalVenueSlug(requestedSlug);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 160) return new Response("Club not found.", { status: 404 });
  const url = new URL(request.url);
  const fromClubDashboard = url.searchParams.get("from") === "club-dashboard";
  const client = createAdminSupabaseClient();
  const venue = await getVenueProfile(client, slug);
  if (!venue) return new Response("Club not found.", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  const colors = await getVenueGuestColors(client, venue.id);
  const accent = venueEmbedAccent(colors.embedAccent);
  const html = `<!doctype html><html lang="en"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark"><title>Working Now · MyDancr</title>
    <link href="/dancr-typography.v1.css" rel="stylesheet">
    <link href="/outputs/live-shell.css" rel="stylesheet">
    <link href="/dancr-brand-tokens.v1.css" rel="stylesheet">
    <link href="/dancr-palette.v1.css" rel="stylesheet">
    <link href="/dancr-button-system.v1.css" rel="stylesheet">
    <link href="/outputs/dancr-aesthetic.css" rel="stylesheet">
    <link href="/dancr-ui-consistency.v1.css" rel="stylesheet">
    <link href="/outputs/live-shell-overrides.css" rel="stylesheet">
    <link href="/profile-media-card-feed.css" rel="stylesheet">
    <link href="/dancer-profile-layout.css" rel="stylesheet">
    <link href="/dancer-profile-details.css" rel="stylesheet">
    <link href="/venue-embed-profile.css" rel="stylesheet">
    <link href="/venue-grid-embed.css" rel="stylesheet">
    <link href="/venue-roster-header.css" rel="stylesheet">
    <link href="/venue-brand-themes.css" rel="stylesheet">
    <link href="/club-logos.css" rel="stylesheet">
    <script defer src="/club-logos.js"></script>
    <link href="/dancer-identity-badge.css" rel="stylesheet">
    <script defer src="/dancer-identity-badge.js"></script>
    <script defer src="/dancer-grid-card.js"></script>
    <script defer src="/profile-action-feedback.js"></script>
    <script defer src="/venue-grid-embed.js"></script>
  </head><body class="dancr-button-system dancer-directory-active venue-grid-embed" data-venue-slug="${slug}" data-from-club-dashboard="${fromClubDashboard}" data-accent="${accent}" data-venue-guest-color="${accent === "#6d28ff" ? "default" : "custom"}">
    <div class="app"><main class="stack">
      ${fromClubDashboard ? '<a class="dancr-home-back" href="/dashboard/venue#venue-website-grid"><span aria-hidden="true">‹</span> Back to club dashboard</a>' : ""}
      <div id="venue-heading" class="venue-embed-heading ir-table-header" hidden>
        <img id="venue-logo" class="venue-embed-logo" alt="" hidden width="56" height="56">
        <div class="venue-embed-identity">
          <h1 id="venue-name" class="venue-embed-name"></h1>
          <div class="venue-embed-location"><p id="venue-city" class="venue-embed-city" hidden></p></div>
          <a class="venue-embed-credit" href="https://www.mydancr.com" target="_blank" rel="noopener noreferrer">Powered by mydancr.com</a>
        </div>
      </div>
      <section id="venue-directory" class="stack" aria-label="Working dancers">
      <div class="venue-embed-working">
        <h2 aria-live="polite">Working Now <span id="venue-count" hidden></span></h2>
        <button id="venue-refresh" class="mydancr-refresh-button" type="button" aria-label="Refresh working dancers" title="Refresh working dancers" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 12a9 9 0 1 1-9-9c2.5 0 4.9 1 6.7 2.8L21 8"></path><path d="M21 3v5h-5"></path></svg></button>
      </div>
      <p id="venue-status" role="status"><svg class="venue-loading-ring" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke-width="2" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="9" stroke="var(--dancr-color-border)"/><path d="M1 10a9 9 0 0 1 9-9" stroke="${accent}"/></svg>Loading working dancers…</p>
      <div id="results" class="home-dancer-grid home-dancer-three-column" aria-busy="true"></div>
      <button id="venue-more" type="button" hidden>Show more</button>
      <noscript>Enable JavaScript to see who is working now.</noscript>
    </section></main></div>
    <dialog id="venue-profile-dialog" class="venue-profile-dialog" aria-label="Dancer profile">
      <div id="venue-profile-card-size" aria-hidden="true"></div>
      <div id="venue-profile-loading" class="venue-profile-loading venue-embed-profile-page" hidden>
        <div class="public-profile-shell profile-split-layout" data-profile-layout="portrait-details">
          <div class="profile-featured-column"><img id="venue-profile-photo" class="profile-featured-photo" data-image-state="ready" fetchpriority="high" alt=""></div>
          <header class="profile-titlebar"><div class="profile-titlebar-controls">
            <button id="venue-profile-back" class="public-profile-close" type="button" aria-label="Back to dancers"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 5-7 7 7 7M5 12h14"/></svg></button>
          </div></header>
          <div class="profile-portrait-info"><div class="profile-portrait-copy">
            <div class="profile-titlebar-person">
              <div class="profile-titlebar-identity"><h1 id="venue-profile-name"></h1><span id="venue-profile-city" class="profile-titlebar-city"></span></div>
            </div>
            <div class="profile-shift-card"><div class="profile-working-destination">
              <span class="profile-live-state"><span id="venue-profile-avatar" class="profile-titlebar-avatar has-photo" data-working-now="true" aria-hidden="true"><img id="venue-profile-avatar-photo" fetchpriority="high" loading="eager" alt=""></span>Working Now</span>
              <span class="profile-working-copy">
                <svg class="profile-venue-pin" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s7-6.1 7-12A7 7 0 1 0 5 9c0 5.9 7 12 7 12Z"/><circle cx="12" cy="9" r="2.4"/></svg>
                <strong id="venue-profile-club"></strong>
              </span>
            </div></div>
            <div id="venue-profile-deal" class="profile-tonight-deal" hidden>
              <button id="venue-profile-entry" class="club-deal-profile-action club-deal-active-action free-entry-cta" type="button">
                <span id="venue-profile-entry-label" class="free-entry-label">Free Entry</span>
                <span class="free-entry-cue" aria-hidden="true">›</span>
              </button>
            </div>
          </div></div>
          <dl class="profile-header-metrics" aria-label="Profile activity">
            <div data-profile-metric="going"><dd id="venue-profile-going"></dd><dt>I’m Going</dt></div>
            <div data-profile-metric="views"><dd id="venue-profile-views"></dd><dt>Views today</dt></div>
          </dl>
          <div class="profile-media-section profile-opening-media" aria-hidden="true" inert>
            <div class="profile-media-tabs">
              <button type="button" class="active" tabindex="-1">
                <svg class="profile-media-tab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m5 17 4.5-4.5 3.2 3.2 2.2-2.2L19 17"/>
                </svg>
                <span class="profile-media-tab-label">Photos</span><span class="profile-media-tab-count" id="venue-profile-photo-count">…</span>
              </button>
              <button type="button" tabindex="-1">
                <svg class="profile-media-tab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3Z" fill="currentColor" stroke="none"/>
                </svg>
                <span class="profile-media-tab-label">Videos</span><span class="profile-media-tab-count">…</span>
              </button>
            </div>
            <div class="profile-media-grid">
              <img class="profile-media-grid-item" id="venue-profile-thumbnail" data-image-state="ready" fetchpriority="high" decoding="async" alt="">
              <img class="profile-media-grid-item" id="venue-profile-thumbnail-2" data-image-state="ready" fetchpriority="high" decoding="async" alt="">
              <img class="profile-media-grid-item" id="venue-profile-thumbnail-3" data-image-state="ready" fetchpriority="high" decoding="async" alt="">
            </div>
          </div>
        </div>
        <div class="venue-profile-notice">
          <p id="venue-profile-status" role="status"></p>
          <a id="venue-profile-fallback" target="_blank" rel="noopener noreferrer" hidden>Open profile in a new tab</a>
        </div>
      </div>
    </dialog>
    <svg aria-hidden="true" width="0" height="0" focusable="false">
      <defs>
        <filter id="venue-profile-accent" color-interpolation-filters="sRGB">
          <feColorMatrix id="venue-profile-accent-matrix" type="matrix"/>
        </filter>
        <filter id="identity-badge-blue" color-interpolation-filters="sRGB">
          <feColorMatrix type="matrix" values="0 0 0 0 .145098  0 0 0 0 .388235  0 0 0 0 .921569  0 0 0 1 0" />
        </filter>
      </defs>
    </svg>
  </body></html>`;
  return new Response(versionStaticAssetReferences(html), { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store",
    "Content-Security-Policy": venueEmbedPolicy, "X-Robots-Tag": "noindex, nofollow",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  } });
}
