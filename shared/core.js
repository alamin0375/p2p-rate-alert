// The alert engine. Pure functions only, so the extension, the server and the
// tests all run exactly the same rules.

export const HOUR = 3600e3;
const FINE = 5 * 60e3; // detail kept for two days
const FINE_KEEP = 48 * HOUR;
const HOURS_KEEP = 30 * 24 * HOUR;
const MAX_GAP = 20 * 60e3; // a longer hole in the data ends a flat stretch
const RUN_GAP = 6 * HOUR; // after a longer break, forget the last peak
const TARGET_COOLDOWN = 10 * 60e3;
const PEAK_PAUSE = 30 * 60e3; // between new highs of an automatic size, unless the rate jumps
const LONE_AGAIN = 6 * HOUR; // before another single offer at the same level is worth a message
export const REST = 5 * 60e3; // between checks while an alert only records the rate
const EPS = 1e-9;

export const COINS = ["USDT", "USDC", "FDUSD", "BTC", "ETH", "BNB", "SOL", "XRP", "DOGE", "TRX"];
export const DOLLARS = ["USDT", "USDC", "FDUSD"]; // worth about one dollar each
export const MAX_WATCHES = 10;

/** One alert. `null` numbers inside rules mean "automatic", see `auto`. */
export const DEFAULT_SPEC = {
  name: "",
  // "always", or "ready": only while you have something to sell, or want to buy. In between
  // the alert is `waiting`: it tells nothing, but its rate is still recorded.
  when: "always",
  // Which offers count
  side: "SELL", // your side: SELL = you sell coin and want the highest rate
  asset: "USDT",
  fiat: "BDT",
  payTypes: [], // [{ id, name }], empty = any
  amount: null, // how much you trade
  unit: "asset", // the amount is in the coin ("asset") or in the currency ("fiat")
  unverified: false, // also count traders who are not verified merchants
  minFinish: 90, // percent
  minOrders: 20, // last 30 days
  blocked: [], // trader names that never count
  // When to tell you. loud = Telegram or a pop-up with sound, otherwise a quiet notice.
  // call = it also rings, like a phone call.
  rules: {
    target: { on: false, rate: null, near: null, loud: true, call: false },
    peak: { on: true, hours: 24, step: null, loud: true, call: false },
    drop: { on: true, by: null, loud: true, call: false },
    flat: { on: true, hours: 3, band: null, loud: false, call: false },
  },
};

/** Which rule each kind of event belongs to. */
export const RULE_OF = { near: "target", target: "target", loneTarget: "target", peak: "peak", lone: "peak", drop: "drop", flat: "flat" };

/** How much better `a` is than `b` for the user: positive means better. */
export const gain = (side, a, b) => (side === "SELL" ? a - b : b - a);

// Shares of the price, set by watching how the live USDT/BDT market moves.
const SHARE = { near: 0.0004, step: 0.0004, drop: 0.002, band: 0.003, lone: 0.0015 };

/** Sensible size for a rule at this price, as one round digit, e.g. "near" is 0.05 at 134 BDT. */
export function auto(what, price) {
  const tick = price >= 10 ? 0.01 : 10 ** (Math.floor(Math.log10(price)) - 3);
  return Math.max(Number((price * SHARE[what]).toPrecision(1)), Number(tick.toPrecision(1)));
}

// ---------------------------------------------------------------- Checking input

export class SpecError extends Error {
  constructor(code, field) {
    super(code);
    this.code = code;
    this.field = field;
  }
}

function number(value, field, { min = 0, max = 1e12, fallback = null } = {}) {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new SpecError("badNumber", field);
  return n;
}

