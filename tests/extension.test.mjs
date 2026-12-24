// Running on a device without a server, connecting to one, and updating from version 1.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SPEC, HOUR, cleanSpec, seriesKey } from "../shared/core.js";
import { Keeper } from "../device/keeper.js";
import { Local } from "../device/local.js";
import { moveAlerts, readAddress } from "../device/connect.js";
import { fromVersion1 } from "../extension/upgrade.js";
import { offer, world } from "./world.mjs";

/** Like chrome.storage.local: keeps copies, never the objects themselves. */
function memory(data = {}) {
  const pick = (keys) => Object.fromEntries([keys].flat().filter((k) => k in data).map((k) => [k, structuredClone(data[k])]));
  return {
    data,
    get: async (keys) => pick(keys),
    set: async (values) => void Object.assign(data, structuredClone(values)),
    remove: async (keys) => [keys].flat().forEach((k) => delete data[k]),
  };
}

function browser({ rate = 133.5, data } = {}) {
  const b = { now: Date.UTC(2026, 11, 23, 6, 0), rate, down: false, shown: [], requests: 0, store: memory(data) };
  const fetch = async () => {
    b.requests++;
    if (b.down) throw new TypeError("failed");
    return Response.json({ code: "000000", data: [offer(b.rate), offer(b.rate - 0.1, { name: "Second" })] });
  };
  b.restart = (zone = "Asia/Dhaka") => {
    b.local = new Local({ store: b.store, show: (entry) => b.shown.push(entry), start: { lang: "en", zone, fiat: "BDT" }, fetch, now: () => b.now });
  };
  b.restart();
  b.pass = async (minutes, rate = b.rate, online = true) => {
    b.rate = rate;
    const before = b.shown.length;
    for (let i = 0; i < minutes; i++) {
      b.now += 60e3;
      await b.local.round(online);
    }
    return b.shown.slice(before).map((e) => `${e.kind}${e.loud ? "!" : ""} ${e.price ?? ""}`.trim());
  };
  b.withTarget = async (rate) => {
    const { watches } = await b.local.api("GET", "/state");
    const spec = structuredClone(watches[0].spec);
    spec.rules.target = { ...spec.rules.target, on: true, rate };
    return b.local.api("POST", "/watch", { id: watches[0].id, spec });
  };
  return b;
}

test("a new user has a working alert at once, in their currency", async () => {
  const b = browser();
  await b.pass(1);
  const state = await b.local.api("GET", "/state");
  assert.equal(state.watches.length, 1);
  assert.equal(state.watches[0].spec.fiat, "BDT");
  assert.equal(state.watches[0].view.price, 133.5);
  assert.equal(state.cloud, null);
});

test("times follow the computer's clock", async () => {
  const b = browser();
  await b.local.api("POST", "/profile", { quiet: { on: true, from: 1, to: 6 } });
  b.restart("Asia/Dubai");
  const { me } = await b.local.api("GET", "/state");
  assert.deepEqual([me.zone, me.quiet.from], ["Asia/Dubai", 1]);
});

test("blocking a trader does not repeat a target alert", async () => {
  const b = browser();
  await b.withTarget(134);
  assert.deepEqual(await b.pass(1, 134.1), ["target! 134.1"]);
  const { watches } = await b.local.api("GET", "/state");
  const { trader } = watches[0].view.offers[0];
  const { watches: after } = await b.local.api("POST", "/watch", { id: watches[0].id, spec: { ...watches[0].spec, blocked: [trader] } });
  assert.equal(after[0].view.price, 134);
  assert.deepEqual(await b.pass(2), []);
  assert.equal(b.shown.length, 1);
});

test("near the target, at the target, and not again in between", async () => {
  const b = browser({ rate: 133.5 });
  await b.pass(3);
  await b.withTarget(134);
  assert.deepEqual(await b.pass(1, 133.9), ["peak! 133.9"], "a new high, but not close enough yet");
  assert.deepEqual(await b.pass(1, 133.96), ["near! 133.96"]);
  assert.deepEqual(await b.pass(5, 133.97), []);
  assert.deepEqual(await b.pass(1, 134), ["target! 134"]);
});

