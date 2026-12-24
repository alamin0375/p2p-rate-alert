// The Alerts screen.
import { MAX_WATCHES } from "../shared/core.js";
import { amountText, fmtRate, ruleTexts, watchTitle } from "../shared/alerts.js";
import { button, round, toggle } from "./controls.js";
import { h } from "./dom.js";
import { edit } from "./editor.js";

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
  const { spec, view, paused, waiting } = watch;
  const sell = spec.side === "SELL";
  const begin = () => {
    app.selected = watch.id;
    app.asking = true;
    app.go("home");
  };
  const share = async () => {
    const answer = await app.send("/watch/share", { id: watch.id });
    if (answer) app.host.share ? app.host.share(answer.url, app.t("shareText")) : app.copy(answer.url);
  };
  return h(
    "section",
    { class: `card watch ${paused || waiting ? "off" : ""}` },
    h("header", {}, h("h2", {}, watchTitle(app.lang, spec), h("small", {}, about(app, spec))), h("p", { class: "value" }, view.price ? fmtRate(view.price) : "–")),
    h("ul", { class: "rules" }, ruleTexts(app.lang, spec, view.price).map((text) => h("li", {}, text))),
    spec.when === "ready" &&
      !paused &&
      h("div", { class: "row" }, waiting ? button(app.t(sell ? "gotPaid" : "wantToBuy"), begin, { kind: "primary" }) : button(app.t(sell ? "sold" : "bought"), () => app.done(watch), { kind: "outline" })),
    h(
      "footer",
      {},
      toggle(app.t(paused ? "isPaused" : waiting ? (sell ? "waitingSell" : "waitingBuy") : "isOn"), !paused, (on) => app.send("/watch/pause", { id: watch.id, paused: !on })),
      app.dayAndNight && round("share", app.t("shareAlert"), share),
      button(app.t("edit"), () => edit(app, watch), { kind: "outline", lead: "edit" }),
    ),
  );
}

/** "bKash, Nagad · 500 USDT · 90%+" */
function about(app, spec) {
  const parts = [spec.payTypes.map((p) => p.name).join(", ") || app.t("anyPayment")];
  if (spec.amount) parts.push(amountText(spec));
  parts.push(app.t(spec.unverified ? "everyoneShort" : "verifiedShort"));
  return parts.join(" · ");
}
