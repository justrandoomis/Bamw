/**
 * @vitest-environment node
 */
/**
 * A push subscription is a URL the Worker will POST to later. Kept unchecked,
 * it would let anyone signed in make the shop send requests to a host of
 * their choosing — so only https endpoints on the push services browsers
 * really use are kept, with keys of the sizes RFC 8291 encrypts to.
 */
import { describe, expect, it } from "vitest";

import { base64UrlEncode } from "./crypto";
import { checkPushSubscription, deviceLabel, isKnownPushServiceHost } from "./subscription";

const p256dh = base64UrlEncode(new Uint8Array([4, ...new Array(64).fill(7)]));
const auth = base64UrlEncode(new Uint8Array(16).fill(3));
const sub = (endpoint: string, keys: Record<string, string> = { p256dh, auth }) => ({
  endpoint,
  keys,
});

describe("a browser subscription", () => {
  it("is kept from each browser's own push service", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc:APA91b",
      "https://updates.push.services.mozilla.com/wpush/v2/gAAAAA",
      "https://web.push.apple.com/QGuQyavXutnMH",
      "https://wns2-par02p.notify.windows.com/w/?token=BQYAAA",
    ]) {
      const checked = checkPushSubscription(sub(endpoint));
      expect(checked.ok, endpoint).toBe(true);
    }
  });

  it("is refused anywhere else, or over anything but https", () => {
    expect(checkPushSubscription(sub("https://evil.example/fcm/send/x"))).toEqual({
      ok: false,
      error: "unknown_push_service",
    });
    expect(checkPushSubscription(sub("https://fcm.googleapis.com.evil.example/x")).ok).toBe(false);
    expect(checkPushSubscription(sub("http://fcm.googleapis.com/fcm/send/x")).ok).toBe(false);
    expect(checkPushSubscription(sub("https://user:pw@fcm.googleapis.com/x")).ok).toBe(false);
    expect(checkPushSubscription(sub("https://fcm.googleapis.com:8443/x")).ok).toBe(false);
    expect(checkPushSubscription(sub(`https://fcm.googleapis.com/${"a".repeat(1100)}`)).ok).toBe(
      false,
    );
    expect(checkPushSubscription(sub("not a url")).ok).toBe(false);
    expect(checkPushSubscription(null).ok).toBe(false);
    expect(isKnownPushServiceHost("notify.windows.com.evil.example")).toBe(false);
  });

  it("must carry a P-256 key and a 16-byte secret", () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
    expect(checkPushSubscription(sub(endpoint, { p256dh: auth, auth })).ok).toBe(false);
    expect(checkPushSubscription(sub(endpoint, { p256dh, auth: p256dh })).ok).toBe(false);
    expect(checkPushSubscription(sub(endpoint, { p256dh: "!!!", auth })).ok).toBe(false);
    expect(checkPushSubscription(sub(endpoint, {})).ok).toBe(false);
  });
});

describe("the device label", () => {
  it("names the browser and system, and keeps nothing else of the User-Agent", () => {
    expect(
      deviceLabel(
        "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
      ),
    ).toBe("Chrome · Android");
    expect(
      deviceLabel(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari · iOS");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36 Edg/131.0")).toBe(
      "Edge · Windows",
    );
    expect(deviceLabel(null)).toBe("Browser");
  });
});
