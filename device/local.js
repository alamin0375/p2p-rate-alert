// Runs the alerts on this device, for people without a server. Answers the same
// requests as the server does (server/api.js), so the screens work with either.
import {
  DEFAULT_SPEC, HOUR, MAX_WATCHES, REST, asBefore, carryState, cleanProfile, cleanSpec, pastOf, readySpec, sameMarket, seriesKey, viewOf,
} from "../shared/core.js";
import { Market, MarketError } from "../shared/market.js";
import { applyOffers, outage } from "../shared/step.js";
import { ApiProblem } from "../app/cloud.js";

const FEED = 60;
const FRESH = 90e3; // a rate this new does not need another look
const KEEP = 48 * HOUR; // how long the history of unused filters is kept

export class Local {
  /**
   * `store` works like chrome.storage.local. `show(entry, profile)` is called for each new update.
   * `start` has the first guesses for a new user: { lang, zone, fiat }.
   */
  constructor({ store, show, start, fetch, now = Date.now }) {
    Object.assign(this, { store, show, start, fetch, now });
    this.queue = Promise.resolve();
    this.histories = new Map();
  }

  /** One thing at a time, so no change gets lost between two checks. */
  inTurn(job) {
    const run = this.queue.then(async () => {
      if (!this.me) {
        this.me = (await this.store.get("me")).me ?? this.firstTime();
        for (const watch of this.me.watches) {
          // An older version may not have known everything, or counted other offers.
          const saved = watch.spec;
          const before = (watch.spec = asBefore(saved));
          await this.setSpec(watch, cleanSpec(saved));
          watch.state = carryState(before, watch.spec, watch.state);
        }
        this.me.profile = cleanProfile({ zone: this.start.zone }, this.me.profile); // times follow this device's clock
      }
      return job(this.me);
    });
    this.queue = run.catch(() => {});
    return run;
  }

  firstTime() {
    const { fiat, ...profile } = this.start;
    const watch = { id: 1, spec: cleanSpec({ ...DEFAULT_SPEC, fiat }), state: {}, paused: false, snooze: 0, waiting: false };
    return { profile: cleanProfile(profile), watches: [watch], lastId: 1, feed: [], seen: 0, down: null, histories: {} };
  }

  save() {
    return this.store.set({ me: this.me });
  }

  /** { track, offers, skipped, checkedAt, error } for a set of filters. */
  async history(spec) {
    const key = seriesKey(spec);
    if (!this.histories.has(key)) this.histories.set(key, (await this.store.get(`rates ${key}`))[`rates ${key}`] ?? {});
    return this.histories.get(key);
  }

  /** Looks at Binance for these alerts. Returns false if it did not answer at all. */
  async look(watches) {
    const market = new Market({ fetch: this.fetch });
    let answers = 0;
    const groups = new Map(); // not Map.groupBy, because phones can have an older web component
    for (const w of watches) groups.set(seriesKey(w.spec), [...(groups.get(seriesKey(w.spec)) ?? []), w]);
    for (const [key, group] of groups) {
      const before = await this.history(group[0].spec);
      let step;
      try {
        step = applyOffers(before, await market.offers(group[0].spec), group.filter((w) => !w.waiting), this.now());
        answers++;
      } catch (e) {
        if (!(e instanceof MarketError)) throw e;
        step = { series: { ...before, error: e.message }, results: [] };
      }
      this.histories.set(key, step.series);
      this.me.histories[key] = this.now();
      await this.store.set({ [`rates ${key}`]: step.series });
      for (const { watch, state, entries } of step.results) {
        watch.state = state;
        for (const entry of entries) this.tell(entry, watch.snooze > this.now());
      }
    }
    return answers > 0;
  }

  tell(entry, snoozed = false) {
    this.me.feed = [snoozed ? { ...entry, hush: true } : entry, ...this.me.feed].slice(0, FEED);
    if (!snoozed) this.show(entry, this.me.profile);
  }

  /**
   * The regular check of everything that is switched on. Alerts that only record the rate need fewer, unless
   * somebody asked. Returns false if Binance did not answer.
   */
  round(online = true, asked = false) {
    return this.inTurn(async (me) => {
      const on = me.watches.filter((w) => !w.paused);
      const due = [];
      for (const w of on) if (asked || !w.waiting || !((await this.history(w.spec)).checkedAt > this.now() - REST)) due.push(w);
      const answered = !due.length || (await this.look(due));
      if (due.length) {
        // Without internet it is not Binance's fault, and this device's owner knows.
        if (answered || online) {
          const { down, tell } = outage(me.down, !answered, this.now());
          me.down = down;
          if (tell && on.some((w) => !w.waiting)) this.tell({ t: this.now(), kind: tell, loud: tell === "problem" });
        }
      }
      await this.tidy(me);
      await this.save();
      return answered;
    });
  }

