# Production delivery requirements

Never run end-to-end (E2E) tests on this project, including automated browser journeys against local, preview, or production environments. Use focused unit or component tests, static checks, and read-only deployment status checks as appropriate instead.

This repository is a production application. For every implementation task:

1. Preserve unrelated user changes and inspect the final diff before staging.
2. Choose validation proportionate to the files and behavior changed. Run focused tests or checks relevant to the task. The complete automated suite, whole-project TypeScript and lint checks, and production build are not required for every change; run full-project validation only when specifically requested for the task.
3. Fix failures in the selected validation before publishing.
4. Stage only the completed task's files and commit them with a clear, descriptive message.
5. Push the completed commit to `origin/main` without waiting for a separate user reminder.
6. Confirm the local branch matches `origin/main`.
7. Confirm the Vercel status for the exact pushed commit reaches `success`.
8. If Vercel fails, inspect the failure, fix it, rerun validation, commit, push, and verify again.
9. Do not report the task complete while changes are uncommitted, unpushed, or not successfully deployed.

Do not create background file watchers or commit unrelated work. Automatic delivery means Codex performs the validated commit, push, and deployment verification as the final phase of each completed task.

## Automatic Codex image commits

On every Codex task on `main`, including questions and image-only messages, automatically deliver new screenshot and image uploads in `.codex-attachments/` unless the user asks to keep them local. This is standing permission for those images only.

1. Before the final push or reply, run `node scripts/commit-codex-attachments.mjs` from the repository root. If there are no eligible images, continue normally.
2. Inspect the listed files. Run `node scripts/commit-codex-attachments.mjs --commit <batch>` with the printed batch ID to create a separate image-only commit. If the batch changed, review the new list first. Leave unrelated files and existing staged changes alone.
3. Push the image commit with the completed task to `origin/main` and follow steps 6–9 above, even when only images changed. Do not wait for a manual commit or reminder.
