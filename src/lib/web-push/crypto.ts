/**
 * Web Push, the two pieces of cryptography it needs, in WebCrypto alone.
 *
 * - RFC 8292 (VAPID): every push request carries a short ES256 JWT signed with
 *   the shop's key, so a push service knows which application server is
 *   sending and can refuse anyone else who learnt an endpoint.
 * - RFC 8291 (Message Encryption for Web Push): the body is encrypted to the
 *   browser's own key with the `aes128gcm` content coding of RFC 8188, so the
 *   push service carries it without being able to read it.
 *
 * ## Why not the `web-push` package
 *
 * It is built on Node's `crypto` and `https`, neither of which a Worker has,
 * and it brings a dependency tree for what is ~150 lines of HKDF, ECDH and
 * AES-GCM. Everything here is `crypto.subtle`, which the Worker, the browser
 * and Node 20+ all have, and the encryption is held to the RFC 8291 Appendix A
 * vector byte for byte in `-a-push-is-sealed-the-way-the-rfc-seals-it.test.ts`.
 *
 * ## Key format
 *
 * The owner's keys are the format every push library prints:
 *   VAPID_PUBLIC_KEY  — base64url of the 65-byte uncompressed P-256 point
 *   VAPID_PRIVATE_KEY — base64url of the 32-byte private scalar `d`
 * `scripts/generate-vapid-keys.mjs` makes a pair.
 */

const encoder = new TextEncoder();

/* --------------------------------------------------------------- base64url */

export function base64UrlEncode(bytes: Uint8Array | ArrayBuffer): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (let i = 0; i < view.length; i += 1) binary += String.fromCharCode(view[i]!);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Throws on anything that is not base64 / base64url. */
export function base64UrlDecode(value: string): Uint8Array {
  const clean = value.trim().replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!/^[A-Za-z0-9+/]*$/.test(clean) || clean.length % 4 === 1) {
    throw new Error("not base64url");
  }
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/*
  `crypto.subtle` is typed to take `BufferSource`, and a `Uint8Array` whose
  buffer might be shared does not satisfy it under the stricter DOM types. A
  copy into a fresh ArrayBuffer is what every call below actually needs.
*/
function buf(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

/* -------------------------------------------------------------------- HKDF */

async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    buf(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, buf(data)));
}

/**
 * HKDF-Extract then a single block of HKDF-Expand (RFC 5869). Every length
 * Web Push asks for is ≤ 32 bytes, so one block is always enough.
 */
async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const prk = await hmacSha256(salt, ikm);
  const okm = await hmacSha256(prk, concat(info, new Uint8Array([1])));
  return okm.slice(0, length);
}

/* --------------------------------------------------------------- P-256 keys */

/** A 65-byte uncompressed point: 0x04 || x || y. */
export function isUncompressedP256Point(bytes: Uint8Array): boolean {
  return bytes.length === 65 && bytes[0] === 0x04;
}

function jwkFor(publicKey: Uint8Array, privateKey?: Uint8Array): JsonWebKey {
  if (!isUncompressedP256Point(publicKey)) throw new Error("public key is not a P-256 point");
  return {
    kty: "EC",
    crv: "P-256",
    x: base64UrlEncode(publicKey.slice(1, 33)),
    y: base64UrlEncode(publicKey.slice(33, 65)),
    ...(privateKey ? { d: base64UrlEncode(privateKey) } : {}),
    ext: true,
  };
}

/* ------------------------------------------------------- RFC 8291 encryption */

export interface EncryptOptions {
  /** Fixed salt — tests only; a fresh random 16 bytes otherwise. */
  salt?: Uint8Array;
  /**
   * Fixed sender key pair — tests only. A fresh key pair per message is what
   * RFC 8291 requires: reusing one would let the same CEK encrypt twice.
   */
  senderKeys?: { publicKey: Uint8Array; privateKey: Uint8Array };
  /** Record size in the header. 4096 is what every push service accepts. */
  recordSize?: number;
}

