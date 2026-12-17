import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { LIVE_SHELL_SHA256 } from "../src/generated/live-shell-version";
import { LIVE_SHELL_SCRIPT_SHA256, LIVE_SHELL_DOCUMENT_SHA256 } from "../src/generated/live-shell-script-version.mjs";
import {
  createActiveEditProfileScript,
  createRootContentSecurityPolicy,
} from "../src/lib/security/root-content-security-policy.mjs";
import { externalizeLiveShellAppScript, bundleHomeHelpers } from "../src/lib/dancr/live-shell-script.mjs";
import { versionStaticAssetReferences, versionedStaticAssetUrl } from "../src/lib/dancr/static-asset-cache.mjs";
import { bundleHomeStyles, directoryStyles } from "../src/lib/dancr/live-shell-styles.mjs";
import { createLiveShellRecoveryScript } from "../src/lib/dancr/live-shell-recovery.mjs";

export const runtime = "nodejs";
// The live shell is a checked-in production artifact. Rendering this route at
// request time prevents Vercel's build cache from reusing an older shell.
export const dynamic = "force-dynamic";
export const revalidate = 0;

let productionShell: ReturnType<typeof renderLiveShell> | undefined;

export async function GET(request: Request) {
  // Only deployment files live here. Discovery, accounts and live schedules
  // still load through their existing APIs and retain their HTTP freshness.
  const rendered = process.env.NODE_ENV === "production"
    ? productionShell ??= renderLiveShell().catch((error) => {
        productionShell = undefined;
        throw error;
      })
    : renderLiveShell();
  const { html, directory, headers } = await rendered;
  // Never retain a Response/body stream across callers.
  // Deep links and embedded views need secondary panels immediately.
  const url = request && new URL(request.url);
  return new Response(url && (url.pathname !== "/" || url.search) ? html : directory, { headers });
}

async function renderLiveShell() {
  const production = process.env.NODE_ENV === "production";
  const htmlPath = path.join(process.cwd(), "outputs", production ? "live-shell-document.html" : "index.html");
  const html = await readFile(htmlPath, "utf8");
  const normalizedHtml = html.replace(/\r\n?/g, "\n");
  const documentHash = createHash("sha256").update(normalizedHtml).digest("hex");
  if (production && documentHash !== LIVE_SHELL_DOCUMENT_SHA256) throw new Error("Homepage build artifact mismatch.");
  const liveShellSha256 = production ? LIVE_SHELL_SHA256 : documentHash;
  const scriptVersion = production ? LIVE_SHELL_SCRIPT_SHA256 : liveShellSha256;
  const withCompactStyles = production ? normalizedHtml
    : externalizeLiveShellAppScript(normalizedHtml, `/live-shell.js?v=${scriptVersion}`);
  const activeEditProfileMarker = `<script>${createActiveEditProfileScript(liveShellSha256)}</script>`;
  const withBase = withCompactStyles.replace("<head>", `<head><base href="/outputs/">${activeEditProfileMarker}`);
  const withLiveProfileAssets = withBase.replace(
    "</head>",
    `<link rel="stylesheet" href="/mobile-social-strip.css?v=4"><link rel="stylesheet" href="/third-party-social-link-warning.css?v=3"><link rel="stylesheet" href="/profile-video-scroll-controls.css?v=4"><script src="/profile-video-progress-line.js?v=1" defer></script><script src="/video-sound-preference.js?v=2" defer></script><script src="/video-autoplay-recovery.js?v=5" defer></script><script src="/third-party-social-link-warning.js?v=1" defer></script></head>`,
  );
  const withPushInvitations = withLiveProfileAssets.replace("</head>", `<link rel="stylesheet" href="/mydancr-push-invitations.css"><script defer src="/mydancr-push-invitations.js" data-device-module="${versionedStaticAssetUrl("/mydancr-push-device.js")}"></script></head>`);
  const release = process.env.VERCEL_GIT_COMMIT_SHA || '';
  const withPerformance = process.env.NODE_ENV === 'production' && /^[a-f0-9]{40}$/.test(release)
    ? withPushInvitations.replace('</head>', `<script defer src="/mydancr-performance.js" data-release="${release}"></script></head>`)
    : withPushInvitations;
  const withVersionedAssets = versionStaticAssetReferences(production ? bundleHomeStyles(bundleHomeHelpers(withPerformance)) : withPerformance);
  const opening = process.env.NODE_ENV === "production" ? directoryStyles(withVersionedAssets) : withVersionedAssets;
  const shellRelease = createHash("sha256").update(opening).digest("hex");
  const recoveryHead = `<head><script>${createLiveShellRecoveryScript(shellRelease)}</script>`;
  const withRecovery = withVersionedAssets.replace("<head>", recoveryHead);
  const contentSecurityPolicy = createRootContentSecurityPolicy(withRecovery);

  return {
    html: withRecovery,
    directory: opening === withVersionedAssets ? withRecovery : opening.replace("<head>", recoveryHead),
    headers: {
      "content-type": "text/html; charset=utf-8",
      // Page documents must not outlive their deployment's CSS and scripts.
      // Content-addressed assets retain their independent long-lived caching.
      "cache-control": "no-store, max-age=0",
      "content-security-policy": contentSecurityPolicy,
      "x-dancr-live-shell-version": liveShellSha256,
      "x-dancr-live-shell-build-version": LIVE_SHELL_SHA256,
      "x-dancr-live-shell-script-version": scriptVersion,
      "x-dancr-shell-release": shellRelease,
    },
  };
}
