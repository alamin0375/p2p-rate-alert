// The Rates screen.
import { DOLLARS, auto } from "../shared/core.js";
import { alsoShown, amountText, fmtCoin, fmtGap, fmtMoney, fmtRate, fmtSpan, fmtTime, noRateText, partOfDay, partStart, rankText, watchTitle, worth } from "../shared/alerts.js";
import { marketUrl, offerUrl } from "../shared/market.js";
import { chartTable, dayChart, rateChart } from "./chart.js";
import { button, choice, link, number, pill, round } from "./controls.js";
import { h, icon } from "./dom.js";
import { edit } from "./editor.js";
import { outlook } from "./outlook.js";
import { acceptRisk } from "./risk.js";
import { isNew, welcome } from "./welcome.js";

export function home(app) {
  const { watch } = app;
  if (isNew(app)) return welcome(app);
  if (!watch) {
    return h("div", { class: "empty" }, icon("alerts"), h("h1", {}, app.t("noAlerts")), h("p", {}, app.t("noAlertsHint")), button(app.t("newAlert"), () => edit(app, null), { kind: "primary", lead: "plus" }));
  }
  const { spec, view } = watch;
  const title = watchTitle(app.lang, spec);
  const { watches } = app.snap;
  const needsHelp = app.helped && !watch.paused && !(view.checkedAt > Date.now() - 10 * 60e3);
  return [
    h(
      "div",
      { class: `title ${watches.length > 1 ? "many" : ""}` },
      h("div", {}, h("h1", {}, title), h("p", { "data-checked": "" })),
      watches.length > 1 &&
        pill(watches.map((w) => [w.id, watchTitle(app.lang, w.spec)]), watch.id, (id) => ((app.selected = id), app.render(true)), app.t("whichAlert")),
      round("filter", app.t("editFilters"), () => edit(app, watch)),
    ),
    app.snap.alone && app.banner(app.t("aloneBanner")),
    needsHelp ? app.banner(app.t("blindBanner")) : view.error && app.banner(app.t("binanceDown")),
    app.host.phone && permissions(app),
    h("div", { class: "home" }, hero(app, watch), extremes(app, watch), money(app, watch), history(app, watch), bestTime(app, watch), offers(app, watch)),
  ];
}

/** On a phone, alerts only arrive if the person allows it. */
function permissions(app) {
  const { notifications, battery } = app.host.phone.state();
  const missing = !notifications ? "needNotifications" : !battery && app.host.prefs.background && (!app.dayAndNight || app.helped) ? "needBattery" : null;
  if (!missing) return null;
  return h("div", { class: "banner ask" }, icon("bell"), h("span", {}, app.t(missing)), button(app.t("allow"), () => app.host.phone.fix(missing === "needBattery" ? "battery" : "notifications"), { kind: "small primary" }));
}

// ---------------------------------------------------------------- Best rate and target

function hero(app, watch) {
  const { spec, view, paused, snooze, waiting } = watch;
  const sell = spec.side === "SELL";
  const rate = view.price ? fmtRate(view.price) : "–";
  const other = view.price && alsoShown(view.skipped);
  const form = app.form?.id === watch.id && app.form.waiting === Boolean(waiting) && app.form.parts;
  return h(
    "section",
    { class: "hero" },
    h("header", {}, h("span", {}, app.t(sell ? "heroSell" : "heroBuy")), icon(sell ? "rising" : "falling")),
    h("p", { class: "big", style: `--chars: ${Math.max(rate.length, 6)}` }, rate, " ", h("small", {}, spec.fiat)),
    view.rank && h("p", { class: "rank" }, rankText(app.lang, view.rank)),
    other && h("p", { class: "rank" }, app.t("alsoShown", { rate: fmtRate(other.price), why: app.why(spec, other) })),
    !view.price && view.checkedAt && h("p", {}, noRateText(app.lang, spec, view.skipped)),
    paused
      ? h("div", { class: "goalrow" }, h("p", {}, app.t("isPaused")), button(app.t("resume"), () => app.send("/watch/pause", { id: watch.id, paused: false }), { kind: "ghost" }))
      : waiting
        ? form || resting(app, watch)
        : [form || goal(app, watch), spec.when === "ready" && busy(app, watch)],
    snooze > 0 &&
      h("div", { class: "goalrow" }, h("p", {}, app.t("snoozed", { time: fmtTime(app.lang, app.zone, snooze, Date.now()) })), button(app.t("wake"), () => app.send("/watch/snooze", { id: watch.id, ms: 0 }), { kind: "ghost" })),
  );
}

