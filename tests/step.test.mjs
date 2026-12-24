import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SPEC, cleanSpec } from "../shared/core.js";
import { describe } from "../shared/alerts.js";
import { applyOffers } from "../shared/step.js";

const T0 = Date.UTC(2026, 11, 23, 6, 0);
const OFF = { on: false };
const EVERY_HIGH = { on: true, hours: 24, step: 0.05, loud: true };
const watch = (rules = {}, extra = {}) => ({ id: 1, state: {}, spec: cleanSpec({ ...DEFAULT_SPEC, ...extra, rules: { ...DEFAULT_SPEC.rules, peak: EVERY_HIGH, ...rules } }) });
const ad = (id, price) => ({ id, price, trader: id, methods: ["bKash"], min: 1, max: 9 });

/** Feeds one list of offers per minute; returns what each minute reported and the best rate it counted. */
function minutes(w, lists, side = "SELL") {
  let series = {};
  return lists.map((offers, i) => {
    const step = applyOffers(series, { side, offers, skipped: [] }, [w], T0 + i * 60e3);
    series = step.series;
    for (const r of step.results) w.state = r.state;
    return { kinds: step.results.flatMap((r) => r.entries.flatMap((e) => e.events.map((x) => x.kind))), best: series.offers[0]?.price, skipped: series.skipped };
  });
}
const market = [ad("a", 134.3), ad("b", 134.2)];

