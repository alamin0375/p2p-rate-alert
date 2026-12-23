// Moves settings and rate history of version 1 into the new shape.
import { HOUR, cleanProfile, cleanSpec, seriesKey } from "../shared/core.js";

export function fromVersion1({ settings: old, state }, { lang, zone }) {
  const spec = cleanSpec({
    ...old,
    unit: "fiat",
    rules: {
      target: { on: Boolean(old.alertTarget && old.target), rate: old.target },
      peak: { on: old.alertPeak !== false, hours: old.windowHours, step: old.minStep || null },
    },
  });
  const key = seriesKey(spec);
  const buckets = state?.track?.buckets ?? [];
  const typical = (b) => (spec.side === "SELL" ? b.hi : b.lo); // version 1 did not keep the last rate
  const hours = Map.groupBy(buckets, (b) => Math.floor(b.t / HOUR) * HOUR);
  const track = {
    fine: buckets.map((b) => [b.t, b.hi, b.lo, typical(b)]),
    hours: [...hours].map(([t, list]) => [
      t, Math.max(...list.map((b) => b.hi)), Math.min(...list.map((b) => b.lo)), Number(list.reduce((sum, b) => sum + typical(b), 0).toFixed(6)), list.length,
    ]),
  };
  return {
    me: {
      profile: cleanProfile({ lang, zone }),
      watches: [{ id: 1, spec, state: {}, paused: old.enabled === false, snooze: 0 }],
      lastId: 1, feed: [], seen: 0, down: null, histories: { [key]: state?.checkedAt ?? 0 },
    },
    [`rates ${key}`]: { track },
    prefs: { sticky: old.sticky !== false, every: old.intervalMinutes ?? 1 },
    ...(old.telegram && { telegram: old.telegram }),
  };
}