test("a rate that does not move is a quiet notice", async () => {
  const b = browser({ rate: 133.44 });
  const told = await b.pass(4 * 60);
  assert.deepEqual(told, ["flat 133.44"]);
  const { feed, seen } = await b.local.api("GET", "/state");
  assert.equal(feed[0].loud, false);
  assert.ok(feed[0].t > seen, "and is marked as new until someone looks");
  assert.equal((await b.local.api("POST", "/seen")).seen, b.now);
});

test("everything survives when Chrome stops the background worker", async () => {
  const b = browser();
  await b.pass(3);
  await b.withTarget(134);
  b.restart();
  assert.deepEqual(await b.pass(1, 134), ["target! 134"]);
  b.restart();
  assert.deepEqual(await b.pass(3, 134), []);
  const { watches } = await b.local.api("GET", "/state");
  assert.equal(watches[0].view.day.hi, 134);
  assert.equal(watches[0].view.day.lo, 133.5);
});

test("a snoozed alert stays silent but its updates are listed", async () => {
  const b = browser();
  await b.pass(2);
  await b.withTarget(134);
  const { watches } = await b.local.api("GET", "/state");
  await b.local.api("POST", "/watch/snooze", { id: watches[0].id, ms: HOUR });
  assert.deepEqual(await b.pass(1, 134), []);
  const { feed } = await b.local.api("GET", "/state");
  assert.equal(feed[0].hush, true);
});

/** Only after a payment: the first alert waits, with these changes to it. */
async function waitForPayment(b, change = {}) {
  const [{ id, spec }] = (await b.local.api("GET", "/state")).watches;
  return (await b.local.api("POST", "/watch", { id, spec: { ...spec, when: "ready", ...change } })).watches[0];
}

test("only after a payment: silent before, alerts from then on, silent again once sold", async () => {
  const b = browser();
  await b.pass(3);
  await b.withTarget(134);
  assert.equal((await waitForPayment(b)).waiting, true);
  assert.deepEqual(await b.pass(20, 134.2), [], "the target is reached, but there is nothing to sell");
  assert.deepEqual((await b.local.api("GET", "/state")).feed, [], "and nothing piles up either");

  const [paid] = (await b.local.api("POST", "/watch/ready", { id: 1, amount: 500, unit: "asset" })).watches;
  assert.deepEqual([paid.waiting, paid.spec.amount, paid.spec.when], [false, 500, "ready"]);
  assert.deepEqual(await b.pass(1), [], "it was told at once, not a minute later");
  assert.deepEqual(b.shown.map((e) => [e.kind, e.price, e.pair.when]), [["target", 134.2, "ready"]]);
  assert.deepEqual(await b.pass(1, 134.6), ["peak! 134.6"], "all other rules work too");

  const [sold] = (await b.local.api("POST", "/watch/done", { id: 1 })).watches;
  assert.equal(sold.waiting, true);
  assert.deepEqual(await b.pass(30, 135.5), []);
  const [again] = (await b.local.api("POST", "/watch/ready", { id: 1 })).watches;
  assert.equal(again.spec.amount, 500, "without a number it is the same amount as last time");
});

test("while waiting, the rate goes on being recorded, with fewer checks", async () => {
  const b = browser({ rate: 133.5 });
  await b.pass(2);
  await waitForPayment(b);
  const before = b.requests;
  await b.pass(60, 134.4);
  assert.ok(b.requests - before >= 10 && b.requests - before <= 13, `${b.requests - before} checks in an hour`);
  await b.pass(60, 133.9);
  const { view } = (await b.local.api("GET", "/state")).watches[0];
  assert.deepEqual([view.price, view.day.hi, view.day.lo], [133.9, 134.4, 133.5]);
  assert.ok(view.chart.day.length >= 24);
  b.down = true;
  assert.deepEqual(await b.pass(40), [], "and an outage is nobody's problem while waiting");
});

