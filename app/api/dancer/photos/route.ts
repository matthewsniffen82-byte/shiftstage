import { after, NextResponse } from "next/server";
import { apiError } from "@/src/lib/api";
import { readBoundedFormData } from "@/src/lib/bounded-form-data";
import { readBoundedJsonObject } from "@/src/lib/bounded-json-body";
import { deleteOwnDancerPhoto } from "@/src/lib/dancr/dancer";
import { moderateAndStoreDancerPhoto, scheduleDancerPhotoReview, retryOwnDancerPhotoReview } from "@/src/lib/dancr/image-moderation";
import { readReservedPhotoUpload } from "@/src/lib/dancr/photo-upload-reservation";
import { MAX_DANCR_RAW_UPLOAD_BYTES } from "@/src/lib/dancr/image-validation";
import {
  DancerMediaRateLimitError,
  enforceDancerMediaRequestRateLimit,
} from "@/src/lib/dancr/media-request-rate-limit";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { createRequestSupabaseContext } from "@/src/lib/supabase/request";
import { dancerMediaEditor, assertEditorMedia, clubPhotoInput, editClubMedia } from "@/src/lib/dancr/dancer-media-editor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MAX_PHOTO_ACTION_BODY_BYTES = 2_048;
const MAX_PHOTO_UPLOAD_BODY_BYTES = MAX_DANCR_RAW_UPLOAD_BYTES + 64 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  try {
    const { client, user, session } = await createRequestSupabaseContext(request, { role: "dancer", allowProfileSetup: true });
    const admin = createAdminSupabaseClient();
    const editor = await dancerMediaEditor(admin, user.id, request);
    await enforceDancerMediaRequestRateLimit(admin, {
      media: "image",
      request,
      userId: user.id,
    });
    if (request.headers.get("content-type")?.split(";", 1)[0] === "application/json") {
      const body = await readBoundedJsonObject(request, { maxBytes: 2048, invalidMessage: "Invalid photo upload.", tooLargeMessage: "Invalid photo upload." });
      const input = await readReservedPhotoUpload(admin, user.id, body.uploadId, editor.venueId);
      const result = await moderateAndStoreDancerPhoto(client, admin, { ...await clubPhotoInput(admin, user.id, editor, input), deferModeration: true, ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "" });
      scheduleDancerPhotoReview(admin, result, after);
      return NextResponse.json({ ok: result.decision !== "rejected", ...result, session }, { status: result.decision === "rejected" ? 422 : 200, headers: { "Cache-Control": "no-store" } });
    }
    const formData = await readBoundedFormData(request, {
      maxBytes: MAX_PHOTO_UPLOAD_BODY_BYTES,
      invalidMessage: "Invalid photo upload request.",
      tooLargeMessage: "Photo upload request is too large.",
    });
    const file = formData.get("file");

    if (!(file instanceof Blob)) {
      return NextResponse.json({ ok: false, error: "Photo file is required." }, { status: 400 });
    }

    const result = await moderateAndStoreDancerPhoto(client, admin, await clubPhotoInput(admin, user.id, editor, {
      file,
      deferModeration: true,
      userId: user.id,
      isPrimary: formData.get("isPrimary") === "true",
      sortOrder: parseOptionalInteger(formData.get("sortOrder")),
      altText: parseOptionalText(formData.get("altText")),
      replaceExisting: formData.get("replaceExisting") === "true",
      replacementPhotoId: parseOptionalText(formData.get("replacementPhotoId")),
      uploadContext: formData.get("isPrimary") === "true" ? "profile_main" : "profile_gallery",
      idempotencyKey: request.headers.get("idempotency-key") || parseOptionalText(formData.get("idempotencyKey")),
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "",
    }));

    scheduleDancerPhotoReview(admin, result, after);
    const status = result.decision === "rejected" ? 422 : 200;
    return NextResponse.json({ ok: result.decision !== "rejected", ...result, session }, { status });
  } catch (error) {
    if (error instanceof DancerMediaRateLimitError) {
      return NextResponse.json(
        { ok: false, error: "Too many photo uploads. Wait before uploading again." },
        { status: 429, headers: { "retry-after": String(error.retryAfterSeconds) } },
      );
    }
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("Image moderation ")) {
      return apiError(error, "Unable to upload dancer photo.", 503);
    }
    return apiError(error, "Unable to upload dancer photo.");
  }
}

export async function PATCH(request: Request) {
  try {
    const { client, user, session } = await createRequestSupabaseContext(request, { role: "dancer", allowProfileSetup: true });
    const body = await readBoundedJsonObject(request, { maxBytes: MAX_PHOTO_ACTION_BODY_BYTES,
      invalidMessage: "Invalid photo retry request.", tooLargeMessage: "Photo retry request is too large." });
    if (!["retry", "dismiss-rejected"].includes(String(body.action)) || typeof body.photoId !== "string" || !UUID_PATTERN.test(body.photoId)) {
      return NextResponse.json({ ok: false, error: "Invalid photo retry request." }, { status: 400 });
    }
    const admin = createAdminSupabaseClient();
    const editor = await dancerMediaEditor(admin, user.id, request);
    if (editor.venueId) {
      await assertEditorMedia(admin, user.id, editor, "photo", body.photoId);
      if (body.action === "dismiss-rejected") {
        await editClubMedia(admin, user.id, editor, "photo", body.photoId, "remove");
        return NextResponse.json({ ok: true, dismissedId: body.photoId, session });
      }
    }
    if (body.action === "dismiss-rejected") {
      const photo = await deleteOwnDancerPhoto(client, user.id, body.photoId, admin, after, true);
      return NextResponse.json({ ok: true, dismissedId: photo.id, session }, { headers: { "Cache-Control": "no-store" } });
    }
    await enforceDancerMediaRequestRateLimit(admin, { media: "image", request, userId: user.id });
    const result = await retryOwnDancerPhotoReview(admin, user.id, body.photoId);
    return NextResponse.json({ ok: true, ...result, session }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof DancerMediaRateLimitError) {
      return NextResponse.json({ ok: false, error: "Too many review requests. Please wait before retrying." },
        { status: 429, headers: { "retry-after": String(error.retryAfterSeconds) } });
    }
    return apiError(error, "Unable to retry photo review.");
  }
}

export async function DELETE(request: Request) {
  try {
    const { client, user, session } = await createRequestSupabaseContext(request, { role: "dancer" });
    const body = await readBoundedJsonObject(request, {
      maxBytes: MAX_PHOTO_ACTION_BODY_BYTES,
      invalidMessage: "Invalid photo deletion request.",
      tooLargeMessage: "Photo deletion request is too large.",
    });
    const photoId = typeof body?.photoId === "string" ? body.photoId.trim() : "";

    if (!UUID_PATTERN.test(photoId)) {
      return NextResponse.json({ ok: false, error: "Valid photo id is required." }, { status: 400 });
    }

    // Confirm metadata deletion first; Vercel keeps file cleanup alive after the response.
    const admin = createAdminSupabaseClient();
    const editor = await dancerMediaEditor(admin, user.id, request);
    const photo = editor.venueId ? await editClubMedia(admin, user.id, editor, "photo", photoId, "remove")
      : await deleteOwnDancerPhoto(client, user.id, photoId, admin, after);
    return NextResponse.json({ ok: true, photo, session });
  } catch (error) {
    return apiError(error, "Unable to delete dancer photo.");
  }
}

function parseOptionalInteger(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? number : undefined;
}

function parseOptionalText(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
