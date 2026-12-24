import test from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { TOKEN, URL_, offer, world } from "./world.mjs";
import { readAmount, readRate } from "../server/bot.js";
import { fromBase64Url, toBase64Url } from "../server/crypto.js";
import { Engine } from "../server/engine.js";
import { openDatabase } from "../server/node.js";
import { checkSubscription, encrypt, newPushKeys, senderHeader } from "../server/push.js";
import { WORDS } from "../shared/words.js";

const OWNER = 1;
const ownerCode = (w) => w.ownerLink.split("start=")[1];
const texts = (list) => list.map((m) => m.text);

test("on a computer without a web address, /app sends the link as text", async () => {
  const w = await world();
  await w.type(1, "/start");
  w.engine.setConfig("bot", { ...w.engine.bot, url: "http://localhost:8787" });
  const [text] = await w.type(1, "/app");
  assert.match(text, /<code>http:\/\/localhost:8787\/#login=[\w-]+<\/code>/);
  assert.deepEqual(w.sent.at(-1).buttons, []);
});
test("setup connects the bot once and cannot be taken over", async () => {
  const w = await world({ setUp: false });
  assert.deepEqual(await w.api("/api/info"), { status: 200, ready: false, bot: null, binance: "ok" });
  assert.equal((await w.api("/api/setup", { token: "nonsense" })).error, "badToken");
  assert.equal((await w.api("/api/setup", { token: TOKEN.replace("not", "now") })).error, "badToken");
  const done = await w.api("/api/setup", { token: TOKEN, fiat: "INR", zone: "Asia/Kolkata" });
  assert.match(done.link, /^https:\/\/t\.me\/RateTestBot\?start=own_/);
  const hook = w.calls.find(([m]) => m === "setWebhook")[1];
  assert.equal(hook.url, `${URL_}/telegram`);
  assert.ok(hook.secret_token.length > 20);
  assert.equal((await w.api("/api/setup", { token: `987654321:${TOKEN.split(":")[1]}` })).error, "taken");
  assert.ok(!JSON.stringify(await w.api("/api/info")).includes(TOKEN));
  await w.type(5, "/start");
  assert.equal(w.watchOf(5).spec.fiat, "INR");
  for (const lang of ["en", "bn"]) assert.ok(WORDS[lang].botAbout.length <= 120, "Telegram allows 120 characters");
});

test("messages that do not come from Telegram are refused", async () => {
  const w = await world();
  const update = { message: { chat: { id: 9, type: "private" }, from: { id: 9, first_name: "X" }, text: "/start" } };
  assert.equal((await w.update(update, "wrong")).status, 401);
  assert.equal((await w.update(update, "")).status, 401);
  assert.equal(w.engine.user(9), undefined);
});

test("start, send 134, and 133.96 already brings the message", async () => {
  const w = await world({ rate: 133.5 });
  const [hello] = await w.type(7, "/start");
  assert.match(hello, /Selling USDT now: <b>133\.50 BDT<\/b>/);
  const [set] = await w.type(7, "134");
  assert.match(set, /Target set: 134\.00 BDT<\/b>\nI'll tell you from 133\.95 on.*\nThe rate is 133\.50 now, 0\.50 to go\./);
  assert.deepEqual(await w.pass(3, 133.5), []);
  const [near] = await w.pass(1, 133.96);
  assert.match(near.text, /^<b>Almost at target: 133\.96 BDT<\/b>\nOnly 0\.04 below your target of 134\.00\./);
  assert.match(near.text, /KhanTrader · bKash, Nagad\nLimit 1,000–500,000 BDT$/);
  assert.deepEqual(near.buttons.map((b) => b.text), ["Open this offer", "All offers", "Move target to 134.30", "Quiet for 1 hour"]);
  assert.equal(near.buttons[0].url, "https://c2c.binance.com/en/adv?code=ad133.96");
  assert.deepEqual(await w.pass(5, 133.97), []);
  const [hit] = await w.pass(1, 134.02);
  assert.match(hit.text, /Target reached: 134\.02 BDT/);
});

test("it keeps running with nobody online: the next check is always booked", async () => {
  const w = await world();
  await w.type(7, "/start");
  await w.engine.tick();
  assert.equal(w.wakeAt - w.now, 60e3);
  w.engine.check = () => Promise.reject(new Error("boom"));
  w.wakeAt = null;
  w.now += 60e3;
  await w.engine.tick();
  assert.equal(w.wakeAt - w.now, 60e3);
  assert.match(w.log.at(-1), /boom/);
});

test("rates can be typed the way people type them", () => {
  for (const [text, rate] of [["134", 134], ["134.5", 134.5], ["134 bdt", 134], ["৳134.25", 134.25], ["১৩৪.৫০ টাকা", 134.5], ["6,115,086", 6115086], [" 134tk ", 134]]) {
    assert.equal(readRate(text), rate, text);
  }
  for (const text of ["hello", "134 or 135", "", "0", "call me at 01711", "1.2.3"]) assert.equal(readRate(text), null, text);
});
test("a target far from today's rate is questioned, not saved", async () => {
  const w = await world();
  await w.type(7, "/start");
  assert.match((await w.type(7, "1340"))[0], /far from the current rate/);
  assert.equal(w.watchOf(7).spec.rules.target.on, false);
});

test("a rate that sits still is told quietly: in the app and by push, never on Telegram", async () => {
  const w = await world({ rate: 133.76 });
  await w.type(7, "/start");
  const push = await subscription();
  assert.equal((await w.api("/api/push", push.sub, w.miniApp(7))).status, 200);
  const messages = await w.pass(200, 133.76);
  assert.deepEqual(messages, []);
  const flat = w.feedOf(7).filter((e) => e.kind === "flat");
  assert.equal(flat.length, 1);
  assert.equal(flat[0].loud, false);
  assert.equal(w.pushes.length, 1);
  assert.equal(w.pushes[0][1].headers.urgency, "low");
  const state = await w.api("/api/state", undefined, w.miniApp(7));
  assert.ok(state.watches[0].view.flatFor >= 3 * 3600e3);
});
test("a browser that no longer wants notices is forgotten", async () => {
  const w = await world({ rate: 133.76 });
  await w.type(7, "/start");
  await w.api("/api/push", (await subscription()).sub, w.miniApp(7));
  w.pushStatus = 410;
  await w.api("/api/test", { loud: false }, w.miniApp(7));
  assert.equal(w.engine.one("SELECT COUNT(*) AS n FROM push").n, 0);
});

test("everyone has their own alerts and cannot touch anyone else's", async () => {
  const w = await world();
  await w.type(7, "/start");
  await w.type(8, "/start");
  const mine = w.watchOf(7);
  const other = w.miniApp(8);
  for (const [path, body] of [["/api/watch/delete", {}], ["/api/watch/pause", { paused: true }], ["/api/watch/snooze", { ms: 1e6 }], ["/api/watch/share", {}], ["/api/watch", { spec: mine.spec }]]) {
    assert.equal((await w.api(path, { id: mine.id, ...body }, other)).status, 404, path);
  }
  await w.press(8, `stop:${mine.id}`);
  await w.press(8, `tgt:${mine.id}:134`);
  assert.deepEqual(w.watchOf(7), mine);
  const seen = await w.api("/api/state", undefined, other);
  assert.deepEqual(seen.watches.map((x) => x.id), [w.watchOf(8).id]);
  assert.equal((await w.api("/api/owner/access", { access: "open" }, other)).error, "ownerOnly");
  assert.equal((await w.api("/api/state")).status, 401);
  assert.equal((await w.api("/api/state", undefined, "Bearer guess")).status, 401);
});

test("only visitors vouched for by Telegram get in", async () => {
  const w = await world();
  await w.type(7, "/start");
  assert.equal((await w.api("/api/state", undefined, w.miniApp(7))).status, 200);
  assert.equal((await w.api("/api/state", undefined, w.miniApp(7).replace("P7", "P8"))).status, 401);
  assert.equal((await w.api("/api/state", undefined, w.miniApp(7, { token: "1:other" }))).status, 401);
  assert.equal((await w.api("/api/state", undefined, w.miniApp(7, { at: w.now - 25 * 3600e3 }))).status, 401);
});

test("sixty people with the same filters cost one Binance request a minute", async () => {
  const w = await world();
  for (let id = 100; id < 160; id++) await w.type(id, "/start");
  w.binance = 0;
  await w.pass(3);
  assert.equal(w.binance, 3);
  const sent = await w.pass(6, 134.5);
  assert.equal(new Set(sent.map((m) => m.to)).size, 60, "a new high reaches everyone, in batches");
  assert.equal(sent.length, 60);
});

test("a hundred different filters stay inside the free hosting limits and nobody is forgotten", async () => {
  const w = await world();
  for (let id = 0; id < 100; id++) {
    await w.type(1000 + id, "/start");
    const { id: watch, spec } = w.watchOf(1000 + id);
    w.engine.saveWatch(1000 + id, { id: watch, spec: { ...spec, amount: 1000 + id, unit: "fiat" } });
  }
  w.engine.db.all("UPDATE series SET checked = 0");
  const rounds = [];
  for (let i = 0; i < 40; i++) {
    w.binance = 0;
    await w.engine.tick();
    rounds.push(w.binance);
    w.now = w.wakeAt;
  }
  assert.ok(Math.max(...rounds) <= 34, `at most 34 requests per round, saw ${Math.max(...rounds)}`);
  const ages = w.engine.db.all("SELECT s.checked FROM series s JOIN watches x ON x.series = s.id").map((r) => w.now - r.checked);
  assert.ok(Math.max(...ages) < 5 * 60e3, `oldest check ${Math.max(...ages) / 1000}s`);
});

test("quiet hours hold messages back and send one summary; the target still comes through", async () => {
  const w = await world({ rate: 133.5 });
  await w.type(7, "/start");
  await w.type(7, "135");
  w.now = Date.UTC(2026, 11, 23, 17, 0); // 11 PM in Dhaka
  await w.api("/api/profile", { quiet: { on: true, from: 23, to: 8, target: true } }, w.miniApp(7));
  await w.pass(1, 133.5);
  assert.deepEqual(await w.pass(10, 133.9), []);
  assert.deepEqual(await w.pass(10, 134.3), []);
  assert.match(texts(await w.pass(1, 135.1))[0], /Target reached: 135\.10/);
  assert.deepEqual(await w.pass(20, 134.2), []);
  w.now = Date.UTC(2026, 11, 24, 1, 58); // 7:58 AM
  const morning = await w.pass(3, 134.2);
  assert.equal(morning.length, 1);
  assert.match(morning[0].text, /^<b>During your quiet hours<\/b>\n• Wed 11:02 PM · New 24-hour high: 133\.90 BDT\n• Wed 11:12 PM · New 24-hour high: 134\.30 BDT\n/);
  assert.match(morning[0].text, /Now: 134\.20 BDT$/);
});

test("only after a payment: /paid starts the alerts, /sold ends them, the rate is recorded all the time", async () => {
  const w = await world({ rate: 133.5 });
  await w.type(1, "/start");
  await w.type(1, "134");
  const [question] = await w.type(1, "/paid 500");
  assert.match(question, /only after you get paid/);
  await w.press(1, w.sent.at(-1).buttons[0].callback_data);
  assert.match(w.sent.at(-1).text, /500 USDT = 66,750 BDT[^]*Selling USDT now[^]*until you've sold it/);
  assert.deepEqual([w.watchOf(1).spec.when, w.watchOf(1).spec.amount, w.watchOf(1).waiting], ["ready", 500, false]);

  const [alert] = await w.pass(1, 133.97);
  assert.match(alert.text, /Almost at target/);
  const button = alert.buttons.find((x) => x.text === "I sold it");
  await w.press(1, button.callback_data);
  assert.match(w.sent.at(-1).text, /silent until your next payment/);
  assert.equal(w.watchOf(1).waiting, true);

  const checks = w.binance;
  assert.deepEqual(await w.pass(60, 134.8), [], "far above the target, but nothing to sell");
  assert.ok(w.binance - checks >= 10 && w.binance - checks <= 13, `${w.binance - checks} checks in an hour`);
  assert.equal(w.feedOf(1).length, 1);
  await w.pass(10, 134.1);

  const answers = await w.type(1, "paid 1,200 usdt");
  assert.match(answers[0], /1,200 USDT = 160,920 BDT[^]*high 134.80, low 133.50/, "with the high from the time in between");
  assert.match(answers[1], /Target reached: 134.10/, "and it was already good enough");
  assert.equal(w.watchOf(1).spec.amount, 1200);
  assert.match((await w.type(1, "/alerts"))[0], /Only after you get paid/);
  assert.match((await w.type(1, "বিক্রি হয়ে গেছে"))[0], /silent until your next payment/);
  assert.match((await w.type(1, "/alerts"))[0], /waiting for your payment/);
});

test("what someone got paid can be typed in many ways", () => {
  const BDT = { fiat: "BDT" };
  const as = (text) => Object.values(readAmount(text, BDT)).join(" ");
  assert.equal(as("500"), "500 asset");
  assert.equal(as("paid 1,250.5 USDT"), "1250.5 asset");
  assert.equal(as("60000 bdt"), "60000 fiat");
  assert.equal(as("৫০০০ টাকা"), "5000 fiat");
  assert.equal(as("500 usdt 134.5"), "500 asset 134.5", "a second number is the rate they want");
  for (const nothing of ["", "today", "0", "9".repeat(40)]) assert.equal(as(nothing), "", nothing);
});

test("after a payment it asks for the rate, and says how realistic it is", async () => {
  const w = await world({ rate: 133.32 });
  await w.type(1, "/start");
  w.engine.saveWatch(1, { id: w.watchOf(1).id, spec: { ...w.watchOf(1).spec, when: "ready" } });
  assert.match((await w.type(1, "/paid 500"))[0], /At which rate do you want to sell\?/);
  assert.match((await w.type(1, "134"))[0], /Target set: 134.00 BDT[^]*Possible with some patience. It is 0.68 away/);
  assert.match((await w.type(1, "137"))[0], /Not quite possible right now. It is 3.68 away/);
  assert.match((await w.type(1, "/paid 300 134.1"))[0], /300 USDT = 39,996 BDT[^]*Your target is 134.10 BDT.[^]*Possible/);
  assert.equal(w.watchOf(1).spec.rules.target.rate, 134.1);
  await w.type(1, "/paid 300 9");
  assert.equal(w.watchOf(1).spec.rules.target.rate, 134.1, "a rate nobody can mean is ignored");

  for (let hour = 0; hour < 72; hour++) await w.pass(6, 133.4 + (hour % 24 === 20 ? 0.5 : 0)).then(() => (w.now += 54 * 60e3));
  const [answer] = await w.type(1, "137");
  assert.match(answer, /Not quite possible right now. The best of the last 3 days was 133.90.\nMore realistic: 133.90/);
  await w.press(1, w.sent.at(-1).buttons.find((x) => /133.90/.test(x.text)).callback_data);
  assert.equal(w.watchOf(1).spec.rules.target.rate, 133.9, "one press takes the better rate");
});

test("Telegram rings for the target, once someone has set it up and tried it", async () => {
  const w = await world({ rate: 133.5 });
  await w.type(1, "/start");
  await w.type(1, "134");
  const [how] = await w.type(1, "/call");
  assert.match(how, /CallMeBot, a free service that isn't ours. It gets your username @person_1/);
  await w.press(1, "ring");
  await w.engine.calling;
  assert.deepEqual([w.rings.length, w.rings[0].user, w.rings[0].cc], [1, "@person_1", "no"]);
  assert.match(w.sent.at(-1).text, /Did it ring\? From now on I also call you when your target is reached/);
  assert.deepEqual(Object.entries(w.watchOf(1).spec.rules).filter(([, rule]) => rule.call).map(([name]) => name), ["target"]);

  const sent = await w.pass(1, 134.02);
  await w.engine.calling;
  assert.match(sent[0].text, /Target reached/, "the message comes too");
  assert.equal(w.rings.length, 2);
  assert.equal(w.rings[1].text, "Target reached: 134.02 BDT. Your target was 134.00.", "and nothing about amounts leaves the server");
  await w.pass(1, 134.5);
  assert.equal(w.rings.length, 2, "a new high does not ring unless they want it to");

  await w.press(1, "noring");
  await w.pass(30, 133.2);
  await w.pass(1, 134.1);
  assert.equal(w.rings.length, 2);
});

test("a call that cannot go out is explained, and never repeated for nothing", async () => {
  const w = await world();
  await w.type(1, "/start");
  const attempt = async (answer, status) => {
    Object.assign(w, { ringAnswer: answer, ringStatus: status });
    w.now += 61e3;
    await w.press(1, "ring");
    await w.engine.calling;
    return w.sent.at(-1).text;
  };
  assert.match(await attempt("<b>Permission denied!</b>"), /CallMeBot isn't allowed to yet/);
  assert.equal(w.engine.user(1).calls, false);
  assert.match(await attempt("Error: Calls disabled by user privacy"), /Privacy and Security/);
  assert.match(await attempt("", 208), /didn't work this time/);

  // Busy: it tries again a little later, twice.
  w.rings.length = 0;
  await attempt("", 503);
  await w.pass(5);
  await w.engine.calling;
  assert.equal(w.rings.length, 3);

  w.nameless = true;
  assert.match((await w.type(2, "/call"))[0], /hello|choose one/i);
  await w.press(2, "ring");
  assert.match(w.sent.at(-1).text, /you need a Telegram username/);
});

test("nobody can make someone else's phone ring", async () => {
  const w = await world();
  await w.type(1, "/start");
  const me = w.miniApp(1);
  await w.api("/api/profile", { calls: true, username: "someone_else" }, me);
  await w.api("/api/calls", { username: "someone_else" }, me);
  await w.api("/api/test", { loud: true, call: true }, me);
  assert.equal(w.rings.length, 0);
  await w.press(1, "ring");
  await w.engine.calling;
  const { cloud } = await w.api("/api/state", undefined, me);
  assert.deepEqual([cloud.calls, cloud.username], [true, "person_1"]);

  // Someone changes their username: from their next message on, the calls go to the new one.
  w.renamed = "new_name";
  await w.type(1, "/rate");
  await w.api("/api/test", { loud: true, call: true }, me);
  await w.engine.calling;
  assert.equal(w.rings.at(-1).user, "@new_name");
  Object.assign(w, { renamed: null, nameless: true });
  await w.type(1, "/rate");
  assert.equal(w.engine.user(1).calls, false, "and without a username there is nobody to call");
  w.nameless = false;
  await w.press(1, "ring");
  await w.engine.calling;
  assert.equal((await w.api("/api/calls/stop", {}, me)).cloud.calls, false);
});

test("with several alerts, the bot asks which one the payment is for", async () => {
  const w = await world();
  await w.type(2, "/start");
  const spec = { ...w.watchOf(2).spec, when: "ready" };
  w.engine.saveWatch(2, { id: w.watchOf(2).id, spec });
  w.engine.saveWatch(2, { spec: { ...spec, name: "With my bank" } });
  assert.match((await w.type(2, "/paid 300"))[0], /Which alert/);
  const bank = w.sent.at(-1).buttons.find((x) => x.text === "With my bank");
  await w.press(2, bank.callback_data);
  assert.deepEqual(w.engine.watches(2).map((x) => [x.waiting, x.spec.amount]), [[true, null], [false, 300]]);
  await w.press(3, bank.callback_data);
  assert.equal(w.engine.watches(2)[1].waiting, false, "and nobody else can press for them");
});

test("the app can start and end the waiting too, but only for your own alerts", async () => {
  const w = await world();
  await w.type(1, "/start");
  await w.type(2, "/start");
  const { id, spec } = w.watchOf(1);
  const me = w.miniApp(1);
  const saved = await w.api("/api/watch", { id, spec: { ...spec, when: "ready" } }, me);
  assert.equal(saved.watches[0].waiting, true);
  assert.equal((await w.api("/api/watch/ready", { id, amount: 50 }, w.miniApp(2))).error, "noAlert");
  assert.equal((await w.api("/api/watch/ready", { id, amount: "x" }, me)).error, "badNumber");
  const ready = await w.api("/api/watch/ready", { id, amount: 50, unit: "asset" }, me);
  assert.deepEqual([ready.watches[0].waiting, ready.watches[0].spec.amount], [false, 50]);
  assert.equal((await w.api("/api/watch/done", { id }, me)).watches[0].waiting, true);
});

test("opening the app shows the rate of this moment, also for an alert that rests", async () => {
  const w = await world({ rate: 133.5 });
  await w.type(1, "/start");
  const me = w.miniApp(1);
  await w.api("/api/watch/done", { id: w.watchOf(1).id }, me);
  const sent = await w.pass(4, 133.9);
  const price = async (path, body) => (await w.api(path, body, me)).watches[0].view.price;
  assert.equal(await price("/api/state"), 133.5, "the next look is not due yet");
  assert.equal(await price("/api/check", {}), 133.9);
  w.rate = 134.2;
  assert.equal(await price("/api/check", {}), 133.9, "a rate from just now does not need another look");
  assert.deepEqual(sent, []);
  assert.equal((await w.api("/api/check", {})).error, "signIn");
});

test("a server from version 2.0 learns the new things without losing anything", async () => {
  const db = openDatabase(":memory:");
  db.exec(`CREATE TABLE watches (id INTEGER PRIMARY KEY, user INTEGER NOT NULL, series INTEGER NOT NULL, spec TEXT NOT NULL, state TEXT NOT NULL DEFAULT '{}',
    paused INTEGER NOT NULL DEFAULT 0, snooze INTEGER NOT NULL DEFAULT 0); INSERT INTO watches (user, series, spec) VALUES (1, 1, '{}')`);
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, status TEXT NOT NULL, name TEXT NOT NULL, profile TEXT NOT NULL, feed TEXT NOT NULL DEFAULT '[]',
    seen INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL); INSERT INTO users (id, status, name, profile, created) VALUES (1, 'ok', 'A', '{}', 1)`);
  for (let start = 0; start < 2; start++) {
    const engine = new Engine({ db, wake: () => {}, fetch, now: Date.now });
    assert.deepEqual(engine.watches(1).map((x) => x.waiting), [false]);
    assert.deepEqual([engine.user(1).calls, engine.user(1).username], [false, null]);
  }
});

test("quiet for an hour means no messages, but the app still shows what happened", async () => {
  const w = await world();
  await w.type(7, "/start");
  await w.press(7, `snz:${w.watchOf(7).id}`);
  assert.deepEqual(await w.pass(5, 134), []);
  assert.equal(w.feedOf(7)[0].kind, "peak");
  assert.equal((await w.pass(60, 134.5)).length, 0);
  assert.equal((await w.pass(1, 135)).length, 1);
});

test("someone who stops the bot is left alone and can come back", async () => {
  const w = await world();
  await w.type(7, "/start");
  w.refuse = () => ({ error_code: 403, description: "Forbidden: bot was blocked by the user" });
  await w.pass(1, 134);
  assert.equal(w.engine.user(7).status, "gone");
  w.binance = 0;
  await w.pass(3, 135);
  assert.equal(w.binance, 0, "no work for people who left");
  w.refuse = null;
  const back = await w.type(7, "/start");
  assert.match(back[0], /Hi P7!/);
  assert.match(back[1], /New 24-hour high: 135\.00/, "and hears what changed meanwhile");
  assert.equal(w.engine.user(7).status, "ok");
});

test("when Telegram is busy the alert is sent later, exactly once", async () => {
  const w = await world();
  await w.type(7, "/start");
  w.refuse = () => ({ error_code: 429, description: "Too Many Requests", parameters: { retry_after: 90 } });
  assert.deepEqual(await w.pass(1, 134), []);
  w.refuse = null;
  assert.equal((await w.pass(1)).length, 0);
  assert.equal((await w.pass(3)).length, 1);
  assert.equal((await w.pass(3)).length, 0);
});

test("a long Binance outage is announced once, and the comeback quietly", async () => {
  const w = await world();
  await w.type(7, "/start");
  w.down = true;
  const sent = await w.pass(30);
  assert.deepEqual(texts(sent).map((x) => x.split("\n")[0]), ["<b>Rate alerts are paused</b>"]);
  assert.equal((await w.api("/api/state", undefined, w.miniApp(7))).watches[0].view.error, "http 503");
  w.down = false;
  assert.deepEqual(await w.pass(2), []);
  assert.equal(w.feedOf(7)[0].kind, "back");
});

test("the owner can decide who gets in", async () => {
  const w = await world();
  await w.type(OWNER, `/start ${ownerCode(w)}`);
  assert.ok(w.engine.isOwner(OWNER));
  await w.type(66, `/start ${ownerCode(w)}`);
  assert.ok(!w.engine.isOwner(66), "the owner link works once");
  const app = w.miniApp(OWNER);
  assert.equal((await w.api("/api/owner/access", { access: "approve" }, app)).owner.access, "approve");
  assert.match((await w.type(9, "/start"))[0], /owner of this bot decides/);
  assert.equal(w.engine.watches(9).length, 0);
  assert.equal((await w.api("/api/state", undefined, w.miniApp(9))).error, "waiting");
  const ask = w.sent.findLast((m) => m.to === OWNER);
  assert.match(ask.text, /P9 wants to use/);
  await w.press(66, "allow:9");
  assert.equal(w.engine.user(9).status, "waiting", "only the owner can allow");
  await w.press(OWNER, "allow:9");
  assert.equal(w.engine.user(9).status, "ok");
  assert.match(w.sent.findLast((m) => m.to === 9).text, /Hi P9!/);
  await w.press(OWNER, "block:9");
  assert.deepEqual(await w.type(9, "/start"), []);
});

test("connecting the extension needs a yes in Telegram, and the key is handed out once", async () => {
  const w = await world();
  await w.type(7, "/start");
  const code = toBase64Url(crypto.getRandomValues(new Uint8Array(18)));
  assert.equal((await w.api(`/api/link?code=${code}`)).pending, true);
  assert.match((await w.type(7, `/start link_${code}`))[0], /Connect a browser/);
  assert.equal((await w.api(`/api/link?code=${code}`)).pending, true);
  await w.press(7, `link:${code}`);
  const { token } = await w.api(`/api/link?code=${code}`);
  assert.equal((await w.api(`/api/link?code=${code}`)).token, undefined);
  const state = await w.api("/api/state", undefined, `Bearer ${token}`);
  assert.equal(state.me.name, "P7");
  assert.ok(!JSON.stringify(w.engine.db.all("SELECT * FROM sessions")).includes(token), "only a fingerprint is stored");
  await w.api("/api/logout/all", {}, `Bearer ${token}`);
  assert.equal((await w.api("/api/state", undefined, `Bearer ${token}`)).status, 401);
});

test("the browser link works once and only for ten minutes", async () => {
  const w = await world();
  await w.type(7, "/start");
  const link = async () => {
    await w.type(7, "/app");
    return { code: w.sent.at(-1).buttons[0].url.split("#login=")[1] };
  };
  const first = await link();
  assert.ok((await w.api("/api/login", first)).token);
  assert.equal((await w.api("/api/login", first)).error, "expired");
  const late = await link();
  w.now += 11 * 60e3;
  assert.equal((await w.api("/api/login", late)).error, "expired");
});

test("sharing an alert gives a friend a copy without private details", async () => {
  const w = await world();
  await w.type(7, "/start");
  const { id, spec } = w.watchOf(7);
  const full = { ...spec, name: "My rent money", amount: 5000, blocked: ["Someone"], minOrders: 77 };
  await w.api("/api/watch", { id, spec: full }, w.miniApp(7));
  const { url } = await w.api("/api/watch/share", { id }, w.miniApp(7));
  await w.type(8, `/start ${url.split("start=")[1]}`);
  const copy = w.watchOf(8).spec;
  assert.deepEqual([copy.minOrders, copy.name, copy.amount, copy.blocked], [77, "", null, []]);
  assert.equal(w.engine.watches(8).length, 1);
});

test("changing filters shows a fresh result at once and says what is wrong", async () => {
  const w = await world();
  await w.type(7, "/start");
  const { id, spec } = w.watchOf(7);
  const app = w.miniApp(7);
  const saved = await w.api("/api/watch", { id, spec: { ...spec, side: "BUY" } }, app);
  assert.equal(saved.watches[0].view.price, 133.4, "for buying, the lowest price is the best");
  const bad = await w.api("/api/watch", { id, spec: { ...spec, minFinish: 150 } }, app);
  assert.deepEqual([bad.status, bad.error, bad.field], [400, "badNumber", "minFinish"]);
  w.offers = () => [offer(140, { orders: 1 }), offer(133)];
  const seen = await w.api("/api/preview", { spec: { ...spec, minOrders: 50 } }, app);
  assert.deepEqual([seen.offers[0].price, seen.skipped[0].why], [133, "orders"]);
});

test("ten alerts each, then a clear stop", async () => {
  const w = await world();
  await w.type(7, "/start");
  const { spec } = w.watchOf(7);
  for (let i = 0; i < 9; i++) assert.equal((await w.api("/api/watch", { spec }, w.miniApp(7))).status, 200);
  assert.equal((await w.api("/api/watch", { spec }, w.miniApp(7))).error, "full");
  await w.type(7, "134");
  assert.equal(w.sent.at(-1).buttons.length, 10, "asks which alert gets the target");
});

test("deleting your data removes all of it", async () => {
  const w = await world();
  await w.type(7, "/start");
  await w.api("/api/push", (await subscription()).sub, w.miniApp(7));
  await w.api("/api/forget", {}, w.miniApp(7));
  for (const table of ["users WHERE id", "watches WHERE user", "push WHERE user", "sessions WHERE user", "outbox WHERE user"]) {
    assert.equal(w.engine.one(`SELECT COUNT(*) AS n FROM ${table} = 7`).n, 0, table);
  }
});

test("Bangla speakers get Bangla", async () => {
  const w = await world();
  assert.match((await w.type(7, "/start", "bn"))[0], /এখন USDT বিক্রির রেট: <b>133\.50 BDT<\/b>/);
  assert.match((await w.type(7, "১৩৪", "bn"))[0], /টার্গেট সেট হয়েছে: 134\.00 BDT/);
});

test("names cannot smuggle formatting into messages", async () => {
  const w = await world();
  await w.type(7, "/start");
  w.offers = () => [offer(140, { name: "<a href='x'>free</a>" })];
  const [m] = await w.pass(1);
  assert.match(m.text, /&lt;a href='x'&gt;free&lt;\/a&gt;/);
});

// ------------------------------------------------------------------ Quiet push

async function subscription() {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const p256dh = toBase64Url(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { pair, sub: { endpoint: `https://fcm.googleapis.com/fcm/send/${p256dh.slice(1, 9)}`, keys: { p256dh, auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))) } } };
}

test("push encryption matches the example in the standard (RFC 8291)", async () => {
  const point = (pub) => {
    const raw = fromBase64Url(pub);
    return { x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)) };
  };
  const pub = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
  const jwk = { kty: "EC", crv: "P-256", ...point(pub) };
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const pair = {
    publicKey: await crypto.subtle.importKey("jwk", jwk, curve, true, []),
    privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, curve, false, ["deriveBits"]),
  };
  const sealed = await encrypt(
    "When I grow up, I want to be a watermelon",
    { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
    { pair, salt: fromBase64Url("DGv6ra1nlYgDCS1FRnbzlw") },
  );
  assert.equal(
    toBase64Url(sealed),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
});
test("the sender signature is valid", async () => {
  const keys = await newPushKeys();
  const header = await senderHeader("https://fcm.googleapis.com/fcm/send/x", keys, URL_, Date.UTC(2026, 11, 23));
  const [, jwt] = header.match(/^vapid t=([^,]+), k=/);
  const [head, claims, signature] = jwt.split(".");
  const { d, key_ops, ...pub } = keys.privateKey;
  const good = verify("sha256", Buffer.from(`${head}.${claims}`), { key: createPublicKey({ key: pub, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
  assert.ok(good);
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url")).aud, "https://fcm.googleapis.com");
});
test("notices only go to real push services", async () => {
  const { sub } = await subscription();
  assert.ok(checkSubscription(sub));
  for (const endpoint of ["http://fcm.googleapis.com/x", "https://evil.com/x", "https://fcm.googleapis.com.evil.com/x", "https://127.0.0.1/", "https://fcm.googleapis.com:8443/x", "nonsense"]) {
    assert.equal(checkSubscription({ ...sub, endpoint }), null, endpoint);
  }
  assert.equal(checkSubscription({ ...sub, keys: { p256dh: "AA", auth: "AA" } }), null);
});

test("a server from version 2.1 moves everyone's alerts to verified merchants, once", async () => {
  const w = await world({ rate: 133.5 });
  await w.type(1, "/start");
  await w.pass(5, 134.3);
  await w.pass(1, 134.05);
  // As version 2.1 left it.
  const { db } = w.engine;
  const old = w.watchOf(1);
  const { unverified, ...rest } = old.spec;
  const spec = { ...rest, merchantOnly: false };
  db.all("UPDATE watches SET spec = ? WHERE id = ?", JSON.stringify(spec), old.id);
  db.all("UPDATE series SET spec = ?, key = replace(key, 'true,90', 'false,90') WHERE id = ?", JSON.stringify(spec), old.series);
  db.all("DELETE FROM config WHERE k = 'verified'");

  w.start();
  const now = w.watchOf(1);
  assert.deepEqual([now.spec.unverified, "merchantOnly" in now.spec, now.series === old.series], [false, false, false]);
  await w.pass(1, 133.95);
  const { view } = (await w.api("/api/state", undefined, w.miniApp(1))).watches[0];
  assert.deepEqual([view.price, view.day.hi], [133.95, 134.2]);

  await w.api("/api/watch", { id: now.id, spec: { ...now.spec, unverified: true } }, w.miniApp(1));
  w.start();
  assert.equal(w.watchOf(1).spec.unverified, true, "a later choice stays");
});

/** A server that Binance refuses, with its owner and their alert. */
async function refused() {
  const w = await world({ rate: 133.5 });
  w.refused = true;
  await w.type(OWNER, `/start ${ownerCode(w)}`);
  await w.type(OWNER, "134");
  w.sent.length = 0;
  return w;
}

test("a server that Binance refuses knocks rarely, and the owner's device looks at the rates for it", async () => {
  const w = await refused();
  w.binance = 0;
  await w.pass(9);
  assert.ok(w.binance <= 2, `${w.binance} requests in nine minutes`);
  assert.match((await w.type(OWNER, "/rate"))[0], /^Binance doesn't answer this server\. Keep the phone app/, "and not that no offer fits, because nobody has looked yet");
  const { rates, blind, status } = await w.help(OWNER, 133.9);
  assert.deepEqual([blind, status, rates.length], [true, 200, 1]);
  assert.deepEqual(Object.keys(rates[0].spec).sort(), ["amount", "asset", "blocked", "fiat", "minFinish", "minOrders", "payTypes", "side", "unit", "unverified"], "only what is needed to look");
  const me = w.miniApp(OWNER);
  let state = await w.api("/api/state", undefined, me);
  assert.deepEqual([state.watches[0].view.price, state.watches[0].view.error, state.cloud.blind], [133.9, null, { what: "http 403", fed: w.now, help: true }]);

  w.now += 60e3;
  await w.help(OWNER, 134.02);
  assert.match(w.sent.at(-1).text, /Target reached: 134.02 BDT/, "and the server tells them on Telegram");
  await w.pass(4);
  state = await w.api("/api/state", undefined, me);
  assert.deepEqual([state.watches[0].view.price, state.watches[0].view.error], [134.02, null], "a few minutes without a look are no problem");
  assert.match((await w.type(OWNER, "/stats"))[0], /doesn't answer this server \(HTTP 403\)\. Connected phones and browsers look at the rates for it, the last time 4\smin ago/);
});

test("nobody can feed rates to others, but the owner's device looks for everyone", async () => {
  const w = await refused();
  await w.type(2, "/start"); // the same filters as the owner
  const { series } = w.watchOf(OWNER);
  await w.help(2, 150);
  assert.deepEqual([w.engine.series(w.watchOf(2).series).offers[0].price, w.engine.series(series).offers], [150, undefined], "what a friend's phone finds only reaches that friend");
  await w.api("/api/rates", { rates: [{ id: series, offers: [{ id: "x", trader: "Fake", merchant: true, price: 150, min: 1, max: 1e6, orders: 999, finish: 100, methods: [], methodIds: [] }] }] }, w.miniApp(2));
  assert.equal(w.engine.series(series).offers, undefined, "a false rate goes nowhere");

  // With filters of their own, they can look for themselves.
  const theirs = w.watchOf(2);
  await w.api("/api/watch", { id: theirs.id, spec: { ...theirs.spec, minOrders: 50 } }, w.miniApp(2));
  assert.equal((await w.help(2, 133.8)).rates.length, 1);
  assert.equal(w.engine.series(w.watchOf(2).series).offers[0].price, 133.8);
  w.now += 60e3;
  assert.equal((await w.help(OWNER, 133.9)).rates.length, 2, "the owner's own alert and that of the friend");
  assert.equal(w.engine.series(w.watchOf(2).series).offers[0].price, 133.9);
  assert.equal((await w.api("/api/wanted", undefined)).error, "signIn");
});

test("what a device sends is checked like everything else", async () => {
  const w = await refused();
  const { series } = w.watchOf(OWNER);
  const good = { id: "1", trader: "Padma", merchant: true, price: 133.9, min: 1000, max: 90000, orders: 500, finish: 99, methods: ["bKash"], methodIds: ["bKash"] };
  const send = (offers, more) => w.api("/api/rates", { rates: [{ id: series, offers, ...more }] }, w.miniApp(OWNER));
  for (const odd of [undefined, 7, "x", [null], [{ ...good, price: "134" }], [{ ...good, price: -1 }], [{ ...good, id: { a: 1 } }]]) assert.equal((await send(odd)).status, 200);
  assert.deepEqual(w.engine.series(series).offers, []);
  await send([{ ...good, price: 135, merchant: false, id: "2" }, { ...good, trader: "P".repeat(500), extra: "<script>" }]);
  const { offers, skipped } = w.engine.series(series);
  assert.deepEqual([offers.length, offers[0].trader.length, "extra" in offers[0], skipped[0].why], [1, 60, false, "merchant"]);
  assert.equal((await w.api("/api/rates", { rates: "x".repeat(200000) }, w.miniApp(OWNER))).error, "tooBig");
});

test("if no device helps for a while, it says so once, and later only quietly", async () => {
  const w = await refused();
  await w.help(OWNER, 133.5);
  const [first, ...more] = await w.pass(25);
  assert.match(first.text, /Rate alerts are paused.*Binance doesn't answer this server, so a phone app or a browser/s);
  assert.equal(more.length, 0);
  assert.match((await w.type(OWNER, "/rate"))[0], /Keep the phone app or a browser with the extension running/);
  await w.help(OWNER, 133.5);
  await w.pass(1);
  assert.equal(w.feedOf(OWNER)[0].kind, "back");
  assert.deepEqual(await w.pass(30), [], "the computer is off every evening, so no message each time");
  assert.deepEqual([w.feedOf(OWNER)[0].kind, w.feedOf(OWNER)[0].loud], ["problem", false]);
});

test("when Binance lets the server in again, it looks for itself", async () => {
  const w = await refused();
  await w.help(OWNER, 133.5);
  w.refused = false;
  await w.pass(12, 133.7);
  const { cloud, watches } = await w.api("/api/state", undefined, w.miniApp(OWNER));
  assert.deepEqual([cloud.blind, watches[0].view.price], [null, 133.7]);
  const { blind, rates } = await w.help(OWNER, 150);
  assert.deepEqual([blind, rates], [false, []], "devices can rest");
});

test("payment methods come from the owner's device too, so the form works in Telegram", async () => {
  const w = await refused();
  const me = w.miniApp(OWNER);
  assert.equal((await w.api("/api/methods?fiat=BDT", undefined, me)).error, "blind");
  assert.deepEqual((await w.api("/api/wanted", undefined, me)).methods, ["BDT"]);
  await w.type(2, "/start");
  await w.api("/api/rates", { methods: { BDT: [{ id: "Fake", name: "Fake" }] } }, w.miniApp(2));
  await w.api("/api/rates", { methods: { BDT: [{ id: "bKash", name: "bKash" }, { id: "no good", name: "x" }, 5] } }, me);
  assert.deepEqual((await w.api("/api/methods?fiat=BDT", undefined, me)).list, [{ id: "bKash", name: "bKash" }]);
  assert.deepEqual((await w.api("/api/wanted", undefined, me)).methods, []);
  assert.equal((await w.api("/api/preview", { spec: w.watchOf(OWNER).spec }, me)).error, "blind");
});

test("friends with the app get their alerts even while the owner's devices are off", async () => {
  const w = await refused();
  for (const id of [2, 3]) {
    await w.type(id, "/start");
    await w.type(id, "134");
  }
  await w.help(OWNER, 133.5);
  const price = (id) => w.engine.series(w.watchOf(id).series).offers[0].price;
  assert.deepEqual([price(2), price(3)], [133.5, 133.5], "one look serves everyone");
  const needs = async (id) => (await w.api("/api/state", undefined, w.miniApp(id))).cloud.blind.help;
  assert.deepEqual([await needs(OWNER), await needs(2)], [true, false], "so the phones of friends can rest");

  // The owner's phone is off. Friend 2 has the app, friend 3 only Telegram.
  w.sent.length = 0;
  await w.pass(7);
  assert.equal(await needs(2), true);
  for (let i = 0; i < 12; i++) {
    await w.help(2, i < 6 ? 133.6 : 134.1);
    await w.pass(2);
  }
  const to = (id) => w.sent.filter((m) => m.to === id).map((m) => m.text.split("\n")[0]);
  assert.deepEqual([price(2), price(3), price(OWNER)], [134.1, 133.5, 133.5]);
  assert.deepEqual(to(2), ["<b>Target reached: 134.10 BDT</b>"], "friend 2 gets the alert, and nobody tells them that something is paused");
  assert.deepEqual(to(3), ["<b>Rate alerts are paused</b>"], "friend 3 knows that nothing comes at the moment");

  // The owner is back: one look serves everyone again, and in the end the server sees the rates itself.
  await w.type(2, "/start");
  assert.equal((await w.help(OWNER, 134.2)).rates.length, 1);
  assert.equal(await needs(2), false);
  await w.pass(1);
  assert.deepEqual([price(3), w.feedOf(3)[0].kind], [134.2, "back"]);
  w.refused = false;
  await w.pass(12, 134.25);
  assert.equal(new Set([OWNER, 2, 3].map((id) => w.watchOf(id).series)).size, 1, "all share one look again");
  assert.equal(price(2), 134.25);
});

test("one phone keeps up with many friends, within the free plan", async () => {
  const w = await refused();
  for (let id = 10; id < 70; id++) {
    await w.type(id, "/start");
    const { id: watch, spec } = w.watchOf(id);
    await w.api("/api/watch", { id: watch, spec: { ...spec, amount: id * 10 } }, w.miniApp(id));
  }
  const old = () => w.engine.db.all("SELECT COUNT(*) AS n FROM series WHERE good < ? AND id IN (SELECT series FROM watches)", w.now - 4 * 60e3)[0].n;
  await w.help(OWNER, 133.5);
  w.now += 120e3;
  await w.help(OWNER, 133.5);
  assert.equal(old(), 0, "everyone has a rate after two looks");
  let saves = 0;
  const { db } = w.engine;
  const all = db.all;
  db.all = (sql, ...values) => ((saves += /^UPDATE series/.test(sql) ? 1 : 0), all.call(db, sql, ...values));
  for (let i = 0; i < 60; i++) {
    w.now += 60e3; // a browser that looks every minute
    await w.help(OWNER, 133.5);
  }
  assert.ok(saves * 24 < 95000, `${saves * 24} saved rows a day`);
  assert.ok(old() === 0);
});
