// The Alerts screen: the list, and the form to change one.
import { COINS, DEFAULT_SPEC, HOUR, MAX_WATCHES, auto } from "../shared/core.js";
import { fmtGap, fmtRate, fmtSpan, ruleTexts, targetFrom, watchTitle } from "../shared/alerts.js";
import { button, card, choice, field, number, round, select, toggle } from "./controls.js";
import { h, icon } from "./dom.js";
import { why } from "./home.js";

export function alerts(app) {
  if (app.editor) return app.editor.el;
  const { watches } = app.snap;
  const full = watches.length >= MAX_WATCHES;
  return [
    h(
      "div",
      { class: "title" },
      h("div", {}, h("h1", {}, app.t("myAlerts")), h("p", {}, app.t(full ? "alertsFull" : "alertsHint", { max: MAX_WATCHES }))),
      button(app.t("newAlert"), () => edit(app, null), { kind: "primary", lead: "plus", disabled: full }),
    ),
    h("div", { class: "cards" }, watches.map((w) => item(app, w))),
  ];
}

function item(app, watch) {
  const { spec, view, paused } = watch;
  const share = async () => {
    const answer = await app.send("/watch/share", { id: watch.id });
    if (answer) app.host.share ? app.host.share(answer.url, app.t("shareText")) : app.copy(answer.url);
  };
  return h(
    "section",
    { class: `card watch ${paused ? "off" : ""}` },
    h("header", {}, h("h2", {}, watchTitle(app.lang, spec), h("small", {}, about(app, spec))), h("p", { class: "value" }, view.price ? fmtRate(view.price) : "–")),
    h("ul", { class: "rules" }, ruleTexts(app.lang, spec, view.price).map((text) => h("li", {}, text))),
    h(
      "footer",
      {},
      toggle(app.t(paused ? "isPaused" : "isOn"), !paused, (on) => app.send("/watch/pause", { id: watch.id, paused: !on })),
      app.dayAndNight && round("share", app.t("shareAlert"), share),
      button(app.t("edit"), () => edit(app, watch), { kind: "outline", lead: "edit" }),
    ),
  );
}

/** "bKash, Nagad · 500 USDT · 90%+" */
function about(app, spec) {
  const parts = [spec.payTypes.map((p) => p.name).join(", ") || app.t("anyPayment")];
  if (spec.amount) parts.push(`${fmtRate(spec.amount).replace(/\.00$/, "")} ${spec.unit === "asset" ? spec.asset : spec.fiat}`);
  if (spec.merchantOnly) parts.push(app.t("merchantsOnly"));
  return parts.join(" · ");
}

// ---------------------------------------------------------------- The form

/** Opens the form for an alert, or for a new one. `focus` names a field to start in. */
export function edit(app, watch, focus) {
  const start = watch?.spec ?? { ...structuredClone(app.watch?.spec ?? { ...DEFAULT_SPEC, fiat: app.host.fiat ?? DEFAULT_SPEC.fiat }), name: "" };
  if (!watch) start.rules = structuredClone(DEFAULT_SPEC.rules);
  app.editor = new Editor(app, watch, structuredClone(start));
  app.go("alerts");
  app.main.scrollTop = 0;
  if (focus) app.editor.point(focus);
}

const currencies = (lang) => {
  const names = new Intl.DisplayNames(lang, { type: "currency" });
  return Intl.supportedValuesOf("currency").map((c) => [c, `${c} – ${names.of(c)}`]);
};

