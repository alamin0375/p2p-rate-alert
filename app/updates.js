// The Updates screen: everything that happened, loud and quiet.
import { describe, fmtTime, watchTitle } from "../shared/alerts.js";
import { offerUrl } from "../shared/market.js";
import { link } from "./controls.js";
import { h, icon } from "./dom.js";

export const ICON = {
  near: "target", target: "target", loneTarget: "target", lone: "star", peak: "rising", drop: "falling", flat: "flat",
  problem: "warn", back: "check", alone: "warn", together: "check", test: "bell",
};

export function updates(app) {
  const { feed, seen, now, watches } = app.snap;
  if (app.unread) {
    // Looking at the list is reading it, but keep the marks until the next visit.
    app.host.api("POST", "/seen", {}).catch(() => {});
    app.freshSince = seen;
    app.snap.seen = now;
  }
  const row = (entry) => {
    const { title, lines, offer } = describe(app.lang, app.zone, entry);
    const buying = entry.pair?.side === "BUY";
    const name = entry.kind === "peak" && buying ? "falling" : entry.kind === "drop" && buying ? "rising" : (ICON[entry.kind] ?? "bell");
    return h(
      "li",
      { class: `${entry.loud ? "loud" : "quiet"} ${entry.t > (app.freshSince ?? seen) ? "fresh" : ""}` },
      h("span", { class: "badge" }, icon(name)),
      h(
        "div",
        {},
        h("b", {}, title),
        h("p", {}, lines.join(" ")),
        entry.offer && h("p", { class: "offer" }, link(offer[0], offerUrl(entry.offer), { kind: "golink" })),
        entry.pair && watches.length > 1 && h("small", {}, watchTitle(app.lang, entry.pair)),
      ),
      h("aside", {}, h("time", {}, fmtTime(app.lang, app.zone, entry.t, now)), !entry.loud && h("span", { class: "tag" }, icon("quiet"), app.t("quiet")), entry.hush && entry.loud && h("span", { class: "tag" }, app.t("held"))),
    );
  };
  return [
    h("div", { class: "title" }, h("div", {}, h("h1", {}, app.t("nav_updates")), h("p", {}, app.t(app.dayAndNight ? "updatesHintCloud" : "updatesHintLocal")))),
    feed.length ? h("ul", { class: "feed card" }, feed.map(row)) : h("div", { class: "empty" }, icon("updates"), h("p", {}, app.t("noUpdates"))),
  ];
}
