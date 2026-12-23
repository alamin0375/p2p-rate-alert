// The first start of a new server: connects the owner's Telegram bot.
import { cloudApi } from "./cloud.js";
import { button, field, link, select } from "./controls.js";
import { h, icon } from "./dom.js";
import { applyLook } from "./look.js";
import { DEFAULT_PREFS } from "./prefs.js";
import { raw, rich, say } from "./texts.js";
import { FIAT_OF } from "./zones.js";

const lang = navigator.language.startsWith("bn") ? "bn" : "en";
const t = (key, vars) => say(lang, key, vars);
const api = cloudApi("");
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
document.documentElement.lang = lang;
applyLook(DEFAULT_PREFS);

let fiat = FIAT_OF[zone] ?? "BDT";
const names = new Intl.DisplayNames(lang, { type: "currency" });
const token = h("input", { type: "password", autocomplete: "off", spellcheck: false, placeholder: "123456789:AA…", required: true });
const problem = h("p", { class: "banner", role: "alert", hidden: true });

const form = h(
  "form",
  { class: "card", onsubmit: (e) => (e.preventDefault(), connect()) },
  h("h1", {}, t("setupTitle")),
  h("p", {}, t("setupIntro")),
  h("ol", {}, h("li", {}, rich(lang, "setupStep1", { father: link("@BotFather", "https://t.me/BotFather", { kind: "golink" }) })), h("li", {}, t("setupStep2")), h("li", {}, t("setupStep3"))),
  field(t("setupToken"), token),
  field(t("currency"), select(Intl.supportedValuesOf("currency").map((c) => [c, `${c} – ${names.of(c)}`]), fiat, (v) => (fiat = v))),
  problem,
  h("button", { class: "btn primary", type: "submit" }, t("setupGo")),
  h("p", { class: "legend" }, icon("warn"), t("setupNote")),
);
document.body.append(h("main", { class: "setup" }, h("div", { class: "brand" }, h("img", { src: "/icons/192.png", alt: "", width: 26, height: 26 }), h("b", {}, "P2P Rate Alert")), form));

async function connect() {
  const send = form.querySelector("[type=submit]");
  send.disabled = true;
  problem.hidden = true;
  try {
    const { bot, link: open } = await api("POST", "/setup", { token: token.value.trim(), fiat, zone });
    form.replaceChildren(h("h1", {}, t("setupDone", { bot })), h("p", {}, t("setupLast")), link(t("setupOpen"), open, { kind: "btn primary" }));
  } catch (e) {
    const key = `error_${e.code}`;
    problem.textContent = t(raw(lang, key) === key ? "error_broken" : key);
    problem.hidden = false;
    send.disabled = false;
  }
}
