// Tries the Android app on a real Android, with pretend rates. Needs a running emulator or a phone
// for tests (adb root has to work), Playwright, openssl and the test build of the app:
//
//   cd android && gradle assembleDebug && cd ..
//   node tests/android/run.mjs
//
// Pictures go to android/app/build/pictures.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer as createWebServer } from "node:https";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { TEXTS } from "../../app/texts.js";
import { offer } from "../world.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const APP = "io.github.alamin0375.p2pratealert";
const APK = join(root, "android/app/build/outputs/apk/debug/app-debug.apk");
const PICTURES = join(root, "android/app/build/pictures");
const PATIENCE = Number(process.env.PATIENCE ?? 1); // more for slow machines
const T = TEXTS.en;

const { _android } = await import("playwright");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * PATIENCE));
const adb = (...args) => execFileSync("adb", args, { maxBuffer: 1e8 }).toString();
const shell = (command) => adb("shell", command);
mkdirSync(PICTURES, { recursive: true });

let failed = 0;
const check = (what, ok, more = "") => {
  console.log(ok ? "PASS" : "FAIL", what, ok ? "" : more);
  if (!ok) failed++;
};
const picture = (name) => writeFileSync(join(PICTURES, `${name}.png`), execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1e8 }));
/** Waits for something to become true. */
async function until(what, test, seconds = 30) {
  let last;
  for (let i = 0; i < seconds * 2; i++) {
    last = await test();
    if (last) return check(what, true) ?? last;
    await sleep(500);
  }
  check(what, false, String(last));
  return null;
}

// ---------------------------------------------------------------- Pretend Binance, behind a real certificate

const market = { rate: 134.35, asked: 0 };
const folder = mkdtempSync(join(tmpdir(), "p2p-"));
const ssl = (...args) => execFileSync("openssl", args, { cwd: folder, stdio: "pipe" }).toString();
ssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "2", "-subj", "/CN=Test only", "-addext", "basicConstraints=critical,CA:TRUE");
ssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "site.key", "-out", "site.csr", "-subj", "/CN=p2p.binance.com");
writeFileSync(join(folder, "names"), "subjectAltName=DNS:p2p.binance.com,DNS:raw.githubusercontent.com");
ssl("x509", "-req", "-in", "site.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "2", "-extfile", "names", "-out", "site.pem");

const site = createWebServer({ key: readFileSync(join(folder, "site.key")), cert: readFileSync(join(folder, "site.pem")) }, (req, res) => {
  req.resume();
  const methods = ["bKash", "Nagad", "Rocket", "Bank Transfer", "Upay"].map((name) => ({ identifier: name.replace(" ", ""), tradeMethodName: name }));
  const offers = () => [offer(market.rate, { name: "PadmaTrade" }), offer(market.rate - 0.06, { name: "QuickTaka" }), offer(market.rate - 0.1, { name: "SylhetCoins" }), offer(market.rate - 0.15, { name: "MeghnaP2P" })];
  if (req.url.includes("adv/search")) market.asked++;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(req.url.includes("trade-methods") ? { code: "000000", data: methods } : req.url.includes("adv/search") ? { code: "000000", data: offers() } : { version: "0.0.1" }));
}).listen(0);
// The phone sends everything through this. Requests to other places are refused.
const proxy = createServer((phone) => {
  phone.once("data", (hello) => {
    if (!/^CONNECT (p2p\.binance\.com|raw\.githubusercontent\.com):443 /.test(hello.toString("latin1"))) return phone.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    const inside = connect(site.address().port, "127.0.0.1", () => {
      phone.write("HTTP/1.1 200 OK\r\n\r\n");
      phone.pipe(inside).pipe(phone);
    });
    inside.on("error", () => phone.destroy());
    phone.on("error", () => inside.destroy());
  });
  phone.on("error", () => {});
}).listen(0);

// ---------------------------------------------------------------- Getting ready