class Editor {
  constructor(app, watch, spec) {
    Object.assign(this, { app, watch, spec, methods: null, query: "" });
    this.t = app.t.bind(app);
    this.look = h("div", { class: "look", role: "status" });
    this.pays = h("div", { class: "pays" });
    this.rules = h("div", { class: "rulecards" });
    this.traders = h("div", { class: "chips" });
    this.amount = h("div");
    this.drawAll();
    this.el = h(
      "form",
      { class: "editor", onsubmit: (e) => (e.preventDefault(), this.save()) },
      h("div", { class: "title" }, round("back", this.t("back"), () => this.close()), h("div", {}, h("h1", {}, this.t(watch ? "editAlert" : "newAlert")))),
      card(this.t("sectionTrade"), this.trade()),
      card(this.t("sectionTraders"), this.trust()),
      h("section", { class: "card" }, h("h2", {}, this.t("sectionWhen")), h("p", { class: "legend" }, icon("bell"), this.t(app.dayAndNight ? "loudMeansCloud" : "loudMeansLocal")), h("p", { class: "legend" }, icon("quiet"), this.t("quietMeans")), this.rules),
      card(null, field(this.t("name"), h("input", { type: "text", maxLength: 40, value: spec.name, placeholder: watchTitle(app.lang, { ...spec, name: "" }), oninput: (e) => (spec.name = e.target.value) }), this.t("nameHint"))),
      this.look,
      h("div", { class: "actions" }, h("button", { class: "btn primary", type: "submit" }, this.t("save")), button(this.t("cancel"), () => this.close(), { kind: "outline" }), watch && this.remove()),
    );
    this.loadMethods();
    this.check();
  }

  /** The current rate, as a base for the automatic sizes. */
  get price() {
    return this.best ?? this.watch?.view.price ?? this.spec.rules.target.rate ?? 100;
  }

  drawAll() {
    this.drawPays();
    this.drawRules();
    this.drawTraders();
    this.drawAmount();
  }