/**
 * Encrypt one push message for one browser subscription.
 *
 * Returns the full request body: the RFC 8188 header (salt, record size, the
 * sender's public key) followed by the single encrypted record.
 */
export async function encryptPushPayload(
  plaintext: Uint8Array,
  subscriberPublicKey: Uint8Array,
  authSecret: Uint8Array,
  options: EncryptOptions = {},
): Promise<Uint8Array> {
  if (!isUncompressedP256Point(subscriberPublicKey)) throw new Error("bad p256dh");
  if (authSecret.length !== 16) throw new Error("bad auth secret");
  const recordSize = options.recordSize ?? 4096;
  // 16 bytes of tag and 1 of delimiter must fit in the one record we send.
  if (plaintext.length + 17 > recordSize) throw new Error("payload too large");

  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16));

  let senderPublic: Uint8Array;
  let senderPrivateKey: CryptoKey;
  if (options.senderKeys) {
    senderPublic = options.senderKeys.publicKey;
    senderPrivateKey = await crypto.subtle.importKey(
      "jwk",
      jwkFor(options.senderKeys.publicKey, options.senderKeys.privateKey),
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveBits"],
    );
  } else {
    const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ])) as CryptoKeyPair;
    senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    senderPrivateKey = pair.privateKey;
  }

  const subscriberKey = await crypto.subtle.importKey(
    "raw",
    buf(subscriberPublicKey),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: subscriberKey } as EcdhKeyDeriveParams,
      senderPrivateKey,
      256,
    ),
  );

  // RFC 8291 §3.4: mix the auth secret and both public keys into the IKM.
  const keyInfo = concat(encoder.encode("WebPush: info\0"), subscriberPublicKey, senderPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);

  // RFC 8188 §2.2 / §2.3: content encryption key and nonce.
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);

  // A single, final record: the delimiter is 0x02, with no further padding.
  const record = concat(plaintext, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", buf(cek), { name: "AES-GCM" }, false, [
    "encrypt",
  ]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(nonce) }, aesKey, buf(record)),
  );

  const header = new Uint8Array(16 + 4 + 1 + senderPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, recordSize, false);
  header[20] = senderPublic.length;
  header.set(senderPublic, 21);

  return concat(header, ciphertext);
}

/* -------------------------------------------------------------- RFC 8292 JWT */

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** VAPID keys that are at least the right shape. Says nothing about whether they pair. */
export function vapidKeysUsable(keys: Partial<VapidKeys> | null | undefined): keys is VapidKeys {
  if (!keys?.publicKey || !keys.privateKey || !keys.subject) return false;
  if (!/^(mailto:|https:\/\/)/i.test(keys.subject.trim())) return false;
  try {
    return (
      isUncompressedP256Point(base64UrlDecode(keys.publicKey)) &&
      base64UrlDecode(keys.privateKey).length === 32
    );
  } catch {
    return false;
  }
}

/**
 * The `Authorization` header value for one push request.
 *
 * `aud` is the push service's origin, as RFC 8292 §2 requires. `exp` is twelve
 * hours ahead: the RFC caps it at 24 h, and some services refuse a token whose
 * expiry is too close to that cap once their clock and ours disagree.
 */
export async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  now = Date.now(),
): Promise<string> {
  const audience = new URL(endpoint).origin;
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64UrlEncode(
    encoder.encode(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(now / 1000) + 12 * 60 * 60,
        sub: keys.subject.trim(),
      }),
    ),
  );
  const signingInput = `${header}.${claims}`;
  const publicKey = base64UrlDecode(keys.publicKey);
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    jwkFor(publicKey, base64UrlDecode(keys.privateKey)),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  // WebCrypto's ECDSA output is already r || s (IEEE P1363), which is what JWS ES256 wants.
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    buf(encoder.encode(signingInput)),
  );
  return `vapid t=${signingInput}.${base64UrlEncode(signature)}, k=${base64UrlEncode(publicKey)}`;
}
