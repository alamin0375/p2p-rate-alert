// The check that a mini app visitor is who they say they are.
import { hmac, same } from "./crypto.js";

/**
 * The mini app sends what Telegram signed with the bot's token. Returns the Telegram
 * user if the signature is right and at most a day old, otherwise null.
 */
export async function visitorFrom(initData, token, now) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  params.delete("hash");
  const signed = [...params].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const expected = await hmac(await hmac("WebAppData", token), signed);
  const hex = [...expected].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (!hash || !same(hash, hex)) return null;
  const age = now / 1000 - Number(params.get("auth_date"));
  if (!(age < 86400)) return null;
  try {
    return JSON.parse(params.get("user"));
  } catch {
    return null;
  }
}
