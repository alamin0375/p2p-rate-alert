// The engine room on a device: checks the rate, or follows the server this device is connected to,
// and shows what is new. The screens only talk to this. Chrome and Android use the same Keeper;
// what they do in their own way is in `place`:
//   store           works like chrome.storage.local
//   start           the first guesses for a new user: { lang, zone, fiat }
//   fetch           for requests to Binance and Telegram, never with cookies
//   every(minutes)  asks for check() to be called this often
//   notify(notice)  shows { id, loud, calm, call, title, lines, url, buttons: [{ key, title, url }] }
//   showRate(now)   keeps the rate visible, on the icon or the home screen
//   open(url)       opens a web page
//   openApp(tab)    opens the app
//   ready           optional: a promise to wait for before anything else
//   prefs           optional: other first settings than DEFAULT_PREFS
//   quietAlways     optional: show quiet notes even if a server is connected and pop-ups are off
//   linkedEvery     optional: (prefs) => minutes between looks at the server, normally 2
import { DEFAULT_SPEC, HOUR, cleanSpec, heldUntil, seriesKey } from "../shared/core.js";
import { describe } from "../shared/alerts.js";
import { Market, marketUrl, offerUrl } from "../shared/market.js";
import { alertMessage, doneText } from "../shared/messages.js";
import { Telegram, TelegramError, looksLikeToken } from "../shared/telegram.js";
import { t } from "../shared/words.js";
import { ApiProblem, cloudApi } from "../app/cloud.js";
import { DEFAULT_PREFS } from "../app/prefs.js";
import { LATEST, VERSION, isNewer } from "../app/version.js";
import { isSilent, moveAlerts, passOn, startLink } from "./connect.js";
import { Local } from "./local.js";

const SILENT = 10 * 60e3; // that long without an answer from its server, and a device goes on by itself
const TRIES = 4; // and at least that often in a row, because a device sleeps too
const RETRY = 5 * 60e3; // then it asks this often whether the server is back

/** Does Binance refuse the server, and should this device look at the rates for it? Version 2.2 always wanted that. */
const wantsHelp = (snap) => Boolean(snap?.cloud?.blind) && snap.cloud.blind.help !== false;

/** Nobody waits for these; a failure only gets logged. */
export const run = (promise) => promise.catch((e) => console.error(e));

export class Keeper {
  constructor(place) {
    this.place = place;
    this.store = place.store;
    this.local = new Local({ store: place.store, start: place.start, fetch: place.fetch, show: (entry, profile) => run(this.tell(entry, profile, true)) });
  }

  /** Has to be called once at the start. */
  async begin() {
    await this.place.ready;
    await this.plan();
    this.waitForLink();
  }

  async prefs() {
    return { ...DEFAULT_PREFS, ...this.place.prefs, ...(await this.store.get("prefs")).prefs };
  }

  // -------------------------------------------------------------- Checking

  async plan() {
    const { link, snap, lost } = await this.store.get(["link", "snap", "lost"]);
    const prefs = await this.prefs();
    await this.place.every(link && !wantsHelp(snap) && !lost ? this.pace(prefs) : prefs.every);
  }

  /** Minutes between looks at the server. */
  pace(prefs) {
    return this.place.linkedEvery?.(prefs) ?? 2;
  }

  /** `asked`: somebody wants to see the rate now, and not only what is due. Returns false if nobody answered. */
  async check(online = true, asked = false) {
    await this.place.ready;
    const { link, lost } = await this.store.get(["link", "lost"]);
    const answered = !link || lost?.alone ? await this.local.round(online, asked) : await this.follow(link, asked).then(() => this.found(lost), (e) => this.missed(e, online, lost));
    if (link && lost?.alone && !asked) await this.lookBack(link, lost);
    await this.showRate();
    if (online) await this.lookForUpdate();
    return answered;
  }

  /**
   * Gets the latest from the server. Binance does not answer every server. For one that is refused, this
   * device looks at the rates, as the ordinary visitor it is, and passes them on.
   */
  async follow(link, asked) {
    const { snap } = await this.store.get("snap");
    const due = asked || !(this.followed > Date.now() - this.pace(await this.prefs()) * 60e3 + 5e3);
    const latest = () => {
      this.followed = Date.now();
      return this.ask(link, "GET", "/state");
    };
    if (!wantsHelp(snap)) {
      const now = await (asked ? this.ask(link, "POST", "/check", {}).catch(latest) : latest()); // a server from version 2.0 has no /check
      if (!wantsHelp(now)) return;
    }
    const found = await this.help(link, asked);
    if (due || !found) await latest();
    else await this.show(found);
  }