/** What is known about this alert now. A form can be open for longer than that. */
const latest = (app, { id }) => app.snap.watches.find((w) => w.id === id);
const prospects = (app, watch) => {
  const { spec, view } = latest(app, watch);
  return { spec, price: view.price, week: view.chart.week };
};

/** Sends what a form in the green card says and closes it, unless something went wrong. */
async function submit(app, path, body, done) {
  const { form } = app;
  app.form = null;
  if (await app.send(path, body)) app.toast(done);
  else app.form = form;
}

/** An alert that only runs after a payment, or while they want to buy: right now there is nothing to do. */
function resting(app, watch) {
  const { spec } = watch;
  const sell = spec.side === "SELL";
  const unit = sell ? "asset" : spec.unit; // people get paid in coins
  const box = h("div", { class: "goalrow stack" });
  const showForm = () => {
    let amount = spec.unit === unit ? spec.amount : null;
    let target = spec.rules.target.on ? spec.rules.target.rate : null;
    const input = number("amount", amount, (v) => (amount = v), { unit: unit === "asset" ? spec.asset : spec.fiat, placeholder: app.t("anyAmount") });
    const note = outlook(app, () => prospects(app, watch), (rate) => wish(rate, true));
    const rate = number("target", target, (v) => wish(v), { unit: spec.fiat, placeholder: suggestion(watch) });
    const wish = (value, write) => {
      target = value;
      if (write) rate.querySelector("input").value = fmtRate(value).replaceAll(",", "");
      note.show(value);
    };
    const go = () => submit(app, "/watch/ready", { id: watch.id, amount, unit, target }, app.t(sell ? "untilSold" : "untilBought"));
    app.form = { id: watch.id, waiting: true, parts: [box] };
    box.replaceChildren(
      h(
        "form",
        { onsubmit: (e) => (e.preventDefault(), go()) },
        h("label", {}, app.t(sell ? "howMuchSell" : "howMuchBuy"), input),
        h("label", {}, app.t(sell ? "fromWhichSell" : "fromWhichBuy"), rate),
        note.el,
        h("div", { class: "act" }, h("button", { class: "btn glow", type: "submit" }, app.t("startAlerts")), round("close", app.t("cancel"), () => app.closeForm(), { kind: "ghost" })),
      ),
    );
    note.show(target);
    const field = input.querySelector("input");
    field.focus();
    field.select();
  };
  box.append(h("p", {}, app.t(sell ? "waitingSell" : "waitingBuy"), h("small", {}, app.t("waitingHint"))), button(app.t(sell ? "gotPaid" : "wantToBuy"), showForm, { kind: "glow" }));
  if (app.asking) requestAnimationFrame(showForm);
  app.asking = false;
  return box;
}

/** The same alert while it runs, until they say they are done. */
function busy(app, watch) {
  const { spec } = watch;
  const sell = spec.side === "SELL";
  return h(
    "div",
    { class: "goalrow stack" },
    h("p", {}, spec.amount ? app.t(sell ? "toSell" : "toBuy", { amount: amountText(spec) }) : app.t(sell ? "untilSold" : "untilBought")),
    button(app.t(sell ? "sold" : "bought"), () => app.done(watch), { kind: "ghost" }),
  );
}

/** A target a little better than the current rate, as a first idea. */
function suggestion({ spec, view: { price } }) {
  return price ? fmtRate(price + (spec.side === "SELL" ? 1 : -1) * auto("drop", price)).replaceAll(",", "") : "";
}

