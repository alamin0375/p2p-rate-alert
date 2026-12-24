// The web side of the server: what the app and the extension talk to.
// Every request is checked here; the screens are never trusted to do it.
import { SpecError, viewOf } from "../shared/core.js";
import { MarketError } from "../shared/market.js";
import { ApiError, FRESH } from "./engine.js";
import { botLink, decide, newSession, onUpdate, saveCode, setUpBot, shareLink, stats, useCode } from "./bot.js";
import { same, sha256 } from "./crypto.js";
import { checkSubscription } from "./push.js";
import { TelegramError, looksLikeToken } from "../shared/telegram.js";
import { visitorFrom } from "./visitor.js";

// Open to any page, because access needs a key in the request, not a cookie.
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "86400" };
const DEVICES = 3;

const json = (data, status = 200) => Response.json(data, { status, headers: { ...CORS, "cache-control": "no-store" } });

async function readBody(request, limit = 20000) {
  if (Number(request.headers.get("content-length")) > limit) throw new ApiError(413, "tooBig");
  const text = await request.text();
  if (text.length > limit) throw new ApiError(413, "tooBig");
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(400, "badRequest");
  }
}

/** The person behind a request: a mini app visitor vouched for by Telegram, or a connected browser. */
async function whoIs(engine, request) {
  const [scheme, key] = (request.headers.get("authorization") ?? "").split(/ (.*)/s);
  let user = null;
  if (scheme === "tma" && engine.bot) {
    const visitor = await visitorFrom(key, engine.bot.token, engine.now());
    user = visitor?.id && engine.user(visitor.id);
    if (visitor?.id && !user) {
      user = engine.addUser(visitor, engine.config("access") === "approve" ? "waiting" : "ok");
      if (user.status === "ok") engine.saveWatch(user.id, { spec: engine.defaultSpec() });
    }
  } else if (scheme === "Bearer" && key) {
    const session = engine.one("SELECT user FROM sessions WHERE hash = ?", await sha256(key));
    user = session && engine.user(session.user);
  }
  if (!user) throw new ApiError(401, "signIn");
  if (user.status !== "ok") throw new ApiError(403, user.status);
  if (!engine.allow(`api ${user.id}`, 90)) throw new ApiError(429, "slowDown");
  return user;
}

async function snapshot(engine, user) {
  const now = engine.now();
  const owner = engine.isOwner(user.id);
  const { blind } = engine;
  const view = (w) => {
    const seen = viewOf(w.spec, engine.series(w.series), user.profile.zone, now, FRESH);
    if (blind && !(seen.checkedAt > now - FRESH)) seen.error ??= blind.what; // nobody has looked for a while
    return seen;
  };
  return {
    now,
    me: { name: user.name, ...user.profile, owner },
    watches: engine.watches(user.id).map((w) => ({
      id: w.id,
      spec: w.spec,
      paused: w.paused,
      waiting: w.waiting,
      snooze: w.snooze > now ? w.snooze : 0,
      view: view(w),
    })),
    feed: JSON.parse(user.feed),
    seen: user.seen,
    cloud: {
      bot: engine.bot.name,
      link: botLink(engine),
      url: engine.bot.url,
      calls: user.calls,
      username: user.username,
      blind: blind && { what: blind.what, fed: blind.fed, help: engine.needs(user.id) },
      pushKey: (await engine.pushKeys()).publicKey,
      devices: engine.one("SELECT COUNT(*) AS n FROM push WHERE user = ?", user.id).n,
      browsers: engine.one("SELECT COUNT(*) AS n FROM sessions WHERE user = ?", user.id).n,
    },
    owner: owner ? { ...stats(engine), access: engine.config("access") ?? "open" } : null,
  };
}

/** First start: connect the bot. Afterwards only someone who holds the same bot's token can do this again. */
async function setUp(engine, request, { token, fiat, zone }) {
  if (!engine.allow("setup", 6)) throw new ApiError(429, "slowDown");
  if (!looksLikeToken(token)) throw new ApiError(400, "badToken");
  if (engine.bot && token.split(":")[0] !== String(engine.bot.id)) throw new ApiError(403, "taken");
  let name;
  try {
    name = await setUpBot(engine, token, new URL(request.url).origin);
  } catch (e) {
    if (e instanceof TelegramError) throw new ApiError(400, e.code === 401 || e.code === 404 ? "badToken" : "telegramDown");
    throw e;
  }
  if (/^[A-Z]{3}$/.test(fiat)) engine.setConfig("home", { fiat, zone: String(zone ?? "") });
  return { bot: name, link: botLink(engine, `own_${saveCode(engine, "own", true, 24 * 3600e3)}`) };
}

