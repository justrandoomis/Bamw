import { createFileRoute } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";

import {
  PASSWORD_CREATE_FRESH_SECONDS,
  passwordProblem,
  type PasswordStatus,
} from "@/lib/account-password";
import { sessionSecretConfigured, verifyPassword } from "@/lib/crypto.server";
import { setUserPassword } from "@/lib/db.server";
import { body, guard, json } from "@/lib/http.server";
import { hashLoginCode } from "@/lib/login-code.server";
import { normalizeLoginCode } from "@/lib/loginCode";
import { sendPasswordChangedNotice } from "@/lib/password-notice.server";
import { isPlaceholderEmail } from "@/lib/phone";
import { consumeRateLimit } from "@/lib/rate-limit.server";
import { constantTimeEqual, rejectCrossSiteMutation } from "@/lib/security.server";
import { carriedAuth, requireUser, sessionAuthAt, setSessionCookie } from "@/lib/session.server";
import type { User } from "@/lib/types";

/**
 * A member's own password, from the settings screen.
 *
 * GET  → what the screen needs to draw the security section.
 * POST → `{ current?, loginCode?, next }`: change the password, or create the
 *        first one on an account that never had one.
 *
 * The session cookie is signed over a fingerprint that includes the password
 * hash (`sessionFingerprint` in session.server.ts), so writing a new hash ends
 * every session the account had — on every device — in the same statement.
 * That is what «sign the other devices out» means here; this device alone is
 * handed a fresh cookie in the response and stays signed in.
 */

/*
  Wrong guesses are slowed per account (from any address, so spreading the
  guesses over many networks gains nothing) and per address (so one network
  cannot walk through many accounts it holds sessions for). Every attempt that
  has to be checked counts, the right one included — the same rule sign-in
  uses — so once the limit is met even the right password waits it out, and a
  guesser learns nothing from which attempt was refused.
*/
const PER_ACCOUNT = { limit: 5, windowSeconds: 15 * 60 };
const PER_ADDRESS = { limit: 20, windowSeconds: 15 * 60 };

function refuse(
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  return json({ error, ...extra }, { status, headers });
}

function statusFor(user: User, authAt: number | undefined): PasswordStatus {
  const openUntil =
    !user.passwordHash && authAt ? (authAt + PASSWORD_CREATE_FRESH_SECONDS) * 1000 : 0;
  const email = user.email && !isPlaceholderEmail(user.email) ? user.email : null;
  return {
    hasPassword: Boolean(user.passwordHash),
    provider: user.provider ?? "password",
    hasLoginCode: Boolean(user.loginCodeHash),
    createOpenUntil: openUntil > Date.now() ? new Date(openUntil).toISOString() : null,
    email,
    emailVerified: Boolean(email && user.emailVerifiedAt),
    phone: user.phone || null,
    phoneVerified: Boolean(user.phone && user.phoneVerifiedAt),
  };
}

/** Keep the notice running after the reply has gone; outside a Worker it just runs. */
function afterReply(work: Promise<unknown>) {
  const settled = work.catch(() => undefined);
  try {
    const context = getGlobalStartContext() as
      { ctx?: { waitUntil?: (promise: Promise<unknown>) => void } } | undefined;
    context?.ctx?.waitUntil?.(settled);
  } catch {
    // No request context (tests, local Node): the promise runs on its own.
  }
}

async function loginCodeMatches(user: User, raw: string): Promise<boolean> {
  const code = normalizeLoginCode(raw);
  if (!code || !user.loginCodeHash) return false;
  return constantTimeEqual(await hashLoginCode(code), user.loginCodeHash);
}

