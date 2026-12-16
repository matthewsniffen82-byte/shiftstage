import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const script = "scripts/commit-codex-attachments.mjs";
const folder = ".codex-attachments/00118ac2-75b5-4468-8ca8-6779fe12665b/9a41d927-1ec8-4ba3-b632-b760745908c6";
const jpg = Buffer.from("ffd8ffe0ffd9", "hex");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "codex-images-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const options = { cwd, encoding: "utf8", windowsHide: true, stdio: "pipe" };
  const git = (...args) => execFileSync("git", args, options).trim();
  const run = (...args) => execFileSync(process.execPath, [script, ...args], options).trim();
  const write = (path, data) => writeFileSync(join(cwd, path), data);
  mkdirSync(join(cwd, folder), { recursive: true });
  mkdirSync(join(cwd, "scripts"));
  copyFileSync(new URL("./commit-codex-attachments.mjs", import.meta.url), join(cwd, script));
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Image test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", ".git/hooks-disabled");
  write(".gitignore", "ignored.jpg\n");
  write("app.txt", "original");
  write(folder + "/old.jpg", jpg);
  git("add", "--", ".gitignore", "app.txt", folder);
  git("commit", "-qm", "Initial");
  return { git, run, write };
}

test("commits 123 new images exactly once, preserving staged and unstaged work", t => {
  const { git, run, write } = fixture(t);
  write("app.txt", "staged");
  git("add", "app.txt");
  write("app.txt", "unstaged");
  write(folder + "/old.jpg", "local edit");
  write(folder + "/ignored.jpg", jpg);
  write(folder + "/fake.jpg", "plain text");
  write(folder + "/notes.txt", "notes");
  write(".codex-attachments/other.jpg", jpg);
  write("unrelated.jpg", jpg);
  const before = git("status", "--porcelain", "-uall");
  const images = Array.from({ length: 123 }, (_, i) => folder + "/screen [" + i + "].jpg");
  for (const path of images) write(path, jpg);
  const preview = run();
  const batch = preview.match(/Batch ([a-f0-9]+)$/)[1];
  assert.equal(preview.split("\n").length, 124);
  assert.equal(git("diff", "--cached", "--name-only"), "app.txt");
  run("--commit", batch);
  assert.deepEqual(git("diff", "--name-only", "HEAD^", "HEAD").split("\n"), images.sort());
  assert.equal(git("status", "--porcelain", "-uall"), before);
  assert.equal(git("show", ":app.txt"), "staged");
  assert.match(run(), /No eligible/);
  assert.equal(git("rev-list", "--count", "HEAD"), "2");
});

test("rejects changed images and other branches, and preserves staged deletions", t => {
  const { git, run, write } = fixture(t);
  git("rm", "--cached", folder + "/old.jpg");
  assert.match(run(), /No eligible/);
  const path = folder + "/new.png";
  write(path, Buffer.from("89504e470d0a1a0a", "hex"));
  const batch = run().match(/Batch ([a-f0-9]+)$/)[1];
  write(path, Buffer.from("89504e470d0a1a0aff", "hex"));
  assert.throws(() => run("--commit", batch), /Images changed/);
  git("switch", "-c", "other");
  assert.throws(() => run("--commit", batch), /require main/);
  assert.equal(git("diff", "--cached", "--name-status"), "D\t" + folder + "/old.jpg");
  assert.equal(git("rev-list", "--count", "HEAD"), "1");
});