const text = (value, max) => String(value ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const oneOf = (value, list, fallback) => (list.includes(value) ? value : fallback);

/** Keeps only known fields with sane values. Everything from outside goes through here. */
/**
 * Until version 2.1, everyone counted unless `merchantOnly` was set. Now only verified merchants do, unless
 * someone includes the others. This reads an old alert the way it was meant then, so its history can be found.
 */
export const asBefore = (spec) => (spec.unverified === undefined ? { ...spec, unverified: !spec.merchantOnly } : spec);

export function cleanSpec(input) {
  const s = input ?? {};
  const r = s.rules ?? {};
  const d = DEFAULT_SPEC.rules;
  const flag = (value, fallback) => (typeof value === "boolean" ? value : fallback);
  const spec = {
    name: text(s.name, 40),
    when: oneOf(s.when, ["always", "ready"], "always"),
    side: oneOf(s.side, ["SELL", "BUY"], "SELL"),
    asset: oneOf(s.asset, COINS, "USDT"),
    fiat: /^[A-Z]{3}$/.test(s.fiat) ? s.fiat : DEFAULT_SPEC.fiat,
    payTypes: (Array.isArray(s.payTypes) ? s.payTypes : [])
      .filter((p) => typeof p?.id === "string" && /^[\w.-]{1,60}$/.test(p.id))
      .slice(0, 20)
      .map((p) => ({ id: p.id, name: text(p.name || p.id, 60) })),
    amount: number(s.amount, "amount") || null,
    unit: oneOf(s.unit, ["asset", "fiat"], "asset"),
    unverified: flag(s.unverified, false),
    minFinish: number(s.minFinish, "minFinish", { max: 100, fallback: 0 }),
    minOrders: Math.round(number(s.minOrders, "minOrders", { max: 1e6, fallback: 0 })),
    blocked: [...new Set((Array.isArray(s.blocked) ? s.blocked : []).map((n) => text(n, 60)).filter(Boolean))].slice(0, 50),
    rules: {
      target: {
        on: flag(r.target?.on, d.target.on),
        rate: number(r.target?.rate, "target") || null,
        near: number(r.target?.near, "near"),
        loud: flag(r.target?.loud, d.target.loud),
      },
      peak: {
        on: flag(r.peak?.on, d.peak.on),
        hours: oneOf(Number(r.peak?.hours), [6, 24, 168, 720], 24),
        step: number(r.peak?.step, "step"),
        loud: flag(r.peak?.loud, d.peak.loud),
      },
      drop: {
        on: flag(r.drop?.on, d.drop.on),
        by: number(r.drop?.by, "by") || null,
        loud: flag(r.drop?.loud, d.drop.loud),
      },
      flat: {
        on: flag(r.flat?.on, d.flat.on),
        hours: number(r.flat?.hours, "flatHours", { min: 0.5, max: 24, fallback: 3 }),
        band: number(r.flat?.band, "band") || null,
        loud: flag(r.flat?.loud, d.flat.loud),
      },
    },
  };
  for (const [name, rule] of Object.entries(spec.rules)) rule.call = rule.loud && flag(r[name]?.call, false);
  if (spec.rules.target.on && !spec.rules.target.rate) throw new SpecError("needTarget", "target");
  if (!Object.values(spec.rules).some((rule) => rule.on)) throw new SpecError("needRule", "rules");
  return spec;
}

/** The alert of someone who just got paid, or wants to buy now. What they did not say stays as it was. */
export function readySpec(spec, { amount = spec.amount, unit = spec.unit, target }) {
  const rules = structuredClone(spec.rules);
  if (target !== undefined) Object.assign(rules.target, { on: Boolean(target), rate: target || null });
  if (!Object.values(rules).some((rule) => rule.on)) rules.peak.on = true;
  return cleanSpec({ ...spec, when: "ready", amount, unit, rules });
}

/** Is this the alert everyone starts with, in whatever currency? */
export function isStandard(spec) {
  const plain = (s) => JSON.stringify({ ...cleanSpec(s), fiat: "" });
  return plain(spec) === plain(DEFAULT_SPEC);
}

export const DEFAULT_PROFILE = {
  lang: "en",
  zone: "Asia/Dhaka",
  quiet: { on: false, from: 0, to: 8, target: true }, // local hours; target = target alerts still come through
};

/** Applies a change to someone's settings, ignoring anything that is not a valid setting. */
export function cleanProfile(patch, before = DEFAULT_PROFILE) {
  const next = structuredClone(before);
  if (["en", "bn"].includes(patch?.lang)) next.lang = patch.lang;
  if (typeof patch?.zone === "string") {
    try {
      next.zone = new Intl.DateTimeFormat("en-US", { timeZone: patch.zone }).resolvedOptions().timeZone;
    } catch {
      // unknown zone: keep the old one
    }
  }
  const q = patch?.quiet;
  if (q) {
    const hour = (value, old) => (Number.isInteger(value) && value >= 0 && value < 24 ? value : old);
    const flag = (value, old) => (typeof value === "boolean" ? value : old);
    const old = next.quiet;
    next.quiet = { on: flag(q.on, old.on), from: hour(q.from, old.from), to: hour(q.to, old.to), target: flag(q.target, old.target) };
  }
  return next;
}

/** Identifies the price series. Alerts with the same filters share one history. */
/** The part of an alert that says which offers count, without its name, its rules or its target. */
export const filtersOf = ({ side, asset, fiat, payTypes, amount, unit, unverified, minFinish, minOrders, blocked }) => ({
  side, asset, fiat, payTypes, amount, unit, unverified, minFinish, minOrders, blocked,
});

export const seriesKey = (s) =>
  JSON.stringify([
    s.side, s.asset, s.fiat, s.payTypes.map((p) => p.id).sort(),
    s.amount ? [s.amount, s.unit] : 0, !s.unverified, s.minFinish, s.minOrders, [...s.blocked].sort(),
  ]);

export const sameMarket = (a, b) => a.side === b.side && a.asset === b.asset && a.fiat === b.fiat;

/**
 * What an edited alert may remember. Other filters mean other rates, so its rules start again.
 * What was already said about the same target, or about a single offer in the same market, stays known.
 */
export function carryState(before, after, state) {
  if (!before || !sameMarket(before, after)) return {};
  const same = JSON.stringify(before.rules.target) === JSON.stringify(after.rules.target);
  const rest = seriesKey(before) === seriesKey(after) ? state : {};
  return { ...rest, lone: state.lone, target: same ? state.target : undefined };
}

// ---------------------------------------------------------------- Rate history

/** fine: [start, high, low, last] per 5 minutes. hours: [start, high, low, sum, count] per hour. */
export const emptyTrack = () => ({ fine: [], hours: [] });

export function record(track, price, now) {
  const add = (rows, size, keep, fresh, merge) => {
    const start = Math.floor(now / size) * size;
    const kept = rows.filter((r) => r[0] > now - keep);
    const last = kept.at(-1);
    if (last?.[0] === start) kept[kept.length - 1] = merge(last);
    else kept.push([start, ...fresh]);
    return kept;
  };
  const hi = (r) => Math.max(r[1], price);
  const lo = (r) => Math.min(r[2], price);
  return {
    fine: add(track.fine, FINE, FINE_KEEP, [price, price, price], (r) => [r[0], hi(r), lo(r), price]),
    hours: add(track.hours, HOUR, HOURS_KEEP, [price, price, price, 1], (r) => [
      r[0], hi(r), lo(r), Number((r[3] + price).toFixed(6)), r[4] + 1,
    ]),
  };
}

/** What new filters take over from the old ones. Too old a rate says nothing about today's difference. */
export const pastOf = (series, now) =>
  series?.track && series.offers?.length && series.checkedAt > now - 30 * 60e3 ? { track: series.track, price: series.offers[0].price } : null;

/**
 * After a change of filters, the past of the old ones is the best guess for the new ones: the same
 * ups and downs, only a little higher or lower. What was really seen with the new filters always wins.
 */
export function withPast(track, past, price) {
  const by = price - past.price;
  if (Math.abs(by) > price * 0.03) return track;
  const move = (n, times = 1) => Number((n + by * times).toPrecision(10));
  const fill = (own, more) => {
    const known = new Set(own.map((r) => r[0]));
    return [...own, ...more.filter((r) => !known.has(r[0]))].sort((a, b) => a[0] - b[0]);
  };
  return {
    fine: fill(track.fine, past.track.fine.map(([t, hi, lo, last]) => [t, move(hi), move(lo), move(last)])),
    hours: fill(track.hours, past.track.hours.map(([t, hi, lo, sum, n]) => [t, move(hi), move(lo), move(sum, n), n])),
  };
}

/** Highest and lowest rate in the last `hours`, or null if nothing was seen. */
export function range(track, hours, now) {
  const from = now - hours * HOUR;
  const [rows, size] = hours * HOUR <= FINE_KEEP ? [track.fine, FINE] : [track.hours, HOUR];
  const seen = rows.filter((r) => r[0] + size > from);
  if (!seen.length) return null;
  let hi = seen[0];
  let lo = seen[0];
  for (const r of seen) {
    if (r[1] >= hi[1]) hi = r;
    if (r[2] <= lo[2]) lo = r;
  }
  return { hi: hi[1], hiAt: hi[0], lo: lo[2], loAt: lo[0], since: seen[0][0] };
}

/**
 * How good a rate is, compared with every hour of the last week: { share, days, top }. `share` is
 * the part of that time that was worse, `top` means it was never better. Needs a day of data.
 */
export function rankOf(track, side, price, now) {
  const rows = track.hours.filter((r) => r[0] > now - 168 * HOUR);
  if (rows.length < 24) return null;
  const same = auto("near", price) / 2;
  const points = rows.map(([, , , sum, n]) => gain(side, price, sum / n)).map((x) => (x > same ? 1 : x < -same ? 0 : 0.5));
  const best = gain(side, price, side === "SELL" ? Math.max(...rows.map((r) => r[1])) : Math.min(...rows.map((r) => r[2])));
  return {
    share: points.reduce((a, b) => a + b, 0) / rows.length,
    days: Math.max(1, Math.round((now - rows[0][0]) / (24 * HOUR))),
    top: best >= -EPS,
  };
}

/**
 * Can the rate get to `goal`? Judged only by offers that fit the filters: `price` is the best now,
 * `week` the best of each hour of the last 7 days as [[time, rate], ...]. Returns null without a rate, or
 *   level      "there", "likely", "possible", "unlikely" or "unreal"
 *   gap        how far it is from now
 *   days, hit  how many days are known, and on how many it got there
 *   best       the best of these days
 *   try        for a goal out of reach: a rate it got to on at least half of the days
 */
export function chanceOf({ price, week = [] }, side, goal, now) {
  if (!price || !(goal > 0)) return null;
  const pick = side === "SELL" ? Math.max : Math.min;
  const parts = Array.from({ length: 7 }, () => []);
  for (const [t, rate] of week) parts[Math.floor((now - t) / (24 * HOUR))]?.push(rate);
  const known = parts.filter((day) => day.length >= 8);
  const bests = known.map((day) => pick(...day)).sort((a, b) => gain(side, b, a));
  const gap = gain(side, goal, price);
  const result = { gap: Math.max(gap, 0), days: bests.length, hit: bests.filter((x) => gain(side, x, goal) >= -EPS).length, best: bests[0] ?? null, try: null };
  if (gap <= EPS) return { ...result, level: "there" };
  if (bests.length < 2) return { ...result, days: 0, level: gap <= price * 0.002 ? "likely" : gap <= price * 0.007 ? "possible" : gap <= price * 0.015 ? "unlikely" : "unreal" };
  if (result.hit) return { ...result, level: result.hit * 2 >= bests.length ? "likely" : "possible" };
  // Never seen. A little more than the best is possible on any day, several days' worth of movement is not.
  const moves = known.map((day) => Math.max(...day) - Math.min(...day)).sort((a, b) => a - b);
  const usual = Math.max(moves[Math.floor(moves.length / 2)], auto("drop", price));
  const beyond = gain(side, goal, bests[0]);
  if (beyond <= usual + EPS) return { ...result, level: "possible" };
  return { ...result, level: beyond <= 3 * usual + EPS ? "unlikely" : "unreal", try: pick(price, bests[Math.ceil(bests.length / 2) - 1]) };
}

/** How long the rate has stayed inside `band`, in ms. Never looks across a hole in the data. */
export function flatFor(track, price, band, now) {
  let hi = price;
  let lo = price;
  let start = now;
  for (let i = track.fine.length - 1; i >= 0; i--) {
    const [t, , , last] = track.fine[i];
    if (start - (t + FINE) > MAX_GAP) break;
    hi = Math.max(hi, last);
    lo = Math.min(lo, last);
    if (hi - lo > band + EPS) break;
    start = t;
  }
  return now - start;
}

/**
 * Which part of the day usually has the best rate, in eight blocks of 3 hours from local midnight.
 * `offset` is local time minus UTC in minutes. Each hour is compared with its own day's average,
 * so a week-long trend does not distort it. `gains` says how much better each block is than the weakest.
 */
export function bestHours(track, side, offset) {
  const days = new Map();
  for (const [t, , , sum, count] of track.hours) {
    const hour = Math.floor((t + offset * 60e3) / HOUR);
    const day = Math.floor(hour / 24);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push([Math.floor((hour % 24) / 3), sum / count]);
  }
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const full = [...days.values()].filter((day) => day.length >= 18);
  const blocks = Array.from({ length: 8 }, () => []);
  for (const day of full) {
    const average = mean(day.map(([, p]) => p));
    for (const [block, p] of day) blocks[block].push(p - average);
  }
  if (full.length < 3 || blocks.some((b) => !b.length)) return { days: full.length, gains: null, best: null };
  const levels = blocks.map(mean);
  const weakest = side === "SELL" ? Math.min(...levels) : Math.max(...levels);
  const gains = levels.map((x) => Number(Math.abs(x - weakest).toPrecision(3)));
  return { days: full.length, gains, best: gains.indexOf(Math.max(...gains)) };
}

// ---------------------------------------------------------------- Rules

/**
 * Applies one reading to one alert. `track` is the history before this reading.
 * Returns the events to report and the state to remember; the state only changes when it has to.
 */
export function runRules(spec, state, track, price, now) {
  const { side, rules } = spec;
  const events = [];
  const next = { ...state };

  if (rules.target.on) {
    const goal = rules.target.rate;
    const near = rules.target.near ?? auto("near", goal);
    const gap = gain(side, goal, price); // how far short of the target, 0 or less = reached
    const reached = gap <= EPS ? 2 : gap <= near + EPS ? 1 : 0;
    let { level = 0, at = 0 } = state.target ?? {};
    if (gap > near * 2 + EPS) level = 0; // clearly left again, so the next visit counts
    if (reached > level && (level === 1 || now - at >= TARGET_COOLDOWN)) {
      events.push({ kind: reached === 2 ? "target" : "near", target: goal, gap: Math.abs(gap) });
      level = reached;
      at = now;
    }
    next.target = { level, at };
  }

  if (rules.peak.on) {
    const seen = range(track, rules.peak.hours, now);
    if (!seen) {
      next.peak = { price, at: now, told: now }; // first reading is only a starting point
    } else {
      const record = side === "SELL" ? seen.hi : seen.lo;
      let ref = state.peak;
      if (!ref || ref.at < now - rules.peak.hours * HOUR) ref = { price: record, at: now };
      const step = rules.peak.step ?? auto(now - (ref.told ?? 0) < PEAK_PAUSE ? "drop" : "step", price);
      const rise = gain(side, price, ref.price);
      if (gain(side, price, record) >= -EPS && rise > EPS && rise >= step - EPS) {
        events.push({ kind: "peak", hours: rules.peak.hours, was: ref.price });
        ref = { price, at: now, told: now };
      }
      next.peak = ref;
    }
  }

  if (rules.drop.on) {
    // Follows the rate up to a peak, reports once when it has clearly turned,
    // then waits for an equally clear recovery before it can report again.
    const by = rules.drop.by ?? auto("drop", price);
    const lastSeen = track.fine.at(-1)?.[0] ?? 0;
    let run = state.run;
    if (!run || now - lastSeen > RUN_GAP) run = { dir: 1, price, at: now };
    const move = gain(side, price, run.price) * run.dir;
    if (move > EPS) run = { ...run, price, at: now };
    else if (-move >= by - EPS) {
      if (run.dir === 1) events.push({ kind: "drop", from: run.price, fromAt: run.at });
      run = { dir: -run.dir, price, at: now };
    }
    next.run = run;
  }

  if (rules.flat.on) {
    const band = rules.flat.band ?? auto("band", price);
    const told = state.flat;
    const moved = !told || Math.abs(price - told.price) > band + EPS;
    if (moved && !(told && now - told.at < rules.flat.hours * HOUR)) {
      const ms = flatFor(track, price, band, now);
      if (ms >= rules.flat.hours * HOUR) {
        events.push({ kind: "flat", ms, band });
        next.flat = { price, at: now };
      }
    }
  }

  return { events, state: next };
}

/**
 * One offer far better than all others is not the rate, see step.js. But if it stays, and it reaches
 * the target or beats the recent best, it is worth one message. `price` is what the others offer.
 */
export function runLone(spec, state, track, price, offer, now) {
  const { side, rules } = spec;
  const told = state.lone;
  // What is there when an alert begins is only a starting point.
  if (!told) return { events: [], state: { ...state, lone: { id: offer?.id ?? null, price: offer?.price ?? price, at: now, goal: false } } };
  if (!offer?.stayed) return { events: [], state };

  const target = rules.target.rate;
  const goal = rules.target.on && gain(side, target, offer.price) <= (rules.target.near ?? auto("near", target)) + EPS;
  const seen = range(track, rules.peak.hours, now);
  const high = rules.peak.on && seen && gain(side, offer.price, side === "SELL" ? seen.hi : seen.lo) > EPS;
  const better = gain(side, offer.price, told.price) >= (rules.peak.step ?? auto("step", price)) - EPS;
  const known = !better && (offer.id === told.id || now - told.at < LONE_AGAIN);
  if (!(goal || high) || (known && (told.goal || !goal))) return { events: [], state };

  const event = goal ? { kind: "loneTarget", target, next: price } : { kind: "lone", next: price };
  return { events: [event], state: { ...state, lone: { id: offer.id, price: offer.price, at: now, goal: Boolean(goal) } } };
}

// ---------------------------------------------------------------- What a screen needs

/** Minutes to add to UTC to get local time in this zone. */
export function zoneOffset(zone, now) {
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
      })
        .formatToParts(now)
        .map((p) => [p.type, Number(p.value)]),
    );
    const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    return Math.round(local / 60e3 - Math.floor(now / 60e3));
  } catch {
    return 0;
  }
}