test("opening the app shows the rate of this moment, even while waiting", async () => {
  const b = browser({ rate: 133.5 });
  await b.pass(2);
  await waitForPayment(b);
  await b.pass(3, 133.9);
  const price = async () => (await b.local.api("GET", "/state")).watches[0].view.price;
  assert.equal(await price(), 133.5, "the next look is not due yet");
  await b.local.round(true, true);
  assert.equal(await price(), 133.9);
  assert.deepEqual(b.shown, [], "without any alert");
});

test("the same through a server, also if that is still version 2.0", async (t) => {
  for (const [status, expected] of [[200, ["/api/check"]], [404, ["/api/check", "/api/state"]]]) {
    const asked = [];
    const snap = { now: 5, watches: [], feed: [], seen: 0, me: { lang: "en" }, cloud: {} };
    t.mock.method(globalThis, "fetch", async (url) => {
      const { pathname } = new URL(url);
      asked.push(pathname);
      return pathname === "/api/check" && status === 404 ? Response.json({ error: "notFound" }, { status }) : Response.json(snap);
    });
    const store = memory({ link: { url: "https://rates.example", token: "x" } });
    const keeper = new Keeper({ store, start: { lang: "en", zone: "Asia/Dhaka", fiat: "BDT" }, showRate: () => {} });
    assert.deepEqual(await keeper.answer("POST", "/check", { online: false }), { answer: { ok: true } });
    assert.deepEqual(asked, expected);
    assert.deepEqual(store.data.snap, snap);
  }
});

test("for a server that Binance refuses, a phone looks at the rates and passes them on", async (t) => {
  const asked = [];
  const spec = { ...cleanSpec(DEFAULT_SPEC), name: "Mine" };
  const { name, when, rules, ...filters } = spec;
  const server = { blind: { what: "http 403", fed: 0 }, rates: [] };
  const snap = () => ({
    now: Date.now(), feed: [], seen: 0, me: { lang: "en" }, cloud: { blind: server.blind },
    watches: [{ id: 3, spec, paused: false, waiting: false, view: { price: null, offers: [], skipped: [], checkedAt: null, error: "http 403", day: { hi: 133.6, lo: 133.4 } } }],
  });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const path = new URL(url).pathname.slice(4);
    asked.push(path);
    if (path === "/wanted") return Response.json({ blind: Boolean(server.blind), rates: server.blind ? [{ id: 9, spec: filters }] : [], methods: [] });
    if (path === "/rates") server.rates.push(...JSON.parse(init.body).rates);
    return Response.json(path === "/rates" ? { ok: true } : snap());
  });
  const store = memory({ link: { url: "https://rates.example", token: "x" } });
  const every = [];
  let binance = 133.9;
  const look = async () => {
    if (!binance) throw new TypeError("offline");
    return Response.json({ code: "000000", data: [offer(binance)] });
  };
  const place = { store, start: { lang: "en", zone: "Asia/Dhaka", fiat: "BDT" }, showRate: () => {}, notify: () => {}, fetch: look, every: (n) => every.push(n), prefs: { every: 2 }, linkedEvery: () => 10 };
  const keeper = new Keeper(place);
  const check = async () => ((asked.length = 0), [await keeper.check(false), asked.join(" ")]);

  assert.deepEqual(await check(), [true, "/state /wanted /rates /state"], "finds out that it has to help, and does");
  assert.deepEqual([server.rates[0].id, server.rates[0].offers[0].price, every.at(-1)], [9, 133.9, 2], "every 2 minutes from now on, not every 10");
  binance = 134.1;
  assert.deepEqual(await check(), [true, "/wanted /rates"], "later it does not load everything each time");
  assert.deepEqual([store.data.snap.watches[0].view.price, store.data.snap.watches[0].view.error, store.data.snap.watches[0].view.day.hi], [134.1, null, 134.1], "but shows what it found");
  binance = null;
  assert.deepEqual(await check(), [false, "/wanted"], "offline: says so, and passes nothing on");
  server.blind = null;
  assert.deepEqual(await check(), [true, "/wanted /state"], "no longer needed");
  assert.deepEqual([store.data.snap.cloud.blind, every.at(-1)], [null, 10]);
});

