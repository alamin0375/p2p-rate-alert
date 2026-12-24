import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SPEC, cleanSpec } from "../shared/core.js";
import { Market, marketUrl } from "../shared/market.js";
import { compare } from "../scripts/compare.mjs";
import { alsoShown, describe, entryFrom, fmtSpan, noRateText, worth } from "../shared/alerts.js";
import { WORDS } from "../shared/words.js";

const spec = (extra = {}) => cleanSpec({ ...DEFAULT_SPEC, minFinish: 0, minOrders: 0, ...extra });
let id = 0;
const item = (price, { orders = 100, finish = 0.98, min = 1000, max = 50000, pay = ["bKash"], type = "merchant", name = `t${id}` } = {}) => ({
  adv: {
    advNo: String(++id), price: String(price), minSingleTransAmount: String(min), maxSingleTransAmount: "900000",
    dynamicMaxSingleTransAmount: String(max), tradeMethods: pay.map((x) => ({ identifier: x, tradeMethodName: x })),
  },
  advertiser: { userNo: "u", nickName: name, userType: type, monthOrderCount: orders, monthFinishRate: finish },
});
const fill = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/** A fetch that serves the given search pages and records what was asked. */
function binance(pages, { search = 200, list } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, ...init, body: init.body && JSON.parse(init.body) });
    if (url.includes("/adv/search")) {
      if (search !== 200) return new Response("<html>blocked</html>", { status: search });
      return Response.json({ code: "000000", data: pages[calls.at(-1).body.page - 1] ?? [] });
    }
    return list ? Response.json({ code: "000000", data: { items: list } }) : new Response("", { status: 403 });
  };
  return { fetch, calls };
}
const prices = (r) => r.offers.map((o) => o.price);

