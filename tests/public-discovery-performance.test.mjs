import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [homeSource, rootRouteSource, discoveryRouteSource, publicCacheSource, publicServiceSource, heroAsset, publicHeroAsset, publicHeroWebp] = await Promise.all([
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../app/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/public/discovery/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/public-cache-policy.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/public.ts", import.meta.url), "utf8"),
  readFile(new URL("../outputs/dancr-hero.png", import.meta.url)),
  readFile(new URL("../public/outputs/dancr-hero.png", import.meta.url)),
  readFile(new URL("../public/outputs/dancr-hero.webp", import.meta.url)),
]);

test("the production home shell always serves a fresh page document", () => {
  assert.match(rootRouteSource, /export const dynamic = "force-dynamic"/);
  assert.match(rootRouteSource, /export const revalidate = 0/);
  assert.match(rootRouteSource, /"cache-control": "no-store, max-age=0"/);
  assert.doesNotMatch(rootRouteSource, /s-maxage=31536000/);
  assert.doesNotMatch(rootRouteSource, /no-store, no-cache/);
});

test("home discovery uses one consolidated endpoint with current visibility checks", () => {
  assert.match(homeSource, /fetchJson\(`\/api\/public\/discovery\?\$\{query\}`, \{/);
  assert.doesNotMatch(homeSource, /fetchJson\(`\/api\/public\/dancers\?\$\{query\}`\)/);
  assert.match(discoveryRouteSource, /getRankedDirectoryPage\(client, request, \{ city, cursor, filter, venueId,\s*loadOpeningVenues: part === "dancers" \? loadPageDeals : undefined/);
  assert.match(discoveryRouteSource, /PUBLIC_DYNAMIC_CACHE_CONTROL/);
  assert.match(publicCacheSource, /PRIVATE_NO_STORE_CACHE_CONTROL = "private, no-store, max-age=0"/);
  assert.match(publicCacheSource, /PUBLIC_DYNAMIC_CACHE_CONTROL =\s+PRIVATE_NO_STORE_CACHE_CONTROL/);
});

test("live-card metrics use one bounded aggregate instead of row paging or per-dancer queries", () => {
  assert.match(publicServiceSource, /async function hydrateDancerCardMetrics/);
  assert.match(
    publicServiceSource,
    /\.rpc\("get_public_dancer_metric_counts", \{[\s\S]*?p_dancer_ids: dancerIds,[\s\S]*?p_shift_ids: shiftIds/,
  );
  assert.doesNotMatch(publicServiceSource, /fetchAllMetricRows/);
  assert.doesNotMatch(publicServiceSource, /\.from\("follows"\)[\s\S]*?\.range\(/);
});

test("the consolidated tonight list still requires a confirmed active check-in", () => {
  assert.match(publicServiceSource, /isActiveNfcPresence\(item, now\)/);
  assert.match(publicServiceSource, /const liveShift = visibleShifts\.find\(\(item: any\) => isActiveNfcPresence\(item, now\)\)/);
  assert.match(publicServiceSource, /card\.locationStatus === "club_confirmed"/);
  assert.match(publicServiceSource, /card\.locationStatus !== "self_reported"/);
  assert.match(publicServiceSource, /location_verification_expires_at/);
});

test("the exact supplied hero is preserved while an optimized WebP is preloaded", () => {
  assert.equal(
    createHash("sha256").update(heroAsset).digest("hex"),
    "d16974879eb78003a180034ad5a87bb17b02baa52fb32d92ef62a9385d7eae02",
  );
  assert.equal(
    createHash("sha256").update(publicHeroAsset).digest("hex"),
    "d16974879eb78003a180034ad5a87bb17b02baa52fb32d92ef62a9385d7eae02",
  );
  assert.deepEqual(publicHeroAsset, heroAsset);
  assert.ok(publicHeroWebp.length < 100_000);
  assert.equal(publicHeroWebp.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(publicHeroWebp.subarray(8, 12).toString("ascii"), "WEBP");
  const heroPreload = homeSource.match(/<link rel="preload" as="image"[^>]+>/)?.[0] || "";
  const heroImage = homeSource.match(/<img\s+class="hero-art"[^>]+>/)?.[0] || "";
  assert.doesNotMatch(heroPreload, /\shref=/, "older browsers must not preload a second, wrong-sized fallback");
  assert.equal(heroPreload.match(/imagesrcset="([^"]+)"/)?.[1], heroImage.match(/srcset="([^"]+)"/)?.[1]);
  assert.equal(heroPreload.match(/imagesizes="([^"]+)"/)?.[1], heroImage.match(/sizes="([^"]+)"/)?.[1]);
  assert.match(heroPreload, /fetchpriority="high"/);
  assert.match(heroImage, / 480w, .* 800w, .* 1280w, .* 1590w/);
  assert.match(
    homeSource,
    /class="hero-art"[\s\S]*?src="\/outputs\/dancr-hero\.webp\?v=exact-20260830-q84"[\s\S]*?width="1590"[\s\S]*?height="889"[\s\S]*?loading="eager"[\s\S]*?fetchpriority="high"/
  );
  const heroCss = homeSource.match(
    /\/\* Final hero fit: match the supplied artwork ratio exactly\. \*\/[\s\S]*?(?=\n    @media \(max-width: 700px\))/,
  )?.[0] || "";
  assert.match(heroCss, /background-image:[\s\S]*?radial-gradient[\s\S]*?linear-gradient\(145deg,#101018,#050507\) !important/);
  assert.doesNotMatch(heroCss, /url\(/);
  assert.doesNotMatch(homeSource, /background-image:[\s\S]{0,180}dancr-hero\.png/);
  assert.doesNotMatch(homeSource, /href="\.\/dancr-hero\.png"/);
});
