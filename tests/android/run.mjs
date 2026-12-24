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
const RESTARTS = Number(process.env.RESTARTS ?? 1); // how often the phone is started again
const T = TEXTS.en;

const { _android } = await import("playwright");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * PATIENCE));
const adb = (...args) => execFileSync("adb", args, { maxBuffer: 1e8 }).toString();
const shell = (command) => adb("shell", command);
mkdirSync(PICTURES, { recursive: true });

let failed = 0;
const check = (what, ok, more = "") => {
  console.log(new Date().toISOString().slice(11, 19), ok ? "PASS" : "FAIL", what, ok ? "" : more);
  if (!ok) failed++;
};
/** What is on the screen, also outside of our app, as XML. Empty while something is still moving. */
const screen = () => shell("rm -f /data/local/tmp/ui.xml; uiautomator dump /data/local/tmp/ui.xml > /dev/null 2>&1; cat /data/local/tmp/ui.xml 2> /dev/null || true");
/** The middle of everything on the screen that says this. `text` can be several, as a|b. */
function places(text, xml = screen()) {
  const found = xml.matchAll(new RegExp(`(?:text|content-desc)="(?:${text})"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, "gi"));
  return [...found].map(([, ...sides]) => sides.map(Number)).map(([x1, y1, x2, y2]) => ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }));
}
function tap(text, [place] = places(text)) {
  if (place) shell(`input tap ${place.x} ${place.y}`);
  return Boolean(place);
}
/** The colour of the screen at a place, as #rrggbb. Negative numbers count from the end. */
function colour(x, y) {
  const data = execFileSync("adb", ["exec-out", "screencap"], { maxBuffer: 1e8 }); // width, height, format, colour space, then 4 bytes for each point
  const [width, height] = [data.readUInt32LE(0), data.readUInt32LE(4)];
  const at = data.length - width * height * 4 + ((y < 0 ? height + y : y) * width + (x < 0 ? width + x : x)) * 4;
  return `#${data.subarray(at, at + 3).toString("hex")}`;
}
const picture = (name) => writeFileSync(join(PICTURES, `${name}.png`), execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1e8 }));
/** All texts on the screen, to find out what went wrong. */
const texts = () => [...screen().matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]).join(" | ");
process.on("uncaughtException", (e) => {
  picture("0-stopped-here");
  console.log(`FAIL stopped: ${e.stack}\n  on the screen: ${texts()}`);
  process.exit(1);
});
/** Waits for something to become true. */
async function until(what, test, seconds = 30) {
  const end = Date.now() + seconds * 1000 * PATIENCE;
  let last;
  do {
    try {
      last = await test();
    } catch (e) {
      last = e.message; // a phone that is just starting does not always answer
      await sleep(1000);
      continue;
    }
    if (last) return check(what, true) ?? last;
    await sleep(500);
  } while (Date.now() < end);
  check(what, false, `${last}\n  on the screen: ${texts()}`);
  return null;
}

// ---------------------------------------------------------------- Pretend Binance, behind a real certificate

const market = { rate: 134.35, asked: [] };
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
  if (req.url.includes("adv/search")) market.asked.push(Date.now());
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
// A slow test phone is busy long after its start, and says "System UI isn't responding" meanwhile.
shell("settings put global hide_error_dialogs 1; timeout 90 am wait-for-broadcast-idle > /dev/null 2>&1 || true");
for (let i = 0; i < 5 && tap("Wait"); i++) await sleep(5000);
shell("logcat -c");

