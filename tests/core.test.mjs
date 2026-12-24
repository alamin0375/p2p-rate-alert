import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SPEC, HOUR, auto, bestHours, carryState, chanceOf, cleanSpec, emptyTrack, flatFor, pastOf, quietUntil, range, rankOf, record, runRules, seriesKey, viewOf, withPast, zoneOffset,
} from "../shared/core.js";

const MIN = 60e3;
const T0 = Date.UTC(2026, 11, 23, 6, 0);
const OFF = { on: false };

/** An alert with only the given rules on. */
const spec = (rules, extra = {}) =>
  cleanSpec({ ...DEFAULT_SPEC, ...extra, rules: { target: OFF, peak: OFF, drop: OFF, flat: OFF, ...rules } });

/** Feeds [minute, price] pairs through one alert; returns "minute:kind" for each event. */
function run(s, series, { track = emptyTrack(), state = {} } = {}) {
  const out = [];
  for (const [m, price] of series) {
    const now = T0 + m * MIN;
    const r = runRules(s, state, track, price, now);
    state = r.state;
    track = record(track, price, now);
    out.push(...r.events.map((e) => `${m}:${e.kind}`));
  }
  return Object.assign(out, { track, state });
}
const list = (r) => [...r];
const steady = (from, to, price, every = 1) =>
  Array.from({ length: Math.floor((to - from) / every) + 1 }, (_, i) => [from + i * every, price]);

const target = (rate, near = null) => ({ target: { on: true, rate, near } });

test("target 134: 133.96, 133.97 and 133.98 already count, 133.90 does not", () => {
  for (const p of [133.96, 133.97, 133.98]) assert.deepEqual(list(run(spec(target(134)), [[0, 133.5], [1, p]])), ["1:near"], String(p));
  assert.deepEqual(list(run(spec(target(134)), [[0, 133.5], [1, 133.9]])), []);
});
test("getting close and then reaching the target are two alerts, without waiting", () => {
  assert.deepEqual(list(run(spec(target(134)), [[0, 133.5], [1, 133.96], [2, 134.02], [3, 134.1]])), ["1:near", "2:target"]);
});
test("jumping straight past the target is one alert", () => {
  assert.deepEqual(list(run(spec(target(134)), [[0, 133.5], [1, 134.2], [2, 133.97], [3, 134.2]])), ["1:target"]);
});
test("hovering around the edge does not repeat the alert", () => {
  const wobble = Array.from({ length: 60 }, (_, i) => [i, i % 2 ? 133.96 : 133.93]);
  assert.deepEqual(list(run(spec(target(134)), wobble)), ["1:near"]);
});
test("leaving clearly and coming back alerts again", () => {
  assert.deepEqual(list(run(spec(target(134)), [[0, 133.96], [20, 133.5], [40, 133.97]])), ["0:near", "40:near"]);
});
test("exact targets and custom closeness are respected", () => {
  assert.deepEqual(list(run(spec(target(134, 0)), [[0, 133.99], [1, 134]])), ["1:target"]);
  assert.deepEqual(list(run(spec(target(134, 0.5)), [[0, 133.4], [1, 133.5]])), ["1:near"]);
});
test("buying mirrors the target", () => {
  assert.deepEqual(list(run(spec(target(132), { side: "BUY" }), [[0, 133], [1, 132.04], [2, 131.9]])), ["1:near", "2:target"]);
});

