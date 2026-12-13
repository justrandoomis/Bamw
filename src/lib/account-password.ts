/**
 * A member's own password: the rules both sides agree on, and the two calls
 * the settings screens make to `/api/account-password`.
 *
 * The length rule is the one sign-up and password reset already enforce
 * (`/api/auth`, `/api/otp`): 8 to 128 characters, nothing else required. The
 * strength hint is advice on screen, never a reason to refuse — a rule the
 * server does not hold would only be a rule the next client forgets.
 */

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** How long after signing in a password-less account may create a password. */
export const PASSWORD_CREATE_FRESH_SECONDS = 15 * 60;

export type PasswordProblem = "short" | "long";

export function passwordProblem(password: string): PasswordProblem | undefined {
  if (password.length < PASSWORD_MIN) return "short";
  if (password.length > PASSWORD_MAX) return "long";
  return undefined;
}

/**
 * The passwords people reach for first. Not a dictionary — only enough that a
 * member who types one is told so instead of being shown «قوية».
 */
const OBVIOUS = [
  "password",
  "12345678",
  "123456789",
  "1234567890",
  "qwertyui",
  "qwerty123",
  "11111111",
  "00000000",
  "iloveyou",
  "banana123",
  "nintendo",
];

/** 0 nothing typed · 1 weak · 2 fair · 3 good · 4 strong. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  if (password.length < PASSWORD_MIN) return 1;
  const lower = password.toLowerCase();
  if (OBVIOUS.some((word) => lower.includes(word)) || /^(.)\1+$/.test(password)) return 1;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  let score = 1;
  if (password.length >= 10) score += 1;
  if (password.length >= 14) score += 1;
  if (kinds >= 2) score += 1;
  if (kinds >= 3) score += 1;
  return Math.min(4, score) as 1 | 2 | 3 | 4;
}

/** What the settings screens need to know about the member's sign-in. */
export interface PasswordStatus {
  hasPassword: boolean;
  provider: "password" | "google" | "apple" | "code";
  hasLoginCode: boolean;
  /** a password-less account may create one without any further proof until then (ISO) */
  createOpenUntil: string | null;
  email: string | null;
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
}

export interface PasswordChangeInput {
  /** the password in use now — required when the account has one */
  current?: string;
  /** a password-less code account may prove itself with its login code instead */
  loginCode?: string;
  next: string;
}

export interface PasswordChangeAnswer {
  ok: true;
  created: boolean;
}

/** A refusal the form can place next to the field it is about. */
export class PasswordChangeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly field?: "current" | "next" | "loginCode",
    readonly reauth = false,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "PasswordChangeError";
  }
}

const ENDPOINT = "/api/account-password";

export async function fetchPasswordStatus(): Promise<PasswordStatus> {
  const res = await fetch(ENDPOINT, { credentials: "include" });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as PasswordStatus;
}

/**
 * Plain `fetch`, not `api.fetch`: that one retries a POST that timed out, and a
 * password change that went through but lost its reply would then be retried
 * with a «current» password that is no longer current — counted as a wrong
 * guess and shown as a failure for a change that worked.
 */
export async function submitPasswordChange(
  input: PasswordChangeInput,
): Promise<PasswordChangeAnswer> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new PasswordChangeError("تعذر الاتصال بالخادم، حاول مرة أخرى", 0);
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    field?: "current" | "next" | "loginCode";
    reauth?: boolean;
    retryAfter?: number;
    created?: boolean;
  };
  if (!res.ok) {
    throw new PasswordChangeError(
      data.error && data.error !== "server_error" ? data.error : "حدث خطأ، حاول مرة أخرى",
      res.status,
      data.field,
      Boolean(data.reauth),
      data.retryAfter,
    );
  }
  return { ok: true, created: Boolean(data.created) };
}