export const Route = createFileRoute("/api/account-password")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const user = await requireUser(request);
          return json(statusFor(user, await sessionAuthAt(request)));
        }, "account-password"),

      POST: async ({ request }) =>
        guard(async () => {
          /*
            The session cookie is SameSite=None in production (Telegram's
            in-app browsers need it), so the browser would attach it to a form
            another site posts here. A cross-site request is refused, and so is
            any body that is not JSON: a plain HTML form cannot send
            `application/json` without a CORS preflight this route never grants.
          */
          const crossSite = rejectCrossSiteMutation(request);
          if (crossSite) return crossSite;
          if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) {
            return refuse(415, "unsupported_media_type");
          }
          const user = await requireUser(request);
          if (!sessionSecretConfigured()) {
            return refuse(503, "إعداد جلسات الحساب غير مكتمل على الخادم حالياً");
          }
          const data = await body<{ current?: unknown; loginCode?: unknown; next?: unknown }>(
            request,
          );
          const next = typeof data.next === "string" ? data.next : "";
          const current = typeof data.current === "string" ? data.current : "";
          const loginCode = typeof data.loginCode === "string" ? data.loginCode : "";

          const problem = passwordProblem(next);
          if (problem) {
            return refuse(400, "كلمة المرور يجب أن تكون من ٨ إلى ١٢٨ حرفاً", { field: "next" });
          }

          const creating = !user.passwordHash;

          if (!creating) {
            if (!current) {
              return refuse(400, "اكتب كلمة المرور الحالية", { field: "current" });
            }
            const gate = await chargeGuess(request, user.id);
            if (!gate.allowed) return tooMany(gate.retryAfter);
            if (!(await verifyPassword(current, user.passwordHash))) {
              console.warn("[account-password] wrong current password");
              return refuse(400, "كلمة المرور الحالية غير صحيحة", { field: "current" });
            }
            if (current === next) {
              return refuse(400, "اختر كلمة مرور جديدة تختلف عن الحالية", { field: "next" });
            }
          } else {
            /*
              No password yet — the account signs in with Google, Telegram, a
              phone code or a login code. Holding its session is the only proof
              on offer, and a session can be an old cookie on a shared or lost
              phone: letting that set a password would hand whoever holds it a
              permanent way in that outlives the cookie.

              So the session must be fresh: its recorded proof time
              (`sessionAuthAt`, set only by a real sign-in and carried — not
              reset — when a session is merely re-issued, as a new login code
              does) is within PASSWORD_CREATE_FRESH_SECONDS, i.e. the member
              just proved who they are to Google, to their phone or to
              Telegram. A cookie from before that time was recorded is never
              fresh. A login-code account
              may instead type its code here, which is the same proof without
              signing out. Anything else is asked to sign in again. On top of
              that, setting the hash ends every other session (see above), and
              the member is told on Telegram and by email.
            */
            const authAt = await sessionAuthAt(request);
            const fresh =
              authAt !== undefined && Date.now() / 1000 - authAt <= PASSWORD_CREATE_FRESH_SECONDS;
            if (!fresh) {
              if (!loginCode) {
                return refuse(
                  403,
                  "لحماية حسابك، سجّل الدخول من جديد ثم أنشئ كلمة المرور خلال ١٥ دقيقة",
                  { reauth: true },
                );
              }
              const gate = await chargeGuess(request, user.id);
              if (!gate.allowed) return tooMany(gate.retryAfter);
              if (!(await loginCodeMatches(user, loginCode))) {
                console.warn("[account-password] wrong login code");
                return refuse(400, "كود الدخول غير صحيح", { field: "loginCode" });
              }
            }
          }

          await setUserPassword(user.id, next);
          /*
            The new hash already signed every session out; this one gets a new
            cookie that keeps the old proof time, so a password change never
            makes the session look like a fresh sign-in.
          */
          const cookie = await setSessionCookie(user.id, request, await carriedAuth(request));
          afterReply(
            sendPasswordChangedNotice(user.id, { kind: creating ? "created" : "changed" }),
          );
          return json({ ok: true, created: creating }, { headers: { "set-cookie": cookie } });
        }, "account-password"),
    },
  },
});

/*
  Both buckets are charged on every checked attempt; the address bucket is
  charged even when the account one is already over, so the wait reported is
  the longer of the two.
*/
async function chargeGuess(
  request: Request,
  userId: string,
): Promise<{ allowed: boolean; retryAfter: number }> {
  const account = await consumeRateLimit(
    request,
    "account-password",
    PER_ACCOUNT.limit,
    PER_ACCOUNT.windowSeconds,
    userId,
    { anyAddress: true },
  );
  const address = await consumeRateLimit(
    request,
    "account-password-ip",
    PER_ADDRESS.limit,
    PER_ADDRESS.windowSeconds,
  );
  return {
    allowed: account.allowed && address.allowed,
    retryAfter: Math.max(
      1,
      account.allowed ? 0 : account.retryAfter,
      address.allowed ? 0 : address.retryAfter,
    ),
  };
}

function tooMany(retryAfter: number) {
  return refuse(
    429,
    "محاولات كثيرة، انتظر قليلاً ثم حاول مجدداً",
    { retryAfter },
    { "retry-after": String(retryAfter) },
  );
}