function goal(app, watch) {
  const { spec, view } = watch;
  const { target } = spec.rules;
  const box = h("div", { class: "goalrow" });
  const note = outlook(app, () => prospects(app, watch), (rate) => showForm(rate));
  const showForm = (start) => {
    let rate = typeof start === "number" ? start : (target.rate ?? (Number(suggestion(watch)) || null));
    const input = number("target", rate, (v) => ((rate = v), note.show(v)));
    const save = (on) => {
      const next = structuredClone(latest(app, watch).spec);
      next.rules.target = { ...next.rules.target, on, rate };
      if (!Object.values(next.rules).some((r) => r.on)) next.rules.peak.on = true;
      submit(app, "/watch", { id: watch.id, spec: next }, on ? app.t("targetSaved", { rate: fmtRate(rate) }) : app.t("targetOff"));
    };
    app.form = { id: watch.id, waiting: false, parts: [box, note.el] };
    const form = h(
      "form",
      { onsubmit: (e) => (e.preventDefault(), save(true)) },
      h("label", {}, app.t("tellMeAt"), input),
      h("button", { class: "btn glow", type: "submit" }, app.t("set")),
      target.on ? round("trash", app.t("removeTarget"), () => save(false), { kind: "ghost" }) : round("close", app.t("cancel"), () => app.closeForm(), { kind: "ghost" }),
    );
    box.replaceChildren(form);
    note.show(rate);
    const field = input.querySelector("input");
    field.focus();
    field.select();
  };
  if (!target.on) {
    box.append(button(app.t("setTarget"), showForm, { kind: "ghost", lead: "target" }));
    return [box, note.el];
  }
  const gap = view.price && (spec.side === "SELL" ? target.rate - view.price : view.price - target.rate);
  const rate = h("b", {}, fmtRate(target.rate));
  const text =
    !view.price || gap === null
      ? app.rich("targetIs", { target: rate })
      : gap <= 1e-9
        ? app.rich("targetReached", { target: rate })
        : app.rich("targetLeft", { target: rate, gap: h("b", {}, fmtGap(gap, view.price)) });
  box.append(h("p", {}, text), round("edit", app.t("changeTarget"), showForm, { kind: "ghost" }));
  note.show(target.rate, true); // while it stands there, only if it is out of reach
  return [box, note.el];
}

// ---------------------------------------------------------------- Highest, lowest, money

function extremes(app, { spec, view }) {
  const { day, price } = view;
  const tile = (kind, value, at) => {
    const gap = value && price ? price - value : null;
    const good = spec.side === "SELL" ? kind === "high" : kind === "low";
    const same = gap !== null && Math.abs(gap) < 1e-9;
    const text = value ? fmtRate(value) : "–";
    return h(
      "section",
      { class: `card stat ${text.length > 7 ? "long" : ""}` },
      h("h2", {}, app.t(kind === "high" ? "highest" : "lowest"), h("small", {}, app.t("hours24"))),
      h("p", { class: "value" }, text),
      gap !== null && h("span", { class: `chip ${same && good ? "good" : ""}`, title: app.t("gapHint") }, same ? app.t("now") : `${gap > 0 ? "+" : "−"}${fmtGap(gap, price)}`),
      h("span", { class: `way ${kind}` }, icon(kind === "high" ? "up" : "down")),
      at && h("small", { class: "when" }, fmtTime(app.lang, app.zone, at, at)), // within the last 24 hours, so the day is clear
    );
  };
  return [tile("high", day?.hi, day?.hiAt), tile("low", day?.lo, day?.loAt)];
}

function money(app, watch) {
  const { spec, view } = watch;
  const own = Boolean(spec.amount);
  const sample = own ? spec : { ...spec, amount: DOLLARS.includes(spec.asset) ? 100 : 1, unit: "asset" };
  const now = worth(sample, view.price);
  const before = worth(sample, view.dayAgo);
  const inCoin = sample.unit === "asset";
  const get = now && (inCoin ? fmtMoney(now.money) : fmtCoin(now.coin));
  const change = before && (inCoin ? now.money - before.money : now.coin - before.coin);
  const { day, price } = view;
  const share = day && day.hi > day.lo ? (price - day.lo) / (day.hi - day.lo) : null;
  return h(
    "section",
    { class: "card money" },
    h(
      "div",
      { class: "worth" },
      h("h2", {}, amountText(sample), h("small", {}, app.t("worthNow"))),
      h("p", { class: "value" }, get ?? "–", " ", h("small", {}, inCoin ? spec.fiat : spec.asset)),
    ),
    h(
      "p",
      { class: "note" },
      change
        ? app.t(change > 0 ? "moreThanYesterday" : "lessThanYesterday", { amount: `${inCoin ? fmtMoney(Math.abs(change)) : fmtCoin(Math.abs(change))} ${inCoin ? spec.fiat : spec.asset}` })
        : own
          ? null
          : button(app.t("setAmount"), () => edit(app, watch, "amount"), { kind: "text", lead: "edit" }),
    ),
    h(
      "div",
      { class: "inset" },
      h("h3", {}, app.t("dayRange")),
      share !== null && h("div", { class: "meter", style: `--at: ${Math.round(share * 100)}%`, role: "img", "aria-label": app.t("rangeLabel", { rate: fmtRate(price), lo: fmtRate(day.lo), hi: fmtRate(day.hi) }) }, h("i", { class: "fill" }), h("i", { class: "knob" })),
      share !== null && h("div", { class: "ends" }, h("span", {}, fmtRate(day.lo)), h("span", {}, fmtRate(day.hi))),
      h("p", {}, movement(app, watch)),
    ),
  );
}

