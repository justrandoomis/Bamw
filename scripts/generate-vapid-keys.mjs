#!/usr/bin/env node
/**
 * Make a VAPID key pair for browser notifications, on this machine.
 *
 *   node scripts/generate-vapid-keys.mjs
 *
 * Prints the three Worker secrets. Put them on the Worker — never in the
 * repository, which is public:
 *
 *   npx wrangler secret put VAPID_PUBLIC_KEY
 *   npx wrangler secret put VAPID_PRIVATE_KEY
 *   npx wrangler secret put VAPID_SUBJECT      (mailto:you@example.com or https://banan.to)
 *
 * Generate once and keep the pair. Every browser subscription is tied to the
 * public key it was made with: a new pair silently ends every subscription
 * made under the old one, and members would have to turn notifications on
 * again.
 *
 * Nothing is written to disk and nothing is sent anywhere: the keys exist only
 * in this terminal's output.
 */
import { webcrypto } from "node:crypto";

const subtle = (globalThis.crypto ?? webcrypto).subtle;

const toBase64Url = (bytes) =>
  Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
  "sign",
  "verify",
]);
const publicKey = toBase64Url(new Uint8Array(await subtle.exportKey("raw", pair.publicKey)));
const { d } = await subtle.exportKey("jwk", pair.privateKey);

console.log("VAPID_PUBLIC_KEY=" + publicKey);
console.log("VAPID_PRIVATE_KEY=" + d);
console.log("VAPID_SUBJECT=https://banan.to   (or mailto:<an address you read>)");
console.log("");
console.log("Set each with `npx wrangler secret put <NAME>`. Do not commit them.");