/** A phone that is connected to a real server, which can fail in different ways. Its alert has 134 as target. */
async function linkedPhone(t, { refused = false } = {}) {
  const p = { now: Date.UTC(2026, 11, 24, 6, 0), rate: 133.5, told: [], fail: () => null, asked: [] };
  t.mock.method(Date, "now", () => p.now);
  const w = (p.w = await world({ rate: 133.5 }));
  w.now = p.now;
  w.refused = refused;
  await w.type(1, "/start");
  await w.type(1, "134");
  const me = w.miniApp(1);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { pathname, search } = new URL(url);
    p.asked.push(`${init.method} ${pathname.slice(4)}`);
    const failure = p.fail(p.asked.at(-1));
    if (failure) return failure;
    w.now = p.now;
    const { status, list, ...answer } = await w.api(pathname + search, init.body ? JSON.parse(init.body) : undefined, me, init.method);
    return Response.json(list ?? answer, { status });
  });
  p.store = memory({ link: { url: "https://rates.example", token: "x", bot: "RateTestBot" } });
  p.place = {
    store: p.store, start: { lang: "en", zone: "Asia/Dhaka", fiat: "BDT" }, showRate: () => {}, notify: (n) => p.told.push(n.loud ? n.title : `(${n.title})`),
    every: (minutes) => (p.every = minutes), prefs: { every: 2 }, linkedEvery: () => 10, fetch: async () => Response.json({ code: "000000", data: [offer(p.rate)] }),
  };
  const keeper = (p.keeper = new Keeper(p.place));
  p.state = async () => (await keeper.answer("GET", "/state")).answer;
  p.pass = async (minutes, step = 2) => {
    for (let i = 0; i < minutes / step; i++) {
      p.now += step * 60e3;
      await keeper.check(true);
    }
    return p.told.splice(0);
  };
  await p.pass(2);
  return p;
}

const usedUp = () => new Response("<h1>Error 1027</h1>", { status: 429 }); // Cloudflare, once a free plan is used up

test("if the server is gone, a device goes on by itself, says so, and passes changes on when it is back", async (t) => {
  const p = await linkedPhone(t);
  p.fail = usedUp;
  assert.deepEqual(await p.pass(8), [], "a short break is no reason to worry anyone");
  assert.deepEqual(await p.pass(6), ["Your alert server isn't answering"]);
  const answer = await p.state();
  assert.deepEqual([answer.alone, answer.watches[0].view.price, answer.watches[0].spec.rules.target.rate, answer.cloud, answer.feed[0].kind], [true, 133.5, 134, null, "alone"]);
  p.rate = 134.1;
  assert.deepEqual(await p.pass(2), ["Target reached: 134.10 BDT"], "alerts go on, right here");

  // They change something while the server is away.
  const [{ id, spec }] = answer.watches;
  spec.rules.target.rate = 135;
  await p.keeper.answer("POST", "/watch", { id, spec });
  await p.keeper.answer("POST", "/watch", { spec: { ...cleanSpec(DEFAULT_SPEC), side: "BUY" } });
  await p.keeper.answer("POST", "/watch/done", { id });
  await p.keeper.answer("POST", "/profile", { quiet: { on: true, from: 1, to: 7, target: true } });
  p.fail = () => null;
  assert.deepEqual((await p.pass(8)).at(-1), "(Your alert server is back)");
  assert.deepEqual(p.w.engine.watches(1).map((x) => [x.spec.side, x.spec.rules.target.rate, x.waiting]), [["SELL", 135, true], ["BUY", null, false]]);
  assert.deepEqual(p.w.engine.user(1).profile.quiet, { on: true, from: 1, to: 7, target: true });
  const after = await p.state();
  assert.deepEqual([after.alone, Boolean(after.cloud), "lost" in p.store.data, p.every], [undefined, true, false, 10]);

  // Without internet, nobody blames the server.
  p.fail = usedUp;
  p.place.fetch = async () => Promise.reject(new TypeError("offline"));
  assert.deepEqual(await p.pass(30), []);
  await p.keeper.answer("POST", "/watch/pause", { id, paused: true });
  assert.deepEqual(await p.pass(30), []);
  assert.ok(!p.store.data.lost.alone);
});

