// The part of the extension that runs in the background: pop-ups, sounds and the rate on the
// icon, the way Chrome does them. What to show and when is decided in device/keeper.js.
import { fmtRate, watchTitle } from "../shared/alerts.js";
import { FIAT_OF } from "../app/zones.js";
import { Keeper, run } from "../device/keeper.js";
import { fromVersion1 } from "./upgrade.js";

const ALARM = "check";
const PAGE = "extension/page.html";
const store = chrome.storage.local;

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const start = { lang: navigator.language.startsWith("bn") ? "bn" : "en", zone, fiat: FIAT_OF[zone] ?? "BDT" };

const ready = (async () => {
  const old = await store.get(["settings", "state"]);
  if (!old.settings) return;
  await store.set(fromVersion1(old, start));
  await store.remove(["settings", "state"]);
})().catch((e) => console.error("Could not take over the old settings:", e));

const keeper = new Keeper({
  store,
  start,
  ready,
  fetch: (url, init) => fetch(url, { ...init, credentials: "omit" }), // never with a Binance session, even if this browser has one
  every,
  notify,
  showRate,
  open: (url) => chrome.tabs.create({ url }),
  openApp: (tab) => chrome.tabs.create({ url: `${PAGE}#${tab}` }),
});

async function every(periodInMinutes) {
  const alarm = await chrome.alarms.get(ALARM);
  if (alarm?.periodInMinutes !== periodInMinutes) await chrome.alarms.create(ALARM, { periodInMinutes });
}

// ---------------------------------------------------------------- Pop-ups and sound

async function notify({ id, calm, call, title, lines, buttons, prefs: { sound, volume, sticky } }) {
  // A new one replaces the older one from the same alert, and pops up again.
  const kind = id.split("|", 2).join("|");
  for (const old of Object.keys(await chrome.notifications.getAll())) if (old.startsWith(`${kind}|`)) await chrome.notifications.clear(old);
  await chrome.notifications.create(id, {
    type: "basic",
    iconUrl: chrome.runtime.getURL("extension/icons/128.png"),
    title,
    message: lines.join("\n"),
    priority: calm ? 0 : 2,
    requireInteraction: !calm && (sticky || call),
    silent: true, // the sound you chose is played by playSound
    ...(buttons.length && { buttons: buttons.map((b) => ({ title: b.title })) }),
  });
  if (call) await playSound("alarm", volume, id);
  else if (!calm && sound !== "off") await playSound(sound, volume);
}

/** However a pop-up goes away, someone has seen it. */
const hushed = (id) => chrome.runtime.sendMessage({ hush: id }).catch(() => {}); // no page there: nothing rings
chrome.notifications.onClosed.addListener(hushed);

chrome.notifications.onClicked.addListener((id) => {
  hushed(id);
  chrome.notifications.clear(id);
  run(keeper.click(id));
});

chrome.notifications.onButtonClicked.addListener((id, index) => {
  hushed(id);
  chrome.notifications.clear(id);
  run(keeper.press(id, id.split("|")[3 + index]));
});

let lastSound = 0;
let opening;
/** `ring` is the pop-up it belongs to, if the sound has to go on until someone looks. */
async function playSound(sound, volume, ring) {
  if (!ring && Date.now() - lastSound < 2000) return; // several alerts at once need only one sound
  lastSound = Date.now();
  if (!(await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length) {
    opening ??= chrome.offscreen
      .createDocument({ url: "extension/offscreen.html", reasons: ["AUDIO_PLAYBACK"], justification: "Plays the sound of an important alert." })
      .finally(() => (opening = null));
    await opening;
  }
  await chrome.runtime.sendMessage({ sound, volume, ring });
}

// ---------------------------------------------------------------- The rate on the icon

const short = (n) => (n >= 1e6 ? `${(n / 1e6).toPrecision(3)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : String(Number(n.toPrecision(4))));

/** It turns yellow while there is something you have not seen yet. */
function showRate({ watch, unread, me, prefs }) {
  const price = watch?.view.price;
  const text = !prefs.badge ? (unread ? "•" : "") : watch?.view.error ? "!" : price ? short(price) : "";
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color: unread ? "#f4eb5b" : "#02403d" });
  chrome.action.setBadgeTextColor({ color: unread ? "#181818" : "#ffffff" });
  chrome.action.setTitle({ title: price ? `${watchTitle(me.lang, watch.spec)}: ${fmtRate(price)} ${watch.spec.fiat}` : "P2P Rate Alert" });
}

// ---------------------------------------------------------------- Starting, and requests from the screens

chrome.runtime.onMessage.addListener(({ method, path, body }, _sender, reply) => {
  if (!path) return false;
  keeper.answer(method, path, body).then(reply);
  return true;
});

const check = () => run(keeper.check(navigator.onLine));
chrome.alarms.onAlarm.addListener(check);
chrome.runtime.onStartup.addListener(check);
chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  if (reason === "install" || previousVersion?.startsWith("1.")) chrome.tabs.create({ url: PAGE });
  check();
});

run(keeper.begin()); // Chrome can forget alarms, so they are set again whenever this starts
