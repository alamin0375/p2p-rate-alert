// The Settings screen.
import { fmtSpan, sightText } from "../shared/alerts.js";
import { LANGS } from "../shared/words.js";
import { button, card, choice, field, link, select, toggle } from "./controls.js";
import { h, icon } from "./dom.js";
import { callsUrl } from "./editor.js";
import { COLORS } from "./prefs.js";
import { SOUNDS, play } from "./sounds.js";
import { PROJECT, VERSION } from "./version.js";

export function settings(app) {
  const { me, cloud, owner } = app.snap;
  return [
    h("div", { class: "title" }, h("div", {}, h("h1", {}, app.t("nav_settings")))),
    h(
      "div",
      { class: "settings" },
      app.host.update && newVersion(app, app.host.update),
      app.host.connection?.(app),
      cloud && share(app, cloud),
      owner && people(app, owner),
      device(app),
      cloud && calls(app, cloud),
      quietHours(app, me),
      look(app, me),
      tests(app),
      cloud && ["web", "telegram"].includes(app.host.kind) && extension(app, cloud),
      cloud && account(app),
      h("p", { class: "about" }, app.t("about", { version: VERSION })),
    ),
  ];
}

const row = (...parts) => h("div", { class: "row" }, parts);

function newVersion(app, version) {
  return card(app.t("newVersion", { version }), h("p", {}, app.t("newVersionHint")), row(link(app.t("newVersionGet"), `${PROJECT}#update-to-a-new-version`, { kind: "btn primary" })));
}

function share(app, cloud) {
  return card(
    app.t("shareTitle"),
    h("p", {}, app.t("shareHint")),
    h("p", { class: "code" }, cloud.link),
    row(button(app.t("copyLink"), () => app.copy(cloud.link), { kind: "primary", lead: "copy" }), app.host.share && button(app.t("sendLink"), () => app.host.share(cloud.link, app.t("shareText")), { kind: "outline", lead: "send" })),
  );
}

function people(app, owner) {
  return card(
    app.t("peopleTitle"),
    h("p", {}, app.t("peopleCount", { people: owner.people, watches: owner.watches }), " ", sightText(app.lang, owner, app.snap.now)),
    field(app.t("whoCanJoin"), choice(app.t("whoCanJoin"), [["open", app.t("joinOpen")], ["approve", app.t("joinApprove")]], owner.access, (access) => app.send("/owner/access", { access }), "wide")),
    owner.waiting.map(({ id, name }) =>
      h("div", { class: "row guest" }, h("b", {}, name), button(app.t("letIn"), () => app.send("/owner/guest", { id, allow: true }), { kind: "small primary" }), button(app.t("keepOut"), () => app.send("/owner/guest", { id, allow: false }), { kind: "small outline" })),
    ),
  );
}

/** Sound and pop-ups for the extension and the phone app, quiet notices for browsers. */
function device(app) {
  const { prefs } = app.host;
  const set = (patch) => {
    app.savePrefs(patch);
    app.render(true);
  };
  const every = (choices) =>
    (!app.dayAndNight || app.helped) && field(app.t("every"), select(choices.map((n) => [n, n < 1 ? app.t("everyHalf") : fmtSpan(app.lang, n * 60e3)]), prefs.every, (every) => set({ every })));
  const sound = field(app.t("sound"), select([...Object.keys(SOUNDS), "off"].map((s) => [s, app.t(`sound_${s}`)]), prefs.sound, (sound) => (set({ sound }), play(sound, prefs.volume))));
  if (app.host.kind === "android") {
    return card(
      app.t("deviceTitle"),
      toggle(app.t("background"), prefs.background, (background) => set({ background }), app.t("backgroundHint")),
      app.dayAndNight && toggle(app.t("popups"), prefs.popups, (popups) => set({ popups }), app.t("popupsHint")),
      h("div", { class: "grid" }, sound, every([1, 2, 5, 10, 15])),
      row(button(app.t("addWidget"), () => app.host.phone.addWidget(), { kind: "outline", lead: "plus" })),
      h("p", {}, app.t("staysOn"), " ", link(app.t("staysOnHow"), "https://dontkillmyapp.com", { kind: "golink" })),
    );
  }
  if (app.host.kind === "extension") {
    const volume = h("input", { type: "range", min: 10, max: 100, step: 10, value: prefs.volume, onchange: (e) => (set({ volume: Number(e.target.value) }), play(prefs.sound, Number(e.target.value))) });
    return card(
      app.t("deviceTitle"),
      app.dayAndNight && toggle(app.t("popups"), prefs.popups, (popups) => set({ popups }), app.t("popupsHint")),
      h(
        "div",
        { class: "grid" },
        sound,
        prefs.sound !== "off" && field(app.t("volume"), volume),
        every([0.5, 1, 2, 5]),
      ),
      toggle(app.t("sticky"), prefs.sticky, (sticky) => set({ sticky }), app.t("stickyHint")),
      toggle(app.t("badge"), prefs.badge, (badge) => set({ badge }), app.t("badgeHint")),
    );
  }
  if (!app.host.push) return null;
  const { on, possible } = app.host.push;
  return card(
    app.t("deviceTitle"),
    possible
      ? toggle(app.t("pushQuiet"), on, async (want) => {
          const problem = await (want ? app.host.push.start(app.snap.cloud.pushKey) : app.host.push.stop());
          if (problem) app.toast(app.t(problem), "warn");
          app.render(true);
        }, app.t("pushQuietHint"))
      : h("p", {}, app.t("pushImpossible")),
  );
}