test("a server with hiccups or half broken gives no false news", async (t) => {
  const p = await linkedPhone(t, { refused: true });
  // One hiccup in the evening and one in the morning are no reason to say anything.
  p.fail = usedUp;
  await p.pass(2);
  p.now += 9 * HOUR;
  assert.deepEqual(await p.pass(2), []);
  p.fail = () => null;
  assert.deepEqual(await p.pass(4), []);
  assert.ok(!("lost" in p.store.data));

  // It answers, but can no longer save: one notice, and then the phone stays with what works.
  p.fail = (path) => (path === "POST /rates" ? Response.json({ error: "broken" }, { status: 500 }) : null);
  assert.deepEqual(await p.pass(120), ["Your alert server isn't answering"]);
  assert.equal((await p.state()).watches[0].view.price, 133.5);
  p.rate = 134.2;
  assert.deepEqual(await p.pass(4), ["Target reached: 134.20 BDT"]);
  p.fail = () => null;
  assert.deepEqual(await p.pass(8), ["Target reached: 134.20 BDT", "(Your alert server is back)"], "and Telegram gets the alert too");
  // If it goes away again on the same day, a quiet note is enough.
  p.fail = usedUp;
  assert.deepEqual((await p.pass(14))[0], "(Your alert server isn't answering)");
});

test("if the connection breaks while changes are passed on, nothing gets doubled", async (t) => {
  const p = await linkedPhone(t);
  p.fail = usedUp;
  await p.pass(14);
  const { watches } = await p.state();
  await p.keeper.answer("POST", "/watch", { spec: { ...cleanSpec(DEFAULT_SPEC), side: "BUY" } });
  await p.keeper.answer("POST", "/watch", { spec: { ...cleanSpec(DEFAULT_SPEC), asset: "USDC" } });
  await p.keeper.answer("POST", "/watch/pause", { id: watches[0].id, paused: true });
  // The answer to the first new alert gets lost, twice.
  let saves = 0;
  let lost = 2;
  const { fetch } = globalThis;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const answer = await fetch(url, init);
    if (url.endsWith("/watch") && init.method === "POST") saves++;
    if (url.endsWith("/watch") && init.method === "POST" && lost-- > 0) throw new TypeError("connection lost");
    return answer;
  });
  p.fail = () => null;
  await p.pass(30);
  assert.deepEqual(p.w.engine.watches(1).map((x) => [x.spec.side, x.spec.asset, x.paused]), [["SELL", "USDT", true], ["BUY", "USDT", false], ["SELL", "USDC", false]]);
  assert.equal(saves, 2);
  assert.equal((await p.state()).alone, undefined);

  // Signed out elsewhere meanwhile: the phone keeps its alerts, each of them once.
  p.fail = usedUp;
  await p.pass(14);
  await p.keeper.answer("POST", "/watch", { spec: { ...cleanSpec(DEFAULT_SPEC), asset: "BTC" } });
  p.fail = () => Response.json({ error: "signIn" }, { status: 401 });
  await p.pass(8);
  const mine = await p.state();
  assert.deepEqual([mine.alone, mine.watches.map((x) => `${x.spec.side} ${x.spec.asset}`), "link" in p.store.data], [undefined, ["SELL USDT", "BUY USDT", "SELL USDC", "SELL BTC"], false]);
});

