import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { siteLockPage } from "./site-lock-page";
import { isPublicVenueEmbedRequest } from "./venue-embed-access.mjs";

export const SITE_ACCESS_COOKIE = "__Host-mydancr_site_access";
export const SITE_ACCESS_SECONDS = 7 * 24 * 60 * 60;
export const SITE_LOCK_HEADERS = {
  "cache-control": "private, no-store, max-age=0",
  "cdn-cache-control": "no-store",
  "vercel-cdn-cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow, noarchive",
  // Native password form posts need their same-origin Origin header for CSRF
  // validation. no-referrer makes browsers send Origin: null on these posts.
  "referrer-policy": "same-origin",
};
// Only a salted verifier is checked in; the password never enters client code.
const passwordVerifier = {
  salt: "68a4bf138cf6653506e0197adbaf5d5e873e587a8536934a",
  hash: "50898be3fdbeb8c92e5f0af2581dc1638d7c45729a075c9c772ec9086cab89ea",
  iterations: 210_000,
};
const encoder = new TextEncoder();
const workerPaths = new Set([
  "/api/cron/directory-scores",
  "/api/cron/lifecycle-retention", "/api/cron/diagnostic-retention",
  "/api/cron/mailbox-retention", "/api/cron/retention-media",
  "/api/cron/admin-review-emails",
  "/api/cron/venue-emails", "/api/cron/venue-email-preparation",
  "/api/cron/venue-campaigns", "/api/cron/dancer-media-emails",
  "/api/cron/photo-upload-cleanup",
  "/api/cron/internal-request-push", "/api/cron/image-moderation",
  "/api/cron/video-moderation", "/api/cron/dmca-restoration",
  "/api/cron/site-delivery", "/api/cron/shift-checkins", "/api/cron/finance",
]);

export function siteLockEnabled() {
  return process.env.DANCR_SITE_LOCK_ENABLED !== "false";
}

export function bypassSiteLock(request: NextRequest) {
  const path = request.nextUrl.pathname.replace(/\/$/, "") || "/";
  if (isPublicVenueEmbedRequest(request.method, path)) return true;
  if (path === "/site-unlock") return true;
  if (path === "/dashboard-base.css" && (request.method === "GET" || request.method === "HEAD")) return true;
  // Safety and privacy intake must remain available without an account or site password.
  if (["GET", "HEAD"].includes(request.method) && ["/report-harmful-content", "/report-harmful-content/submit", "/privacy", "/privacy/california", "/privacy/request", "/legal"].includes(path)) return true;
  if (request.method === "POST" && ["/api/reports", "/api/privacy-requests"].includes(path)) return true;
  // Bearer preference links must remain usable without account or site-password access.
  if (["GET", "HEAD"].includes(request.method) && (/^\/email-preferences\/[a-f0-9]{64}$/.test(path) || /^\/updates\/[A-Za-z0-9_-]{43}$/.test(path))) return true;
  if (request.method === "POST" && ["/api/public/customer-email", "/api/public/venue-updates"].includes(path)) return true;
  // Machine endpoints retain their existing cron/signature authentication.
  if (request.method === "GET" && workerPaths.has(path)) return true;
  if (request.method === "POST" && path === "/api/cron/video-moderation") return true;
  if (request.method === "POST" && ["/api/stripe/webhook", "/api/ondato/webhook"].includes(path)) return true;
  // The anonymous metrics sink returns no site data. Keep its deliberately
  // credential-free reporting intact rather than attaching visitor cookies.
  if (request.method === "POST" && path === "/api/public/performance") return true;
  return ["GET", "HEAD"].includes(request.method) && ["/api/health", "/api/health/supabase"].includes(path);
}

function cookieSecret() {
  // Derive a separate key below, so this works with the existing production
  // secret without reusing another feature's signatures or publishing a key.
  const secret = process.env.DANCR_SITE_LOCK_SECRET || process.env.DANCR_PUBLIC_RATE_LIMIT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Site access security is not configured.");
  return secret;
}

async function cookieKey(secret: string) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: encoder.encode("mydancr-site-lock"), info: encoder.encode("access-cookie-v1") }, material, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign", "verify"]);
}

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function matchesSitePassword(password: string, verifier = passwordVerifier) {
  if (!password || password.length > 128) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const digest = hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(verifier.salt), iterations: verifier.iterations }, key, 256));
  let difference = digest.length ^ verifier.hash.length;
  for (let index = 0; index < digest.length; index++) difference |= digest.charCodeAt(index) ^ verifier.hash.charCodeAt(index);
  return difference === 0;
}

export async function createSiteAccessCookie(now = Date.now(), secret = cookieSecret()) {
  const expires = Math.floor(now / 1000) + SITE_ACCESS_SECONDS;
  const payload = `v1.${expires}`;
  const signature = await crypto.subtle.sign("HMAC", await cookieKey(secret), encoder.encode(`${payload}.${passwordVerifier.hash}`));
  return `${payload}.${hex(signature)}`;
}

export async function validSiteAccessCookie(value: string | undefined, now = Date.now(), secret?: string) {
  const match = value?.match(/^v1\.(\d{10,12})\.([a-f0-9]{64})$/);
  if (!match) return false;
  const expires = Number(match[1]);
  const seconds = Math.floor(now / 1000);
  if (expires <= seconds || expires > seconds + SITE_ACCESS_SECONDS + 60) return false;
  try {
    const signature = Uint8Array.from(match[2].match(/../g)!, byte => parseInt(byte, 16));
    return await crypto.subtle.verify("HMAC", await cookieKey(secret || cookieSecret()), signature, encoder.encode(`v1.${expires}.${passwordVerifier.hash}`));
  } catch { return false; }
}

export function siteReturnPath(value: string | null) {
  if (!value || value.length > 2048 || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) return "/";
  const pathname = value.split(/[?#]/, 1)[0];
  if (/%(?:2f|5c|0a|0d)/i.test(pathname)) return "/";
  try {
    const url = new URL(value, "https://site.invalid");
    if (url.origin !== "https://site.invalid" || url.pathname.replace(/\/$/, "") === "/site-unlock") return "/";
    return url.pathname + url.search + url.hash;
  } catch { return "/"; }
}

export function siteLockResponse(returnTo: string, error = "", status = 200) {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))));
  const path = siteReturnPath(returnTo);
  const preserveFragment = /^\/(?:auth\/(?:email-action|vip-setup|venue-approval|notification)|dashboard\/(?:dancer|customer|venue)|vip)(?:[?#]|$)/.test(path);
  return new NextResponse(siteLockPage(path, nonce, error, preserveFragment), {
    status,
    headers: { ...SITE_LOCK_HEADERS, "content-type": "text/html; charset=utf-8", "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; ${preserveFragment ? `script-src 'nonce-${nonce}'; ` : ""}form-action 'self'; base-uri 'none'; frame-ancestors 'none'` },
  });
}

export async function enforceSiteLock(request: NextRequest) {
  if (!siteLockEnabled() || bypassSiteLock(request)) return null;
  if (await validSiteAccessCookie(request.cookies.get(SITE_ACCESS_COOKIE)?.value)) return null;
  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/") || !["GET", "HEAD"].includes(request.method)) {
    return NextResponse.json({ ok: false, code: "SITE_LOCKED", error: "Enter the site password to continue." }, { status: 401, headers: SITE_LOCK_HEADERS });
  }
  return siteLockResponse(path + request.nextUrl.search);
}