/** Is `now` inside the quiet hours, and if so when do they end? Hours are local, e.g. 23 to 8. */
export function quietUntil(quiet, zone, now) {
  if (!quiet?.on || quiet.from === quiet.to) return null;
  const local = now + zoneOffset(zone, now) * 60e3;
  const hour = Math.floor(local / HOUR) % 24;
  const inside = quiet.from < quiet.to ? hour >= quiet.from && hour < quiet.to : hour >= quiet.from || hour < quiet.to;
  if (!inside) return null;
  const left = (quiet.to - hour + 24) % 24;
  return (Math.floor(local / HOUR) + left) * HOUR - (local - now);
}

/** When quiet hours hold this update back, the time they end. Otherwise null. */
export function heldUntil({ quiet, zone }, entry, now) {
  const through = entry.kind === "test" || (quiet.target && entry.events?.some((e) => RULE_OF[e.kind] === "target"));
  return through ? null : quietUntil(quiet, zone, now);
}

/** Everything a screen shows about one alert, worked out from its price series. */
export function viewOf(spec, series, zone, now, patience = 0) {
  const track = series?.track ?? emptyTrack();
  const offers = series?.offers ?? [];
  const price = offers[0]?.price ?? null;
  const day = range(track, 24, now);
  const error = series?.error && !(series.checkedAt > now - patience) ? series.error : null;
  const recent = track.fine.filter((r) => r[0] > now - 24 * HOUR);
  // The line shows the best rate of each step, so its top is the same number as the day's highest.
  const line = (rows) => {
    const points = rows.map((r) => [r[0], r[spec.side === "SELL" ? 1 : 2]]);
    if (points.length && price && series.checkedAt > points.at(-1)[0]) points.push([series.checkedAt, price]);
    return points;
  };
  return {
    price,
    offers,
    skipped: series?.skipped ?? [],
    checkedAt: series?.checkedAt ?? null,
    error,
    day,
    dayAgo: recent.length && recent[0][0] < now - 20 * HOUR ? recent[0][3] : null,
    rank: price ? rankOf(track, spec.side, price, now) : null,
    flatFor: price && !error ? flatFor(track, price, spec.rules.flat.band ?? auto("band", price), now) : 0,
    chart: { day: line(recent), week: line(track.hours.filter((r) => r[0] > now - 168 * HOUR)) },
    hours: bestHours(track, spec.side, zoneOffset(zone, now)),
  };
}
