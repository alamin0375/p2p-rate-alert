// The small note below a target: is this rate realistic?
import { chanceText, fmtRate } from "../shared/alerts.js";
import { chanceOf, gain } from "../shared/core.js";
import { button } from "./controls.js";
import { h, icon } from "./dom.js";

const ICONS = { there: "check", likely: "check", possible: "clock", unlikely: "warn", unreal: "warn" };

/**
 * `look()` gives { spec, price, week }: the filters, the best rate with them now, and that of each hour of
 * the last week. `use(rate)` takes over a more realistic rate. Returns the note, and show(goal) to fill it.
 */
export function outlook(app, look, use) {
  const el = h("div", { class: "outlook", role: "status", hidden: true });
  let latest = 0;
  const show = async (goal, onlyWarn = false) => {
    const mine = ++latest;
    const { spec, price, week } = look();
    const chance = typeof goal === "number" ? chanceOf({ price, week }, spec.side, goal, Date.now()) : null;
    const hard = chance?.level === "unlikely" || chance?.level === "unreal";
    el.hidden = !chance || (onlyWarn && !hard);
    if (el.hidden) return;
    el.dataset.level = chance.level;
    el.replaceChildren(
      icon(ICONS[chance.level]),
      h("p", {}, chanceText(app.lang, chance, price), chance.try && use && [" ", button(app.say("chanceTry", { rate: fmtRate(chance.try) }), () => use(chance.try), { kind: "text" })]),
    );
    if (!hard || !spec.merchantOnly) return;
    // Verified merchants are safer but pay a little less. Say what the rest of the market pays.
    await new Promise((r) => setTimeout(r, 600)); // while someone types, only the last number counts
    if (mine !== latest) return;
    const { offers = [] } = await app.host.api("POST", "/preview", { spec: { ...spec, merchantOnly: false } }).catch(() => ({}));
    if (mine !== latest || !offers.length || gain(spec.side, offers[0].price, price) < 0.005) return;
    el.lastChild.append(h("small", {}, app.say("chanceMerchants", { rate: fmtRate(offers[0].price) })));
  };
  return { el, show };
}
