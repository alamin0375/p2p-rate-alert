// The part that never sleeps: keeps everyone's alerts, checks the rates every
// minute and delivers what the rules find. Runs on Cloudflare (worker.js) or on
// any computer that stays on (node.js); both hand it a small SQLite database.
import {
  DEFAULT_PROFILE, DEFAULT_SPEC, HOUR, MAX_WATCHES, REST, asBefore, carryState, cleanProfile, cleanSpec, filtersOf, heldUntil, pastOf, readySpec, sameMarket, seriesKey,
} from "../shared/core.js";
import { Market, readMethods, readOffers } from "../shared/market.js";
import { applyOffers, outage } from "../shared/step.js";
import { describe } from "../shared/alerts.js";
import { alertMessage, digestMessage, message } from "../shared/messages.js";
import { ALLOW, CALL_PAUSE, ring } from "./calls.js";
import { newPushKeys, sendPush } from "./push.js";
import { Telegram } from "../shared/telegram.js";
import { t } from "../shared/words.js";

const TICK = 60e3;
const IDLE = 10 * 60e3;
const FEED = 60;

// Cloudflare's free plan allows 50 outgoing requests per run and 100,000 saved
// rows a day. These keep a round below that; whatever is left goes into the next.
const RATE_REQUESTS = 34;
const MESSAGES = 14;
const SAVES_PER_DAY = 85000;
const SAVES_PER_WATCH = 40; // what the messages of one alert cost on a busy day