/** Is the rate moving, or has it been about the same for a while? */
function movement(app, { spec, view: { price, day, flatFor, checkedAt } }) {
  if (!price) return app.t(checkedAt ? "noRateNow" : "notChecked");
  if (flatFor >= 30 * 60e3) return app.t("stillFor", { time: fmtSpan(app.lang, flatFor), band: fmtGap(spec.rules.flat.band ?? auto("band", price), price), fiat: spec.fiat });
  if (app.snap.now - day.since < 60 * 60e3) return app.t("watchingSince", { time: fmtTime(app.lang, app.zone, day.since, app.snap.now) });
  return app.t("moving");
}

// ---------------------------------------------------------------- Charts

function history(app, watch) {
  const { spec, view } = watch;
  const day = app.range === "day";
  const points = view.chart[day ? "day" : "week"];
  const { target } = spec.rules;
  const time = (t) => fmtTime(app.lang, app.zone, t, app.snap.now);
  const weekday = (t) => new Date(t).toLocaleDateString(app.lang === "bn" ? "bn-BD-u-nu-latn" : "en-US", { weekday: "short", timeZone: app.zone });
  const hour = (t) => new Date(t).toLocaleTimeString(app.lang === "bn" ? "bn-BD-u-nu-latn" : "en-US", { hour: "numeric", timeZone: app.zone });
  const hours = points.length ? (points.at(-1)[0] - points[0][0]) / 3600e3 : 0;
  const body = () => {
    if (points.length < 3) return h("p", { class: "soon" }, app.t("chartSoon"));
    if (app.asTable) {
      const rows = points.filter((_, i) => (points.length - 1 - i) % (day ? 6 : 3) === 0).reverse();
      return chartTable([app.t("colTime"), app.t("colRate")], [...(target.on ? [[app.t("target"), fmtRate(target.rate)]] : []), ...rows.map(([t, v]) => [time(t), fmtRate(v)])]);
    }
    return rateChart({
      points,
      gap: day ? 20 * 60e3 : 3 * 3600e3,
      stepHours: day ? (hours > 9 ? 3 : 1) : hours > 72 ? 24 : 12,
      target: target.on ? target.rate : null,
      targetName: app.t("target"),
      highIsBest: spec.side === "SELL",
      zone: app.zone,
      label: app.t("chartLabel", { lo: fmtRate(Math.min(...points.map((p) => p[1]))), hi: fmtRate(Math.max(...points.map((p) => p[1]))) }),
      fmt: { rate: fmtRate, time, tick: day ? hour : hours > 72 ? weekday : (t) => `${weekday(t)} ${hour(t)}` },
    });
  };
  return h(
    "section",
    { class: "history" },
    h(
      "header",
      {},
      h("h2", {}, app.t("chartTitle")),
      choice(app.t("chartRange"), [["day", app.t("range24")], ["week", app.t("range7")]], app.range, (v) => ((app.range = v), app.render(true)), "small"),
      round(app.asTable ? "chart" : "table", app.t(app.asTable ? "asChart" : "asTable"), () => ((app.asTable = !app.asTable), app.render(true))),
    ),
    body(),
  );
}