/** Requests that work without being signed in. */
const OPEN = {
  "GET /api/info": (engine) => ({ ready: Boolean(engine.bot), bot: engine.bot?.name ?? null, binance: engine.blind?.what ?? "ok" }),
  "POST /api/setup": async (engine, { request }) => setUp(engine, request, await readBody(request)),
  "GET /api/link": (engine, { url }) => {
    const token = useCode(engine, "link", url.searchParams.get("code") ?? "");
    return token ? { token } : { pending: true };
  },
  "POST /api/login": async (engine, { request }) => {
    const id = useCode(engine, "login", (await readBody(request)).code);
    if (!id) throw new ApiError(400, "expired");
    return { token: await newSession(engine, id, "browser") };
  },
};

const MINE = {
  "GET /api/state": (engine, { user }) => snapshot(engine, user),
  /** Somebody looks at the app right now. Alerts that rest are otherwise only checked every few minutes. */
  "POST /api/check": async (engine, { user }) => {
    if (engine.allow(`check ${user.id}`, 6)) await engine.refreshAll(engine.watches(user.id).filter((w) => !w.paused));
    return snapshot(engine, user);
  },
  /** For a server that Binance refuses: what this person's device can look up, and what it found. */
  "GET /api/wanted": (engine, { user, url }) => ({ blind: Boolean(engine.blind), ...engine.wanted(user.id, url.searchParams.has("now")) }),
  "POST /api/rates": async (engine, { user, body }) => {
    if (!engine.allow(`rates ${user.id}`, 12)) throw new ApiError(429, "slowDown");
    engine.takeRates(user.id, body);
    await engine.flush();
  },
  "GET /api/methods": async (engine, { url }) => {
    const fiat = url.searchParams.get("fiat") ?? "";
    if (!/^[A-Z]{3}$/.test(fiat)) throw new ApiError(400, "badRequest");
    return engine.methods(fiat);
  },
  "POST /api/preview": async (engine, { user, body }) => {
    if (!engine.allow(`preview ${user.id}`, 20)) throw new ApiError(429, "slowDown");
    return engine.preview(body.spec);
  },
  "POST /api/watch": async (engine, { user, body }) => {
    if (!engine.allow(`save ${user.id}`, 20)) throw new ApiError(429, "slowDown");
    const id = engine.saveWatch(user.id, { id: Number(body.id) || null, spec: body.spec });
    engine.setPaused(user.id, id, false);
    await engine.refresh(engine.watch(user.id, id));
    await engine.flush();
    return { id, ...(await snapshot(engine, user)) };
  },
  "POST /api/watch/delete": (engine, { user, body }) => {
    engine.deleteWatch(user.id, Number(body.id));
    return snapshot(engine, user);
  },
  "POST /api/watch/pause": async (engine, { user, body }) => {
    engine.setPaused(user.id, Number(body.id), body.paused === true);
    if (!body.paused) await engine.refresh(engine.watch(user.id, Number(body.id)));
    return snapshot(engine, user);
  },
  "POST /api/watch/snooze": (engine, { user, body }) => {
    engine.snooze(user.id, Number(body.id), Math.min(Math.max(Number(body.ms) || 0, 0), 24 * 3600e3));
    return snapshot(engine, user);
  },
  "POST /api/watch/ready": async (engine, { user, body }) => {
    if (!engine.allow(`save ${user.id}`, 20)) throw new ApiError(429, "slowDown");
    engine.setReady(user.id, Number(body.id), body);
    await engine.refresh(engine.watch(user.id, Number(body.id)));
    await engine.flush();
    return snapshot(engine, user);
  },
  "POST /api/watch/done": (engine, { user, body }) => {
    engine.setWaiting(user.id, Number(body.id));
    return snapshot(engine, user);
  },
  "POST /api/watch/share": async (engine, { user, body }) => ({ url: await shareLink(engine, engine.watch(user.id, Number(body.id))) }),
  "POST /api/profile": (engine, { user, body }) => snapshot(engine, engine.saveProfile(user, body)),
  "POST /api/seen": (engine, { user }) => {
    engine.db.all("UPDATE users SET seen = ? WHERE id = ?", engine.now(), user.id);
  },
  "POST /api/test": async (engine, { user, body }) => {
    if (!engine.allow(`test ${user.id}`, 5)) throw new ApiError(429, "slowDown");
    engine.notify(user.id, { t: engine.now(), kind: "test", loud: body.loud === true, call: body.loud === true && body.call === true });
    await engine.flush();
    return snapshot(engine, engine.user(user.id));
  },
  "POST /api/calls/stop": (engine, { user }) => {
    engine.setCalls(user.id, false);
    return snapshot(engine, engine.user(user.id));
  },
  "POST /api/push": (engine, { user, body }) => {
    const sub = checkSubscription(body);
    if (!sub) throw new ApiError(400, "badRequest");
    const mine = engine.db.all("SELECT endpoint FROM push WHERE user = ? AND endpoint <> ?", user.id, sub.endpoint);
    for (const { endpoint } of mine.slice(DEVICES - 1)) engine.db.all("DELETE FROM push WHERE endpoint = ?", endpoint);
    engine.db.all(
      "INSERT INTO push (endpoint, user, keys) VALUES (?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET user = excluded.user, keys = excluded.keys",
      sub.endpoint, user.id, JSON.stringify({ p256dh: sub.p256dh, auth: sub.auth }),
    );
  },
  "POST /api/push/delete": (engine, { user, body }) => {
    engine.db.all("DELETE FROM push WHERE endpoint = ? AND user = ?", String(body.endpoint), user.id);
  },
  "POST /api/browser": (engine, { user }) => ({ url: `${engine.bot.url}/#login=${saveCode(engine, "login", user.id)}` }),
  "POST /api/logout": async (engine, { user, request }) => {
    const key = (request.headers.get("authorization") ?? "").replace("Bearer ", "");
    engine.db.all("DELETE FROM sessions WHERE hash = ? AND user = ?", await sha256(key), user.id);
  },
  "POST /api/logout/all": (engine, { user }) => {
    engine.db.all("DELETE FROM sessions WHERE user = ?", user.id);
    engine.db.all("DELETE FROM push WHERE user = ?", user.id);
  },
  "POST /api/forget": (engine, { user }) => engine.forget(user.id),
};

