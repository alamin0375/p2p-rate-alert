// The extension's engine room: checks the rate every minute, or follows the server it is
// connected to, and shows pop-ups. The screens only talk to this file.
import { HOUR, heldUntil } from "../shared/core.js";
import { describe, fmtRate, watchTitle } from "../shared/alerts.js";
import { marketUrl, offerUrl } from "../shared/market.js";
import { alertMessage } from "../shared/messages.js";
import { Telegram, TelegramError, looksLikeToken } from "../shared/telegram.js";
import { t } from "../shared/words.js";
import { ApiProblem, cloudApi } from "../app/cloud.js";
import { DEFAULT_PREFS } from "../app/prefs.js";
import { FIAT_OF } from "../app/zones.js";
import { moveAlerts, startLink } from "./connect.js";
import { Local } from "./local.js";
import { fromVersion1 } from "./upgrade.js";

const ALARM = "check";
const PAGE = "extension/page.html";
const store = chrome.storage.local;

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const start = { lang: navigator.language.startsWith("bn") ? "bn" : "en", zone, fiat: FIAT_OF[zone] ?? "BDT" };

const local = new Local({ store, start, show: (entry, profile) => run(popUp(entry, profile, true)) });

/** Nobody waits for these; a failure only gets logged. */
const run = (promise) => promise.catch((e) => console.error(e));

const prefs = async () => ({ ...DEFAULT_PREFS, ...(await store.get("prefs")).prefs });

const ready = (async () => {
  const old = await store.get(["settings", "state"]);
  if (!old.settings) return;
  await store.set(fromVersion1(old, start));
  await store.remove(["settings", "state"]);
})().catch((e) => console.error("Could not take over the old settings:", e));

// ---------------------------------------------------------------- Checking

async function plan() {
  const { link } = await store.get("link");
  const periodInMinutes = link ? 2 : (await prefs()).every;
  const alarm = await chrome.alarms.get(ALARM);
  if (alarm?.periodInMinutes !== periodInMinutes) await chrome.alarms.create(ALARM, { periodInMinutes });
}

async function check() {
  await ready;
  const { link } = await store.get("link");
  if (link) await follow(link);
  else await local.round(navigator.onLine);
  await badge();
}

/** Asks the server for the latest, and pops up what is new. */
const follow = (link) => ask(link, "GET", "/state").catch(() => {});

async function ask(link, method, path, body) {
  let answer;
  try {
    answer = await cloudApi(link.url, `Bearer ${link.token}`)(method, path, body);
  } catch (e) {
    if (e.code !== "signIn") throw e;
    await unlink(); // signed out elsewhere: go on inside this browser
    return local.api(method, path, body);
  }
  if (answer.watches) await arrived(answer);
  return answer;
}

async function arrived(snap) {
  const { told = snap.now } = await store.get("told");
  await store.set({ snap, told: Math.max(told, snap.feed[0]?.t ?? 0) });
  if (!(await prefs()).popups) return;
  const fresh = snap.feed.filter((e) => e.t > told && !e.hush).slice(0, 3);
  for (const entry of fresh.reverse()) run(popUp(entry, snap.me, false));
}

// ---------------------------------------------------------------- Pop-ups, sound and the icon

async function popUp(entry, profile, alone) {
  const { sound, volume, sticky } = await prefs();
  const { lang, zone: at } = profile;
  const calm = !entry.loud || Boolean(heldUntil(profile, entry, Date.now()));
  const { title, lines, offer } = describe(lang, at, entry);
  const kind = `${entry.loud ? "loud" : "quiet"}|${entry.watch ?? 0}|`;
  // A new one replaces the older one from the same alert, and pops up again.
  for (const id of Object.keys(await chrome.notifications.getAll())) if (id.startsWith(kind)) await chrome.notifications.clear(id);
  await chrome.notifications.create(kind + entry.t, {
    type: "basic",
    iconUrl: chrome.runtime.getURL("extension/icons/128.png"),
    title,
    message: [...lines, ...offer].join("\n"),
    priority: calm ? 0 : 2,
    requireInteraction: !calm && sticky,
    silent: true, // the sound you chose is played by playSound
    ...(entry.pair && { buttons: [{ title: t(lang, "btnMarket") }, { title: t(lang, "btnSnooze") }] }),
  });
  if (!calm && sound !== "off") await playSound(sound, volume);
  if (alone && entry.loud) await sendToTelegram(entry, profile, calm);
}

