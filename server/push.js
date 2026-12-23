// Quiet notices for phones and browsers, using the Web Push standard
// (RFC 8291 encryption, RFC 8292 sender identification). No outside service or library.
import { bytes, fromBase64Url, join, toBase64Url } from "./crypto.js";

const CURVE = "P-256";

// The browser tells us where to send its notices. Only accept the real push services,
// so nobody can make this server send requests to an address of their choice.
const SERVICES = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.push\.apple\.com$/];

export function checkSubscription(sub) {
  try {
    const url = new URL(sub.endpoint);
    if (url.protocol !== "https:" || url.port || !SERVICES.some((s) => s.test(url.hostname))) return null;
    if (fromBase64Url(sub.keys.p256dh).length !== 65 || fromBase64Url(sub.keys.auth).length !== 16) return null;
    return { endpoint: url.href, p256dh: sub.keys.p256dh, auth: sub.keys.auth };
  } catch {
    return null;
  }
}

export async function newPushKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: CURVE }, true, ["sign", "verify"]);
  return {
    publicKey: toBase64Url(await crypto.subtle.exportKey("raw", pair.publicKey)),
    privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
  };
}

async function derive(salt, secret, info, size) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: bytes(info) }, key, size * 8));
}

/** `fixed` lets the tests use the known salt and key from the standard's own example. */
export async function encrypt(text, { p256dh, auth }, fixed = {}) {
  const theirs = fromBase64Url(p256dh);
  const ours = fixed.pair ?? (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: CURVE }, true, ["deriveBits"]));
  const ourPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ours.publicKey));
  const theirKey = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: CURVE }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, ours.privateKey, 256));
  const secret = await derive(fromBase64Url(auth), shared, join("WebPush: info\0", theirs, ourPublic), 32);
  const salt = fixed.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", await derive(salt, secret, "Content-Encoding: aes128gcm\0", 16), "AES-GCM", false, ["encrypt"]);
  const iv = await derive(salt, secret, "Content-Encoding: nonce\0", 12);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(text, new Uint8Array([2])));
  const recordSize = new Uint8Array([0, 0, 16, 0]); // 4096
  return join(salt, recordSize, new Uint8Array([ourPublic.length]), ourPublic, sealed);
}

export async function senderHeader(endpoint, keys, contact, now) {
  const part = (o) => toBase64Url(JSON.stringify(o));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact };
  const body = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
  const key = await crypto.subtle.importKey("jwk", keys.privateKey, { name: "ECDSA", namedCurve: CURVE }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, bytes(body));
  return `vapid t=${body}.${toBase64Url(signature)}, k=${keys.publicKey}`;
}

/** Sends one notice. Returns false if this browser no longer wants them. */
export async function sendPush(fetch, sub, message, keys, contact, now) {
  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      authorization: await senderHeader(sub.endpoint, keys, contact, now),
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: "14400",
      urgency: "low",
    },
    body: await encrypt(JSON.stringify(message), sub),
    signal: AbortSignal.timeout(15000),
  });
  return res.status !== 404 && res.status !== 410;
}
