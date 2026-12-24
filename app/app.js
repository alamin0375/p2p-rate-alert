// The app shell: menu, header, and keeping the screens up to date.
// The same screens run in the extension, in Telegram and in any browser. What differs
// between them is in `host`:
//   kind       "extension", "android", "telegram" or "web"
//   api        (method, path, body) => Promise of the answer
//   prefs      look and sound of this device, saved with savePrefs(patch)
//   openUrl    opens a link the way this place wants it
//   onChange   optional: calls back when something changed in the background
import { h, icon } from "./dom.js";
import { button, round } from "./controls.js";
import { applyLook, isDark } from "./look.js";
import { raw, rich, say } from "./texts.js";
import { fmtMoney, fmtRate, fmtSpan } from "../shared/alerts.js";
import { t } from "../shared/words.js";
import { home } from "./home.js";
import { alerts } from "./alerts.js";
import { updates } from "./updates.js";
import { settings } from "./settings.js";

const SCREENS = { home, alerts, updates, settings };
const NAV = { home: "rates", alerts: "alerts", updates: "updates", settings: "settings" };
const REFRESH = 30e3;
const OLD_HELP = 10 * 60e3; // a refused server had no rates from any device for this long
const OLD = 90e3; // when someone opens the app, a rate older than this is looked up again

export class App {
  constructor(host) {
    this.host = host;
    this.snap = null;
    this.problem = null;
    this.range = "day"; // chart
    this.editor = null; // the open alert form, kept while it is open so nothing typed gets lost
    this.form = null; // the same for the small form in the green card: { id, waiting, parts }
    this.checking = false; // is it asking Binance right now?
    this.brands = {};
    this.main = h("main", { tabIndex: -1 });
    this.toasts = h("div", { class: "toasts", role: "status" });
    this.root = h("div", { class: `app ${host.kind}` });
    document.body.append(this.root, this.toasts);
    applyLook(host.prefs);

    this.tab = this.tabFromAddress();
    addEventListener("hashchange", () => this.go(this.tabFromAddress()));
    document.addEventListener("visibilitychange", () => !document.hidden && this.open());
    setInterval(() => !document.hidden && this.refresh(), REFRESH);
    setInterval(() => this.showChecked(), 5000);
    host.onChange?.(() => this.refresh());
  }

  tabFromAddress() {
    const name = location.hash.slice(1);
    return name in SCREENS ? name : "home";
  }

  // ---------------------------------------------------------------- Texts and state

  get lang() {
    return this.snap?.me.lang ?? (navigator.language.startsWith("bn") ? "bn" : "en");
  }
  get zone() {
    return this.snap.me.zone;
  }
  get watch() {
    return this.snap.watches.find((w) => w.id === this.selected) ?? this.snap.watches[0];
  }
  /** Do alerts keep running when this device is off? */
  get dayAndNight() {
    return Boolean(this.snap?.cloud);
  }
  /** Does Binance refuse the server, so that phones and browsers have to look at the rates for it? */
  get helped() {
    return Boolean(this.snap?.cloud?.blind);
  }
  get unread() {
    return this.snap?.feed.filter((e) => e.t > this.snap.seen).length ?? 0;
  }

  t(key, vars) {
    return say(this.lang, this.variant(key), vars);
  }
  rich(key, vars) {
    return rich(this.lang, this.variant(key), vars);
  }
  /** The phone app has its own words for a few things, like "this phone" instead of "this computer". */
  variant(key) {
    return this.host.kind === "android" && raw("en", `${key}_phone`) !== `${key}_phone` ? `${key}_phone` : key;
  }
  /** The same for texts that messages use too, see shared/words.js. */
  say(key, vars) {
    return t(this.lang, key, vars);
  }
  /** What to tell people when something did not work. */
  explain(error) {
    const key = `error_${error?.code}`;
    return this.t(raw(this.lang, key) === key ? "error_broken" : key);
  }

  /** Why an offer does not count. */
  why(spec, { why, orders, finish, max }) {
    return this.t(`skip_${why}`, { orders: fmtMoney(orders), minOrders: fmtMoney(spec.minOrders), finish: Number(finish.toFixed(1)), minFinish: spec.minFinish, max: fmtMoney(max), fiat: spec.fiat });
  }