  /** Looks up what the server wants to know. Returns what was found, or null if it no longer needs help. */
  async help(link, asked) {
    const { blind, rates, methods } = await this.ask(link, "GET", `/wanted${asked ? "?now" : ""}`);
    if (!blind) return null;
    const market = new Market({ fetch: this.place.fetch, budget: 40 });
    const found = [];
    for (const { id, spec } of rates) {
      const { offers, skipped } = (await market.offers(cleanSpec(spec)).catch(() => null)) ?? {};
      if (offers) found.push({ id, spec, offers, skipped });
    }
    if (rates.length && !found.length) throw new ApiProblem("binanceDown"); // refused here too, or offline
    const lists = {};
    for (const fiat of methods) lists[fiat] = await market.methods(fiat).catch(() => []);
    const parts = [found.slice(0, 10)];
    while (parts.length * 10 < found.length) parts.push(found.slice(parts.length * 10, parts.length * 10 + 10));
    for (const part of parts) {
      if (part.length || methods.length) await this.ask(link, "POST", "/rates", { rates: part.map(({ id, offers, skipped }) => ({ id, offers, skipped })), methods: lists });
    }
    return found;
  }

  /** Shows what this device just found, without loading everything from the server again. */
  async show(found) {
    const { snap } = await this.store.get("snap");
    const now = Date.now();
    for (const { spec, offers, skipped } of found) {
      for (const { view } of snap.watches.filter((w) => seriesKey(w.spec) === seriesKey(spec))) {
        const price = offers[0]?.price ?? null;
        Object.assign(view, { price, offers, skipped, checkedAt: now, error: null });
        if (price && view.day) Object.assign(view.day, price > view.day.hi && { hi: price, hiAt: now }, price < view.day.lo && { lo: price, loAt: now });
      }
    }
    await this.store.set({ snap });
  }

  // -------------------------------------------------------------- When the server is silent

  // It may have been deleted, or used up its free plan. Then nobody should wait for alerts that never come,
  // so this device goes on by itself with the same ones, and goes back as soon as the server answers.
  // `lost` is { since, times } at first and { alone, tried, before } later, with what the server knew last.

  async found(lost) {
    if (lost) {
      await this.store.remove("lost");
      await this.plan();
    }
    return true;
  }

  async missed(problem, online, lost) {
    if (!isSilent(problem)) {
      if (!problem.code) console.error(problem);
      await this.found(lost); // the server did answer, only not what we wanted to hear
      return false;
    }
    if (!online) return false;
    const now = Date.now();
    const { since, times } = { since: lost?.since ?? now, times: (lost?.times ?? 0) + 1 };
    const { snap } = await this.store.get("snap");
    if (snap && times >= TRIES && now - since >= SILENT && (await this.binanceAnswers(snap))) return this.goAlone(snap, now);
    await this.store.set({ lost: { since, times } });
    if (!lost) await this.plan();
    return false;
  }

  /** If Binance does not answer either, it is the internet connection, and nobody's fault. */
  binanceAnswers({ watches }) {
    const { spec } = watches.find((w) => !w.paused) ?? watches[0] ?? { spec: DEFAULT_SPEC };
    return new Market({ fetch: this.place.fetch }).offers(cleanSpec(spec)).then(() => true, (e) => e.message.startsWith("http"));
  }

  async goAlone(snap, now) {
    const { warned = 0 } = await this.store.get("warned");
    await this.local.replace(snap);
    await this.store.set({ lost: { alone: true, tried: now, before: { me: snap.me, watches: snap.watches.map(({ view, ...w }) => w) } }, warned: now });
    // Once a day is enough for a server that comes and goes.
    await this.local.say({ t: now, kind: "alone", loud: warned < now - 24 * HOUR });
    return this.local.round(true, true);
  }

  /** Is the server back? Then it learns what was changed here in the meantime. */
  async lookBack(link, lost) {
    if (lost.tried > Date.now() - RETRY) return;
    try {
      const cloud = cloudApi(link.url, `Bearer ${link.token}`);
      const theirs = await cloud("GET", "/state");
      const mine = await this.local.api("GET", "/state");
      await passOn(cloud, lost.before, mine, theirs);
      // Does everything work again, saving included?
      await this.follow(link).catch((e) => {
        if (isSilent(e) || !e.code) throw e;
      });
      await this.found(lost);
      await this.tell({ t: Date.now(), kind: "together", loud: false }, mine.me, false);
    } catch (e) {
      if (e.code === "signIn") return this.unlink();
      if (!e.code) console.error(e);
      await this.store.set({ lost: { ...lost, tried: Date.now() } });
    }
  }