test("unreliable traders are skipped, and the app can say why", async () => {
  const b = binance([[item(137, { orders: 1, finish: 0.14 }), item(136, { finish: 0.5 }), item(134, { name: "Bad" }), item(133.9)]]);
  const r = await new Market(b).offers(spec({ minOrders: 20, minFinish: 90, blocked: ["Bad"] }));
  assert.deepEqual(prices(r), [133.9]);
  assert.deepEqual(r.skipped.map((s) => s.why), ["orders", "finish", "blocked"]);
});
test("a promoted low offer on page 1 does not hide a better one on page 2", async () => {
  const p1 = [item(120), ...fill(19, (i) => item(130 - i * 0.1, { orders: 1 }))];
  const p2 = [item(128), ...fill(19, () => item(127))];
  const b = binance([p1, p2, [item(1)]]);
  assert.equal(prices(await new Market(b).offers(spec({ minOrders: 50 })))[0], 128);
  assert.equal(b.calls.length, 2);
});
test("usually one request is enough, and paging stops at five", async () => {
  const one = binance([fill(20, () => item(125))]);
  await new Market(one).offers(spec());
  assert.equal(one.calls.length, 1);
  const none = binance(fill(9, () => fill(20, () => item(125))));
  assert.deepEqual(prices(await new Market(none).offers(spec({ minOrders: 1e6 }))), []);
  assert.equal(none.calls.length, 5);
});
test("many people with the same market cost one request", async () => {
  const b = binance([fill(20, () => item(125))]);
  const m = new Market(b);
  await Promise.all([m.offers(spec()), m.offers(spec({ minOrders: 5 })), m.offers(spec({ blocked: ["x"] }))]);
  assert.equal(b.calls.length, 1);
});
test("amounts work in coin and in currency", async () => {
  const page = [item(134, { min: 80000, max: 90000 }), item(133, { min: 1000, max: 50000 })];
  const coin = binance([page]);
  const r = await new Market(coin).offers(spec({ amount: 300 }));
  assert.deepEqual([prices(r), r.skipped[0].why, coin.calls[0].body.transAmount], [[133], "limit", ""]);
  const money = binance([page]);
  assert.deepEqual(prices(await new Market(money).offers(spec({ amount: 85000, unit: "fiat" }))), [134]);
  assert.equal(money.calls[0].body.transAmount, "85000");
});
test("offers too small to matter do not count, unless the amount is small too", async () => {
  // Seen live: the top offer took 150 to 500 BDT, about 4 USDT.
  const page = [item(135, { min: 150, max: 500 }), item(134, { min: 1000, max: 50000 })];
  const why = async (extra) => (({ offers, skipped }) => [offers[0].price, skipped[0]?.why])(await new Market(binance([page])).offers(spec(extra)));
  assert.deepEqual(await why({}), [134, "tiny"]);
  assert.deepEqual(await why({ amount: 3 }), [135, undefined]);
  assert.deepEqual(await why({ asset: "BTC" }), [135, undefined], "only for coins worth a dollar, where the size is known");
});
test("only verified merchants count, until someone includes the others", async () => {
  // Seen live: 134.05 from a trader who is not verified, 133.98 from the best verified merchant.
  const everyone = [item(134.05, { type: "user", name: "Someone" }), item(133.98)];
  const verified = binance([everyone.slice(1)]);
  assert.deepEqual(prices(await new Market(verified).offers(spec())), [133.98]);
  assert.equal(verified.calls[0].body.publisherType, "merchant", "Binance itself is asked for merchants only");
  const all = binance([everyone]);
  assert.deepEqual(prices(await new Market(all).offers(spec({ unverified: true }))), [134.05, 133.98]);
  assert.equal(all.calls[0].body.publisherType, null);
  const r = await new Market(binance([everyone])).offers(spec());
  assert.deepEqual([prices(r), r.skipped.map((s) => s.why)], [[133.98], ["merchant"]], "also if Binance sends others along");
});
test("the link to Binance opens the same market", () => {
  const pay = (...ids) => ids.map((id) => ({ id, name: id }));
  assert.equal(marketUrl(spec({ payTypes: pay("bKash") })), "https://p2p.binance.com/en/trade/sell/USDT?fiat=BDT&payment=bKash");
  assert.equal(marketUrl(spec({ payTypes: pay("bKash", "Nagad") })), "https://p2p.binance.com/en/trade/sell/USDT?fiat=BDT&payment=all-payments");
  assert.equal(marketUrl(spec({ side: "BUY", payTypes: pay("bKash") })), "https://p2p.binance.com/en/trade/bKash/USDT?fiat=BDT");
});
test("filters go to Binance and cookies do not", async (t) => {
  const b = binance([[item(133, { type: "merchant" })]]);
  t.mock.method(globalThis, "fetch", b.fetch);
  await new Market().offers(spec({ side: "BUY", payTypes: [{ id: "Nagad" }, { id: "bKash" }] }));
  const { body, credentials } = b.calls[0];
  assert.deepEqual([body.tradeType, body.publisherType, body.payTypes, credentials], ["BUY", "merchant", ["Nagad", "bKash"], "omit"]);
});
test("if the main feed refuses, the documented feed takes over", async () => {
  const list = [
    { adNo: "9", price: 134, minTransAmount: 100, maxTransAmount: 200, tradeMethods: ["bKash", "BANK"], advertiser: { nickName: "A", userType: "merchant", monthOrderCount: 50, monthFinishRate: 0.99 } },
    { adNo: "8", price: 133, minTransAmount: 10, maxTransAmount: 20, tradeMethods: ["BANK"], advertiser: { nickName: "B", userType: "user", monthOrderCount: 50, monthFinishRate: 0.99 } },
  ];
  const b = binance([], { search: 403, list });
  const m = new Market(b);
  const r = await m.offers(spec({ payTypes: [{ id: "bKash" }] }));
  assert.deepEqual([prices(r), r.offers[0].min, r.offers[0].max], [[134], 13400, 26800]);
  await m.offers(spec({ asset: "BTC" }));
  assert.equal(b.calls.filter((c) => c.url.includes("/adv/search")).length, 1, "does not keep asking a feed that refused");
});
test("problems are reported plainly, and the request budget is kept", async () => {
  await assert.rejects(new Market(binance([], { search: 503 })).offers(spec()), /http 503/);
  await assert.rejects(new Market({ fetch: async () => Promise.reject(new TypeError("x")) }).offers(spec()), /unreachable/);
  const b = binance([fill(20, () => item(125, { orders: 1 })), []]);
  await assert.rejects(new Market({ ...b, budget: 1 }).offers(spec({ minOrders: 9 })), /budget/);
  assert.equal(b.calls.length, 1);
});

