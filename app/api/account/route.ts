import { NextResponse } from "next/server";
import { apiError } from "@/src/lib/api";
import { readBoundedJsonObject } from "@/src/lib/bounded-json-body";
import { getAccountByUserId, setAccountState } from "@/src/lib/dancr/auth";
import { recoverVerifiedPublicAccount } from "@/src/lib/dancr/account-profile-recovery";
import { sendTransactionalEmail } from "@/src/lib/dancr/notification-delivery";
import { completePasswordRecovery, sendAccountEmailAction } from "@/src/lib/dancr/email-actions";
import type { AccountState } from "@/src/lib/dancr/types";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import { createRequestSupabaseContext } from "@/src/lib/supabase/request";
import { safeErrorMetadata } from "@/src/lib/security/safe-error-metadata";
import { passwordValidationMessage } from "@/src/lib/dancr/password-policy";
import { passwordLoginCompleted, passwordSetupCompleted, recordPasswordSetup } from "@/src/lib/dancr/password-setup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ACCOUNT_BODY_BYTES = 8_192;

export async function GET(request: Request) {
  try {
    const { client, user, session } = await createRequestSupabaseContext(request);
    const account = await recoverVerifiedPublicAccount(
      createAdminSupabaseClient(), user, await getAccountByUserId(client, user.id),
    );

    if (!account) {
      return NextResponse.json({ ok: false, error: "Account not found." }, { status: 404 });
    }

    return NextResponse.json({ ok: true, account, session, verifiedEmail: user.email_confirmed_at ? user.email || "" : "", passwordSetupComplete: passwordSetupCompleted(user), passwordLoginComplete: passwordLoginCompleted(user) }, {
      headers: { "cache-control": "private, no-store", "referrer-policy": "no-referrer" },
    });
  } catch (error) {
    return apiError(error, "Unable to load account.");
  }
}

