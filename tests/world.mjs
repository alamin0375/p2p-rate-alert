// A small stand-in world for the server tests: a clock we control, a pretend
// Binance with one adjustable rate, and a pretend Telegram that records messages.
import { createHmac } from "node:crypto";
import { onRequest } from "../server/api.js";
import { Engine } from "../server/engine.js";
import { openDatabase } from "../server/node.js";
import { Market } from "../shared/market.js";

export const TOKEN = "1234567:not-a-real-token-only-for-the-tests"; // made up
export const URL_ = "https://rates.example.workers.dev";

export function offer(price, { orders = 500, finish = 0.99, name = "KhanTrader", min = 1000, max = 500000, pay = ["bKash", "Nagad"] } = {}) {
  return {
    adv: {
      advNo: `ad${price}`, price: String(price), minSingleTransAmount: String(min), maxSingleTransAmount: String(max), dynamicMaxSingleTransAmount: String(max),
      tradeMethods: pay.map((x) => ({ identifier: x, tradeMethodName: x })),
    },
    advertiser: { nickName: name, userType: "merchant", monthOrderCount: orders, monthFinishRate: finish },
  };
}

export async function world({ setUp = true, rate = 133.5 } = {}) {
  const w = {
    now: Date.UTC(2026, 11, 23, 6, 0), // noon in Dhaka
    rate, down: false, wakeAt: null, sent: [], calls: [], pushes: [], rings: [], log: [], binance: 0, refuse: null, updates: 0,
  };
  const ok = (result) => Response.json({ ok: true, result });
  const fetch = async (url, init) => {
    const { host, pathname } = new URL(url);
    if (host === "p2p.binance.com") {
      w.binance++;
      if (w.refused) return new Response("<h1>403 ERROR</h1>Request blocked.", { status: 403, headers: { "content-type": "text/html" } });
      if (w.down) return new Response("", { status: 503 });
      const body = init.body && JSON.parse(init.body);
      return Response.json({ code: "000000", data: w.offers?.(body) ?? [offer(w.rate), offer(w.rate - 0.1, { name: "Second" })] });
    }
    if (host === "api.telegram.org") {
      const [, bot, method] = pathname.split("/");
      const params = JSON.parse(init.body);
      if (bot !== `bot${TOKEN}`) return Response.json({ ok: false, error_code: 401, description: "Unauthorized" }, { status: 401 });
      w.calls.push([method, params]);
      if (method === "getMe") return ok({ id: 123456789, username: "RateTestBot" });
      if (method === "sendMessage") {
        const refusal = w.refuse?.(params);
        if (refusal) return Response.json({ ok: false, ...refusal }, { status: refusal.error_code });
        w.sent.push({ to: params.chat_id, text: params.text, buttons: params.reply_markup.inline_keyboard.flat() });
      }
      return ok(true);
    }
    if (host === "api.callmebot.com") {
      w.rings.push(Object.fromEntries(new URL(url).searchParams));
      return new Response(w.ringAnswer ?? "<p>Calling @someone</p>", { status: w.ringStatus ?? 200 });
    }
    w.pushes.push([url, init]);
    return new Response(null, { status: w.pushStatus ?? 201 });
  };
  const db = openDatabase(":memory:");
  /** Also used to start the server again with the same data. */
  w.start = () => {
    w.engine = new Engine({ db, wake: (t) => (w.wakeAt = t), fetch, now: () => w.now, log: { error: (...a) => w.log.push(a.join(" ")), log: () => {} } });
  };
  w.start();

  w.api = async (path, body, auth, method = body === undefined ? "GET" : "POST") => {
    const res = await onRequest(
      w.engine,
      new Request(URL_ + path, { method, headers: auth ? { authorization: auth } : {}, body: body === undefined ? undefined : JSON.stringify(body) }),
    );
    return { status: res.status, ...(await res.json().then((x) => (Array.isArray(x) ? { list: x } : x), () => ({}))) };
  };
  w.update = (update, secret = w.engine.bot?.secret) =>
    onRequest(
      w.engine,
      new Request(`${URL_}/telegram`, { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret ?? "" }, body: JSON.stringify({ update_id: ++w.updates, ...update }) }),
    );
  const person = (id, lang = "en") => ({ id, first_name: `P${id}`, username: w.nameless ? undefined : (w.renamed ?? `person_${id}`), language_code: lang });
  /** Someone types something. Returns the texts they got back. */
  w.type = async (id, text, lang) => {
    const before = w.sent.length;
    await w.update({ message: { chat: { id, type: "private" }, from: person(id, lang), text } });
    return w.sent.slice(before).filter((m) => m.to === id).map((m) => m.text);
  };
  w.press = (id, data) => w.update({ callback_query: { id: "1", from: person(id), data, message: { message_id: 1 } } });
  /** Lets minutes pass, with a check each minute, and returns the messages sent meanwhile. */
  w.pass = async (minutes, newRate) => {
    if (newRate !== undefined) w.rate = newRate;
    const before = w.sent.length;
    for (let i = 0; i < minutes; i++) {
      w.now += 60e3;
      await w.engine.tick();
    }
    return w.sent.slice(before);
  };
  /** Signs in the way Telegram does for the mini app, using Node's own crypto rather than the server's code. */
  w.miniApp = (id, { at = w.now, token = TOKEN } = {}) => {
    const fields = { auth_date: String(Math.floor(at / 1000)), query_id: "AAE", signature: "x", user: JSON.stringify(person(id)) };
    const text = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
    const secret = createHmac("sha256", "WebAppData").update(token).digest();
    return `tma ${new URLSearchParams({ ...fields, hash: createHmac("sha256", secret).update(text).digest("hex") })}`;
  };
  /** What the phone or browser of this person does for a server that Binance refuses. Returns what was wanted. */
  w.help = async (id, rate, offers = [offer(rate), offer(rate - 0.1, { name: "Second" })]) => {
    const answer = await w.api("/api/wanted?now", undefined, w.miniApp(id));
    const market = new Market({ fetch: async () => Response.json({ code: "000000", data: offers }) });
    const rates = await Promise.all((answer.rates ?? []).map(async ({ id, spec }) => ({ id, ...(await market.offers(spec)) })));
    if (rates.length) await w.api("/api/rates", { rates }, w.miniApp(id));
    return answer;
  };
  w.watchOf = (id) => w.engine.watches(id)[0];
  w.feedOf = (id) => JSON.parse(w.engine.user(id).feed);

  if (setUp) {
    const { link } = await w.api("/api/setup", { token: TOKEN, fiat: "BDT", zone: "Asia/Dhaka" });
    w.ownerLink = link;
    w.sent.length = 0;
  }
  return w;
}
