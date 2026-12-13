import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

function required(env, name) {
  if (!env[name]) throw new Error("Missing " + name);
  return env[name];
}

async function json(get, url, headers, label) {
  let response;
  try {
    response = await get(url, { headers, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12_000) });
    if (response.status === 200) return await response.json();
  } catch {
    // A fetch error or response body can contain the private staging hostname.
    throw new Error(label + " did not return readable JSON.");
  }
  throw new Error(label + " returned HTTP " + response.status);
}

export async function checkValidation(branch, sha, env, get = fetch) {
  if (!["dev", "staging"].includes(branch) || !/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid release candidate.");
  const repo = required(env, "GITHUB_REPOSITORY");
  const url = new URL("https://api.github.com/repos/" + repo + "/actions/workflows/release-validation.yml/runs");
  url.search = new URLSearchParams({ branch, head_sha: sha, event: "push", per_page: "1" });
  const result = await json(get, url, { Authorization: "Bearer " + required(env, "GH_TOKEN") }, "Release validation lookup");
  const run = result.workflow_runs?.[0];
  if (run?.head_sha !== sha || run.head_branch !== branch || run.event !== "push" || run.head_repository?.full_name !== repo
      || run.status !== "completed" || run.conclusion !== "success") {
    throw new Error("Release validation must succeed on the exact " + branch + " push before promotion.");
  }
}

export async function checkStaging(sha, env, { get = fetch, attempts = 1, sleep = delay } = {}) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid staging SHA.");
  const origin = required(env, "STAGING_ORIGIN");
  if (!/^https:\/\/[a-z0-9][a-z0-9-]{10,61}[a-z0-9]\.vercel\.app$/.test(origin)) throw new Error("Expected a private staging project origin.");
  const project = required(env, "STAGING_PROJECT_ID");
  const deploymentUrl = new URL("https://api.vercel.com/v13/deployments/" + new URL(origin).hostname);
  deploymentUrl.searchParams.set("teamId", required(env, "VERCEL_TEAM_ID"));
  const vercel = { Authorization: "Bearer " + required(env, "VERCEL_READ_TOKEN") };
  const bypass = { "x-vercel-protection-bypass": required(env, "STAGING_PROTECTION_BYPASS") };
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const deployment = await json(get, deploymentUrl, vercel, "Staging deployment lookup");
      if (deployment.projectId !== project || deployment.target !== "production" || deployment.meta?.githubCommitRef !== "staging"
          || deployment.meta?.githubCommitSha !== sha || deployment.readyState !== "READY") {
        throw new Error("The staging alias does not serve a Ready deployment for this project, branch and SHA.");
      }
      const app = await json(get, origin + "/api/health", bypass, "Staging app health");
      const database = await json(get, origin + "/api/health/supabase", bypass, "Staging database health");
      if (app.ok !== true || app.revision !== sha || database.ok !== true) throw new Error("Staging health or revision did not match.");
      return;
    } catch (error) {
      if (attempt === attempts) throw error;
      await sleep(15_000);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "validation") await checkValidation(args[0], args[1], process.env);
  else if (mode === "staging") await checkStaging(args[0], process.env, { attempts: args[1] === "--wait" ? 60 : 1 });
  else throw new Error("Expected staging or validation mode.");
}