export async function PATCH(request: Request) {
  try {
    const { client, user, session } = await createRequestSupabaseContext(request);
    const body = await readBoundedJsonObject(request, {
      maxBytes: MAX_ACCOUNT_BODY_BYTES,
      invalidMessage: "Invalid account update request.",
      tooLargeMessage: "Account update request is too large.",
    });
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";

    if (email) {
      if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
        return NextResponse.json({ ok: false, error: "Enter a valid email address." }, { status: 400 });
      }

      // Resolve required response context before accepting the email change.
      const account = await getAccountByUserId(client, user.id);
      const accountRole = account?.role === "dancer" || account?.role === "venue" ? account.role : "customer";
      const returnTo = accountRole === "customer" && body.returnTo === "/vip" ? "/vip" : `/dashboard/${accountRole}`;
      try {
        const sent = await sendAccountEmailAction(createAdminSupabaseClient(), { userId: user.id, purpose: "email_change", newEmail: email, returnTo });
        if (!sent) return NextResponse.json({ ok: false, error: "Email changes require an active account." }, { status: 403 });
      } catch (error) {
        console.warn("ACCOUNT_EMAIL_UPDATE_REJECTED", safeErrorMetadata(error));
        if (isTemporaryCredentialError(error as { status?: number; name?: string })) return credentialUnavailableResponse();
        return NextResponse.json({ ok: false, error: "Unable to update email. Check the address and try again." }, { status: 400 });
      }

      return NextResponse.json({
        ok: true,
        account,
        session,
        message: "Check both your current and new email inboxes and confirm both links. Your sign-in email will change after both confirmations.",
      });
    }

    if (password) {
      const passwordError = passwordValidationMessage(password);
      if (passwordError) return NextResponse.json({ ok: false, error: passwordError }, { status: 400 });

      // Resolve required response context before committing the credential change.
      const account = await getAccountByUserId(client, user.id);
      const isFirstPasswordSetup = account?.role === "customer" && !passwordSetupCompleted(user);
      const { error } = await client.auth.updateUser({ password });

      // A confirmed match already satisfies the requested password; finish the normal update flow.
      if (error && error.code !== "same_password") {
        console.warn("ACCOUNT_PASSWORD_UPDATE_REJECTED", safeErrorMetadata(error));
        if (isTemporaryCredentialError(error)) return credentialUnavailableResponse();
        return NextResponse.json({ ok: false, error: "Unable to update password. Check the password and try again." }, { status: 400 });
      }

      // A matching password produces no database update, so close its recovery links explicitly.
      if (error?.code === "same_password") await completePasswordRecovery(createAdminSupabaseClient(), user.id);

      const passwordSetupComplete = account?.role === "customer"
        ? await recordPasswordSetup(createAdminSupabaseClient, user) : undefined;

      let signOutError: unknown = null;
      try {
        ({ error: signOutError } = await client.auth.signOut({ scope: "others" }));
      } catch (error) {
        signOutError = error;
      }
      if (signOutError) {
        console.warn(JSON.stringify({
          event: "account.password_other_sessions_revoke_failed",
          ...safeErrorMetadata(signOutError),
        }));
      }

      if (user.email) {
        const delivery = await sendTransactionalEmail({
          category: "account",
          to: user.email,
          subject: isFirstPasswordSetup
            ? "Your MyDancr password is now set"
            : "Your MyDancr password was changed",
          text: [
            isFirstPasswordSetup
              ? "Your MyDancr password is now set. You can sign in using your email and password."
              : "Your MyDancr password was changed successfully.",
            "",
            signOutError
              ? "We could not confirm that your other sessions were signed out. Contact support if you need help securing another device."
              : "Other active MyDancr sessions were signed out for your security.",
            isFirstPasswordSetup
              ? "If you did not set this password, reset it immediately from the MyDancr sign-in page and contact support@mydancr.com."
              : "If you did not make this change, reset your password immediately from the MyDancr sign-in page and contact support@mydancr.com.",
            "",
            "MyDancr will never ask you to send your password or reset code by email.",
          ].join("\n"),
        }).catch(() => ({ delivered: false }));
        if (!delivery.delivered) {
          console.warn(JSON.stringify({
            event: "account.password_change_alert_delivery_failed",
          }));
        }
      }

      return NextResponse.json({
        ok: true, account, session, passwordSetupComplete,
        otherSessionsRevoked: !signOutError,
        message: signOutError
          ? "Password updated. We could not confirm that other sessions were signed out."
          : "Password updated. Other sessions were signed out.",
      });
    }

    if (body.accountState !== "active" && body.accountState !== "disabled") {
      return NextResponse.json({ ok: false, error: "Account state must be active or disabled." }, { status: 400 });
    }
    const accountState: AccountState = body.accountState;

    const account = await setAccountState(client, user.id, accountState, createAdminSupabaseClient());
    console.info(JSON.stringify({
      event: accountState === "disabled" ? "account.self_disabled" : "account.self_reactivated",
      userId: user.id,
      role: account.role,
    }));
    return NextResponse.json({ ok: true, account, session });
  } catch (error) {
    return apiError(error, "Unable to update account.");
  }
}

export async function DELETE(request: Request) {
  try {
    const { client, user } = await createRequestSupabaseContext(request);
    const admin = createAdminSupabaseClient();
    const account = await setAccountState(client, user.id, "deleted", admin);
    console.info(JSON.stringify({ event: "account.self_deleted", userId: user.id, role: account.role }));
    const { error: deleteUserError } = await admin.auth.admin.deleteUser(user.id);

    if (deleteUserError) {
      return NextResponse.json(
        {
          ok: false,
          error: "Account was marked deleted, but the login could not be removed. Contact admin before signing up again with this email.",
        },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true, account });
  } catch (error) {
    return apiError(error, "Unable to delete account.");
  }
}

function isTemporaryCredentialError(error: { status?: number; name?: string }) {
  return error.status === 0 || error.status === 408 || error.status === 429 || Number(error.status) >= 500 || error.name === "AuthRetryableFetchError";
}

function credentialUnavailableResponse() {
  return NextResponse.json({ ok: false, code: "UNAVAILABLE", error: "We couldn't confirm the account update. Please check your connection. For a password change, try signing in with the new password before requesting another reset." }, { status: 503 });
}