adb("root");
await sleep(3000);
adb("wait-for-device");
const name = `${ssl("x509", "-in", "ca.pem", "-noout", "-subject_hash_old").trim()}.0`;
const trusted = "/data/misc/user/0/cacerts-added";
adb("push", join(folder, "ca.pem"), "/data/local/tmp/ca.pem");
shell(`mkdir -p ${trusted} && cp /data/local/tmp/ca.pem ${trusted}/${name} && chown -R system:system ${trusted} && chmod 755 ${trusted} && chmod 644 ${trusted}/${name} && restorecon -R ${trusted}`);
shell(`settings put global http_proxy 10.0.2.2:${proxy.address().port}`);
spawnSync("adb", ["uninstall", APP]);
adb("install", APK);
shell("logcat -c");

const notices = () => shell(`dumpsys notification --noredact`).split(/NotificationRecord\(/).slice(1).filter((x) => x.includes(`pkg=${APP}`) && !x.includes("mArchive")).map((x) => ({
  channel: x.match(/Notification\(channel=(\S+)/)?.[1], title: x.match(/android\.title=\S+ \((.*)\)/)?.[1], text: x.match(/android\.bigText=\S+ \((.*?)\)\n/s)?.[1], actions: [...x.matchAll(/\[\d+\] "(.*?)"/g)].map((m) => m[1]), insistent: /flags=\S*INSISTENT/.test(x),
}));
const find = (channel) => notices().find((n) => n.channel === channel);

// ---------------------------------------------------------------- The first visit

shell(`am start -W -n ${APP}/.MainActivity`);
const [device] = await _android.devices();
device.setDefaultTimeout(60000 * PATIENCE);
/** The page of the screens; the engine has a page of its own. */
async function open() {
  for (let i = 0; i < 60; i++) {
    for (const view of device.webViews().filter((v) => v.pkg() === APP)) {
      const page = await view.page().catch(() => null);
      for (const p of page?.context().pages() ?? []) if (p.url().includes("page.html")) return p;
    }
    await sleep(1000);
  }
  throw new Error("The app has no page");
}
const page = await open();
page.setDefaultTimeout(30000 * PATIENCE);
const button = (key) => page.getByRole("button", { name: T[key], exact: true }).first();

await until("the first questions are there", () => page.getByText(T.welcomeTitle).isVisible());
picture("1-first-questions");
await page.getByRole("button", { name: "bKash", exact: true }).click();
await page.getByText(T.runsReadySell, { exact: true }).click();
await button("welcomeGo").click();
await sleep(2500);
picture("2-asks-for-notifications");
check("Android asks whether it may notify", shell("dumpsys activity activities").includes("GrantPermissionsActivity"));
shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`);
shell(`cmd deviceidle whitelist +${APP}`);
shell("input keyevent KEYCODE_BACK");
await sleep(2000);
await until("it waits for a payment", () => page.locator(".hero").getByText(T.waitingSell).isVisible());
await until("the rate comes from Binance, through the phone", async () => /134\.35/.test(await page.locator(".hero").innerText()));
picture("3-waiting");

// ---------------------------------------------------------------- Working in the background

await until("the rate is in the notification bar", () => find("rate")?.title?.startsWith("134.35 BDT"));
check("the background service runs", shell(`dumpsys activity services ${APP}`).includes("CheckService"));
check("and is booked for the next look", new RegExp(`ELAPSED_WAKEUP[^\\n]*${APP}[^]{0,300}?walarm\\*:check`).test(shell("dumpsys alarm")), shell("dumpsys alarm").split("\n").filter((x) => x.includes(APP)).slice(0, 8).join("\n"));

await button("gotPaid").click();
await page.locator(".hero [data-field=amount]").fill("500");
await page.locator(".hero [data-field=target]").fill("134.6");
await until("the note says whether that is realistic", async () => /Realistic/.test(await page.locator(".hero .outlook").innerText()));
picture("4-paid");
await button("startAlerts").click();
await until("the alert runs", () => page.locator(".hero").getByText("500 USDT").isVisible());

shell("input keyevent KEYCODE_HOME");
await sleep(1500);
market.rate = 134.57;
/** What the phone's own alarm does every two minutes, without waiting for it. */
const look = () => shell(`am start-foreground-service -n ${APP}/.CheckService -a check`);
look();
const near = await until("closed, and close to the target: a loud alert", () => find("loud_bell"));
check("it says what happened", near?.title === "Almost at target: 134.57 BDT" && near?.text?.includes("500 USDT = 67,285 BDT"), JSON.stringify(near));
check("with the two buttons", near?.actions.join() === "All offers,I sold it", JSON.stringify(near?.actions));
shell("cmd statusbar expand-notifications");
await sleep(2500);
picture("5-notification");

/** Taps something outside of our page. `text` can be several, as a|b. */
const tap = async (text) => {
  shell("uiautomator dump /data/local/tmp/ui.xml");
  const xml = shell("cat /data/local/tmp/ui.xml");
  const [, x1, y1, x2, y2] = xml.match(new RegExp(`(?:text|content-desc)="(?:${text})"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, "i")) ?? [];
  if (x1 === undefined) {
    console.log("  on the screen:", [...xml.matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]).join(" | "));
    return false;
  }
  shell(`input tap ${(Number(x1) + Number(x2)) / 2} ${(Number(y1) + Number(y2)) / 2}`);
  return true;
};
check('"I sold it" can be pressed there', await tap("I sold it"));
await until("then it is silent until the next payment", async () => JSON.parse(await page.evaluate(() => window.phone.load("me"))).watches[0].waiting === true);
check("and the alert is gone", !find("loud_bell"));
shell("cmd statusbar collapse");
market.rate = 135.4;
look();
await until("it goes on recording the rate", () => find("rate")?.title?.startsWith("135.40") || (look(), false), 60);
check("without telling anything", !find("loud_bell"));