const peak = (step, hours = 24) => ({ peak: { on: true, hours, step } });
test("first reading is a starting point, then only new highs alert", () => {
  assert.deepEqual(list(run(spec(peak(0)), [[0, 125], [1, 125], [2, 125.1], [3, 124], [4, 125.1], [5, 125.2]])), ["2:peak", "5:peak"]);
  assert.deepEqual(list(run(spec(peak(0), { side: "BUY" }), [[0, 125], [1, 126], [2, 124.9]])), ["2:peak"]);
});
test("a slow climb is told every half hour, a jump at once", () => {
  // Seen live: 134.00, 134.05, 134.10, 134.15 within 28 minutes. That is one piece of news, not four.
  const climb = Array.from({ length: 71 }, (_, i) => [i, 133 + Math.floor(i / 5) * 0.02]);
  assert.deepEqual(list(run(spec(peak(null)), climb)), ["30:peak", "60:peak"]);
  assert.deepEqual(list(run(spec(peak(null)), [[0, 133], [5, 133.4], [6, 133.45], [7, 133.7]])), ["5:peak", "7:peak"]);
  assert.deepEqual(list(run(spec(peak(null)), [[0, 133], [30, 133.03], [31, 133.04]])), [], "too small to mention");
});
test("a high reached during the pause is still told afterwards, if it holds", () => {
  const s = spec(peak(null));
  const { track, state } = run(s, [[0, 133], [10, 133.2], ...steady(11, 29, 133.2)]);
  const { events } = runRules(s, state, track, 133.2, T0 + 30 * MIN);
  assert.deepEqual(events, [{ kind: "peak", hours: 24, was: 133 }]);
  assert.deepEqual(runRules(s, state, track, 133.1, T0 + 30 * MIN).events, []);
});
test("whoever picks their own step gets every one of them", () => {
  const climb = Array.from({ length: 21 }, (_, i) => [i, Number((133 + i * 0.01).toFixed(2))]);
  assert.deepEqual(list(run(spec(peak(0.05)), climb)), ["5:peak", "10:peak", "15:peak", "20:peak"]);
});
test("small rises still add up after an old high has left the window", () => {
  const h = 60;
  assert.deepEqual(
    list(run(spec(peak(0.1, 6)), [[0, 130], [2 * h, 125], [7 * h, 125], [7 * h + 1, 125.05], [7 * h + 2, 125.1]])),
    [`${7 * h + 2}:peak`],
  );
});
test("a new alert on a known market compares with the high that is already known", () => {
  const { track } = run(spec(peak(0)), [[0, 134.2], [60, 133.5]]);
  assert.deepEqual(list(run(spec(peak(0)), [[61, 133.9], [62, 134.3]], { track })), ["62:peak"]);
});

const drop = (by) => ({ drop: { on: true, by } });
test("falling from a peak alerts once, and again only after a real recovery", () => {
  const r = run(spec(drop(0.2)), [[0, 133], [1, 134], [2, 133.9], [3, 133.8], [4, 133.4], [5, 133.55], [6, 133.3], [7, 133.5], [8, 133.7], [9, 133.5]]);
  assert.deepEqual(list(r), ["3:drop", "9:drop"]);
});
test("a drop names the peak and when it was", () => {
  const s = spec(drop(0.2));
  const { track, state } = run(s, [[0, 133], [7, 134], [8, 134]]);
  const [e] = runRules(s, state, track, 133.7, T0 + 9 * MIN).events;
  assert.deepEqual([e.from, e.fromAt], [134, T0 + 7 * MIN]);
});
test("a peak from before a long break is forgotten", () => {
  assert.deepEqual(list(run(spec(drop(0.2)), [[0, 134], [60 * 9, 133], [60 * 9 + 1, 132.9]])), []);
});
test("buying: climbing away from a low alerts", () => {
  assert.deepEqual(list(run(spec(drop(0.2), { side: "BUY" }), [[0, 133], [1, 132.5], [2, 132.8]])), ["2:drop"]);
});

