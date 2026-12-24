// Starts the app inside Telegram, or in any browser that was signed in through Telegram.
import { App } from "./app.js";
import { cloudApi } from "./cloud.js";
import { link } from "./controls.js";
import { h } from "./dom.js";
import { DEFAULT_PREFS } from "./prefs.js";
import { push } from "./push.js";

const TELEGRAM_SCRIPT = "https://telegram.org/js/telegram-web-app.js";
const opened = new URLSearchParams(location.hash.slice(1));
let app;

const stored = (name, place = "localStorage") => {
  try {
    return JSON.parse(window[place].getItem(name));
  } catch {
    return null; // private windows can refuse storage
  }
};
const store = (name, value, place = "localStorage") => {
  try {
    window[place].setItem(name, JSON.stringify(value));
  } catch {
    // then it only lasts until the page is closed
  }
};

/** Telegram's proof of who opened the app. Kept for this visit, because going to another screen replaces the address. */
const visit = opened.get("tgWebAppData") ?? stored("visit", "sessionStorage");
if (visit) store("visit", visit, "sessionStorage");

const host = {
  kind: "web",
  logo: "/icons/192.png",
  prefs: { ...DEFAULT_PREFS, ...stored("prefs") },
  savePrefs: () => store("prefs", host.prefs),
  openUrl: (url) => open(url, "_blank", "noopener"),
  forgotten: () => {
    localStorage.clear();
    location.assign("/");
  },
};
if (navigator.share) host.share = (url, text) => navigator.share({ url, text }).catch(() => {});

if (visit) await startInTelegram();
else await startInBrowser();

async function startInTelegram() {
  // Telegram's own script connects the page with the Telegram app around it. Only loaded in there.
  await new Promise((done) => document.head.append(h("script", { src: TELEGRAM_SCRIPT, onload: done, onerror: done })));
  const telegram = window.Telegram?.WebApp;
  host.kind = "telegram";
  host.api = cloudApi("", `tma ${visit}`);
  if (telegram?.initData) {
    telegram.ready();
    telegram.expand();
    if (telegram.isVersionAtLeast("7.7")) telegram.disableVerticalSwipes(); // scrolling must not close the app
    host.openUrl = (url) => (url.startsWith("https://t.me/") ? telegram.openTelegramLink(url) : telegram.openLink(url));
    host.share = (url, text) => telegram.openTelegramLink(`https://t.me/share/url?${new URLSearchParams({ url, text })}`);
    if (!stored("prefs")) host.prefs = { ...host.prefs, theme: telegram.colorScheme };
    host.drawn = ({ editor }) => (editor ? telegram.BackButton.show() : telegram.BackButton.hide());
    telegram.BackButton.onClick(() => app.editor?.close());
    // Links that leave the app open in the phone's browser, where the Binance app can take over.
    addEventListener("click", (e) => {
      const a = e.target.closest?.("a[target=_blank]");
      if (!a) return;
      e.preventDefault();
      host.openUrl(a.href);
    });
  }
}

async function startInBrowser() {
  if (opened.has("login")) {
    history.replaceState(null, "", "/");
    const answer = await cloudApi("")("POST", "/login", { code: opened.get("login") }).catch((e) => ({ error: e }));
    if (answer.token) store("token", answer.token);
    else host.failed = answer.error;
  }
  const token = stored("token");
  host.api = cloudApi("", token && `Bearer ${token}`);
  if (!token) {
    const info = await cloudApi("")("GET", "/info").catch(() => null);
    if (info && !info.ready) return location.replace("/setup.html");
    host.signedOut = (app) => welcome(app, info?.bot);
  } else {
    host.push = await push(host);
    host.signOut = async (app) => {
      await host.push?.stop();
      await app.send("/logout");
      localStorage.removeItem("token");
      location.assign("/");
    };
  }
}

/** What visitors see who have not opened the bot yet. */
function welcome(app, bot) {
  return h(
    "section",
    { class: "hero welcome" },
    h("h1", {}, app.t("landTitle")),
    h("p", {}, app.t("landText")),
    bot && link(app.t("landStart"), `https://t.me/${bot}`, { kind: "btn glow" }),
    host.failed && app.banner(app.explain(host.failed)),
    h("p", { class: "small" }, app.t("landBack")),
  );
}

if (host.api) {
  app = new App(host);
  await app.refresh();
  // Times and quiet hours follow the clock of the device in your hand.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (app.snap && zone && zone !== app.snap.me.zone) app.send("/profile", { zone });
}