  changed() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(), 700);
  }

  // What to trade

  trade() {
    const { spec } = this;
    const names = { asset: [["USDT", "USDT"], ...COINS.filter((c) => c !== "USDT").map((c) => [c, c])], fiat: currencies(this.app.lang) };
    return [
      choice(this.t("side"), [["SELL", this.t("iSell")], ["BUY", this.t("iBuy")]], spec.side, (v) => ((spec.side = v), this.drawRules(), this.changed()), "wide"),
      h(
        "div",
        { class: "grid" },
        field(this.t("coin"), select(names.asset, spec.asset, (v) => ((spec.asset = v), this.drawAmount(), this.changed()))),
        field(this.t("currency"), select(names.fiat, spec.fiat, (v) => ((spec.fiat = v), (spec.payTypes = []), this.drawAmount(), this.drawRules(), this.loadMethods(), this.changed()))),
      ),
      this.amount,
      h("div", { class: "field" }, h("span", { class: "name" }, this.t("payment")), this.pays),
    ];
  }

  drawAmount() {
    const { spec } = this;
    this.amount.replaceChildren(
      field(
        this.t("amount"),
        h("span", { class: "pair" }, number("amount", spec.amount, (v) => ((spec.amount = v), this.changed()), { placeholder: this.t("anyAmount") }), select([["asset", spec.asset], ["fiat", spec.fiat]], spec.unit, (v) => ((spec.unit = v), this.changed()), { "aria-label": this.t("amountIn") })),
        this.t("amountHint"),
      ),
    );
  }

  async loadMethods() {
    const { fiat } = this.spec;
    this.methods = null;
    this.drawPays();
    const list = await this.app.host.api("GET", `/methods?fiat=${fiat}`).catch(() => []);
    if (fiat !== this.spec.fiat) return; // changed again meanwhile
    this.methods = list;
    this.drawPays();
  }

  drawPays() {
    const { spec, methods, query } = this;
    const chosen = new Set(spec.payTypes.map((p) => p.id));
    const flip = (m) => {
      spec.payTypes = chosen.has(m.id) ? spec.payTypes.filter((p) => p.id !== m.id) : [...spec.payTypes, m];
      this.drawPays();
      this.changed();
    };
    const all = methods ?? spec.payTypes;
    const wanted = query.toLowerCase();
    const shown = wanted ? all.filter((m) => m.name.toLowerCase().includes(wanted)).slice(0, 24) : [...spec.payTypes, ...all.filter((m) => !chosen.has(m.id)).slice(0, 10)];
    const chips = h("div", { class: "chips" }, shown.map((m) => h("button", { type: "button", class: "chipbtn", "aria-pressed": String(chosen.has(m.id)), onclick: () => flip(m) }, m.name)));
    const search = methods?.length > 10 && h("input", { type: "search", class: "search", placeholder: this.t("findPayment"), "aria-label": this.t("findPayment"), value: query, oninput: (e) => ((this.query = e.target.value), this.drawPays()) });
    const typing = document.activeElement?.classList.contains("search");
    this.pays.replaceChildren(...[search, chips, h("small", {}, methods === null ? this.t("loading") : methods.length ? this.t(chosen.size ? "paymentSome" : "paymentAny") : this.t("paymentNone"))].filter(Boolean));
    if (typing && search) {
      search.focus();
      search.setSelectionRange(query.length, query.length);
    }
  }

  // Which traders count

  trust() {
    const { spec } = this;
    return [
      h(
        "div",
        { class: "grid" },
        field(this.t("minFinish"), number("minFinish", spec.minFinish, (v) => ((spec.minFinish = v), this.changed()), { unit: "%" }), this.t("minFinishHint")),
        field(this.t("minOrders"), number("minOrders", spec.minOrders, (v) => ((spec.minOrders = v), this.changed())), this.t("minOrdersHint")),
      ),
      toggle(this.t("merchantOnly"), spec.merchantOnly, (v) => ((spec.merchantOnly = v), this.changed()), this.t("merchantOnlyHint")),
      this.traders,
    ];
  }

  drawTraders() {
    const { spec } = this;
    this.traders.replaceChildren(
      ...(spec.blocked.length ? [h("span", { class: "name" }, this.t("blocked"))] : []),
      ...spec.blocked.map((name) =>
        h("button", { type: "button", class: "chipbtn", title: this.t("unblock", { name }), onclick: () => ((spec.blocked = spec.blocked.filter((n) => n !== name)), this.drawTraders(), this.changed()) }, name, icon("close")),
      ),
    );
  }

  // When to tell

  drawRules() {
    const { spec, price } = this;
    const { target, peak, drop, flat } = spec.rules;
    const way = spec.side === "SELL" ? "Sell" : "Buy";
    const unit = spec.fiat;
    const size = (what) => this.t("auto", { n: fmtGap(auto(what, price), price) });
    const from = h("small", {});
    const showFrom = () => {
      const valid = typeof target.rate === "number" && target.rate > 0 && (target.near === null || typeof target.near === "number");
      from.textContent = valid ? this.t("targetFrom", { from: fmtRate(targetFrom(spec)), target: fmtRate(target.rate) }) : "";
    };
    showFrom();
    const hours = [1, 2, 3, 4, 6, 8, 12].map((n) => [n, fmtSpan(this.app.lang, n * HOUR)]);
    this.rules.replaceChildren(
      this.rule("target", "target", target, this.t("ruleTargetName"), this.t(`ruleTargetHint${way}`), [
        field(this.t("targetRate"), number("target", target.rate, (v) => ((target.rate = v), showFrom()), { unit, placeholder: this.best ? fmtRate(this.best) : "" })),
        field(this.t("targetNear"), number("near", target.near, (v) => ((target.near = v), showFrom()), { unit, placeholder: size("near") })),
        from,
      ]),
      this.rule("peak", spec.side === "SELL" ? "rising" : "falling", peak, this.t(`rulePeakName${way}`), this.t(`rulePeakHint${way}`), [
        field(this.t("peakWindow"), select([[6, this.t("last6")], [24, this.t("last24")], [168, this.t("last168")], [720, this.t("last720")]], peak.hours, (v) => (peak.hours = v))),
        field(this.t("peakStep"), number("step", peak.step, (v) => (peak.step = v), { unit, placeholder: size("step") }), this.t("peakStepHint")),
      ]),
      this.rule("drop", spec.side === "SELL" ? "falling" : "rising", drop, this.t(`ruleDropName${way}`), this.t(`ruleDropHint${way}`), [field(this.t(`dropBy${way}`), number("by", drop.by, (v) => (drop.by = v), { unit, placeholder: size("drop") }))]),
      this.rule("flat", "flat", flat, this.t("ruleFlatName"), this.t("ruleFlatHint"), [
        field(this.t("flatHours"), select(hours, flat.hours, (v) => (flat.hours = v), { "data-field": "flatHours" })),
        field(this.t("flatBand"), number("band", flat.band, (v) => (flat.band = v), { unit, placeholder: size("band") }), this.t("flatBandHint")),
      ]),
    );
  }

  rule(id, name, rule, title, hint, fields) {
    return h(
      "section",
      { class: `rule ${rule.on ? "" : "off"}` },
      h("span", { class: "badge" }, icon(name)),
      toggle(title, rule.on, (on) => ((rule.on = on), this.drawRules(), on && id === "target" && this.point("target")), hint),
      rule.on && h("div", { class: "grid" }, fields),
      rule.on && choice(this.t("howLoud"), [[true, this.t("loud"), "bell"], [false, this.t("quiet"), "quiet"]], rule.loud, (v) => (rule.loud = v), "small"),
    );
  }

  // Trying the filters, saving, leaving

  async check() {
    const run = (this.run = (this.run ?? 0) + 1);
    this.look.classList.add("busy");
    let content;
    try {
      const { offers, skipped } = await this.app.host.api("POST", "/preview", { spec: this.spec });
      const [best] = offers;
      this.best = best?.price;
      content = best
        ? [h("span", {}, this.t("previewBest")), h("b", {}, `${fmtRate(best.price)} ${this.spec.fiat}`), h("span", {}, best.trader), skipped[0] && h("small", {}, this.t("previewSkipped", { rate: fmtRate(skipped[0].price), why: why(this.app, this.spec, skipped[0]) }))]
        : [icon("warn"), h("span", {}, this.t("previewNone"))];
    } catch (e) {
      content = [icon("warn"), h("span", {}, this.app.explain(e))];
    }
    if (run !== this.run) return; // a newer check is on its way
    this.look.classList.remove("busy");
    this.look.replaceChildren(...content.filter(Boolean));
  }

  /** Puts the cursor into a field that needs attention. */
  point(name) {
    const el = this.el.querySelector(`[data-field="${name}"]`);
    el?.scrollIntoView({ block: "center" });
    el?.focus();
    return el;
  }

  async save() {
    const { app, watch, spec } = this;
    this.el.querySelectorAll("[aria-invalid]").forEach((x) => x.removeAttribute("aria-invalid"));
    try {
      const answer = await app.host.api("POST", "/watch", { id: watch?.id, spec });
      app.adopt(answer);
      app.selected = answer.id;
      app.editor = null;
      app.go("home");
      app.toast(app.t("saved"));
    } catch (e) {
      app.toast(app.explain(e), "warn");
      if (e.field) this.point(e.field)?.setAttribute("aria-invalid", "true");
    }
  }

  close() {
    clearTimeout(this.timer);
    this.app.editor = null;
    this.app.render(true);
  }

  remove() {
    const { app, watch } = this;
    const el = h("span", { class: "sure" });
    const ask = () => el.replaceChildren(h("span", {}, this.t("deleteSure")), button(this.t("deleteYes"), () => ((app.editor = null), app.send("/watch/delete", { id: watch.id })), { kind: "danger" }), button(this.t("keep"), rest, { kind: "outline" }));
    const rest = () => el.replaceChildren(button(this.t("delete"), ask, { kind: "text bad", lead: "trash" }));
    rest();
    return el;
  }
}
