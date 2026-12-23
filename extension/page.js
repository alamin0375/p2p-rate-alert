// Starts the app inside the extension: as the small pop-up, or as a full page.
import { App } from "../app/app.js";
import { ApiProblem } from "../app/cloud.js";
import { button, card, field, link } from "../app/controls.js";
import { h, icon } from "../app/dom.js";
import { DEFAULT_PREFS } from "../app/prefs.js";
import { PROJECT } from "../app/version.js";
import { FIAT_OF } from "../app/zones.js";

const store = chrome.storage.local;
const small = document.documentElement.classList.contains("popup");
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

async function api(method, path, body) {
  const { answer, error, field: at } = await chrome.runtime.sendMessage({ method, path, body });
  if (error) throw new ApiProblem(error, at);
  return answer;
}

const own = () => store.get(["link", "pending", "telegram"]);
let state = await own();

const host = {
  kind: "extension",
  logo: "icons/128.png",
  fiat: FIAT_OF[zone],
  prefs: { ...DEFAULT_PREFS, ...(await store.get("prefs")).prefs },
  savePrefs: async () => {
    await store.set({ prefs: host.prefs });
    await api("POST", "/prefs");
  },
  api,
  check: () => api("POST", "/check"),
  openUrl: (url) => chrome.tabs.create({ url }),
  forgotten: async () => {
    await api("POST", "/disconnect");
    app.go("home");
    await app.refresh();
  },
  onChange: (redraw) => {
    let timer;
    store.onChanged.addListener(async (changes) => {
      const mine = ["link", "pending", "telegram"].some((key) => key in changes);
      if (mine) state = await own();
      if (changes.link?.newValue) app.toast(app.t("connDone"));
      // "snap" is the server's own answer to this page, so it is no reason to ask again.
      if (!mine && !changes.me) return;
      clearTimeout(timer);
      timer = setTimeout(redraw, 150);
    });
  },
  connection: (app) => (state.link ? connected(app) : [offerServer(app), ownBot(app)]),
};
if (small) {
  host.expand = () => {
    chrome.tabs.create({ url: `extension/page.html${location.hash}` });
    close();
  };
}

/** Runs a request with the pressed button switched off, and says what went wrong. */
async function attempt(app, event, path, body) {
  const pressed = event.submitter ?? event.currentTarget;
  pressed.disabled = true;
  try {
    await api("POST", path, body);
    await app.refresh();
    app.render(true);
  } catch (e) {
    app.toast(app.explain(e), "warn");
  }
  pressed.disabled = false;
}

function connected(app) {
  return card(
    app.t("connTitle"),
    h("p", {}, h("b", {}, app.t("connOn", { bot: state.link.bot })), " ", app.t("connOnHint")),
    h("div", { class: "row" }, link(app.t("landStart"), `https://t.me/${state.link.bot}`, { kind: "btn primary" }), button(app.t("disconnect"), (e) => attempt(app, e, "/disconnect"), { kind: "outline" })),
  );
}

function offerServer(app) {
  if (state.pending) {
    return card(
      app.t("connTitle"),
      h("p", {}, app.t("connWaiting")),
      h("div", { class: "row" }, link(app.t("landStart"), `https://t.me/${state.pending.bot}?start=link_${state.pending.code}`, { kind: "btn primary" }), button(app.t("cancel"), (e) => attempt(app, e, "/connect/stop"), { kind: "outline" })),
    );
  }
  const address = h("input", { type: "text", inputMode: "url", autocomplete: "off", spellcheck: false, required: true, placeholder: "p2p-rate-alert.your-name.workers.dev" });
  return h(
    "form",
    { class: "card", onsubmit: (e) => (e.preventDefault(), attempt(app, e, "/connect", { address: address.value })) },
    h("h2", {}, app.t("connTitle")),
    h("p", {}, app.t("connHint")),
    field(app.t("connAddress"), address),
    h("div", { class: "row" }, h("button", { type: "submit", class: "btn primary" }, app.t("connect")), link(app.t("connHow"), `${PROJECT}#alerts-day-and-night`, { kind: "btn text" })),
  );
}

function ownBot(app) {
  const { telegram } = state;
  if (telegram) {
    return card(
      app.t("localTgTitle"),
      h("p", {}, app.t("localTgOn", { name: telegram.name })),
      telegram.failed && h("p", { class: "banner" }, icon("warn"), app.t("localTgFailed")),
      h("div", { class: "row" }, button(app.t("disconnect"), (e) => attempt(app, e, "/telegram", {}), { kind: "outline" })),
    );
  }
  const token = h("input", { type: "password", autocomplete: "off", required: true, placeholder: "123456789:AA…" });
  return h(
    "form",
    { class: "card", onsubmit: (e) => (e.preventDefault(), attempt(app, e, "/telegram", { token: token.value.trim() })) },
    h("h2", {}, app.t("localTgTitle")),
    h("p", {}, app.t("localTgHint")),
    field(app.t("localTgToken"), token),
    h("div", { class: "row" }, h("button", { type: "submit", class: "btn outline" }, app.t("connect"))),
  );
}

const app = new App(host);
// With a server, show what we know at once and update it when the answer is here.
const { snap } = await store.get("snap");
if (state.link && snap) {
  app.adopt(snap);
  app.render();
}
await app.refresh();
