// Starts the app's screens on the phone.
import { startPage } from "../../device/page.js";
import { FIAT_OF } from "../../app/zones.js";
import { isDark } from "../../app/look.js";
import { PREFS, ask, store } from "./phone.js";

const { phone } = window;
let app;

app = await startPage({
  kind: "android",
  logo: "logo.png",
  fiat: FIAT_OF[Intl.DateTimeFormat().resolvedOptions().timeZone],
  prefs: PREFS,
  store,
  send: async (method, path, body) => JSON.parse(await ask("send", JSON.stringify({ method, path, body }))),
  openUrl: (url) => phone.open(url),
  share: (url, text) => phone.share(`${text}\n${url}`),
  drawn: () => phone.look(isDark()),
  phone: {
    /** { notifications, battery }: may we show alerts, and may we work while the app is closed? */
    state: () => JSON.parse(phone.state()),
    fix: (what) => phone.fix(what),
    addWidget: () => phone.addWidget(),
  },
});

/** The phone calls these: when the app comes to the front, for the back button, and from a notification. */
window.resumed = async () => {
  if (!(app.watch?.view.checkedAt > Date.now() - 60e3)) await app.host.check().catch(() => {});
  await app.refresh();
};
window.goBack = () => {
  if (app.editor) app.editor.close();
  else if (app.tab !== "home") app.go("home");
  else return false;
  return true;
};
window.goTo = (tab) => app.go(tab);