function bestTime(app, { spec, view }) {
  const { gains, best, days } = view.hours;
  const sell = spec.side === "SELL";
  return h(
    "section",
    { class: "card besttime" },
    h("h2", {}, app.t(sell ? "bestTimeSell" : "bestTimeBuy")),
    gains
      ? [
          h("p", {}, app.rich("bestTimeIs", { time: h("b", {}, partOfDay(app.lang, best)), gain: fmtGap(gains[best], view.price ?? 100), fiat: spec.fiat })),
          dayChart({
            bars: gains.map((value, i) => ({ name: partStart(app.lang, i), value, text: `+${fmtGap(value, view.price ?? 100)}`, title: partOfDay(app.lang, i) })),
            best,
            label: app.t("bestTimeLabel"),
            fmt: (v) => (v ? `+${fmtGap(v, view.price ?? 100)}` : "0"),
          }),
        ]
      : [h("p", {}, app.t("bestTimeSoon")), h("div", { class: "steps", role: "img", "aria-label": app.t("daysOf", { n: Math.min(days, 3) }) }, [0, 1, 2].map((i) => h("i", { class: i < days ? "done" : "" }))), h("small", {}, app.t("daysOf", { n: Math.min(days, 3) }))],
  );
}

// ---------------------------------------------------------------- Offers

function offers(app, watch) {
  const { spec, view } = watch;
  const block = (offer) => {
    const before = spec.blocked;
    const save = (blocked) => app.send("/watch", { id: watch.id, spec: { ...spec, blocked } });
    save([...before, offer.trader]).then((ok) => ok && app.toast(app.t("blockedNow", { name: offer.trader }), "", { text: app.t("undo"), run: () => save(before) }));
  };
  const include = async (unverified) => {
    if (unverified && !(await acceptRisk(app, spec.side))) return;
    app.send("/watch", { id: watch.id, spec: { ...latest(app, watch).spec, unverified } });
  };
  const row = (o, skipped) =>
    h(
      "tr",
      { class: skipped ? "skipped" : "" },
      h("td", { class: "who" }, h("span", { class: "face", "aria-hidden": "true" }, [...o.trader][0].toUpperCase()), h("span", {}, h("small", { class: o.merchant ? "" : "risky" }, app.t(o.merchant ? "merchant" : "trader")), o.trader)),
      h("td", { class: "price" }, fmtRate(o.price)),
      h("td", { class: "pays" }, o.methods.slice(0, 3).join(", "), o.methods.length > 3 && ` +${o.methods.length - 3}`),
      h("td", { class: "limit" }, `${fmtMoney(o.min)}–${fmtMoney(o.max)}`),
      h("td", { class: `done ${skipped ? "bad" : "ok"}` }, skipped ? app.why(spec, o) : app.t("completed", { finish: Number(o.finish.toFixed(1)), orders: fmtMoney(o.orders) })),
      h("td", { class: "go" }, link(app.t("open"), offerUrl(o), { kind: "golink" }), !skipped && round("block", app.t("blockTrader", { name: o.trader }), () => block(o), { kind: "tiny" })),
    );
  const heads = ["colTrader", "colRate", "colPays", "colLimit", "colDone", "colGo"];
  return h(
    "section",
    { class: "offers" },
    h("header", {}, h("div", {}, h("h2", {}, app.t("offersTitle")), h("p", {}, app.t("offersHint"))), link(app.t("allOffers"), marketUrl(spec), { kind: "btn outline" })),
    h("p", { class: `who-counts ${spec.unverified ? "risky" : ""}` }, icon(spec.unverified ? "warn" : "shield"), h("span", {}, app.t(spec.unverified ? "everyoneCounts" : "onlyVerified")), " ", button(app.t(spec.unverified ? "backToVerified" : "includeOthers"), () => include(!spec.unverified), { kind: "text" })),
    h(
      "table",
      {},
      h("thead", {}, h("tr", {}, heads.map((x) => h("th", { scope: "col" }, app.t(x))))),
      h("tbody", {}, view.offers.length ? view.offers.map((o) => row(o)) : h("tr", {}, h("td", { colSpan: 6, class: "none" }, view.checkedAt ? noRateText(app.lang, spec, view.skipped) : app.t("notChecked")))),
      view.skipped.length > 0 && h("tbody", {}, h("tr", { class: "divider" }, h("th", { colSpan: 6, scope: "colgroup" }, app.t("skippedTitle"))), view.skipped.map((o) => row(o, true))),
    ),
  );
}