test("another amount after a payment keeps the highs, moved to the rate for that amount", async () => {
  const b = browser({ rate: 134 });
  await b.pass(3);
  await b.pass(30, 134.5);
  await b.pass(30, 134.1);
  const before = b.shown.length;
  await waitForPayment(b);
  b.rate = 133.9; // offers for this amount pay a little less
  const [{ view }] = (await b.local.api("POST", "/watch/ready", { id: 1, amount: 40, unit: "asset" })).watches;
  assert.deepEqual([view.price, view.day.hi], [133.9, 134.3]);
  assert.deepEqual(await b.pass(1, 134.25), [], "not a new high");
  assert.deepEqual(await b.pass(1, 134.4), ["peak! 134.4"]);
  assert.equal(b.shown.length, before + 1);
});

test("changing the option in the form starts and ends the waiting", async () => {
  const b = browser();
  await b.pass(1);
  const waiting = await waitForPayment(b);
  await b.local.api("POST", "/watch/ready", { id: 1 });
  assert.equal((await waitForPayment(b, { minOrders: 30 })).waiting, false, "editing something else does not stop a running alert");
  const always = await b.local.api("POST", "/watch", { id: 1, spec: { ...waiting.spec, when: "always" } });
  assert.equal(always.watches[0].waiting, false);
});

test("alerts can be added, paused and deleted, up to the limit", async () => {
  const b = browser();
  await b.pass(1);
  const spec = { ...structuredClone(DEFAULT_SPEC), side: "BUY" };
  const added = await b.local.api("POST", "/watch", { spec });
  assert.equal(added.watches.length, 2);
  assert.equal(added.watches[1].view.price, 133.4, "and has a rate straight away: the lowest one, for buying");
  const paused = await b.local.api("POST", "/watch/pause", { id: added.id, paused: true });
  assert.equal(paused.watches[1].paused, true);
  const before = b.requests;
  await b.pass(1);
  assert.equal(b.requests - before, 1, "a paused alert is not checked");
  assert.equal((await b.local.api("POST", "/watch/delete", { id: added.id })).watches.length, 1);
  for (let i = 1; i < 10; i++) await b.local.api("POST", "/watch", { spec: { ...spec, minOrders: i } });
  await assert.rejects(b.local.api("POST", "/watch", { spec }), { code: "full" });
  await assert.rejects(b.local.api("POST", "/watch", { id: 99, spec }), { code: "noAlert" });
  await assert.rejects(b.local.api("POST", "/watch", { id: 1, spec: { ...spec, minFinish: 200 } }), { code: "badNumber", field: "minFinish" });
});

test("Binance being down is reported once, but not when this computer is offline", async () => {
  const b = browser();
  assert.equal(await b.local.round(), true, "a check tells whether somebody answered, so a phone can try again when it is back online");
  b.down = true;
  assert.equal(await b.local.round(false), false);
  b.down = false;
  await b.pass(2);
  b.down = true;
  assert.deepEqual(await b.pass(30, b.rate, false), [], "no internet: nothing to report");
  assert.deepEqual(await b.pass(9), []);
  assert.deepEqual(await b.pass(20), ["problem!"]);
  b.down = false;
  assert.deepEqual(await b.pass(2), ["back"]);
});

test("a computer that wakes up without internet does not cry wolf", async () => {
  const b = browser();
  await b.pass(2);
  b.down = true;
  await b.pass(1);
  b.now += 8 * HOUR; // asleep
  assert.deepEqual(await b.pass(3), []);
});

test("rate history of filters nobody uses any more is cleaned up", async () => {
  const b = browser();
  await b.pass(1);
  const [old] = (await b.local.api("GET", "/state")).watches;
  await b.local.api("POST", "/watch", { id: old.id, spec: { ...old.spec, minOrders: 55 } });
  const kept = () => Object.keys(b.store.data).filter((k) => k.startsWith("rates ")).length;
  assert.equal(kept(), 2, "kept for a while, in case you change your mind");
  b.now += 49 * HOUR;
  await b.pass(1);
  assert.equal(kept(), 1);
});

