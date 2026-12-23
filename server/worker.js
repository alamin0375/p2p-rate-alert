// Runs the server on Cloudflare. One always-available object holds the database
// and wakes itself up every minute, whether or not anyone's computer is on.
import { DurableObject } from "cloudflare:workers";
import { onRequest } from "./api.js";
import { Engine } from "./engine.js";
import { serveFile } from "./files.js";

export class Rates extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const { sql } = ctx.storage;
    this.engine = new Engine({
      db: { all: (query, ...values) => sql.exec(query, ...values).toArray(), exec: (script) => sql.exec(script) },
      wake: (time) => ctx.storage.setAlarm(time),
      fetch: (url, init) => fetch(url, init),
      telegramBase: env.TELEGRAM_API,
    });
    ctx.blockConcurrencyWhile(async () => {
      if ((await ctx.storage.getAlarm()) === null) await ctx.storage.setAlarm(Date.now() + 1000);
    });
  }

  fetch(request) {
    return onRequest(this.engine, request);
  }

  alarm() {
    return this.engine.tick();
  }
}

// The hint keeps the checks running from Asia, close to most Binance P2P users.
const rates = (env) => env.RATES.get(env.RATES.idFromName("main"), { locationHint: "apac" });

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/") || pathname === "/telegram") return rates(env).fetch(request);
    return serveFile(request);
  },
  // A safety net: if the object ever lost its wake-up call, this restores it.
  async scheduled(_event, env) {
    await rates(env).fetch("https://rates/api/info");
  },
};
