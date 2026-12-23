// Telegram's Bot API.

export class TelegramError extends Error {
  constructor({ error_code, description, parameters }) {
    super(description ?? "Telegram error");
    this.code = error_code;
    this.retryAfter = parameters?.retry_after;
  }
}

export class Telegram {
  constructor(token, { fetch, base = "https://api.telegram.org" }) {
    Object.assign(this, { token, fetch, base });
  }

  async call(method, params = {}, timeout = 15000) {
    let res;
    try {
      res = await this.fetch(`${this.base}/bot${this.token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      // The original error can contain the address, and the address contains the token.
      throw new TelegramError({ error_code: 0, description: "Could not reach Telegram" });
    }
    const json = await res.json().catch(() => ({ ok: false, error_code: res.status }));
    if (!json.ok) throw new TelegramError(json);
    return json.result;
  }
}

export const looksLikeToken = (token) => typeof token === "string" && /^\d{5,15}:[\w-]{30,60}$/.test(token);

export const esc = (text) => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