  /** New filters take the past of the old ones along, so the chart and the highs do not start again. */
  async setSpec(watch, spec) {
    const key = seriesKey(spec);
    if (watch.spec && seriesKey(watch.spec) !== key && sameMarket(watch.spec, spec)) {
      const past = pastOf(await this.history(watch.spec), this.now());
      if (past) this.histories.set(key, { ...(await this.history(spec)), past });
    }
    watch.spec = spec;
  }

  async tidy(me) {
    const used = new Set(me.watches.map((w) => seriesKey(w.spec)));
    for (const [key, at] of Object.entries(me.histories)) {
      if (used.has(key) || at > this.now() - KEEP) continue;
      delete me.histories[key];
      this.histories.delete(key);
      await this.store.remove(`rates ${key}`);
    }
  }

  async snapshot() {
    const { profile, watches, feed, seen } = this.me;
    const now = this.now();
    const shown = [];
    for (const { id, spec, paused, snooze, waiting = false } of watches) {
      shown.push({ id, spec, paused, waiting, snooze: snooze > now ? snooze : 0, view: viewOf(spec, await this.history(spec), profile.zone, now) });
    }
    return { now, me: { name: "", ...profile, owner: false }, watches: shown, feed, seen, cloud: null, owner: null };
  }

  watch(id) {
    const found = this.me.watches.find((w) => w.id === id);
    if (!found) throw new ApiProblem("noAlert");
    return found;
  }

  /** Goes on with the alerts and updates of a server this device was connected to. */
  replace({ watches, feed, seen, me: { lang, zone, quiet } }) {
    return this.inTurn(async (me) => {
      me.watches = watches.map(({ id, spec, paused, waiting, snooze = 0 }) => ({ id, spec, state: {}, paused, snooze, waiting }));
      me.lastId = Math.max(me.lastId, ...watches.map((w) => w.id));
      Object.assign(me, { feed, seen, down: null, profile: cleanProfile({ lang, zone, quiet }) });
      await this.save();
    });
  }

  /** An update that is not about a rate. */
  say(entry) {
    return this.inTurn(async () => {
      this.tell(entry);
      await this.save();
    });
  }

  /** Changes something, looks at the rate if we have no fresh one, and answers with everything. */
  change(job) {
    return this.inTurn(async (me) => {
      const watch = await job(me);
      if (watch && !((await this.history(watch.spec)).checkedAt > this.now() - FRESH)) await this.look([watch]);
      await this.save();
      return { id: watch?.id, ...(await this.snapshot()) };
    });
  }

  async api(method, path, body = {}) {
    const url = new URL(path, "http://local");
    const market = () => new Market({ fetch: this.fetch });
    try {
      switch (`${method} ${url.pathname}`) {
        case "GET /state":
          return await this.inTurn(() => this.snapshot());
        case "GET /methods":
          return await market().methods(url.searchParams.get("fiat"));
        case "POST /preview":
          return await market().offers(cleanSpec({ ...body.spec, rules: undefined }));
        case "POST /watch":
          return await this.change(async (me) => {
            const spec = cleanSpec(body.spec);
            let watch = body.id && this.watch(body.id);
            if (!watch) {
              if (me.watches.length >= MAX_WATCHES) throw new ApiProblem("full");
              me.watches.push((watch = { id: ++me.lastId, state: {} }));
            }
            const waiting = spec.when === "ready" && (watch.spec?.when !== "ready" || watch.waiting);
            const state = carryState(watch.spec, spec, watch.state);
            await this.setSpec(watch, spec);
            return Object.assign(watch, { state, paused: false, snooze: 0, waiting });
          });
        case "POST /watch/ready": // paid, or wants to buy: the alert starts afresh, with the amount and the target if they were given
          return await this.change(async () => {
            const watch = this.watch(body.id);
            await this.setSpec(watch, readySpec(watch.spec, body));
            return Object.assign(watch, { state: {}, paused: false, snooze: 0, waiting: false });
          });
        case "POST /watch/done": // sold, or bought: silent until the next time
          return await this.change(() => {
            const watch = this.watch(body.id);
            Object.assign(watch, { spec: { ...watch.spec, when: "ready" }, waiting: true, snooze: 0 });
          });
        case "POST /watch/delete":
          return await this.change((me) => {
            me.watches = me.watches.filter((w) => w !== this.watch(body.id));
          });
        case "POST /watch/pause":
          return await this.change(() => {
            const watch = Object.assign(this.watch(body.id), { paused: body.paused === true, snooze: 0 });
            return watch.paused ? null : watch;
          });
        case "POST /watch/snooze":
          return await this.change(() => {
            this.watch(body.id).snooze = body.ms ? this.now() + body.ms : 0;
          });
        case "POST /profile":
          return await this.change((me) => {
            me.profile = cleanProfile(body, me.profile);
          });
        case "POST /seen":
          return await this.change((me) => {
            me.seen = this.now();
          });
        case "POST /test":
          return await this.change(() => this.tell({ t: this.now(), kind: "test", loud: body.loud === true, call: body.loud === true && body.call === true }));
        default:
          throw new ApiProblem("notFound");
      }
    } catch (e) {
      throw e instanceof MarketError ? new ApiProblem("binanceDown") : e;
    }
  }
}
