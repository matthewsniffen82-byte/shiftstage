import { readFileSync } from "node:fs";

// Synthetic current-schema catalog. Preserve the historical snapshot as captured.
export const reviewedBuckets = JSON.parse(readFileSync(new URL("../fixtures/storage-current-access.json", import.meta.url), "utf8")).catalog.buckets.concat([
  { id: "dancer-photo-uploads", public: false, file_size_limit: 26214400, allowed_mime_types: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/octet-stream"] },
  { id: "retention-recovery", public: false, file_size_limit: 20971520, allowed_mime_types: ["application/json"] },
]);
