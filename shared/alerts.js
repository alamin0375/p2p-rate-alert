// Turns events from the engine into the texts people read.
import { HOUR, auto, gain } from "./core.js";
import { t } from "./words.js";

const locale = (lang) => (lang === "bn" ? "bn-BD-u-nu-latn" : "en-US");

/** As much detail as a rate of this size needs: 0.00012, 1.095, 134.35 or 11,250,000. */
const detail = (rate) =>
  rate >= 10000 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: rate < 1 ? 8 : rate < 10 ? 3 : 2 };

export const fmtRate = (n) => n.toLocaleString("en-US", detail(n));

/** A difference between two rates, e.g. 0.03. Never shows more detail than the rate itself. */
export const fmtGap = (n, price = 100) => Math.abs(n).toLocaleString("en-US", detail(price));

export const fmtMoney = (n) => n.toLocaleString("en-US", { maximumFractionDigits: n < 100 ? 2 : 0 });
export const fmtCoin = (n) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 2 });

export function fmtTime(lang, zone, at, now) {
  const options = { hour: "numeric", minute: "2-digit", timeZone: zone };
  const day = (x) => new Date(x).toLocaleDateString("en-CA", { timeZone: zone });
  if (day(at) !== day(now)) options.weekday = "short";
  return new Date(at).toLocaleTimeString(locale(lang), options);
}

export function fmtSpan(lang, ms) {
  const minutes = Math.max(1, Math.round(ms / 60e3));
  if (minutes < 60) return t(lang, "spanMinutes", { m: minutes });
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m && h < 10 ? t(lang, "spanBoth", { h, m }) : t(lang, "spanHours", { h: m >= 30 ? h + 1 : h });
}

/** "Better than 87% of the last 7 days", for what `rankOf` found. */
/** Why there is no rate: nothing fits the filters, or Binance has nothing for this coin and currency. */
export function noRateText(lang, { asset, fiat, payTypes, amount, unverified }, skipped = [], filtered = t(lang, "noneFits")) {
  if (skipped.length || payTypes.length || amount) return filtered;
  return t(lang, unverified ? "noneAtAll" : "noneVerified", { asset, fiat });
}

/** The best offer that Binance shows but that does not count here, unless they said so themselves. */
export const alsoShown = (skipped) => skipped.find((o) => o.why !== "blocked");

export function rankText(lang, { share, days, top }) {
  if (days < 2) return top ? t(lang, "rankTopDay") : t(lang, "rankDay", { n: Math.round(share * 100) });
  return top ? t(lang, "rankTop", { d: days }) : t(lang, "rank", { n: Math.round(share * 100), d: days });
}

/** Whether a target is realistic, in one or two sentences, for what `chanceOf` found. */
export function chanceText(lang, chance, price) {
  const { level, gap, days, hit, best } = chance;
  const how = level === "there" ? "" : hit ? "Days" : days ? "Best" : "Gap";
  return t(lang, `chance_${level}${how}`, { gap: fmtGap(gap, price), n: hit, d: days, best: best ? fmtRate(best) : "" });
}

const clock = (lang, hour) => new Date(Date.UTC(2026, 0, 1, hour)).toLocaleTimeString(locale(lang), { hour: "numeric", timeZone: "UTC" });

/** The start of one of the eight parts of the day, and "9 PM–12 AM" for all of it. */
export const partStart = (lang, i) => clock(lang, i * 3);
export const partOfDay = (lang, i) => `${clock(lang, i * 3)}–${clock(lang, i * 3 + 3)}`;

/** "500 USDT" or "60,000 BDT" */
export const amountText = ({ amount, unit, asset, fiat }) => (unit === "asset" ? `${fmtCoin(amount)} ${asset}` : `${fmtMoney(amount)} ${fiat}`);

/** What the user's amount is worth at this price, or null if they set no amount. */
export function worth(spec, price) {
  const { amount, unit } = spec;
  if (!amount || !price) return null;
  const other = unit === "asset" ? { ...spec, unit: "fiat", amount: amount * price } : { ...spec, unit: "asset", amount: amount / price };
  const [coin, money] = unit === "asset" ? [amount, other.amount] : [other.amount, amount];
  return { coin, money, text: `${amountText(spec)} = ${amountText(other)}` };
}

/**
 * A feed entry holds everything its text needs, so it still reads right after
 * the alert it came from is changed or deleted.
 */
export function entryFrom(watch, events, { offer, day, loud, call = false, now }) {
  const { side, asset, fiat, amount, unit, name, when } = watch.spec;
  return {
    t: now,
    watch: watch.id,
    kind: events[0].kind,
    loud,
    ...(call && { call }),
    price: offer.price,
    pair: { side, asset, fiat, amount, unit, name, when },
    events,
    day: day && { hi: day.hi, lo: day.lo },
    offer: { id: offer.id, trader: offer.trader, methods: offer.methods.slice(0, 3), min: offer.min, max: offer.max, ...(!offer.merchant && { unverified: true }) },
  };
}