const V1 = {
  settings: {
    configured: true, enabled: true, side: "SELL", asset: "USDT", fiat: "BDT", payTypes: [{ id: "bKash", name: "bKash" }], amount: 20000,
    merchantOnly: true, minFinish: 95, minOrders: 100, intervalMinutes: 2, alertPeak: true, windowHours: 168, minStep: 0.2,
    alertTarget: true, target: 134.5, sticky: false, telegram: { token: "1:x", chatId: 5, name: "Sam" },
  },
};
V1.state = {
  key: "", checkedAt: Date.UTC(2026, 11, 23, 5, 59),
  track: { buckets: [0, 5, 60].map((m, i) => ({ t: Date.UTC(2026, 11, 23, 4, m), hi: 134 + i / 10, lo: 133.8 + i / 10 })), ref: null, targetHit: false, targetAt: 0 },
};

test("updating from version 1 keeps the filters, rules, Telegram and history", async () => {
  const moved = fromVersion1(V1, { lang: "en", zone: "Asia/Dhaka", fiat: "BDT" });
  assert.deepEqual(moved.prefs, { sticky: false, every: 2 });
  assert.deepEqual(moved.telegram, V1.settings.telegram);
  const { spec } = moved.me.watches[0];
  assert.deepEqual([spec.payTypes[0].id, spec.amount, spec.unit, spec.unverified, spec.minFinish, spec.minOrders], ["bKash", 20000, "fiat", false, 95, 100]);
  assert.deepEqual([spec.rules.peak.hours, spec.rules.peak.step, spec.rules.target.on, spec.rules.target.rate], [168, 0.2, true, 134.5]);

  const b = browser({ data: structuredClone(moved), rate: 134.1 });
  assert.deepEqual(await b.pass(1), [], "no false alarm after the update");
  const [watch] = (await b.local.api("GET", "/state")).watches;
  assert.equal(watch.view.day.hi, 134.2, "the old high is still known");
  assert.equal(watch.view.chart.week.length, 4); // three old hours and the rate right now
});

test("a paused or barely used version 1 updates too", () => {
  const { me } = fromVersion1({ settings: { ...V1.settings, enabled: false, alertPeak: false, minStep: 0, amount: null } }, { lang: "bn", zone: "Asia/Dhaka" });
  assert.equal(me.watches[0].paused, true);
  assert.equal(me.watches[0].spec.rules.peak.on, false);
  assert.equal(me.watches[0].spec.rules.peak.step, null);
  assert.equal(me.profile.lang, "bn");
});

test("alerts from version 2.0 know the new options after an update", async () => {
  const b = browser();
  await b.pass(2);
  const { me } = b.store.data;
  delete me.watches[0].spec.when;
  delete me.watches[0].waiting;
  for (const rule of Object.values(me.watches[0].spec.rules)) delete rule.call;
  b.restart();
  const [watch] = (await b.local.api("GET", "/state")).watches;
  assert.deepEqual([watch.spec.when, watch.waiting, watch.spec.rules.target.call], ["always", false, false]);
  assert.deepEqual(await b.pass(1, 134.2), ["peak! 134.2"], "and go on without a break");
});

test("alerts from version 2.1 follow verified merchants after an update, and keep their history", async () => {
  const b = browser({ rate: 133.5 });
  await b.pass(3);
  await b.pass(3, 134.3);
  await b.pass(1, 134.05);
  // Version 2.1 saved it like this, under another key.
  const { me } = b.store.data;
  const { unverified, ...old } = me.watches[0].spec;
  assert.equal(unverified, false);
  const [key] = Object.keys(b.store.data).filter((k) => k.startsWith("rates "));
  me.watches[0].spec = { ...old, merchantOnly: false };
  b.store.data[key.replace("true,90", "false,90")] = b.store.data[key];
  delete b.store.data[key];
  b.restart();
  b.rate = 133.95; // the best verified merchant
  await b.pass(1);
  const [{ spec, view }] = (await b.local.api("GET", "/state")).watches;
  assert.deepEqual([spec.unverified, "merchantOnly" in spec, view.price], [false, false, 133.95]);
  assert.deepEqual([view.day.hi, view.day.lo], [134.2, 133.4], "moved to the level of verified merchants, like after any change of the filters");

  // Whoever chose merchants only before has nothing to move.
  const c = browser({ rate: 133.5 });
  await c.pass(2);
  const mine = c.store.data.me.watches[0];
  delete mine.spec.unverified;
  mine.spec.merchantOnly = true;
  c.restart();
  await c.pass(1);
  assert.equal(Object.keys(c.store.data).filter((k) => k.startsWith("rates ")).length, 1);
});