const flat = (hours, band = null) => ({ flat: { on: true, hours, band } });
test("a rate that sits still for 3 hours gives one quiet notice", () => {
  assert.deepEqual(list(run(spec(flat(3)), steady(0, 600, 133.76))), ["180:flat"]);
});
test("small wobbles still count as sitting still, a real move does not", () => {
  const wobble = steady(0, 200, 0).map(([m], i) => [m, i % 2 ? 133.76 : 133.7]);
  assert.deepEqual(list(run(spec(flat(3)), wobble)), ["180:flat"]);
  const moving = steady(0, 200, 0).map(([m]) => [m, 133 + m * 0.01]);
  assert.deepEqual(list(run(spec(flat(3)), moving)), []);
});
test("after it moves, a new flat stretch is reported again", () => {
  // History is kept per 5 minutes, so the second stretch counts from minute 150.
  assert.deepEqual(list(run(spec(flat(2)), [...steady(0, 150, 133.4), ...steady(151, 400, 133.9)])), ["120:flat", "270:flat"]);
});
test("no flat notice when the data has holes", () => {
  assert.deepEqual(list(run(spec(flat(3)), [[0, 133.7], [200, 133.7], [400, 133.7]])), []);
  const { track } = run(spec(flat(3)), [...steady(0, 60, 133.7), ...steady(120, 150, 133.7)]);
  assert.equal(flatFor(track, 133.7, 0.1, T0 + 150 * MIN), 30 * MIN);
});
test("flat is quiet by default, the other rules are loud", () => {
  const { rules } = DEFAULT_SPEC;
  assert.deepEqual([rules.flat.loud, rules.target.loud, rules.peak.loud, rules.drop.loud], [false, true, true, true]);
});

test("nothing to remember means nothing to save", () => {
  const s = spec({ ...target(140), ...peak(null), ...drop(null), ...flat(24) });
  const { state, track } = run(s, steady(0, 30, 133.7));
  const after = runRules(s, state, track, 133.7, T0 + 31 * MIN).state;
  assert.equal(JSON.stringify(after), JSON.stringify(state));
});

test("automatic sizes suit each currency", () => {
  assert.equal(auto("near", 134), 0.05);
  assert.equal(auto("band", 134), 0.4);
  assert.equal(auto("drop", 134), 0.3);
  assert.equal(auto("near", 26000), 10);
  assert.equal(auto("near", 1.002), 0.001);
  assert.equal(auto("near", 6115086), 2000);
  assert.ok(auto("near", 0.0031) > 0 && auto("near", 0.0031) < 0.00001);
});

test("range picks the right detail and tells when the high was", () => {
  let track = emptyTrack();
  for (const [h, p] of [[0, 130], [30, 120], [60, 125]]) track = record(track, p, T0 + h * HOUR);
  const now = T0 + 60 * HOUR;
  assert.equal(range(track, 24, now).hi, 125);
  assert.deepEqual([range(track, 168, now).hi, range(track, 168, now).hiAt], [130, T0]);
  assert.equal(range(emptyTrack(), 24, now), null);
});
test("history stays small over 40 days of one-minute checks", () => {
  let track = emptyTrack();
  for (let i = 0; i < 40 * 1440; i += 3) track = record(track, 125, T0 + i * MIN);
  assert.ok(track.fine.length <= 577 && track.hours.length <= 721, `${track.fine.length} ${track.hours.length}`);
});

test("best hours are found in local time, against each day's own average", () => {
  let track = emptyTrack();
  for (let h = 0; h < 24 * 6; h++) {
    const local = (h + 6 + 6) % 24; // T0 is 06:00 UTC, Dhaka is UTC+6
    track = record(track, 133 + h * 0.02 + ([21, 22, 23].includes(local) ? 0.5 : 0), T0 + h * HOUR);
  }
  const r = bestHours(track, "SELL", 360);
  assert.equal(r.best, 7, "9 PM to midnight");
  assert.equal(r.gains.length, 8);
  assert.equal(Math.min(...r.gains), 0, "measured from the weakest part of the day");
  assert.ok(r.days >= 5);
  assert.notEqual(bestHours(track, "BUY", 360).best, 7);
  assert.deepEqual(bestHours(run(spec(peak(0)), steady(0, 600, 133)).track, "SELL", 360), { days: 0, gains: null, best: null });
});