let lastSound = 0;
let opening;
async function playSound(sound, volume) {
  if (Date.now() - lastSound < 2000) return; // several alerts at once need only one sound
  lastSound = Date.now();
  if (!(await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length) {
    opening ??= chrome.offscreen
      .createDocument({ url: "extension/offscreen.html", reasons: ["AUDIO_PLAYBACK"], justification: "Plays the sound of an important alert." })
      .finally(() => (opening = null));
    await opening;
  }
  await chrome.runtime.sendMessage({ sound, volume });
}

/** Only without a server: the user's own bot, for as long as this browser runs. */
async function sendToTelegram(entry, profile, calm) {
  const { telegram } = await store.get("telegram");
  if (!telegram) return;
  const failed = await bot(telegram.token)
    .call("sendMessage", { chat_id: telegram.chatId, disable_notification: calm, ...alertMessage(profile, entry, null) })
    .then(() => false, () => true);
  if (failed !== Boolean(telegram.failed)) await store.set({ telegram: { ...telegram, failed } });
}

const bot = (token) => new Telegram(token, { fetch: (url, init) => fetch(url, { ...init, credentials: "omit" }) });

const short = (n) => (n >= 1e6 ? `${(n / 1e6).toPrecision(3)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : String(Number(n.toPrecision(4))));

/** The rate on the icon. It turns yellow while there is something you have not seen yet. */
async function badge() {
  const { link, snap } = await store.get(["link", "snap"]);
  const { watches, feed, seen, me } = link ? (snap ?? { watches: [], feed: [] }) : await local.api("GET", "/state");
  const first = watches.find((w) => !w.paused);
  const price = first?.view.price;
  const unread = feed.some((e) => e.t > seen);
  const text = !(await prefs()).badge ? (unread ? "•" : "") : first?.view.error ? "!" : price ? short(price) : "";
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color: unread ? "#f4eb5b" : "#02403d" });
  chrome.action.setBadgeTextColor({ color: unread ? "#181818" : "#ffffff" });
  chrome.action.setTitle({ title: price ? `${watchTitle(me.lang, first.spec)}: ${fmtRate(price)} ${first.spec.fiat}` : "P2P Rate Alert" });
}

async function entryOf(notification) {
  const [, watch, time] = notification.split("|").map(Number);
  const { link, snap } = await store.get(["link", "snap"]);
  const { feed } = link ? snap : await local.api("GET", "/state");
  return feed.find((e) => e.t === time && (e.watch ?? 0) === watch);
}

const open = (url) => chrome.tabs.create({ url });

chrome.notifications.onClicked.addListener(async (id) => {
  chrome.notifications.clear(id);
  const entry = await entryOf(id);
  open(entry?.offer ? offerUrl(entry.offer) : `${PAGE}#updates`);
});

chrome.notifications.onButtonClicked.addListener(async (id, button) => {
  chrome.notifications.clear(id);
  const entry = await entryOf(id);
  if (!entry) return;
  if (button === 0) open(marketUrl(entry.pair));
  else await api("POST", "/watch/snooze", { id: entry.watch, ms: HOUR });
});

// ---------------------------------------------------------------- Connecting

/** Waits until the user has confirmed in Telegram. Picked up again if Chrome stops us meanwhile. */
let waiting;
function waitForLink() {
  waiting ??= (async () => {
    for (;;) {
      const { pending } = await store.get("pending");
      if (!pending) return;
      if (Date.now() > pending.until) return store.remove("pending");
      const { token } = await cloudApi(pending.url)("GET", `/link?code=${pending.code}`).catch(() => ({}));
      if (token) return linked(pending, token);
      await new Promise((r) => setTimeout(r, 2000));
    }
  })()
    .catch((e) => console.error(e))
    .finally(() => (waiting = null));
}

async function linked({ url, bot: name }, token) {
  await store.remove("pending");
  const snap = await moveAlerts(cloudApi(url, `Bearer ${token}`), await local.api("GET", "/state"));
  await store.set({ link: { url, bot: name, token }, snap, told: snap.now });
  await plan();
  await badge();
}

/** Back to checking in this browser, with the same alerts as before. */
async function unlink() {
  const { snap } = await store.get("snap");
  await store.remove(["link", "snap", "told"]);
  if (snap) await local.replace(snap);
  await plan();
}

/** Things only the extension can do. */
const OWN = {
  "/check": check,
  "/prefs": async () => {
    await plan();
    await badge();
  },
  "/connect": async ({ address }) => {
    const pending = await startLink(address, Date.now());
    await store.set({ pending });
    waitForLink();
    await open(`https://t.me/${pending.bot}?start=link_${pending.code}`);
  },
  "/connect/stop": () => store.remove("pending"),
  "/disconnect": async () => {
    const { link } = await store.get("link");
    if (link) await cloudApi(link.url, `Bearer ${link.token}`)("POST", "/logout", {}).catch(() => {});
    await unlink();
    await check();
  },
  "/telegram": async ({ token }) => {
    if (!token) return store.remove("telegram");
    if (!looksLikeToken(token)) throw new ApiProblem("badToken");
    const updates = await bot(token).call("getUpdates", { allowed_updates: ["message"] });
    const chat = updates.map((u) => u.message?.chat).findLast((c) => c?.type === "private");
    if (!chat) throw new ApiProblem("noMessage");
    await store.set({ telegram: { token, chatId: chat.id, name: chat.first_name || chat.username || "you" } });
  },
};

// ---------------------------------------------------------------- Requests from the screens

async function api(method, path, body) {
  await ready;
  if (OWN[path]) return (await OWN[path](body)) ?? { ok: true };
  const { link } = await store.get("link");
  const answer = await (link ? ask(link, method, path, body) : local.api(method, path, body));
  if (method === "POST") await badge();
  return answer;
}

chrome.runtime.onMessage.addListener(({ method, path, body }, _sender, reply) => {
  if (!path) return false;
  api(method, path, body).then(
    (answer) => reply({ answer }),
    (e) => {
      const code = e instanceof TelegramError ? (e.code === 401 || e.code === 404 ? "badToken" : "telegramDown") : e.code;
      if (typeof code !== "string") console.error(e);
      reply({ error: typeof code === "string" ? code : "broken", field: e.field });
    },
  );
  return true;
});

// ---------------------------------------------------------------- Starting

chrome.alarms.onAlarm.addListener(() => run(check()));
chrome.runtime.onStartup.addListener(() => run(check()));
chrome.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  if (reason === "install" || previousVersion?.startsWith("1.")) open(PAGE);
  run(check());
});

run(ready.then(plan)); // Chrome can forget alarms, so set them again whenever this starts
waitForLink();
