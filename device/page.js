// Starts the app on a device: as the extension, or as the phone app. `place` has what differs:
//   kind      "extension" or "android"
//   logo      address of the logo
//   fiat      the most likely currency
//   prefs     optional: other first settings than DEFAULT_PREFS
//   store     works like chrome.storage.local
//   send      (method, path, body) => Promise of what Keeper.answer gives
//   ...       and everything else a host can have, see app/app.js
import { App } from "../app/app.js";
import { ApiProblem } from "../app/cloud.js";
import { button, card, field, link } from "../app/controls.js";
import { h, icon } from "../app/dom.js";
import { DEFAULT_PREFS } from "../app/prefs.js";
import { PROJECT, VERSION, isNewer } from "../app/version.js";

const OWN = ["link", "pending", "telegram", "version"];

export async function startPage({ store, send, prefs, ...place }) {
  let state = await store.get(OWN);
  let app;
  const api = async (method, path, body) => {
    const { answer, error, field: at } = await send(method, path, body);
    if (error) throw new ApiProblem(error, at);
    return answer;
  };
  const host = {
    ...place,
    prefs: { ...DEFAULT_PREFS, ...prefs, ...(await store.get("prefs")).prefs },
    savePrefs: async () => {
      await store.set({ prefs: host.prefs });
      await api("POST", "/prefs");
    },
    api,
    forgotten: async () => {
      await api("POST", "/disconnect");
      app.go("home");
      await app.refresh();
    },
    onChange: (redraw) => {
      let timer;
      store.onChanged.addListener(async (changes) => {
        const mine = OWN.some((key) => key in changes);
        if (mine) state = await store.get(OWN);
        if (changes.link?.newValue) app.toast(app.t("connDone"));
        // What the server said last, or what this device just looked up for it. No reason to ask again.
        if (changes.snap?.newValue && state.link && app) {
          app.adopt(changes.snap.newValue);
          app.render();
        }
        if (!mine && !changes.me) return;
        clearTimeout(timer);
        timer = setTimeout(redraw, 150);
      });
    },
    connection: (app) => (state.link ? connected(app, state) : [offerServer(app, state), place.kind === "extension" && ownBot(app, state)]),
    get update() {
      const latest = state.version?.latest;
      return isNewer(latest, VERSION) ? latest : null;
    },
  };

  app = new App(host);
  // With a server, show what we know at once and update it when the answer is here.
  const { snap } = await store.get("snap");
  if (state.link && snap) {
    app.adopt(snap);
    app.render();
  }
  await app.open();
  return app;
}

// ---------------------------------------------------------------- Connecting, as cards in Settings

/** Runs a request with the pressed button switched off, and says what went wrong. */
async function attempt(app, event, path, body) {
  const pressed = event.submitter ?? event.currentTarget;
  pressed.disabled = true;
  try {
    await app.host.api("POST", path, body);
    await app.refresh();
    app.render(true);
  } catch (e) {
    app.toast(app.explain(e), "warn");
  }
  pressed.disabled = false;
}

function connected(app, { link: { bot } }) {
  return card(
    app.t("connTitle"),
    h("p", {}, h("b", {}, app.t("connOn", { bot })), " ", app.t(app.snap.alone ? "connAlone" : app.helped ? "connHelped" : "connOnHint")),
    h("div", { class: "row" }, link(app.t("landStart"), `https://t.me/${bot}`, { kind: "btn primary" }), button(app.t("disconnect"), (e) => attempt(app, e, "/disconnect"), { kind: "outline" })),
  );
}

function offerServer(app, { pending }) {
  if (pending) {
    return card(
      app.t("connTitle"),
      h("p", {}, app.t("connWaiting")),
      h("div", { class: "row" }, link(app.t("landStart"), `https://t.me/${pending.bot}?start=link_${pending.code}`, { kind: "btn primary" }), button(app.t("cancel"), (e) => attempt(app, e, "/connect/stop"), { kind: "outline" })),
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

function ownBot(app, { telegram }) {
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