test("time zones and quiet hours, also across midnight", () => {
  assert.equal(zoneOffset("Asia/Dhaka", T0 + 45e3), 360);
  assert.equal(zoneOffset("Asia/Kolkata", T0), 330);
  assert.equal(zoneOffset("Nowhere/Bad", T0), 0);
  const night = { on: true, from: 23, to: 8 };
  const at = (h, m = 0) => Date.UTC(2026, 11, 23, h - 6, m); // Dhaka clock
  assert.equal(quietUntil(night, "Asia/Dhaka", at(22, 59)), null);
  assert.equal(quietUntil(night, "Asia/Dhaka", at(23, 30)), at(32));
  assert.equal(quietUntil(night, "Asia/Dhaka", at(7, 59)), at(8));
  assert.equal(quietUntil(night, "Asia/Dhaka", at(8)), null);
  assert.equal(quietUntil({ on: true, from: 13, to: 15 }, "Asia/Kolkata", Date.UTC(2026, 11, 23, 8, 0)), Date.UTC(2026, 11, 23, 9, 30));
  assert.equal(quietUntil({ ...night, on: false }, "Asia/Dhaka", at(2)), null);
});

test("outside input is cleaned", () => {
  const s = cleanSpec({
    side: "<b>", asset: "EVIL", fiat: "bdt'", payTypes: [{ id: "bKash", name: "bKash" }, { id: "x y;" }, null], amount: "500",
    minFinish: "", blocked: ["A", "A", " "], extra: 1, rules: { peak: { on: true, hours: 5 }, flat: { on: "yes" } }, name: "x".repeat(99),
  });
  assert.deepEqual([s.side, s.asset, s.fiat, s.amount, s.minFinish, s.name.length], ["SELL", "USDT", "BDT", 500, 0, 40]);
  assert.deepEqual([s.payTypes, s.blocked, s.rules.peak.hours, s.extra], [[{ id: "bKash", name: "bKash" }], ["A"], 24, undefined]);
  assert.deepEqual(cleanSpec(s), s);
  const code = (input) => {
    try {
      cleanSpec(input);
    } catch (e) {
      return `${e.code}:${e.field}`;
    }
  };
  assert.deepEqual([cleanSpec({}).when, cleanSpec({ when: "ready" }).when, cleanSpec({ when: "x" }).when], ["always", "ready", "always"]);
  assert.equal(code({ amount: "abc" }), "badNumber:amount");
  assert.equal(code({ minFinish: 101 }), "badNumber:minFinish");
  assert.equal(code({ rules: { target: { on: true } } }), "needTarget:target");
  assert.equal(code({ rules: { target: OFF, peak: OFF, drop: OFF, flat: OFF } }), "needRule:rules");
});

test("editing an alert keeps its memory only where that still makes sense", () => {
  const a = spec(target(134));
  const state = { target: { level: 2, at: 1 }, peak: { price: 1, at: 1 }, lone: { id: "x", price: 2, at: 1, goal: false } };
  assert.deepEqual(carryState(a, { ...a, name: "x" }, state), state);
  assert.deepEqual(carryState(a, spec(target(135)), state), { target: undefined, peak: state.peak, lone: state.lone });
  assert.deepEqual(carryState(a, spec(target(134), { minOrders: 5 }), state), { target: state.target, lone: state.lone }, "other filters, same target");
  assert.deepEqual(carryState(a, spec(target(134), { fiat: "INR" }), state), {});
  assert.deepEqual(carryState(null, a, state), {});
  assert.equal(seriesKey(a), seriesKey(spec(peak(1), { name: "other" })));
});

