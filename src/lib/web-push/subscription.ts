/**
 * What a browser's push subscription must look like before the shop keeps it.
 *
 * A subscription is a URL the Worker will later POST to on the member's
 * behalf. Stored unchecked, it is a way to make the shop send requests to any
 * host an attacker names — so the endpoint must be https and belong to one of
 * the push services browsers actually use, and the keys must be the sizes
 * RFC 8291 encrypts to.
 */
import { base64UrlDecode, isUncompressedP256Point } from "./crypto";

/**
 * The push services of every browser that ships Web Push.
 *
 * Chrome, Edge-on-Android, Samsung Internet, Opera and Brave use FCM; Firefox
 * uses Mozilla's autopush; Safari (macOS and installed iOS apps) uses Apple's
 * web push service; Edge on Windows uses WNS, whose hosts are numbered.
 */
const PUSH_SERVICE_HOSTS: readonly RegExp[] = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

export function isKnownPushServiceHost(host: string): boolean {
  const lower = host.toLowerCase();
  return PUSH_SERVICE_HOSTS.some((pattern) => pattern.test(lower));
}

export const MAX_ENDPOINT_LENGTH = 1024;

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export type SubscriptionCheck =
  | { ok: true; subscription: PushSubscriptionInput }
  | { ok: false; error: "invalid_endpoint" | "unknown_push_service" | "invalid_keys" };

/** Accepts the `PushSubscription.toJSON()` shape: `{ endpoint, keys: { p256dh, auth } }`. */
export function checkPushSubscription(input: unknown): SubscriptionCheck {
  const row = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const keys = (row["keys"] && typeof row["keys"] === "object" ? row["keys"] : {}) as Record<
    string,
    unknown
  >;
  const endpoint = typeof row["endpoint"] === "string" ? row["endpoint"].trim() : "";
  if (!endpoint || endpoint.length > MAX_ENDPOINT_LENGTH) {
    return { ok: false, error: "invalid_endpoint" };
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { ok: false, error: "invalid_endpoint" };
  }
  // No credentials and no odd port: neither is anything a push service hands out.
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    return { ok: false, error: "invalid_endpoint" };
  }
  if (!isKnownPushServiceHost(url.hostname)) return { ok: false, error: "unknown_push_service" };

  const p256dh = typeof keys["p256dh"] === "string" ? keys["p256dh"].trim() : "";
  const auth = typeof keys["auth"] === "string" ? keys["auth"].trim() : "";
  try {
    if (!isUncompressedP256Point(base64UrlDecode(p256dh))) {
      return { ok: false, error: "invalid_keys" };
    }
    if (base64UrlDecode(auth).length !== 16) return { ok: false, error: "invalid_keys" };
  } catch {
    return { ok: false, error: "invalid_keys" };
  }
  return { ok: true, subscription: { endpoint: url.toString(), p256dh, auth } };
}

/**
 * A short, human label for the device, from its User-Agent — «Chrome · Android».
 *
 * Only the label is stored, never the User-Agent string itself: the settings
 * screen needs to say which device a subscription is, and nothing more.
 */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = String(userAgent ?? "");
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /SamsungBrowser\//.test(ua)
        ? "Samsung Internet"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Chrome\//.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : "Browser";
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Mac OS X/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}