  async refresh() {
    try {
      this.adopt(await this.host.api("GET", "/state"));
      this.problem = null;
    } catch (e) {
      this.problem = e;
      if (["signIn", "gone", "waiting", "blocked"].includes(e.code)) this.snap = null;
    }
    this.render();
  }

  /** Do alerts reach them right now, wherever they are? */
  get running() {
    return this.dayAndNight && (!this.helped || this.snap.cloud.blind.fed > Date.now() - OLD_HELP);
  }

  /** Someone opens the app, so show the rate of this moment. While an alert rests, the last look can be minutes ago. */
  async open() {
    await this.refresh();
    const { paused, view } = (this.snap && this.watch) || {};
    if (!paused && view?.checkedAt < Date.now() - OLD) await this.checkNow();
  }

  adopt(answer) {
    if (answer?.watches) this.snap = answer;
    document.documentElement.lang = this.lang;
  }

  /** Changes something and shows the result. Returns the answer, or null after telling what went wrong. */
  async send(path, body = {}) {
    try {
      const answer = await this.host.api("POST", path, body);
      this.adopt(answer);
      this.render(true);
      return answer;
    } catch (e) {
      this.toast(this.explain(e), "warn");
      return null;
    }
  }

  /** Sold, or bought: this alert rests until the next time. */
  async done({ id, spec }) {
    const ok = await this.send("/watch/done", { id });
    if (ok) this.toast(this.t(spec.side === "SELL" ? "restSell" : "restBuy"), "", { text: this.t("undo"), run: () => this.send("/watch/ready", { id }) });
  }

  // ---------------------------------------------------------------- Drawing

  go(tab) {
    if (tab !== "alerts") this.editor = null;
    if (tab !== "home") this.form = null;
    if (tab !== this.tab) this.main.scrollTop = 0;
    this.tab = tab;
    if (location.hash.slice(1) !== tab) history.replaceState(null, "", `#${tab}`);
    this.render(true);
  }

  /** Redraws, but never under someone's fingers unless they asked for it. */
  render(asked = false) {
    const busy = this.main.contains(document.activeElement) && document.activeElement.matches("input, select, textarea");
    if (!asked && (busy || this.main.querySelector(".chart:hover"))) return;
    const scroll = this.main.scrollTop;
    const screen = this.snap ? SCREENS[this.tab](this) : this.waiting();
    this.main.replaceChildren(...[this.snap && this.problem && this.banner(this.explain(this.problem)), screen].flat().filter(Boolean));
    // Without a way in there is nothing the menu could show.
    const shut = !this.snap && this.problem;
    this.root.classList.toggle("shut", Boolean(shut));
    const page = h("div", { class: "page" }, this.top(shut), this.main);
    this.root.replaceChildren(...(shut ? [page] : [this.side(), page, this.bottom()]));
    this.main.scrollTop = scroll;
    this.showChecked();
    this.showChecking();
    this.showTitle();
    this.host.drawn?.(this);
  }

  /** The rate in the browser's tab, readable without switching to it. */
  showTitle() {
    const { spec, view } = (this.snap && this.watch) || {};
    document.title = view?.price ? `${fmtRate(view.price)} ${spec.fiat} · P2P Rate Alert` : "P2P Rate Alert";
  }

  banner(text) {
    return h("p", { class: "banner", role: "alert" }, icon("warn"), h("span", {}, text));
  }

  waiting() {
    if (!this.problem) return h("p", { class: "loading" }, this.t("loading"));
    if (this.host.signedOut && this.problem.code === "signIn") return this.host.signedOut(this);
    return h("div", { class: "empty" }, icon("warn"), h("h1", {}, this.t("sorry")), h("p", {}, this.explain(this.problem)), button(this.t("tryAgain"), () => this.refresh(), { lead: "refresh" }));
  }