test("new filters take over the ups and downs of the old ones, moved to their own level", () => {
  const { track } = run(spec(peak(0)), [...steady(0, 120, 134, 5), [125, 134.3], [130, 134.1]]);
  const now = T0 + 131 * MIN;
  const past = pastOf({ track, offers: [{ price: 134.1 }], checkedAt: now - MIN }, now);
  const moved = withPast(emptyTrack(), past, 133.9);
  assert.deepEqual([range(moved, 24, now).hi, range(moved, 24, now).lo], [134.1, 133.8]);
  assert.equal(moved.hours.length, track.hours.length);

  const own = record(emptyTrack(), 133.95, T0 + 120 * MIN);
  assert.equal(withPast(own, past, 133.9).fine.find((r) => r[0] === T0 + 120 * MIN)[3], 133.95, "what was really seen wins");
  assert.equal(withPast(own, past, 120), own, "a completely different rate has a different past");
  assert.equal(pastOf({ track, offers: [{ price: 134.1 }], checkedAt: now - 60 * MIN }, now), null, "an old rate says nothing about today's difference");
});

test("how good a rate is, compared with the last days", () => {
  const { track } = run(spec(peak(0)), Array.from({ length: 48 }, (_, h) => [h * 60, 133 + (h % 24) / 24]));
  const now = T0 + 47 * HOUR;
  const at = (price, side = "SELL") => rankOf(track, side, price, now);
  assert.deepEqual(at(133.75), { share: 37 / 48, days: 2, top: false }, "36 hours were worse, 2 were the same");
  assert.equal(at(133.75, "BUY").share, 11 / 48, "when buying, lower is better");
  assert.equal(at(133.96).top, true);
  assert.equal(rankOf({ hours: track.hours.slice(0, 20) }, "SELL", 133, now), null, "not before there is a day of data");
  const flat = run(spec(peak(0)), Array.from({ length: 30 }, (_, h) => [h * 60, 134]));
  assert.equal(rankOf(flat.track, "SELL", 134, T0 + 30 * HOUR).share, 0.5, "a rate that never moves is just average");
});

test("says whether a target is realistic", () => {
  const now = T0;
  const level = (price, goal, week, side = "SELL") => chanceOf({ price, week }, side, goal, now).level;
  // Without a history: 134 when the rate is 133.32 needs patience, 137 when it is 133 is out of reach.
  assert.deepEqual([133.2, 133.4, 134, 135, 137].map((goal) => level(133.32, goal, [])), ["there", "likely", "possible", "unlikely", "unreal"]);
  assert.equal(level(133, 137, []), "unreal");
  assert.equal(chanceOf({ price: null, week: [] }, "SELL", 134, now), null);

  // A week in which the best of each day was 134.0, 134.1 ... 134.6, and the rate moves 0.5 a day.
  const week = Array.from({ length: 168 }, (_, h) => [now - (h + 1) * HOUR, 133.5 + Math.floor(h / 24) / 10 + (h % 24 === 5 ? 0.5 : (h % 5) / 10)]);
  const at = (goal) => chanceOf({ price: 133.6, week }, "SELL", goal, now);
  assert.deepEqual([at(134.1).level, at(134.1).hit, at(134.1).days], ["likely", 6, 7]);
  assert.deepEqual([at(134.5).level, at(134.5).hit], ["possible", 2]);
  assert.deepEqual([at(135).level, at(135).hit, at(135).best], ["possible", 0, 134.6], "a little more than ever seen");
  assert.deepEqual([at(135.8).level, at(137).level], ["unlikely", "unreal"]);
  assert.equal(Number(at(137).try.toFixed(2)), 134.3, "and what it got to on at least half of the days");
  assert.equal(level(133.6, 133.4, week.map(([t, v]) => [t, 267.2 - v]), "BUY"), "likely", "when buying, lower is better");
});

test("a screen gets everything it shows", () => {
  const s = spec(peak(0), { amount: 500 });
  const { track } = run(s, steady(0, 240, 133.7));
  const now = T0 + 240 * MIN;
  const v = viewOf(s, { track, offers: [{ price: 133.7 }], checkedAt: now }, "Asia/Dhaka", now);
  assert.deepEqual([v.price, v.day.hi, v.flatFor, v.dayAgo], [133.7, 133.7, 240 * MIN, null]);
  assert.equal(v.chart.day.length, 49);
  assert.deepEqual(viewOf(s, null, "Asia/Dhaka", now).price, null);
});
