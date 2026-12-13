/**
 * @vitest-environment node
 */
/**
 * Browser push is two pieces of cryptography the shop now does itself, in
 * WebCrypto, because the usual library is built on Node's `crypto` and a
 * Worker has none. Written by hand, they are held here to the standards:
 *
 *   - the body encryption to RFC 8291's own worked example, byte for byte —
 *     a push service delivers a body it cannot decrypt either way, so a wrong
 *     byte would show up only as a member who never gets a notification;
 *   - the VAPID token to what RFC 8292 and JWS ES256 require, verified with
 *     the public key the way a push service verifies it.
 */
import { describe, expect, it } from "vitest";

import {
  base64UrlDecode,
  base64UrlEncode,
  encryptPushPayload,
  vapidAuthorization,
  vapidKeysUsable,
} from "./crypto";

/* RFC 8291, Appendix A — every value as printed there, wrapped lines joined. */
const RFC = {
  plaintext: "V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24",
  asPublic:
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublic:
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  authSecret: "BTBZMqHH6r4Tts7J_aSIgg",
  header:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  ciphertext: "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ",
};

const fromB64 = base64UrlDecode;

describe("the encrypted body (RFC 8291)", () => {
  it("is the RFC's own example, byte for byte", async () => {
    const body = await encryptPushPayload(
      fromB64(RFC.plaintext),
      fromB64(RFC.uaPublic),
      fromB64(RFC.authSecret),
      {
        salt: fromB64(RFC.salt),
        senderKeys: { publicKey: fromB64(RFC.asPublic), privateKey: fromB64(RFC.asPrivate) },
      },
    );
    const header = fromB64(RFC.header);
    expect(header.length).toBe(86);
    expect(base64UrlEncode(body.slice(0, 86))).toBe(RFC.header);
    expect(base64UrlEncode(body.slice(86))).toBe(RFC.ciphertext);
  });

  it("uses a fresh salt and sender key for every message", async () => {
    const args = [
      new TextEncoder().encode("hi"),
      fromB64(RFC.uaPublic),
      fromB64(RFC.authSecret),
    ] as const;
    const a = await encryptPushPayload(...args);
    const b = await encryptPushPayload(...args);
    // Salt (0..16) and sender key (21..86) both differ: no key is ever reused.
    expect(base64UrlEncode(a.slice(0, 16))).not.toBe(base64UrlEncode(b.slice(0, 16)));
    expect(base64UrlEncode(a.slice(21, 86))).not.toBe(base64UrlEncode(b.slice(21, 86)));
    // Record size 4096, key id length 65: the header every push service reads.
    expect(new DataView(a.buffer).getUint32(16)).toBe(4096);
    expect(a[20]).toBe(65);
  });

  it("refuses keys of the wrong size and a body that cannot fit one record", async () => {
    const text = new TextEncoder().encode("x");
    await expect(
      encryptPushPayload(text, new Uint8Array(33), fromB64(RFC.authSecret)),
    ).rejects.toThrow();
    await expect(
      encryptPushPayload(text, fromB64(RFC.uaPublic), new Uint8Array(8)),
    ).rejects.toThrow();
    await expect(
      encryptPushPayload(new Uint8Array(4090), fromB64(RFC.uaPublic), fromB64(RFC.authSecret)),
    ).rejects.toThrow("payload too large");
  });
});

async function freshKeys() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return {
    verifyKey: pair.publicKey,
    keys: { publicKey: base64UrlEncode(raw), privateKey: jwk.d!, subject: "https://banan.to" },
  };
}

describe("the VAPID token (RFC 8292)", () => {
  it("is an ES256 JWT for the push service's origin, signed by the shop's key", async () => {
    const { keys, verifyKey } = await freshKeys();
    const now = Date.UTC(2026, 11, 13, 12, 0, 0);
    const header = await vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc123:def",
      keys,
      now,
    );

    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, token, k] = match!;
    expect(k).toBe(keys.publicKey);

    const [h, c, s] = token!.split(".");
    const decode = (part: string) => JSON.parse(new TextDecoder().decode(base64UrlDecode(part)));
    expect(decode(h!)).toEqual({ typ: "JWT", alg: "ES256" });
    const claims = decode(c!);
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.sub).toBe("https://banan.to");
    // Twelve hours: inside RFC 8292's 24-hour ceiling with room for clock skew.
    expect(claims.exp).toBe(now / 1000 + 12 * 60 * 60);

    // A JWS ES256 signature is r || s, 64 bytes, and verifies with the public key.
    const signature = base64UrlDecode(s!);
    expect(signature.length).toBe(64);
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifyKey,
      new Uint8Array(signature),
      new TextEncoder().encode(`${h}.${c}`),
    );
    expect(ok).toBe(true);
  });

  it("is only attempted with keys of the right shape and a contact subject", async () => {
    const { keys } = await freshKeys();
    expect(vapidKeysUsable(keys)).toBe(true);
    expect(vapidKeysUsable({ ...keys, subject: "support@banan.to" })).toBe(false);
    expect(vapidKeysUsable({ ...keys, subject: "mailto:support@banan.to" })).toBe(true);
    expect(vapidKeysUsable({ ...keys, publicKey: keys.privateKey })).toBe(false);
    expect(vapidKeysUsable({ ...keys, privateKey: "" })).toBe(false);
    expect(vapidKeysUsable(null)).toBe(false);
  });
});