/** Real calls, for people whose alerts come through a server. */
function calls(app, cloud) {
  return card(
    app.t("callsTitle"),
    h("p", {}, app.t("callsHint")),
    cloud.calls
      ? [h("p", {}, h("b", {}, app.t("callsOn", { username: cloud.username }))), row(button(app.t("callsStop"), () => app.send("/calls/stop"), { kind: "outline" }))]
      : row(link(app.t("callsSetUp"), callsUrl(cloud), { kind: "btn outline" })),
  );
}

function quietHours(app, me) {
  const { quiet } = me;
  const save = (patch) => app.send("/profile", { quiet: { ...quiet, ...patch } });
  const lang = app.lang === "bn" ? "bn-BD-u-nu-latn" : "en-US";
  const hours = Array.from({ length: 24 }, (_, hour) => [hour, new Date(Date.UTC(2026, 0, 1, hour)).toLocaleTimeString(lang, { hour: "numeric", timeZone: "UTC" })]);
  return card(
    app.t("quietTitle"),
    toggle(app.t("quietOn"), quiet.on, (on) => save({ on }), app.t(app.dayAndNight ? "quietHintCloud" : "quietHintLocal")),
    quiet.on && h("div", { class: "grid" }, field(app.t("quietFrom"), select(hours, quiet.from, (from) => save({ from }))), field(app.t("quietTo"), select(hours, quiet.to, (to) => save({ to })))),
    quiet.on && toggle(app.t("quietTarget"), quiet.target, (target) => save({ target }), app.t("quietTargetHint")),
  );
}

function look(app, me) {
  const { prefs } = app.host;
  const set = (patch) => {
    app.savePrefs(patch);
    app.render(true);
  };
  return card(
    app.t("lookTitle"),
    field(app.t("language"), choice(app.t("language"), Object.entries(LANGS), me.lang, (lang) => app.send("/profile", { lang }), "wide")),
    field(app.t("brightness"), choice(app.t("brightness"), [["auto", app.t("themeAuto")], ["light", app.t("themeLight"), "sun"], ["dark", app.t("themeDark"), "moon"]], prefs.theme, (theme) => set({ theme }), "wide")),
    h(
      "div",
      { class: "field" },
      h("span", { class: "name" }, app.t("colour")),
      h("div", { class: "swatches", role: "radiogroup", "aria-label": app.t("colour") }, COLORS.map((c) => h("label", { title: app.t(`color_${c}`) }, h("input", { type: "radio", name: "color", checked: prefs.color === c, "aria-label": app.t(`color_${c}`), onchange: () => set({ color: c }) }), h("i", { "data-color": c })))),
    ),
  );
}

function tests(app) {
  const { cloud } = app.snap;
  const test = (kind, body) => app.send("/test", body).then((ok) => ok && app.toast(app.t(kind)));
  return card(
    app.t("testTitle"),
    h("p", {}, app.t("testHint")),
    row(
      button(app.t("testLoudButton"), () => test(cloud ? "testLoudCloud" : "testLoudLocal", { loud: true }), { kind: "outline", lead: "bell" }),
      (!cloud || cloud.calls) && button(app.t("testCallButton"), () => test(cloud ? "testCallCloud" : "testCallLocal", { loud: true, call: true }), { kind: "outline", lead: "ring" }),
      button(app.t("testQuietButton"), () => test("testQuiet", { loud: false }), { kind: "outline", lead: "quiet" }),
    ),
  );
}

function extension(app, cloud) {
  return card(
    app.t("extTitle"),
    h("p", {}, app.t("extHint")),
    h("p", { class: "code" }, cloud.url),
    row(button(app.t("copyAddress"), () => app.copy(cloud.url), { kind: "outline", lead: "copy" }), link(app.t("extGet"), `${PROJECT}#install-the-chrome-extension`, { kind: "btn text" }), link(app.t("androidGet"), `${PROJECT}#install-the-android-app`, { kind: "btn text" })),
  );
}

function account(app) {
  const wipe = h("div", { class: "row" });
  const ask = () => wipe.replaceChildren(h("span", {}, app.t("wipeSure")), button(app.t("deleteYes"), () => app.send("/forget").then((ok) => ok && app.host.forgotten()), { kind: "danger" }), button(app.t("keep"), rest, { kind: "outline" }));
  const rest = () => wipe.replaceChildren(button(app.t("wipe"), ask, { kind: "text bad", lead: "trash" }));
  rest();
  const openElsewhere = async () => {
    const answer = await app.send("/browser");
    if (answer) app.host.openUrl(answer.url);
  };
  return card(
    app.t("accountTitle"),
    app.host.kind === "telegram" && row(button(app.t("openBrowser"), openElsewhere, { kind: "outline", lead: "open" })),
    app.host.signOut && row(button(app.t("signOut"), () => app.host.signOut(app), { kind: "outline", lead: "out" })),
    wipe,
    h("p", { class: "legend" }, icon("help"), app.t("wipeHint")),
  );
}
