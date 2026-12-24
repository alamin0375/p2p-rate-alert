// One check, applied: fresh offers in, updated history and new updates out.
// The extension and the server both use this, so they behave the same.
import { RULE_OF, auto, emptyTrack, gain, range, record, runLone, runRules, withPast } from "./core.js";
import { entryFrom } from "./alerts.js";

/**
 * Takes single offers far better than all others off the top, because they are not the rate.
 * Most are bait and gone within seconds. Those that stay have terms hardly anyone accepts,
 * seen live: 135 while all others paid 134.15, by phone top-up and for 500 BDT at most.
 * `before` is what the last check saw.
 */
function setApart(side, offers, before) {
  const lone = [];
  let rest = offers;
  while (rest.length > 1) {
    const [top, next] = rest;
    const lead = (offer) => (offer ? gain(side, offer.price, next.price) : 0);
    const far = auto("lone", next.price);
    const stayed = lead(before.find((o) => o.id === top.id)) >= far;
    // Where all offers lie far apart, or there are only two, the best one is the rate if it stays.
    const usual = gain(side, next.price, rest[Math.min(3, rest.length - 1)].price);
    const apart = rest.length > 2 && lead(top) >= Math.max(auto("drop", next.price), 2 * usual);
    const isNew = !stayed && before.length > 0; // the very first check cannot tell
    if (lead(top) < far || !(isNew || apart)) break;
    lone.push({ ...top, why: "lone", stayed });
    rest = rest.slice(1);
  }
  return { offers: rest, lone };
}

/**
 * `watches` are the alerts that follow this price series and are not waiting, as { id, spec, state }.
 * Returns the new series and, per alert, its new state and the updates it caused.
 * `series.past` is what other filters knew before them, see withPast.
 */
export function applyOffers(series, { side, offers: all, skipped }, watches, now) {
  const { offers, lone } = setApart(side, all, [...(series?.offers ?? []), ...(series?.skipped ?? [])]);
  const best = offers[0];
  const own = series?.track ?? emptyTrack();
  const before = best && series?.past ? withPast(own, series.past, best.price) : own;
  const track = best ? record(before, best.price, now) : before;
  const day = range(track, 24, now);
  const results = !best
    ? []
    : watches.map((watch) => {
        const rate = runRules(watch.spec, watch.state, before, best.price, now);
        const single = runLone(watch.spec, rate.state, before, best.price, lone[0], now);
        const entries = [[single.events, lone[0]], [rate.events, best]].flatMap(([events, offer]) =>
          [true, false].flatMap((loud) => {
            const list = events.filter((e) => watch.spec.rules[RULE_OF[e.kind]].loud === loud);
            const call = loud && list.some((e) => watch.spec.rules[RULE_OF[e.kind]].call);
            return list.length ? [entryFrom(watch, list, { offer, day, loud, call, now })] : [];
          }),
        );
        return { watch, state: single.state, entries };
      });
  const past = best ? undefined : series?.past; // still needed once there is a rate to compare with
  return { series: { track, offers, skipped: [...lone, ...skipped].slice(0, 3), checkedAt: now, error: null, past }, results };
}

const DOWN_AFTER = 10 * 60e3;

/**
 * Follows whether Binance answers. Returns what to remember, and whether people should
 * hear about it: "problem" once after ten minutes without any answer, "back" when it works again.
 */
export function outage(down, failed, now) {
  if (!failed) return { down: null, tell: down?.told ? "back" : null };
  // After a long pause, e.g. a computer that was asleep, the ten minutes start again.
  if (!down || now - down.last > DOWN_AFTER) return { down: { since: now, last: now, told: Boolean(down?.told) }, tell: null };
  const tell = !down.told && now - down.since >= DOWN_AFTER ? "problem" : null;
  return { down: { ...down, last: now, told: down.told || Boolean(tell) }, tell };
}