  /** Once a day. Nothing updates this app by itself, so people should hear about a new version. */
  async lookForUpdate() {
    const { asked = 0, latest } = (await this.store.get("version")).version ?? {};
    if (asked > Date.now() - 24 * HOUR) return;
    const found = await this.place.fetch(LATEST, { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    const version = isNewer(found?.version, VERSION) ? found.version : null;
    await this.store.set({ version: { asked: Date.now(), latest: version } });
    if (!version || version === latest) return;
    const { lang } = (await this.state()).me;
    await this.place.notify({
      id: "quiet|update", loud: false, calm: true, call: false, title: t(lang, "alertUpdate", { version }), lines: [t(lang, "lineUpdate")], url: null, buttons: [], prefs: await this.prefs(),
    });
  }

  async ask(link, method, path, body) {
    let answer;
    try {
      answer = await cloudApi(link.url, `Bearer ${link.token}`)(method, path, body);
    } catch (e) {
      if (e.code !== "signIn") throw e;
      await this.unlink(); // signed out elsewhere: go on without the server
      return this.local.api(method, path, body);
    }
    if (answer.watches) await this.arrived(answer);
    return answer;
  }

  /** The server's latest. Shows what is new since the last time. */
  async arrived(snap) {
    const { told = snap.now, snap: before } = await this.store.get(["told", "snap"]);
    await this.store.set({ snap, told: Math.max(told, snap.feed[0]?.t ?? 0) });
    if (wantsHelp(before) !== wantsHelp(snap)) await this.plan();
    const { popups } = await this.prefs();
    const fresh = snap.feed.filter((e) => e.t > told && !e.hush && (popups || (this.place.quietAlways && !e.loud))).slice(0, 3);
    for (const entry of fresh.reverse()) run(this.tell(entry, snap.me, false));
  }

  /** What the screens would show right now. */
  async state() {
    const { link, snap, lost } = await this.store.get(["link", "snap", "lost"]);
    return link && !lost?.alone ? (snap ?? { watches: [], feed: [], seen: 0, me: this.place.start }) : this.local.api("GET", "/state");
  }

  async showRate() {
    const { watches, feed, seen, me } = await this.state();
    await this.place.showRate({ watch: watches.find((w) => !w.paused), unread: feed.filter((e) => e.t > seen).length, me, prefs: await this.prefs() });
  }

  // -------------------------------------------------------------- Showing updates

  async tell(entry, profile, alone) {
    const { lang, zone } = profile;
    const calm = !entry.loud || Boolean(heldUntil(profile, entry, Date.now()));
    const { title, lines, offer } = describe(lang, zone, entry);
    const buttons = entry.pair ? this.buttons(entry, lang) : [];
    await this.place.notify({
      id: [entry.loud ? "loud" : "quiet", entry.watch ?? 0, entry.t, ...buttons.map((b) => b.key)].join("|"),
      loud: entry.loud,
      calm,
      call: Boolean(entry.call) && !calm, // rings until someone looks
      title,
      lines: [...lines, ...offer],
      url: entry.offer ? offerUrl(entry.offer) : null,
      buttons,
      prefs: await this.prefs(),
    });
    if (alone && entry.loud) await this.sendToTelegram(entry, profile, calm);
  }

  /** Two, because Chrome has no room for more. */
  buttons({ pair }, lang) {
    return [
      { key: "market", title: t(lang, "btnMarket"), url: marketUrl(pair) },
      pair.when === "ready" ? { key: "done", title: doneText(lang, pair) } : { key: "snooze", title: t(lang, "btnSnooze") },
    ];
  }

  async entryOf(id) {
    const [, watch, time] = id.split("|").map(Number);
    return (await this.state()).feed.find((e) => e.t === time && (e.watch ?? 0) === watch);
  }

  /** Someone clicked a notification. */
  async click(id) {
    if (id === "quiet|update") return this.place.openApp("settings");
    const entry = await this.entryOf(id);
    if (entry?.offer) this.place.open(offerUrl(entry.offer));
    else this.place.openApp("updates");
  }

  /** Someone pressed one of its buttons. Returns what to say about it, if anything. */
  async press(id, key) {
    const entry = await this.entryOf(id);
    if (!entry) return null;
    const { lang } = (await this.state()).me;
    if (key === "market") {
      this.place.open(marketUrl(entry.pair));
      return null;
    }
    if (key === "done") {
      await this.api("POST", "/watch/done", { id: entry.watch });
      return t(lang, entry.pair.side === "SELL" ? "botRestSell" : "botRestBuy");
    }
    await this.api("POST", "/watch/snooze", { id: entry.watch, ms: HOUR });
    return t(lang, "botSnoozed");
  }

  /** Only without a server: the user's own bot, for as long as this device checks. */
  async sendToTelegram(entry, profile, calm) {
    const { telegram } = await this.store.get("telegram");
    if (!telegram) return;
    const failed = await this.bot(telegram.token)
      .call("sendMessage", { chat_id: telegram.chatId, disable_notification: calm, ...alertMessage(profile, entry, null) })
      .then(() => false, () => true);
    if (failed !== Boolean(telegram.failed)) await this.store.set({ telegram: { ...telegram, failed } });
  }

  bot(token) {
    return new Telegram(token, { fetch: this.place.fetch });
  }

  // -------------------------------------------------------------- Connecting

  /** Waits until the user has confirmed in Telegram. Picked up again if we get stopped meanwhile. */
  waitForLink() {
    this.waiting ??= (async () => {
      for (;;) {
        const { pending } = await this.store.get("pending");
        if (!pending) return;
        if (Date.now() > pending.until) return this.store.remove("pending");
        const { token } = await cloudApi(pending.url)("GET", `/link?code=${pending.code}`).catch(() => ({}));
        if (token) return this.linked(pending, token);
        await new Promise((r) => setTimeout(r, 2000));
      }
    })()
      .catch((e) => console.error(e))
      .finally(() => (this.waiting = null));
  }

  async linked({ url, bot: name }, token) {
    await this.store.remove(["pending", "lost"]);
    const snap = await moveAlerts(cloudApi(url, `Bearer ${token}`), await this.local.api("GET", "/state"));
    await this.store.set({ link: { url, bot: name, token }, snap, told: snap.now });
    await this.plan();
    await this.showRate();
  }

  /** Back to checking on this device, with the same alerts as before. */
  async unlink() {
    const { snap, lost } = await this.store.get(["snap", "lost"]);
    await this.store.remove(["link", "snap", "told", "lost"]);
    if (snap && !lost?.alone) await this.local.replace(snap); // alone, it already has them, with the latest changes
    await this.plan();
  }

  // -------------------------------------------------------------- Requests from the screens

  async api(method, path, body) {
    await this.place.ready;
    if (this[path]) return (await this[path](body ?? {})) ?? { ok: true };
    const { link, snap, lost } = await this.store.get(["link", "snap", "lost"]);
    // These two need Binance. If the server is refused there, this device asks itself.
    const own = !link || lost?.alone || (snap?.cloud?.blind && /^\/(preview|methods)\b/.test(path));
    let answer = await (own ? this.local.api(method, path, body) : this.ask(link, method, path, body));
    if (lost?.alone && answer?.watches) answer = { ...answer, alone: true };
    // A new or changed alert should not have to wait for its first rate.
    const old = (w) => !w.paused && !(w.view.checkedAt > Date.now() - 6 * 60e3);
    if (link && method === "POST" && answer?.cloud?.blind && answer.watches?.some(old)) {
      const shown = await this.help(link).then(() => this.ask(link, "GET", "/state")).catch(() => null);
      if (shown) answer = { ...answer, ...shown };
    }
    if (method === "POST") await this.showRate();
    return answer;
  }

  /** The same, but problems come back as { error, field } in words the screens know. */
  async answer(method, path, body) {
    try {
      return { answer: await this.api(method, path, body) };
    } catch (e) {
      const code = e instanceof TelegramError ? (e.code === 401 || e.code === 404 ? "badToken" : "telegramDown") : e.code;
      if (typeof code !== "string") console.error(e);
      return { error: typeof code === "string" ? code : "broken", field: e.field };
    }
  }

  // Things only a device can do.

  async "/check"({ online }) {
    await this.check(online, true);
  }

  async "/prefs"() {
    await this.plan();
    await this.showRate();
  }

  async "/connect"({ address }) {
    const pending = await startLink(address, Date.now());
    await this.store.set({ pending });
    this.waitForLink();
    this.place.open(`https://t.me/${pending.bot}?start=link_${pending.code}`);
  }

  "/connect/stop"() {
    return this.store.remove("pending");
  }

  async "/disconnect"() {
    const { link } = await this.store.get("link");
    if (link) await cloudApi(link.url, `Bearer ${link.token}`)("POST", "/logout", {}).catch(() => {});
    await this.unlink();
    await this.check();
  }

  async "/telegram"({ token }) {
    if (!token) return this.store.remove("telegram");
    if (!looksLikeToken(token)) throw new ApiProblem("badToken");
    const updates = await this.bot(token).call("getUpdates", { allowed_updates: ["message"] });
    const chat = updates.map((u) => u.message?.chat).findLast((c) => c?.type === "private");
    if (!chat) throw new ApiProblem("noMessage");
    await this.store.set({ telegram: { token, chatId: chat.id, name: chat.first_name || chat.username || "you" } });
  }
}