test("both languages have the same texts with the same blanks", () => {
  const blanks = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
  assert.deepEqual(Object.keys(WORDS.bn).sort(), Object.keys(WORDS.en).sort());
  for (const key of Object.keys(WORDS.en)) assert.equal(blanks(WORDS.bn[key]), blanks(WORDS.en[key]), key);
});
test("alerts read well", () => {
  const now = Date.UTC(2026, 11, 23, 8, 10);
  const watch = { id: 1, spec: spec({ amount: 500 }) };
  const offer = { id: "7", price: 133.97, trader: "Khan & <Co>", merchant: true, methods: ["bKash", "Nagad"], min: 5000, max: 50000 };
  const day = { hi: 134.2, lo: 133.1 };
  const say = (lang, events, extra = {}) =>
    describe(lang, "Asia/Dhaka", entryFrom({ ...watch, ...extra }, events, { offer, day, loud: true, now }));
  assert.deepEqual(say("en", [{ kind: "near", target: 134, gap: 0.03 }]), {
    title: "Almost at target: 133.97 BDT",
    lines: ["Only 0.03 below your target of 134.00.", "500 USDT = 66,985 BDT"],
    offer: ["Khan & <Co> · bKash, Nagad", "Limit 5,000–50,000 BDT"],
  });
  const risky = describe("en", "Asia/Dhaka", entryFrom(watch, [{ kind: "near", target: 134, gap: 0.03 }], { offer: { ...offer, merchant: false }, day, loud: true, now }));
  assert.equal(risky.offer.at(-1), "⚠️ Not a verified merchant. Check them before you trade.");
  assert.equal(say("en", [{ kind: "drop", from: 134.2, fromAt: now - 40 * 60e3 }]).lines[0], "Down 0.23 from 134.20 at 1:30 PM.");
  assert.equal(say("en", [{ kind: "flat", ms: 3 * 3600e3, band: 0.4 }]).lines[0], "It stayed within 0.40 BDT for 3\u00a0h. The 24-hour high is 134.20.");
  assert.equal(say("en", [{ kind: "peak", hours: 24, was: 133.9 }]).title, "New 24-hour high: 133.97 BDT");
  assert.match(say("bn", [{ kind: "near", target: 134, gap: 0.03 }]).lines[0], /134\.00 থেকে মাত্র 0\.03 কম/);
  assert.equal(fmtSpan("en", 3.5 * 3600e3), "3\u00a0h\u00a030\u00a0min");
  assert.equal(worth({ amount: 10000, unit: "fiat", asset: "USDT", fiat: "BDT" }, 134).text, "10,000 BDT = 74.63 USDT");
});

test("the daily comparison notices when the app and Binance differ", async () => {
  const ads = (list) => Response.json({ code: "000000", data: list });
  const [good, better, stranger] = [item(133.5), item(134), item(135, { type: "user" })];
  const look = (answer) => compare({ fiat: "BDT", side: "SELL" }, async (url, init) => answer(JSON.parse(init.body)));
  const honest = ({ publisherType }) => ads(publisherType ? [better, good] : [stranger, better, good]);
  assert.deepEqual(await look(honest), { app: 134, binance: 134, problem: null });
  const rare = item(136, { orders: 3 });
  assert.deepEqual(await look(({ publisherType }) => ads(publisherType ? [rare, better] : [rare, stranger, better])), { app: 134, binance: 136, problem: null }, "the app says why it doesn't count");
  assert.match((await look(() => ads([stranger, better]))).problem, /lets others through/);
  assert.equal((await look(({ publisherType }) => ads(publisherType ? [good] : [better, good]))).problem, null, "one that is only in the full list is just a change of this moment");
  assert.match((await look(({ publisherType }) => ads(publisherType ? [good] : [item(134.3), item(134.2), better, good]))).problem, /leaves some out/);
  assert.match((await look(() => ads([]))).problem, /no verified merchants/);
  await assert.rejects(look(() => new Response("", { status: 403 })), { message: "http 403" });
});

test("without a rate, people hear whether it is their filters or Binance has nothing", () => {
  const text = (extra, skipped) => noRateText("en", spec({ fiat: "NGN", ...extra }), skipped);
  assert.equal(text(), "Binance has no USDT offers from verified merchants in NGN right now.");
  assert.equal(text({ unverified: true }), "Binance has no USDT offers in NGN right now.");
  assert.equal(text({ amount: 500 }), "No offer fits your filters right now.");
  assert.equal(text({}, [{ why: "finish" }]), "No offer fits your filters right now.");
  assert.equal(alsoShown([{ why: "blocked", price: 9 }, { why: "orders", price: 8 }]).price, 8);
});