/** Our notifications right now. Android also mentions them elsewhere in this long list, but there without a title. */
const notices = () =>
  shell("dumpsys notification --noredact")
    .split(/NotificationRecord\(/)
    .slice(1)
    .filter((x) => x.includes(`pkg=${APP}`) && !x.includes("mArchive"))
    .map((x) => {
      const [, flags] = x.match(/Notification\(channel=[^\n]*? flags=(\S+)/) ?? []; // names since Android 15, a number before
      return {
        channel: x.match(/Notification\(channel=(\S+)/)?.[1],
        category: x.match(/Notification\(channel=[^\n]*? category=(\w+)/)?.[1],
        title: x.match(/android\.title=\S+ \((.*)\)/)?.[1],
        text: x.match(/android\.bigText=\S+ \((.*?)\)\n/s)?.[1],
        actions: [...x.matchAll(/\[\d+\] "(.*?)"/g)].map((m) => m[1]),
        insistent: /INSISTENT/.test(flags) || (Number(flags) & 4) === 4,
      };
    })
    .filter((x) => x.title);
const find = (channel) => notices().find((n) => n.channel === channel);

// ---------------------------------------------------------------- The first visit

/** Brings our screens to the front. */
async function front() {
  shell(`am start -W -n ${APP}/.MainActivity`);
  for (let i = 0; i < 40 && !shell("dumpsys window | grep mCurrentFocus || true").includes(APP); i++) await sleep(500);
  await sleep(500);
}
await front();
const [device] = await _android.devices();
device.setDefaultTimeout(60000 * PATIENCE);
/** The page of the screens; the engine has a page of its own. */
async function open() {
  for (let i = 0; i < 60; i++) {
    for (const view of device.webViews().filter((v) => v.pkg() === APP)) {
      const page = await view.page().catch(() => null);
      for (const p of page?.context().pages() ?? []) {
        if (!p.url().includes("page.html")) continue;
        p.setDefaultTimeout(30000 * PATIENCE);
        return p;
      }
    }
    await sleep(1000);
  }
  throw new Error("The app has no page");
}
let page = await open();
const button = (key) => page.getByRole("button", { name: T[key], exact: true }).first();

await until("the first questions are there", () => page.getByText(T.welcomeTitle).isVisible());
picture("1-first-questions");
await page.getByRole("button", { name: "bKash", exact: true }).click();
await page.getByText(T.runsReadySell, { exact: true }).click();
await button("welcomeGo").click();
await until("Android asks whether it may notify", () => /"Allow"/i.test(screen()));
picture("2-asks-for-notifications");
tap("Allow");
await until("it waits for a payment", () => page.locator(".hero").getByText(T.waitingSell).isVisible());
await until("the rate comes from Binance, through the phone", async () => /134\.35/.test(await page.locator(".hero").innerText()));
await until("it asks to keep working in the background", () => page.getByText(T.needBattery).isVisible());
picture("3-waiting");
await button("allow").click();
await until("Android asks about that too", () => /run in (the )?background/i.test(screen())); // our own page has a button "Allow" as well
tap("Allow");
await until("and allows it", () => shell("dumpsys deviceidle whitelist").includes(APP));
const bars = () => `${colour(3, 3)} ${colour(3, -3)}`;
if (!(await until("the bars at the top and the bottom belong to the app", () => bars() === "#f5f5f5 #ffffff"))) console.log("  but they are", bars());
await until("then the reminder is gone", async () => !(await page.getByText(T.needBattery).isVisible()));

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
/** Opens the notifications, and the one with this title in full, until a text is there. */
const panel = (what, title, text = title) =>
  until(what, () => {
    shell("cmd statusbar expand-notifications");
    const xml = screen();
    if (places(text, xml).length) return true;
    const [ours] = places(title, xml);
    if (ours) tap("", places("Expand", xml).sort((a, b) => Math.abs(a.y - ours.y) - Math.abs(b.y - ours.y)));
    return false;
  }, 40);
check("Android treats it as a reminder, which is never muted", near?.category === "reminder", near?.category);
await panel("the notification shows its buttons", "Almost at target: 134\\.57 BDT", "I sold it");
picture("5-notification");
check('"I sold it" can be pressed there', tap("I sold it"));
await until("then it is silent until the next payment", async () => JSON.parse(await page.evaluate(() => window.phone.load("me"))).watches[0].waiting === true);
check("and the alert is gone", !find("loud_bell"));
shell("cmd statusbar collapse");
market.rate = 135.4;
await sleep(95e3 / PATIENCE); // an alert that rests only looks every 5 minutes, but opening the app has to show the rate of that moment
await front();
await until("opening the app shows the rate of this moment", async () => /135\.40/.test(await page.locator(".hero").innerText()));
check("in the notification bar as well", find("rate")?.title?.startsWith("135.40 BDT"), find("rate")?.title);
check("without any alert", !find("loud_bell"));

// ---------------------------------------------------------------- Call me, widget, restart

await front();
await page.evaluate(() => window.goTo("settings"));
await button("testCallButton").click();
const ring = await until("Call me rings", () => find("call"));
check("until someone looks", ring?.insistent === true, JSON.stringify(ring));
await panel("and is on top of the notifications", "Test call");
picture("6-call");
shell("cmd statusbar collapse");
await front();
await page.locator("main").evaluate((main) => (main.scrollTop = 420));
await sleep(500);
picture("7-settings");

await button("addWidget").click();
await sleep(3000);
await until("Android offers the widget", () => /Add to home screen|Add automatically/i.test(screen()));
picture("8-widget");
tap("Add to home screen|Add automatically");
const widgets = () => shell("dumpsys appwidget").split(/\nWidgets:/)[1]?.split(/\nHosts:/)[0] ?? "";
await until("the widget is added", () => widgets().includes(`${APP}.RateWidget`));
shell("input keyevent KEYCODE_HOME");
let page2 = false;
await until("and shows the rate on the home screen", async () => {
  if (/"135\.40"/.test(screen())) return true;
  shell((page2 = !page2) ? "input swipe 900 1100 100 1100 250" : "input keyevent KEYCODE_HOME"); // it may be on the next page
  await sleep(1500);
  return false;
});
picture("9-home-screen");

adb("install", "-r", APK);
await until("after an update it goes on by itself", () => shell(`dumpsys activity services ${APP}`).includes("CheckService"));
market.rate = 134.2;
await front();
page = await open();
await button("refresh").click();
await until("knows everything it knew, and asks Binance at once when someone presses refresh", async () => /134\.20[^]*Waiting/.test(await page.locator(".hero").innerText()));

// ---------------------------------------------------------------- A phone on the table, and one that starts again

await button("gotPaid").click();
await button("startAlerts").click();
await until("paid again", () => page.locator(".hero").getByText("500 USDT").isVisible());
shell("input keyevent KEYCODE_HOME");
shell("cmd connectivity airplane-mode enable");
await sleep(3000);
look(); // finds nobody, and the next alarm is two minutes away
await sleep(5000);
market.rate = 134.05;
shell("cmd connectivity airplane-mode disable");
await until("back from airplane mode, it does not wait for the next alarm", () => find("rate")?.title?.startsWith("134.05 BDT"), 60);

// Asleep, not charging, and without the permission to ignore the battery saver: the worst case.
shell(`cmd deviceidle whitelist -${APP}; dumpsys battery unplug; input keyevent KEYCODE_SLEEP; dumpsys deviceidle enable all; dumpsys deviceidle force-idle deep`);
await sleep(5000);
const depth = () => shell("dumpsys deviceidle get deep").trim();
check("the phone is in its deepest sleep", depth() === "IDLE", depth());
const slept = Date.now();
const looks = () => market.asked.filter((t, i, all) => t > slept && t - (all[i - 1] ?? 0) > 20000).map((t) => Math.round((t - slept) / 1000)); // one look can ask for several pages
market.rate = 134.9;
await until("it goes on checking while the phone sleeps", () => looks().length >= 2, 330);
console.log(`  looked after ${looks().join(" and ")} seconds, and the phone is still in: ${depth()}`);
check("and the alert arrives", find("loud_bell")?.title === "Target reached: 134.90 BDT", JSON.stringify(notices()));
shell("dumpsys deviceidle unforce; dumpsys battery reset; input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard");

/** What the app itself had to say, and what went wrong in it. */
const story = () => shell(`logcat -d | grep -E "P2PRateAlert|FATAL|cr_ChildProcess|cr_ChildProc|ActivityManager.*${APP}|WakeUp|ForegroundService.*${APP}" | tail -n 40 || true`);
for (let i = 1; i <= RESTARTS; i++) {
  const rate = (133.7 - i / 10).toFixed(2);
  market.rate = Number(rate);
  market.asked.length = 0;
  adb("reboot");
  await sleep(15000);
  adb("wait-for-device");
  await until("the phone starts again", () => shell("getprop sys.boot_completed").trim() === "1", 300);
  if (await until("and the app goes on by itself", () => find("rate")?.title?.startsWith(`${rate} BDT`), 240)) continue;
  console.log(`  notifications: ${JSON.stringify(notices())}\n  asked for the rate: ${market.asked.map((t) => new Date(t).toISOString().slice(11, 19)).join(", ")}\n${story()}`);
  console.log(shell(`dumpsys activity services ${APP} | head -n 40; dumpsys alarm | grep -A 6 "${APP}" | head -n 20`));
}

// ---------------------------------------------------------------- The file people download

shell("settings put global http_proxy :0");
adb("uninstall", APP);
adb("install", join(root, "download/p2p-rate-alert.apk"));
shell(`am start -W -n ${APP}/.MainActivity`);
await until("the released app starts", () => /set it up for you/.test(screen()), 60);
tap("Start");
await until("it asks for notifications", () => tap("Allow"), 20);
await until("and shows its first screen", () => /Best rate to sell/.test(screen()), 60);
await sleep(8000);
picture("10-released");
console.log("  with the real Binance:", find("rate")?.title);

const log = shell("logcat -d");
check("no crash", !/FATAL EXCEPTION.*\n.*Process: io\.github\.alamin0375\.p2pratealert/.test(log) && !new RegExp(`Fatal signal.*${APP.slice(-15)}`).test(log), log.match(/FATAL EXCEPTION[^]{0,1500}/)?.[0]);
const complaints = log.split("\n").filter((line) => /chromium.*(CONSOLE|Uncaught)/.test(line) && /error|uncaught/i.test(line));
check("no errors on the pages", !complaints.length, complaints.join("\n"));

console.log(`  what the engine said: ${shell("logcat -d -s P2PRateAlert:*").trim()}`);
console.log(failed ? `${failed} FAILED` : "ALL GOOD");
process.exit(failed ? 1 : 0);
