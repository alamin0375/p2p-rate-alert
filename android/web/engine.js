// The part of the phone app that keeps working while it is closed. It runs in a page nobody sees,
// kept alive by CheckService.java. What to check and to show is decided in device/keeper.js.
import { FIAT_OF } from "../../app/zones.js";
import { Keeper } from "../../device/keeper.js";
import { fmtRate, rankText, watchTitle } from "../../shared/alerts.js";
import { t } from "../../shared/words.js";
import { say } from "../../app/texts.js";
import { PREFS, request, store } from "./phone.js";

const { phone } = window;
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const keeper = new Keeper({
  store,
  start: { lang: navigator.language.startsWith("bn") ? "bn" : "en", zone, fiat: FIAT_OF[zone] ?? "BDT" },
  fetch: request,
  prefs: PREFS,
  quietAlways: true,
  linkedEvery: ({ popups }) => (popups ? 2 : 10), // Telegram is faster anyway
  every: async (minutes) => {
    const { background } = { ...PREFS, ...(await store.get("prefs")).prefs };
    phone.every(background ? minutes * 60 : 0);
  },
  notify,
  showRate,
  open: (url) => phone.open(url),
  openApp: (tab) => phone.openApp(tab),
});

function notify({ id, loud, calm, goal, title, lines, url, buttons, prefs: { sound, alarm } }) {
  const [kind, watch] = id.split("|");
  phone.show(
    JSON.stringify({
      id,
      place: `${kind}|${watch}`, // a new one takes the place of the older one from the same alert
      channel: !loud || calm ? "quiet" : goal && alarm ? "alarm" : `loud_${sound}`,
      title,
      text: lines.join("\n"),
      url,
      buttons,
    }),
  );
}

/** The rate in the notification bar and on the home screen. The names of the notifications come along, in the language of the app. */
function showRate({ watch, me: { lang }, prefs: { sound } }) {
  phone.channels(JSON.stringify({ rate: say(lang, "channelRate"), quiet: say(lang, "channelQuiet"), loud: say(lang, "channelLoud"), alarm: say(lang, "channelAlarm"), sound }));
  const { spec, view, waiting } = watch ?? {};
  const price = view?.price;
  const range = view?.day ? `▲ ${fmtRate(view.day.hi)}  ▼ ${fmtRate(view.day.lo)}` : "";
  const note = waiting ? say(lang, spec.side === "SELL" ? "waitingSell" : "waitingBuy") : view?.rank ? rankText(lang, view.rank) : "";
  phone.showRate(
    JSON.stringify({
      name: watch ? watchTitle(lang, spec) : "P2P Rate Alert",
      rate: price ? fmtRate(price) : "–",
      fiat: spec?.fiat ?? "",
      range,
      note: view?.error ? t(lang, "alertProblem") : note,
    }),
  );
}

const TASKS = {
  check: ({ online }) => keeper.check(online),
  api: ({ method, path, body }) => keeper.answer(method, path, body),
  press: ({ id, key }) => keeper.press(id, key),
};

/** The phone gives a task and gets the result under the same number. */
window.task = async (number, name, args) => {
  let result = null;
  try {
    result = (await TASKS[name](args)) ?? null;
  } catch (e) {
    console.error(e);
  }
  phone.finished(number, JSON.stringify(result));
};

await keeper.begin();
await keeper.showRate();
phone.ready();
