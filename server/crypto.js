// Small helpers on top of the built-in WebCrypto.
const encoder = new TextEncoder();

export const bytes = (data) => (typeof data === "string" ? encoder.encode(data) : new Uint8Array(data));

export function join(...parts) {
  const list = parts.map(bytes);
  const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of list) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const toBase64Url = (data) =>
  btoa(String.fromCharCode(...bytes(data))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

export const fromBase64Url = (text) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

export const randomCode = (size = 18) => toBase64Url(crypto.getRandomValues(new Uint8Array(size)));

export const sha256 = async (text) => toBase64Url(await crypto.subtle.digest("SHA-256", bytes(text)));

export async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", bytes(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, bytes(data)));
}

/** Compares without revealing, through timing, how much of a guess was right. */
export function same(a, b) {
  const [x, y] = [bytes(String(a ?? "")), bytes(String(b ?? ""))];
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ (y[i] ?? 0);
  return diff === 0;
}