  navItem(tab) {
    const current = this.tab === tab;
    return h(
      "a",
      { href: `#${tab}`, class: "item", "aria-current": current ? "page" : null, onclick: () => tab === "alerts" && (this.editor = null, current && this.render(true)) },
      icon(NAV[tab]),
      h("span", {}, this.t(`nav_${tab}`)),
      tab === "updates" && this.unread > 0 && h("i", { class: "count" }, Math.min(this.unread, 99)),
    );
  }

  /** Always the same element in each place, because a new picture would flicker with every redraw. */
  brand(place) {
    return (this.brands[place] ??= h("a", { class: "brand", href: "#home" }, h("img", { src: this.host.logo, alt: "", width: 26, height: 26 }), h("b", {}, "P2P Rate Alert")));
  }

  side() {
    return h(
      "aside",
      { class: "side" },
      this.brand("side"),
      h("nav", {}, h("h2", {}, this.t("menuMain")), ["home", "alerts", "updates"].map((x) => this.navItem(x)), h("h2", {}, this.t("menuOther")), this.navItem("settings")),
    );
  }

  bottom() {
    return h("nav", { class: "tabs", "aria-label": this.t("menuMain") }, Object.keys(SCREENS).map((x) => this.navItem(x)));
  }

  top(shut) {
    const name = this.snap?.me.name;
    const flip = () => {
      this.savePrefs({ theme: isDark() ? "light" : "dark" });
      this.render(true);
    };
    const theme = round(isDark() ? "sun" : "moon", this.t("theme"), flip);
    if (shut) return h("header", { class: "top" }, this.brand("top"), h("div", { class: "tools" }, theme));
    return h(
      "header",
      { class: "top" },
      this.brand("top"),
      h("div", { class: "hello" }, h("b", {}, name ? this.t("hello", { name }) : this.t("helloPlain")), h("p", {}, h("i", { class: `live ${this.running ? "on" : ""}` }), this.t(this.helped ? "modeHelped" : this.dayAndNight ? "modeCloud" : "modeLocal"))),
      h(
        "div",
        { class: "tools" },
        this.host.expand && round("expand", this.t("expand"), this.host.expand),
        theme,
        round("refresh", this.t("refresh"), () => this.checkNow(), { kind: "again" }),
        round("bell", this.unread ? this.t("unread", { n: this.unread }) : this.t("nav_updates"), () => this.go("updates"), { dot: this.unread > 0 }),
        name && h("span", { class: "face", "aria-hidden": "true" }, [...name][0].toUpperCase()),
      ),
    );
  }

  /** Asks Binance right now, also for alerts that rest. */
  async checkNow() {
    if (this.checking) return;
    this.checking = true;
    this.showChecking();
    await this.host.api("POST", "/check", { online: navigator.onLine }).catch(() => {}); // refresh() finds out what is wrong
    this.checking = false;
    await this.refresh();
    this.showChecking();
  }

  /** The arrow turns while it asks. */
  showChecking() {
    const el = this.root.querySelector(".again");
    if (!el) return;
    el.classList.toggle("spin", this.checking);
    el.disabled = this.checking;
  }

  closeForm() {
    this.form = null;
    this.render(true);
  }

  showChecked() {
    const el = this.main.querySelector("[data-checked]");
    if (!el || !this.snap || !this.watch) return;
    const at = this.watch.view.checkedAt;
    const ms = Date.now() - at;
    el.textContent = !at ? this.t("notChecked") : ms < 60e3 ? this.t("checkedNow") : this.t("checked", { time: fmtSpan(this.lang, ms) });
  }

  toast(text, kind = "", action) {
    const el = h("div", { class: `toast ${kind}` }, h("span", {}, text), action && button(action.text, () => (el.remove(), action.run()), { kind: "small" }));
    this.toasts.replaceChildren(el);
    setTimeout(() => el.remove(), action || kind === "warn" ? 8000 : 4000);
  }

  savePrefs(patch) {
    this.host.prefs = { ...this.host.prefs, ...patch };
    this.host.savePrefs(patch);
    applyLook(this.host.prefs);
  }

  async copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      this.toast(this.t("copied"));
    } catch {
      this.toast(text);
    }
  }
}
