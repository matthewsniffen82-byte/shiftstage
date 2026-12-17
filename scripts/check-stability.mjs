import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { releaseCheckEnvironment } from "./lib/release-validation.mjs";

export const stabilityTests = [
  "tests/production-integrity.test.mjs",
  "tests/collection-pages.test.mjs",
  "tests/dashboard-standards.test.mjs",
  "tests/dmca-admin-case-version-panel.test.mjs",
  "tests/dancer-table-request-alerts.test.mjs",
  "tests/dancer-table-request-alerts-postgres.test.mjs",
  "tests/content-decision-caller.test.mjs",
  "tests/profile-decision-caller.test.mjs",
  "tests/visitor-mutation-csrf.test.mjs",
  "tests/private-owner-column-callers.test.mjs",
  "tests/optional-auth-query-errors.test.mjs",
  "tests/discovery-pagination.test.mjs",
  "tests/public-secondary-failure.test.mjs",
  "tests/public-visibility-fail-closed.test.mjs",
  "tests/customer-venue-column-boundary.test.mjs",
  "tests/gallery-publication-postgres.test.mjs",
  "tests/gallery-storage-retry-route.test.mjs",
  "tests/private-document-csp.test.mjs",
  "tests/browser-boundary-checker.test.mjs",
  "tests/account-provisioning-boundary.test.mjs",
  "tests/venue-api-hardening.test.mjs",
  "tests/supabase-access-review.test.mjs",
  "tests/dancer-nfc-refresh.test.mjs",
  "tests/venue-media-publication-reliability.test.mjs",
  "tests/media-like-motion.test.mjs",
  "tests/homepage-notification-refresh.test.mjs",
  "tests/vip-invitation-security.test.mjs",
  "tests/dancer-shift-dates.test.mjs",
  "tests/dancer-ranking-progress.test.mjs",
  "tests/site-audit-regressions.test.mjs",
  "tests/gallery-moderation-lifecycle.test.mjs",
  "tests/dancer-dashboard-onboarding.test.mjs",
  "tests/public-directory-shift-window.test.mjs",
  "tests/directory-card-eligibility.test.mjs",
  "tests/global-discovery-ranking.test.mjs",
  "tests/finance-worker-budget.test.mjs",
  "tests/finance-statements-boundary.test.mjs",
  "tests/finance-cron-results.test.mjs",
  "tests/internal-alert-recovery-postgres.test.mjs",
  "tests/internal-request-push.test.mjs",
  "tests/internal-worker-budget.test.mjs",
  "tests/internal-request-cancellation-push.test.mjs",
  "tests/internal-roster-api.test.mjs",
  "tests/internal-full-profile.test.mjs",
  "tests/request-auth-availability.test.mjs",
  "tests/site-lock.test.mjs",
  "tests/supabase-outage-reliability.test.mjs",
  "tests/supabase-response-byte-budget.test.mjs",
  "tests/server-job-deadline.test.mjs",
  "tests/stripe-webhook-delivery.test.mjs",
  "tests/payment-webhook-attempt-postgres.test.mjs",
  "tests/ondato-webhook.test.mjs",
  "tests/dashboard-module-boundaries.test.mjs",
  "tests/release-validation.test.mjs",
  "tests/regression-reporter.test.mjs",
  "tests/stability-workflow.test.mjs",
  "tests/admin-request-deadline.test.mjs",
  "tests/venue-media-review-feedback.test.mjs",
  "tests/storage-bucket-security.test.mjs",
  "tests/venue-analytics-isolation.test.mjs",
  "tests/performance-score-cache.test.mjs",
  "tests/auth-policy-initplans.test.mjs",
];

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const env = releaseCheckEnvironment(process.env);
  for (const args of [
    ["scripts/check-runtime-dependencies.mjs"],
    ["scripts/generate-live-shell.mjs", "--check"],
    ["scripts/check-supabase-migrations.mjs"],
    ["--test", "--test-concurrency=2", ...stabilityTests],
  ]) {
    const result = spawnSync(process.execPath, args, { stdio: "inherit", env, windowsHide: true });
    if (result.error || result.status !== 0) {
      process.exitCode = 1;
      break;
    }
  }
}