test("a bait offer that is gone a minute later causes no alert at all", () => {
  // Seen live: 134.96 for a few seconds while everyone else was at 134.30.
  const seen = minutes(watch(), [market, [ad("x", 134.96), ...market], market, market, [ad("c", 134.38), ...market]]);
  assert.deepEqual(seen.map((s) => s.kinds), [[], [], [], [], ["peak"]]);
  assert.deepEqual(seen.map((s) => s.best), [134.3, 134.3, 134.3, 134.3, 134.38]);
  assert.deepEqual(seen[1].skipped.map((s) => [s.price, s.why]), [[134.96, "lone"]], "the app shows it and says why");
});
const live = [ad("a", 134.15), ad("b", 134.1), ad("c", 134.02), ad("d", 134.01)];
test("an offer far above all others that stays is told once, and never moves the rate", () => {
  // Seen live: 135 for hours, by phone top-up and for 500 BDT at most, while all others paid 134.15.
  const w = watch();
  const odd = [ad("x", 135), ...live];
  const seen = minutes(w, [live, odd, odd, odd, live, odd, odd, [ad("a", 134.25), ...live.slice(1)]]);
  assert.deepEqual(seen.map((s) => s.kinds), [[], [], ["lone"], [], [], [], [], ["peak"]], "no false fall when it goes, no repeat when it is back");
  assert.deepEqual([...new Set(seen.map((s) => s.best))], [134.15, 134.25]);
  assert.deepEqual(seen[2].skipped.map((s) => [s.id, s.why]), [["x", "lone"]]);
});
test("if it reaches the target, it is as important as the target, and the target stays open", () => {
  const w = watch({ target: { on: true, rate: 134.6, loud: true }, peak: { on: true, hours: 24, loud: false } });
  const odd = [ad("x", 135), ...live];
  const first = applyOffers({}, { side: "SELL", offers: odd, skipped: [] }, [w], T0);
  assert.equal(first.results[0].entries.length, 0);
  const [{ entries, state }] = applyOffers(first.series, { side: "SELL", offers: odd, skipped: [] }, [{ ...w, state: first.results[0].state }], T0 + 60e3).results;
  assert.deepEqual(entries.map((e) => [e.kind, e.loud, e.price, e.offer.id]), [["loneTarget", true, 135, "x"]]);
  assert.equal(state.target.level, 0, "the rate itself has not reached the target");
  assert.equal(describe("en", "Asia/Dhaka", entries[0]).title, "One offer stands out: 135.00 BDT");
  assert.equal(describe("en", "Asia/Dhaka", entries[0]).lines[0], "Your target was 134.60. The others pay 134.15 at most. Check its terms before you trade.");
});
test("one that was already there when the alert began is not news", () => {
  const odd = [ad("x", 135), ...live];
  const w = watch();
  assert.deepEqual(minutes(w, [odd, odd, odd, [ad("y", 135.4), ...live], [ad("y", 135.4), ...live]]).map((s) => s.kinds), [[], [], [], [], ["lone"]]);
});
test("where offers lie far apart, or there are only two, the best one is the rate", () => {
  const thin = [ad("b", 138), ad("c", 136), ad("d", 134)];
  assert.deepEqual(minutes(watch(), [thin, [ad("a", 140), ...thin], [ad("a", 140), ...thin]]).map((s) => s.best), [138, 138, 140]);
  assert.deepEqual(minutes(watch(), [[ad("b", 134)], [ad("a", 136), ad("b", 134)], [ad("a", 136), ad("b", 134)]]).map((s) => s.best), [134, 134, 136]);
});
test("two traders at the same high rate are the rate at once", () => {
  assert.deepEqual(minutes(watch(), [live, [ad("x", 134.7), ad("y", 134.6), ...live]])[1].kinds, ["peak"]);
});
test("a trader who suddenly changes an old offer to a bait price is held back too", () => {
  const seen = minutes(watch(), [market, [ad("a", 135.5), ad("b", 134.2)], market]);
  assert.deepEqual(seen.map((s) => s.best), [134.3, 134.2, 134.3]);
});
test("a normal rise counts at once, and so does the only offer there is", () => {
  assert.deepEqual(minutes(watch(), [market, [ad("c", 134.45), ...market]])[1].kinds, ["peak"]);
  assert.equal(minutes(watch(), [[ad("a", 134)], [ad("b", 136)]])[1].best, 136);
});
test("for buying, a price far below everyone else's is held back", () => {
  const seen = minutes(watch({}, { side: "BUY" }), [[ad("x", 124.97), ad("a", 132.59), ad("b", 132.6)]], "BUY");
  assert.deepEqual([seen[0].best, seen[0].skipped[0].price], [132.59, 124.97]);
});
test("an alert rings if one of the rules behind it should, but quiet news never does", () => {
  const w = watch({ target: { on: true, rate: 134.4, loud: true, call: true }, peak: { ...EVERY_HIGH, call: false }, drop: OFF, flat: { on: true, hours: 3, loud: false, call: true } });
  assert.equal(w.spec.rules.flat.call, false, "quiet and ringing exclude each other");
  const step = applyOffers({}, { side: "SELL", offers: market, skipped: [] }, [w], T0);
  const at = (price, state) => applyOffers(step.series, { side: "SELL", offers: [ad("c", price), ...market], skipped: [] }, [{ ...w, state }], T0 + 60e3).results[0].entries;
  const { state } = step.results[0];
  assert.deepEqual(at(134.42, state).map((e) => [e.kind, e.call]), [["target", true]]);
  const calm = watch({ target: OFF, drop: OFF });
  assert.equal(applyOffers(step.series, { side: "SELL", offers: [ad("c", 134.42), ...market], skipped: [] }, [{ ...calm, state }], T0 + 60e3).results[0].entries[0].call, undefined);
});
test("one alert carries everything that happened, loud and quiet apart", () => {
  const w = watch({ target: { on: true, rate: 134.4, loud: true }, peak: { ...EVERY_HIGH, step: 0, loud: false }, drop: OFF });
  const step = applyOffers({}, { side: "SELL", offers: market, skipped: [] }, [w], T0);
  const next = applyOffers(step.series, { side: "SELL", offers: [ad("c", 134.42), ...market], skipped: [] }, [{ ...w, state: step.results[0].state }], T0 + 60e3);
  assert.deepEqual(next.results[0].entries.map((e) => [e.loud, e.kind]), [[true, "target"], [false, "peak"]]);
});