// Binance does not answer every server. One that is refused only asks again now and then, and until then the
// phones and browsers of its people look at the rates for it: as ordinary visitors, they are welcome there.
const KNOCK = 10 * 60e3;
const TROUBLE = 3 * 60e3; // after any other problem of this length they try to help too
export const FRESH = 6 * 60e3; // rates younger than this are good enough, whoever looked them up
const LOOKS = 40; // that many at a time
const SILENT = 20 * 60e3; // without rates for this long, people hear about it. A friend's phone may need ten minutes to notice that it can help.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,             -- Telegram user
  status TEXT NOT NULL,               -- ok, waiting for the owner, blocked by the owner, gone (stopped the bot)
  name TEXT NOT NULL,
  username TEXT,                      -- for calls, as Telegram gave it to us
  calls INTEGER NOT NULL DEFAULT 0,   -- they want their Telegram to ring, see calls.js
  profile TEXT NOT NULL,
  feed TEXT NOT NULL DEFAULT '[]',    -- latest updates, newest first
  seen INTEGER NOT NULL DEFAULT 0,    -- time of the newest update they have looked at
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS series (   -- one price history per set of filters, shared by everyone who uses it
  id INTEGER PRIMARY KEY, key TEXT NOT NULL, spec TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}',
  checked INTEGER NOT NULL DEFAULT 0, -- the last try
  good INTEGER NOT NULL DEFAULT 0     -- the last rate
);
CREATE TABLE IF NOT EXISTS watches (
  id INTEGER PRIMARY KEY, user INTEGER NOT NULL, series INTEGER NOT NULL, spec TEXT NOT NULL, state TEXT NOT NULL DEFAULT '{}',
  paused INTEGER NOT NULL DEFAULT 0, snooze INTEGER NOT NULL DEFAULT 0, waiting INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS watches_user ON watches (user);
CREATE TABLE IF NOT EXISTS outbox (   -- kind: chat, held (quiet hours), call or push
  id INTEGER PRIMARY KEY, user INTEGER NOT NULL, kind TEXT NOT NULL, due INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, entry TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user INTEGER NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL, expires INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS push (endpoint TEXT PRIMARY KEY, user INTEGER NOT NULL, keys TEXT NOT NULL) WITHOUT ROWID;
`;

/** An answer the caller should see, with a code the app can turn into words. */
export class ApiError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/** An alert saved by an older version may not know everything yet. */
const readSpec = (text) => {
  const spec = asBefore(JSON.parse(text));
  spec.when ??= DEFAULT_SPEC.when;
  return spec;
};
const readWatch = (row) => ({ ...row, spec: readSpec(row.spec), state: JSON.parse(row.state), paused: Boolean(row.paused), waiting: Boolean(row.waiting) });
const readUser = (row) => row && { ...row, profile: JSON.parse(row.profile), calls: Boolean(row.calls) };

/** What the database of an older version does not have yet. */
const ADDED = [
  ["watches", "waiting", "INTEGER NOT NULL DEFAULT 0"],
  ["users", "username", "TEXT"],
  ["users", "calls", "INTEGER NOT NULL DEFAULT 0"],
  ["series", "good", "INTEGER NOT NULL DEFAULT 0", "UPDATE series SET good = checked"],
];

export class Engine {
  /**
   * db.all(sql, ...values) runs one statement and returns its rows; db.exec(sql) runs several.
   * wake(time) asks for `tick` to be called at that time.
   */
  constructor({ db, wake, fetch, now = Date.now, telegramBase, log = console }) {
    Object.assign(this, { db, wake, now, telegramBase, log });
    this.fetch = (url, init) => fetch(url, { ...init, headers: { "user-agent": "p2p-rate-alert/2.0", ...init.headers } });
    this.sending = Promise.resolve();
    this.hits = new Map();
    db.exec(SCHEMA);
    for (const [table, column, type, then = ""] of ADDED) {
      if (!db.all(`PRAGMA table_info(${table})`).some((x) => x.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}; ${then}`);
    }
    if (!this.config("verified")) {
      // Until version 2.1, offers from everyone counted. Saving each alert again makes it follow verified merchants only.
      for (const { id, user, spec } of db.all("SELECT id, user, spec FROM watches")) {
        try {
          this.saveWatch(user, { id, spec: JSON.parse(spec) });
        } catch (e) {
          log.error("alert not converted:", id, e.message); // one odd alert must not stop everyone's server
        }
      }
      this.setConfig("verified", true);
    }
  }

  one(sql, ...values) {
    return this.db.all(sql, ...values)[0];
  }

  config(key) {
    const row = this.one("SELECT v FROM config WHERE k = ?", key);
    return row && JSON.parse(row.v);
  }

  setConfig(key, value) {
    this.db.all("INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", key, JSON.stringify(value));
  }

  /** { token, id, name, url, secret } once the bot is set up. */
  get bot() {
    return this.config("bot");
  }

  telegram(token = this.bot?.token) {
    return new Telegram(token, { fetch: this.fetch, base: this.telegramBase });
  }

  /** Allows `limit` calls a minute per key. */
  allow(key, limit) {
    const now = this.now();
    if (this.hits.size > 2000) this.hits.clear();
    const recent = (this.hits.get(key) ?? []).filter((at) => at > now - 60e3);
    this.hits.set(key, recent);
    return recent.length < limit && Boolean(recent.push(now));
  }

  // -------------------------------------------------------------- People and alerts

  user(id) {
    return readUser(this.one("SELECT * FROM users WHERE id = ?", id));
  }

  addUser({ id, first_name, username, language_code }, status) {
    const home = this.config("home") ?? {};
    const profile = cleanProfile({ lang: language_code?.startsWith("bn") ? "bn" : "en", zone: home.zone });
    const name = String(first_name || username || id).slice(0, 60);
    this.db.all(
      "INSERT INTO users (id, status, name, username, profile, created) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING",
      id, status, name, username ?? null, JSON.stringify(profile), this.now(),
    );
    return this.user(id);
  }

  setStatus(id, status) {
    this.db.all("UPDATE users SET status = ? WHERE id = ?", status, id);
    this.reload(id);
  }

  saveProfile(user, patch) {
    const profile = cleanProfile(patch, { ...DEFAULT_PROFILE, ...user.profile });
    if (JSON.stringify(profile) !== JSON.stringify(user.profile)) {
      this.db.all("UPDATE users SET profile = ? WHERE id = ?", JSON.stringify(profile), user.id);
    }
    return { ...user, profile };
  }

  /** Always the username Telegram told us, never one that was typed in: nobody may let someone else's phone ring. */
  setCalls(id, on, username) {
    this.db.all("UPDATE users SET calls = ?, username = ? WHERE id = ?", on ? 1 : 0, username ?? this.user(id).username, id);
  }

  /** People can change their username, and somebody else can take the old one. That person's phone must not ring. */
  keepUsername({ id, username }) {
    const user = this.user(id);
    if (user?.calls && user.username !== username) this.setCalls(id, Boolean(username), username);
  }

  isOwner(id) {
    return this.config("owner") === id;
  }

  watches(userId) {
    return this.db.all("SELECT * FROM watches WHERE user = ? ORDER BY id", userId).map(readWatch);
  }

  /** The alert, but only if it belongs to this person. */
  watch(userId, id) {
    const row = this.one("SELECT * FROM watches WHERE id = ? AND user = ?", id, userId);
    if (!row) throw new ApiError(404, "noAlert");
    return readWatch(row);
  }

  defaultSpec() {
    return { ...DEFAULT_SPEC, fiat: this.config("home")?.fiat ?? DEFAULT_SPEC.fiat };
  }

  /** Creates or changes an alert and returns its id. */
  saveWatch(userId, { id, spec }) {
    const clean = cleanSpec(spec);
    const key = seriesKey(clean);
    const old = id && this.watch(userId, id);
    if (!old && this.one("SELECT COUNT(*) AS n FROM watches WHERE user = ?", userId).n >= MAX_WATCHES) throw new ApiError(409, "full");
    const series =
      this.one("SELECT id FROM series WHERE key = ?", key)?.id ??
      this.one("INSERT INTO series (key, spec) VALUES (?, ?) RETURNING id", key, JSON.stringify(clean)).id;
    const saved = JSON.stringify(clean);
    const waiting = clean.when === "ready" && (old?.spec.when !== "ready" || old.waiting) ? 1 : 0;
    if (old && old.series !== series && sameMarket(old.spec, clean)) this.keepPast(old.series, series, id);
    const { id: savedId } = old
      ? this.one("UPDATE watches SET series = ?, spec = ?, state = ?, waiting = ? WHERE id = ? RETURNING id", series, saved, JSON.stringify(carryState(old.spec, clean, old.state)), waiting, id)
      : this.one("INSERT INTO watches (user, series, spec, waiting) VALUES (?, ?, ?, ?) RETURNING id", userId, series, saved, waiting);
    this.reload(userId);
    return savedId;
  }

  /** New filters take the past of the old ones along, unless someone else already knows better. */
  keepPast(from, to, id) {
    const past = pastOf(this.series(from), this.now());
    if (!past || this.one("SELECT 1 FROM watches WHERE series = ? AND id <> ? LIMIT 1", to, id)) return;
    this.db.all("UPDATE series SET data = ? WHERE id = ?", JSON.stringify({ ...this.series(to), past }), to);
  }

  /** Paid, or wants to buy: the alert starts afresh, with the amount and the target if they were given. */
  setReady(userId, id, given = {}) {
    this.saveWatch(userId, { id, spec: readySpec(this.watch(userId, id).spec, given) });
    this.db.all("UPDATE watches SET waiting = 0, paused = 0, snooze = 0, state = '{}' WHERE id = ?", id);
    this.reload(userId);
  }

  /** Sold, or bought: silent until the next time. The rate is still recorded. */
  setWaiting(userId, id) {
    const { spec } = this.watch(userId, id);
    if (spec.when !== "ready") this.saveWatch(userId, { id, spec: { ...spec, when: "ready" } });
    this.db.all("UPDATE watches SET waiting = 1, snooze = 0 WHERE id = ?", id);
    this.reload(userId);
  }

  deleteWatch(userId, id) {
    this.watch(userId, id);
    this.db.all("DELETE FROM watches WHERE id = ?", id);
    this.reload(userId);
  }

  setPaused(userId, id, paused) {
    this.watch(userId, id);
    this.db.all("UPDATE watches SET paused = ?, snooze = 0 WHERE id = ?", paused ? 1 : 0, id);
    this.reload(userId);
  }

  snooze(userId, id, ms) {
    this.watch(userId, id);
    this.db.all("UPDATE watches SET snooze = ? WHERE id = ?", ms ? this.now() + ms : 0, id);
    this.reload(userId);
  }

  /** Removes a person and everything about them. */
  forget(userId) {
    for (const table of ["watches", "outbox", "sessions", "push"]) this.db.all(`DELETE FROM ${table} WHERE user = ?`, userId);
    this.db.all("DELETE FROM users WHERE id = ?", userId);
    this.reload(userId);
  }

  /**
   * Alerts that are switched on, by id. Kept in memory, because reading everyone's
   * alerts from the database every minute would use up the free plan.
   */
  get active() {
    this.activeWatches ??= new Map(this.loadActive().map((w) => [w.id, w]));
    return this.activeWatches;
  }

  loadActive(where = "", ...values) {
    const rows = this.db.all(`SELECT w.* FROM watches w JOIN users u ON u.id = w.user WHERE w.paused = 0 AND u.status = 'ok' ${where}`, ...values);
    return rows.map(readWatch);
  }

  /** Has to follow every change to a person or their alerts. */
  reload(userId) {
    for (const [id, watch] of this.active) if (watch.user === userId) this.active.delete(id);
    for (const watch of this.loadActive("AND w.user = ?", userId)) this.active.set(watch.id, watch);
    if (this.active.size) this.wakeBy(this.now() + TICK);
  }

  /** Makes sure the next round starts no later than this. */
  wakeBy(time) {
    if (this.nextWake <= time && this.nextWake > this.now() - TICK) return;
    this.nextWake = time;
    this.wake(time);
  }

  /** { track, offers, skipped, checkedAt, error } */
  series(id) {
    return JSON.parse(this.one("SELECT data FROM series WHERE id = ?", id)?.data ?? "{}");
  }

  // -------------------------------------------------------------- Checking rates

  /** Looks up a rate right now if we have none that is fresh, e.g. just after an alert was changed. */
  async refresh(watch) {
    await this.refreshAll([watch], 5);
    return this.series(watch.series);
  }

  async refreshAll(watches, budget = 20) {
    if (this.tooEarly) return;
    const ids = [...new Set(watches.map((w) => w.series))];
    const old = ids.map((id) => this.one("SELECT id, spec, checked FROM series WHERE id = ?", id)).filter((row) => row.checked < this.now() - 1.5 * TICK);
    if (old.length) await this.check(old, budget);
  }

  /** Offers for filters that are not saved yet. */
  async preview(spec) {
    const clean = cleanSpec({ ...spec, rules: undefined });
    const known = this.one("SELECT data, checked FROM series WHERE key = ?", seriesKey(clean));
    if (known?.checked > this.now() - 1.5 * TICK) {
      const { offers, skipped, error } = JSON.parse(known.data);
      if (!error && offers) return { side: clean.side, offers, skipped };
    }
    if (this.blind) throw new ApiError(502, "blind");
    return new Market({ fetch: this.fetch, budget: 5 }).offers(clean);
  }

  /** Payment methods for a currency. */
  async methods(fiat) {
    const { list } = this.config(`methods ${fiat}`) ?? {};
    if (this.blind && list) return list;
    if (this.tooEarly) throw new ApiError(502, "blind");
    return new Market({ fetch: this.fetch }).methods(fiat);
  }

  async check(rows, budget) {
    const started = this.now();
    const market = new Market({ fetch: this.fetch, budget });
    const queue = [...rows];
    const results = [];
    const worker = async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        const result = { row };
        try {
          result.found = await market.offers(JSON.parse(row.spec));
        } catch (e) {
          result.error = e.message;
        }
        results.push(result);
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
    this.apply(results.filter((r) => r.error !== "budget"), started);
    this.noteSight(results);
    return results;
  }

  // -------------------------------------------------------------- When Binance refuses this server

  /**
   * Set while this server cannot see any rates itself: { since, what, refused, tried, fed, owner }, with what
   * came back at the last try, and when the last rates came from anyone's device and from the owner's.
   */
  get blind() {
    return this.config("blind") ?? null;
  }

  /** Was it refused a moment ago? Then it does not ask again yet. */
  get tooEarly() {
    const { blind } = this;
    return Boolean(blind?.refused) && blind.tried > this.now() - KNOCK;
  }

  noteSight(results) {
    const { blind } = this;
    const now = this.now();
    const answers = results.filter((r) => r.error !== "budget");
    if (!answers.length) return;
    if (answers.some((r) => r.found)) {
      if (blind) this.setConfig("blind", null);
      return blind && this.share();
    }
    const what = answers[0].error;
    const refused = /^(http (401|403|451)|unreadable)$/.test(what);
    if (blind || refused || this.config("down")?.since < now - TROUBLE) this.setConfig("blind", { since: now, fed: 0, ...blind, what, refused, tried: now });
  }

  /** Nobody can change what others see, except the owner, who runs the server anyway. */
  mayTell(userId, series) {
    return this.isOwner(userId) || !this.one("SELECT 1 FROM watches WHERE series = ? AND user <> ? LIMIT 1", series, userId);
  }

  /** The time between two looks at each of so many rates, so that saving them all fits into the free plan. */
  pace(count) {
    const saves = Math.max(SAVES_PER_DAY - SAVES_PER_WATCH * this.active.size, SAVES_PER_DAY / 4);
    return Math.max(TICK, ((count + 2) * 24 * HOUR) / saves);
  }

  /**
   * Do devices of this person have to look often? The owner's do. The others only if the owner's are off,
   * so that a bot with many people does not get too many requests.
   */
  needs(userId) {
    const { blind } = this;
    return Boolean(blind) && (this.isOwner(userId) || !(blind.owner > this.now() - FRESH));
  }

  /** What this person's phone or browser should look up now: for their own alerts, the owner's for everyone. */
  wanted(userId, asked = false) {
    if (!this.blind) return { rates: [], methods: [] };
    const now = this.now();
    const all = this.isOwner(userId);
    if (all) this.share();
    const pauses = new Map();
    const pace = this.pace(new Set([...this.active.values()].map((w) => w.series)).size);
    const often = pace > TICK ? pace - 2e3 : TICK - 15e3; // devices are not that punctual
    for (const { series, user, waiting } of this.active.values()) {
      if (user !== userId && !all) continue;
      const pause = asked && user === userId ? 10e3 : waiting ? Math.max(REST - 10e3, often) : often;
      pauses.set(series, Math.min(pause, pauses.get(series) ?? pause));
    }
    const rates = [];
    const rows = [...pauses].map(([id, pause]) => ({ pause, ...this.one("SELECT id, spec, good FROM series WHERE id = ?", id) }));
    for (const row of rows.sort((a, b) => a.good - b.good)) {
      const mine = this.mayTell(userId, row.id);
      // The owner's device looks at what several people follow. If it has not for a while, this one looks for its own person.
      if (rates.length >= LOOKS || row.good > now - (mine ? row.pause : asked ? 2.5 * TICK : FRESH)) continue;
      rates.push({ id: mine ? row.id : this.copy(userId, row.id), spec: filtersOf(readSpec(row.spec)) });
    }
    const fiats = all ? [...new Set([...this.active.values()].map((w) => w.spec.fiat))] : [];
    return { rates, methods: fiats.filter((fiat) => !(this.config(`methods ${fiat}`)?.at > now - 7 * 24 * HOUR)).slice(0, 3) };
  }

  /** The same rates, but only for one person, whose device can then fill them without changing what others see. */
  copy(userId, id) {
    const { key, spec, data } = this.one("SELECT key, spec, data FROM series WHERE id = ?", id);
    const own = `${key} ${userId}`;
    this.db.all("DELETE FROM series WHERE key = ? AND id NOT IN (SELECT series FROM watches)", own); // from an earlier time
    const { id: mine } = this.one("SELECT id FROM series WHERE key = ?", own) ?? this.one("INSERT INTO series (key, spec, data) VALUES (?, ?, ?) RETURNING id", own, spec, data);
    this.db.all("UPDATE watches SET series = ? WHERE user = ? AND series = ?", mine, userId, id);
    this.reload(userId);
    return mine;
  }

  /** Once this server or the owner's device sees the rates again, everyone with the same filters shares them, as before. */
  share() {
    for (const { id, key } of this.db.all("SELECT id, key FROM series")) {
      const [, common, user] = key.match(/^(\[.*\]) (\d+)$/s) ?? [];
      if (!common) continue;
      const all = this.one("SELECT id FROM series WHERE key = ?", common);
      if (all) this.db.all("UPDATE watches SET series = ? WHERE series = ?", all.id, id);
      else this.db.all("UPDATE series SET key = ? WHERE id = ?", common, id);
      this.reload(Number(user));
    }
  }

  /** Takes what somebody's phone or browser looked up. */
  takeRates(userId, { rates, methods }) {
    const { blind } = this;
    if (!blind) return;
    const now = this.now();
    const results = [];
    for (const { id, offers, skipped } of (Array.isArray(rates) ? rates : []).slice(0, LOOKS)) {
      const row = this.one("SELECT id, spec, checked FROM series WHERE id = ?", Number(id));
      if (row && this.mayTell(userId, row.id)) results.push({ row, found: readOffers(readSpec(row.spec), offers ?? [], skipped ?? []) });
    }
    if (results.length) {
      this.apply(results, now);
      this.setConfig("blind", { ...blind, fed: now, ...(this.isOwner(userId) && { owner: now }) });
    }
    if (!this.isOwner(userId) || typeof methods !== "object") return;
    for (const [fiat, found] of Object.entries(methods ?? {}).slice(0, 3)) {
      const list = readMethods(found);
      if (/^[A-Z]{3}$/.test(fiat) && list.length) this.setConfig(`methods ${fiat}`, { at: now, list });
    }
  }

  /**
   * No waiting in here, so nobody can change an alert halfway through.
   * Remembers when the round started, so a slow answer does not delay the next round.
   */
  apply(results, started) {
    const now = this.now();
    const followers = Map.groupBy([...this.active.values()].filter((watch) => !watch.waiting), (watch) => watch.series);
    for (const { row, found, error } of results) {
      const before = this.series(row.id);
      const step = found ? applyOffers(before, found, followers.get(row.id) ?? [], now) : { series: { ...before, error }, results: [] };
      this.db.all("UPDATE series SET data = ?, checked = ?, good = CASE WHEN ? THEN ? ELSE good END WHERE id = ?", JSON.stringify(step.series), started, found ? 1 : 0, now, row.id);
      for (const { watch, state, entries } of step.results) {
        const text = JSON.stringify(state);
        if (text !== JSON.stringify(watch.state)) this.db.all("UPDATE watches SET state = ? WHERE id = ?", text, watch.id);
        watch.state = state;
        for (const entry of entries) this.notify(watch.user, entry, watch.snooze > now);
      }
    }
  }

  /** Tells people once if Binance has been unreachable for a while, and again when it is back. */
  watchBinance(results) {
    const tried = results.filter((r) => r.error !== "budget");
    if (!tried.length || this.blind) return;
    const before = this.config("down") ?? null;
    const { down, tell } = outage(before, tried.every((r) => r.error), this.now());
    if (before || down) this.setConfig("down", down);
    if (!tell) return;
    for (const user of new Set([...this.active.values()].filter((w) => !w.waiting).map((w) => w.user))) {
      this.notify(user, { t: this.now(), kind: tell, loud: tell === "problem" });
    }
  }

  /**
   * The same for a server that depends on phones and browsers. Some people may have rates while others have
   * none, so each of them hears about their own alerts: loudly the first time, and after that only in the
   * list of updates, because someone who switches their computer off every evening knows.
   */
  watchHelp() {
    const { blind } = this;
    const known = this.config("silent") ?? {};
    if (!blind && !Object.values(known).some((x) => x.now)) return;
    const now = this.now();
    const good = new Map(this.db.all("SELECT id, good FROM series").map((x) => [x.id, x.good]));
    const latest = new Map();
    for (const { user, series, waiting } of this.active.values()) if (!waiting) latest.set(user, Math.max(latest.get(user) ?? 0, good.get(series) ?? 0));
    let changed = false;
    for (const [user, at] of latest) {
      const { now: silent = false, before = false } = known[user] ?? {};
      const since = Math.max(at, this.user(user).created, blind?.since ?? 0);
      if (!silent && since <= now - SILENT) {
        known[user] = { now: true, before: true };
        this.notify(user, { t: now, kind: "problem", loud: !before, ...(blind?.refused && { blind: true }) });
      } else if (silent && at > now - FRESH) {
        known[user] = { now: false, before };
        this.notify(user, { t: now, kind: "back", loud: false });
      } else continue;
      changed = true;
    }
    if (changed) this.setConfig("silent", known);
  }

  /** One round. Always asks to be woken again, whatever happens. */
  async tick() {
    const start = this.now();
    let next = start + IDLE;
    try {
      const wanted = new Map(); // series and whether someone waits for its alerts
      for (const { series, waiting } of this.active.values()) wanted.set(series, wanted.get(series) || !waiting);
      const rows = this.db.all("SELECT id, spec, checked FROM series ORDER BY checked").filter((r) => wanted.has(r.id));
      if (rows.length) {
        const pause = this.pace(rows.length);
        const { blind } = this;
        const one = this.tooEarly ? [] : rows.slice(0, 1);
        const due = blind ? one : rows.filter((r) => r.checked <= start - (wanted.get(r.id) ? pause : Math.max(pause, REST)) + 5000);
        const results = await this.check(due, RATE_REQUESTS);
        this.watchBinance(results);
        this.watchHelp();
        const goOn = results.some((r) => r.error === "budget") || (blind && !this.blind);
        next = goOn ? start : start + pause;
      }
      next = Math.min(next, await this.flush());
      this.tidy(start);
    } catch (e) {
      this.log.error("round failed:", e?.message);
      next = start + TICK;
    }
    this.nextWake = Math.max(next, this.now() + 1000);
    this.wake(this.nextWake);
  }

  /** Once an hour, forgets expired codes and histories nobody has used for two days. */
  tidy(now) {
    if ((this.config("tidied") ?? 0) > now - HOUR) return;
    this.setConfig("tidied", now);
    this.db.all("DELETE FROM codes WHERE expires < ?", now);
    this.db.all("DELETE FROM series WHERE checked < ? AND id NOT IN (SELECT series FROM watches)", now - 48 * HOUR);
  }

  // -------------------------------------------------------------- Delivering

  /**
   * Every update goes into the person's feed. Loud ones also go to Telegram, now or
   * after their quiet hours. Quiet ones never do; they only reach browsers that asked.
   */
  notify(userId, entry, snoozed = false) {
    const user = this.user(userId);
    const now = this.now();
    const until = heldUntil(user.profile, entry, now);
    const hush = snoozed || Boolean(until);
    const feed = [hush ? { ...entry, hush } : entry, ...JSON.parse(user.feed)].slice(0, FEED);
    this.db.all("UPDATE users SET feed = ? WHERE id = ?", JSON.stringify(feed), userId);

    const add = (kind, due) =>
      this.db.all("INSERT INTO outbox (user, kind, due, entry) VALUES (?, ?, ?, ?)", userId, kind, due, JSON.stringify(entry));
    if (snoozed) return;
    if (entry.loud) add(until ? "held" : "chat", until ?? now);
    if (entry.call && !until && user.calls) add("call", now);
    else if (!until && this.one("SELECT 1 FROM push WHERE user = ? LIMIT 1", userId)) add("push", now);
  }

  /** Sends what is due, one batch at a time. Returns when the next message is due. */
  flush(limit = MESSAGES) {
    this.sending = this.sending.catch(() => {}).then(() => this.sendDue(limit));
    return this.sending;
  }

  async sendDue(limit) {
    if (!this.bot) return Infinity;
    const rows = this.db.all(
      "SELECT o.*, u.status, u.profile FROM outbox o JOIN users u ON u.id = o.user WHERE o.due <= ? ORDER BY o.id LIMIT 200",
      this.now(),
    );
    const groups = new Map();
    for (const row of rows) {
      const key = row.kind === "held" ? `held ${row.user}` : row.id;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    await Promise.all([...groups.values()].slice(0, limit).map((group) => this.sendGroup(group)));
    const next = this.one("SELECT MIN(due) AS due FROM outbox").due ?? Infinity;
    if (next < Infinity) this.wakeBy(Math.max(next, this.now() + 1000));
    return next;
  }

  async sendGroup(rows) {
    const { user, kind, status, tries } = rows[0];
    const profile = JSON.parse(rows[0].profile);
    const entries = rows.map((r) => JSON.parse(r.entry));
    const done = () => rows.forEach((r) => this.db.all("DELETE FROM outbox WHERE id = ?", r.id));
    if (status !== "ok") return done();
    try {
      if (kind === "push") await this.sendQuiet(user, profile, entries[0]);
      else if (kind === "call") this.call(user, profile, entries[0], tries);
      else {
        const app = this.bot.url;
        const now = this.now();
        const content = kind === "held" ? digestMessage(profile, entries, { t: now, price: this.priceFor(entries) }, app) : alertMessage(profile, entries[0], app);
        await this.telegram().call("sendMessage", { chat_id: user, ...content });
      }
      done();
    } catch (e) {
      if (e.code === 403) {
        this.setStatus(user, "gone"); // they stopped the bot
        done();
      } else if (e.code === 400 || tries >= 6) {
        this.log.error("message dropped:", e.message);
        done();
      } else {
        const due = this.now() + (e.retryAfter ?? 15 * 2 ** tries) * 1000;
        rows.forEach((r) => this.db.all("UPDATE outbox SET tries = tries + 1, due = ? WHERE id = ?", due, r.id));
      }
    }
  }

  /** Lets their Telegram ring. Nobody else has to wait for it: the answer only comes when the call is over. */
  call(user, { lang, zone }, entry, tries = 0) {
    const { title, lines } = describe(lang, zone, entry);
    this.calling = ring(this.fetch, this.user(user).username, `${title}. ${lines[0]}`, lang).then((problem) => {
      if (problem === "busy" && tries < 2) {
        this.db.all("INSERT INTO outbox (user, kind, due, tries, entry) VALUES (?, 'call', ?, ?, ?)", user, this.now() + CALL_PAUSE, tries + 1, JSON.stringify(entry));
        return this.wakeBy(this.now() + CALL_PAUSE);
      }
      if (!problem) return entry.kind === "test" && this.say(user, message(t(lang, "botCallOn")));
      if (problem === "callNotAllowed") this.setCalls(user, false); // or they would read this with every alert
      const rows = [problem === "callNotAllowed" && [{ text: t(lang, "btnOpenCallMe"), url: ALLOW }], [{ text: t(lang, "btnCallNow"), callback_data: "ring" }]];
      return this.say(user, message(t(lang, problem === "busy" ? "callFailed" : problem), rows.filter(Boolean)));
    });
    return this.calling.catch((e) => this.log.error("call failed:", e?.message));
  }

  priceFor(entries) {
    const id = entries.find((e) => e.watch)?.watch;
    const row = id && this.one("SELECT series FROM watches WHERE id = ?", id);
    return row ? this.series(row.series).offers?.[0]?.price : null;
  }

  async pushKeys() {
    let keys = this.config("push");
    if (!keys) {
      keys = await newPushKeys();
      this.setConfig("push", keys);
    }
    return keys;
  }

  async sendQuiet(user, { lang, zone }, entry) {
    const { title, lines } = describe(lang, zone, entry);
    const keys = await this.pushKeys();
    const targets = this.db.all("SELECT endpoint, keys FROM push WHERE user = ? LIMIT 3", user);
    await Promise.all(
      targets.map(async ({ endpoint, keys: theirs }) => {
        const wanted = await sendPush(this.fetch, { endpoint, ...JSON.parse(theirs) }, { title, body: lines.join("\n") }, keys, this.bot.url, this.now());
        if (!wanted) this.db.all("DELETE FROM push WHERE endpoint = ?", endpoint);
      }),
    );
  }

  /** Sends a message right away, as an answer to something the person just did. */
  async say(userId, content) {
    try {
      await this.telegram().call("sendMessage", { chat_id: userId, ...content });
    } catch (e) {
      if (e.code === 403) this.setStatus(userId, "gone");
      else this.log.error("answer not sent:", e.message);
    }
  }
}