// ---------------------------------------------------------------- Call me, widget, restart

shell(`am start -n ${APP}/.MainActivity`);
await sleep(1500);
await page.evaluate(() => window.goTo("settings"));
await button("testCallButton").click();
const ring = await until("Call me rings", () => find("call"));
check("until someone looks", ring?.insistent === true, JSON.stringify(ring));
shell("cmd statusbar expand-notifications");
await sleep(2000);
picture("6-call");
shell("cmd notification cancel_all 2>/dev/null; cmd statusbar collapse");
await page.locator("main").evaluate((main) => (main.scrollTop = 420));
await sleep(500);
picture("7-settings");

await button("addWidget").click();
await sleep(3000);
picture("8-widget");
if (await tap("Add to home screen|ADD AUTOMATICALLY|Add automatically")) await sleep(2000);
shell("input keyevent KEYCODE_HOME");
await sleep(2500);
picture("9-home-screen");
check("the widget is on the home screen", shell("dumpsys appwidget").includes(`${APP}/${APP}.RateWidget`));

adb("install", "-r", APK);
await until("after an update it goes on by itself", () => shell(`dumpsys activity services ${APP}`).includes("CheckService"));
market.rate = 134.2;
look();
await until("with everything it knew", () => find("rate")?.title?.startsWith("134.20 BDT") || (look(), false), 60);

const log = shell("logcat -d");
check("no crash", !/FATAL EXCEPTION[^]*?p2pratealert/.test(log) && !new RegExp(`Fatal signal.*${APP.slice(-15)}`).test(log), log.match(/FATAL EXCEPTION[^]{0,1500}/)?.[0]);
const complaints = log.split("\n").filter((line) => /chromium.*(CONSOLE|Uncaught)/.test(line) && /error|uncaught/i.test(line));
check("no errors on the pages", !complaints.length, complaints.join("\n"));

shell("settings put global http_proxy :0");
console.log(failed ? `${failed} FAILED` : "ALL GOOD");
process.exit(failed ? 1 : 0);