const OWNER = {
  "POST /api/owner/access": (engine, { user, body }) => {
    engine.setConfig("access", body.access === "approve" ? "approve" : "open");
    return snapshot(engine, user);
  },
  "POST /api/owner/guest": async (engine, { user, body }) => {
    await decide(engine, Number(body.id), body.allow === true);
    return snapshot(engine, user);
  },
};

export async function onRequest(engine, request) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(request.url);
  const route = `${request.method} ${url.pathname}`;
  try {
    if (route === "POST /telegram") {
      if (!engine.bot || !same(request.headers.get("x-telegram-bot-api-secret-token"), engine.bot.secret)) return new Response(null, { status: 401 });
      await onUpdate(engine, JSON.parse(await request.text()));
      return new Response("ok");
    }
    if (OPEN[route]) {
      if (!engine.allow("open", 300)) throw new ApiError(429, "slowDown");
      return json((await OPEN[route](engine, { request, url })) ?? { ok: true });
    }
    const handler = MINE[route] ?? OWNER[route];
    if (!handler) throw new ApiError(404, "notFound");
    const user = await whoIs(engine, request);
    if (OWNER[route] && !engine.isOwner(user.id)) throw new ApiError(403, "ownerOnly");
    const body = request.method === "POST" ? await readBody(request, route === "POST /api/rates" ? 120000 : undefined) : null;
    return json((await handler(engine, { user, body, url, request })) ?? { ok: true });
  } catch (e) {
    if (route === "POST /telegram") {
      // Answer "ok" anyway, or Telegram would keep sending the same message.
      engine.log.error("update failed:", e?.message);
      return new Response("ok");
    }
    if (e instanceof ApiError || e instanceof SpecError) return json({ error: e.code, field: e.field }, e.status ?? 400);
    if (e instanceof MarketError) return json({ error: "binanceDown" }, 502);
    engine.log.error("request failed:", route, e?.message);
    return json({ error: "broken" }, 500);
  }
}