function eventLine(lang, zone, entry, e) {
  const { side, fiat } = entry.pair;
  const sell = side === "SELL";
  const at = entry.price;
  switch (e.kind) {
    case "target":
      return t(lang, "lineTarget", { target: fmtRate(e.target) });
    case "lone":
    case "loneTarget": {
      const text = t(lang, sell ? "lineLoneSell" : "lineLoneBuy", { rate: fmtRate(e.next) });
      return e.target ? `${t(lang, "lineTarget", { target: fmtRate(e.target) })} ${text}` : text;
    }
    case "near":
      return t(lang, sell ? "lineNearSell" : "lineNearBuy", { gap: fmtGap(e.gap, at), target: fmtRate(e.target) });
    case "peak":
      return t(lang, "linePeak", { was: fmtRate(e.was) });
    case "drop":
      return t(lang, sell ? "lineDropSell" : "lineDropBuy", {
        by: fmtGap(gain(side, e.from, at), at),
        from: fmtRate(e.from),
        time: fmtTime(lang, zone, e.fromAt, entry.t),
      });
    case "flat": {
      const text = t(lang, "lineFlat", { time: fmtSpan(lang, e.ms), band: fmtGap(e.band, at), fiat });
      const best = entry.day && (sell ? entry.day.hi : entry.day.lo);
      return best ? `${text} ${t(lang, sell ? "lineDayHigh" : "lineDayLow", { rate: fmtRate(best), fiat })}` : text;
    }
    default:
      return "";
  }
}

function eventTitle(lang, entry, e) {
  const sell = entry.pair.side === "SELL";
  const vars = { price: fmtRate(entry.price), fiat: entry.pair.fiat };
  switch (e.kind) {
    case "target":
      return t(lang, "alertTarget", vars);
    case "near":
      return t(lang, "alertNear", vars);
    case "lone":
    case "loneTarget":
      return t(lang, "alertLone", vars);
    case "peak":
      return t(lang, sell ? "alertPeakSell" : "alertPeakBuy", { ...vars, window: t(lang, `window${e.hours}`) });
    case "drop":
      return t(lang, sell ? "alertDropSell" : "alertDropBuy", vars);
    default:
      return t(lang, "alertFlat", vars);
  }
}

/** Updates that are not about a rate. A server can be newer than the app, so there may be some it does not know. */
const NEWS = { problem: "Problem", back: "Back", alone: "Alone", together: "Together" };

/** { title, lines, offer } for one feed entry, in the reader's language and time zone. */
export function describe(lang, zone, entry) {
  if (entry.kind === "test") {
    const kind = entry.call ? "Call" : entry.loud ? "" : "Quiet";
    return { title: t(lang, `alertTest${kind}`), lines: [t(lang, `lineTest${kind}`)], offer: [] };
  }
  if (!entry.events) {
    const about = NEWS[entry.kind] ?? "News";
    return { title: t(lang, `alert${about}`), lines: [t(lang, entry.blind ? "lineBlind" : `line${about}`)], offer: [] };
  }
  const { pair, offer, events, price } = entry;
  const lines = events.map((e) => eventLine(lang, zone, entry, e));
  const value = worth(pair, price);
  if (value) lines.push(value.text);
  return {
    title: eventTitle(lang, entry, events[0]),
    lines,
    offer: [
      `${offer.trader} · ${offer.methods.join(", ")}`,
      t(lang, "lineLimit", { min: fmtMoney(offer.min), max: fmtMoney(offer.max), fiat: pair.fiat }),
      offer.unverified && t(lang, "lineUnverified"),
    ].filter(Boolean),
  };
}

/** "Sell USDT for BDT", or the name the user gave the alert. */
export const watchTitle = (lang, { side, asset, fiat, name }) =>
  name || t(lang, side === "SELL" ? "pairSell" : "pairBuy", { asset, fiat });

/** Where a target starts to count, e.g. 133.95 for a target of 134. */
export function targetFrom({ side, rules: { target } }) {
  const near = target.near ?? auto("near", target.rate);
  return side === "SELL" ? target.rate - near : target.rate + near;
}

/** What this alert watches for, one short text per rule that is on, and when it runs if not always. */
export function ruleTexts(lang, spec, price) {
  const { target, peak, drop, flat } = spec.rules;
  const way = spec.side === "SELL" ? "Sell" : "Buy";
  const at = price ?? target.rate ?? 100;
  const all = [
    [target, () => t(lang, "ruleTarget", { rate: fmtRate(target.rate), from: fmtRate(targetFrom(spec)) })],
    [peak, () => t(lang, `rulePeak${way}`, { window: t(lang, `window${peak.hours}`) })],
    [drop, () => t(lang, `ruleDrop${way}`, { by: fmtGap(drop.by ?? auto("drop", at), at) })],
    [flat, () => t(lang, "ruleFlat", { time: fmtSpan(lang, flat.hours * HOUR) })],
  ];
  const rules = all.filter(([rule]) => rule.on).map(([rule, text]) => (rule.call ? t(lang, "ruleCall", { rule: text() }) : rule.loud ? text() : t(lang, "ruleQuiet", { rule: text() })));
  return spec.when === "ready" ? [...rules, t(lang, `ruleReady${way}`)] : rules;
}

/** What the owner should know about the way their server gets its rates. Without `blind` it sees them itself. */
export function sightText(lang, { blind, checked }, now) {
  if (!blind) return t(lang, "statsFine", { time: fmtSpan(lang, Math.max(now - checked, 0)) });
  const what = blind.what.replace("http", "HTTP");
  return blind.fed > now - 10 * 60e3 ? t(lang, "statsHelped", { what, time: fmtSpan(lang, now - blind.fed) }) : t(lang, "statsAlone", { what });
}
