import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const directory = ".codex-attachments/";
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const signatures = {
  jpg: "ffd8ff",
  jpeg: "ffd8ff",
  png: "89504e470d0a1a0a",
  gif: "47494638",
  webp: "52494646",
};

function git(args, input) {
  return execFileSync("git", ["--literal-pathspecs", ...args], {
    cwd: root, windowsHide: true, encoding: "utf8", input,
  });
}

function list(args) {
  return git([...args, "-z", "--", directory]).split("\0").filter(Boolean);
}

function imageDigest(path) {
  const parts = path.split("/");
  if (parts.length !== 4 || !uuid.test(parts[1]) || !uuid.test(parts[2])) return;
  const extension = parts[3].split(".").at(-1).toLowerCase();
  if (!Object.hasOwn(signatures, extension)) return;
  const file = resolve(root, path);
  if (!lstatSync(file).isFile()) return;
  const data = readFileSync(file);
  if (!data.subarray(0, 8).toString("hex").startsWith(signatures[extension])) return;
  if (extension === "webp" && data.toString("ascii", 8, 12) !== "WEBP") return;
  return createHash("sha256").update(data).digest("hex");
}

function main(args) {
  if (args.length && (args.length !== 2 || args[0] !== "--commit")) {
    throw new Error("Expected no arguments for preview or --commit <batch>.");
  }
  if (git(["branch", "--show-current"]).trim() !== "main") {
    throw new Error("Codex image commits require main.");
  }
  const untracked = list(["ls-files", "--others", "--exclude-standard"]);
  if (!untracked.length) return console.log("No new Codex images.");

  // A staged deletion can also appear as untracked when its file is still on disk.
  const removed = new Set(list(["diff", "--cached", "--no-renames", "--diff-filter=D", "--name-only"]));
  const images = [];
  for (const path of untracked) {
    const digest = !removed.has(path) && imageDigest(path);
    if (digest) images.push([path, digest]);
  }
  if (!images.length) return console.log("No eligible Codex images.");

  const paths = images.map(([path]) => path);
  const batch = createHash("sha256").update(JSON.stringify(images)).digest("hex").slice(0, 16);
  if (!args.length) {
    for (const path of paths) console.log(JSON.stringify(path));
    return console.log("Batch", batch);
  }
  if (args[1] !== batch) throw new Error("Images changed. Preview the batch again.");

  const gitDir = git(["rev-parse", "--absolute-git-dir"]).trim();
  const operations = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-apply", "rebase-merge", "sequencer"];
  if (operations.some(name => existsSync(resolve(gitDir, name))) || git(["ls-files", "--unmerged"])) {
    throw new Error("Finish the Git operation before committing images.");
  }

  // Literal NUL-delimited paths handle long batches, spaces and Git wildcard characters.
  const options = ["--pathspec-from-file=-", "--pathspec-file-nul"];
  const input = paths.join("\0") + "\0";
  const message = "Save " + paths.length + " Codex image attachment" + (paths.length === 1 ? "" : "s");
  git(["add", "--intent-to-add", ...options], input);
  try {
    git(["commit", "--only", "-m", message, ...options], input);
  } catch (error) {
    git(["restore", "--staged", ...options], input);
    throw error;
  }
  console.log(message, git(["rev-parse", "HEAD"]).trim());
}

main(process.argv.slice(2));