test("server addresses are read the way people paste them", () => {
  assert.equal(readAddress("rates.me.workers.dev"), "https://rates.me.workers.dev");
  assert.equal(readAddress(" https://rates.me.workers.dev/setup.html?x=1 "), "https://rates.me.workers.dev");
  assert.equal(readAddress("http://localhost:8787"), "http://localhost:8787");
  for (const bad of ["", "hello", "http://rates.me.workers.dev", "javascript:alert(1)", "https://"]) assert.throws(() => readAddress(bad), { code: "badAddress" }, bad);
});

/** Talks to the real server code the way the extension does. */
async function signedIn(w, id) {
  await w.type(id, "/start");
  const code = "c".repeat(32);
  await w.type(id, `/start link_${code}`);
  await w.press(id, `link:${code}`);
  const { token } = await w.api(`/api/link?code=${code}`);
  return async (method, path, body) => {
    const { status, ...answer } = await w.api(`/api${path}`, body, `Bearer ${token}`, method);
    if (status !== 200) throw Object.assign(new Error(answer.error), { code: answer.error });
    return answer;
  };
}

test("connecting takes this browser's alerts along and drops the unused standard one", async () => {
  const w = await world();
  const cloud = await signedIn(w, 7);
  const b = browser();
  await b.withTarget(134);
  await b.local.api("POST", "/watch", { spec: { ...structuredClone(DEFAULT_SPEC), side: "BUY" } });
  await b.local.api("POST", "/watch/pause", { id: 2, paused: true });
  await b.local.api("POST", "/watch", { spec: { ...structuredClone(DEFAULT_SPEC), when: "ready", minOrders: 60 } });
  await b.local.api("POST", "/watch", { spec: { ...structuredClone(DEFAULT_SPEC), when: "ready", minOrders: 70 } });
  await b.local.api("POST", "/watch/ready", { id: 4 });
  await b.local.api("POST", "/profile", { lang: "bn", quiet: { on: true } });

  const mine = await b.local.api("GET", "/state");
  const after = await moveAlerts(cloud, mine);
  assert.deepEqual(after.watches.map((x) => seriesKey(x.spec)), mine.watches.map((x) => seriesKey(x.spec)));
  assert.equal(after.watches[0].spec.rules.target.rate, 134);
  assert.deepEqual(after.watches.map((x) => [x.paused, x.waiting]), [[false, false], [true, false], [false, true], [false, false]]);
  assert.equal(after.me.lang, "bn");
  assert.equal(after.me.quiet.on, true);
  assert.equal((await moveAlerts(cloud, mine)).watches.length, 4, "a second computer with the same alerts adds nothing");
});

test("connecting an unchanged browser keeps what is on the server", async () => {
  const w = await world();
  const cloud = await signedIn(w, 7);
  await w.type(7, "134.2");
  const b = browser();
  const after = await moveAlerts(cloud, await b.local.api("GET", "/state"));
  assert.ok(after.watches.some((x) => x.spec.rules.target.rate === 134.2));
});

test("after disconnecting, the alerts go on in this browser", async () => {
  const b = browser();
  const spec = cleanSpec({ ...DEFAULT_SPEC, minOrders: 77 });
  await b.local.replace({ watches: [{ spec, paused: false }], feed: [], seen: 5, me: { lang: "bn", zone: "Asia/Dhaka", quiet: { on: false } } });
  await b.pass(1);
  const state = await b.local.api("GET", "/state");
  assert.equal(state.watches[0].spec.minOrders, 77);
  assert.equal(state.watches[0].view.price, 133.5);
  assert.equal(state.me.lang, "bn");
});
