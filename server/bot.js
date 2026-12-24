// The Telegram conversation. Works on its own by just sending a rate, so people
// you share the bot with never have to open the app.
import { HOUR, MAX_WATCHES, SpecError, auto, chanceOf, viewOf } from "../shared/core.js";
import { alsoShown, chanceText, fmtGap, fmtMoney, fmtRate, fmtSpan, noRateText, partOfDay, rankText, ruleTexts, sightText, targetFrom, watchTitle, worth } from "../shared/alerts.js";
import { marketUrl, offerUrl } from "../shared/market.js";
import { t } from "../shared/words.js";
import { ApiError, FRESH } from "./engine.js";
import { ALLOW } from "./calls.js";
import { randomCode, sha256 } from "./crypto.js";
import { appButton, doneText, message } from "../shared/messages.js";
import { esc } from "../shared/telegram.js";

const CODE_LIFE = 10 * 60e3;
const SHARE_LIFE = 90 * 24 * HOUR;
const COMMANDS = ["rate", "paid", "sold", "alerts", "call", "pause", "resume", "app", "help"];

/** Connects a bot to this server: where to deliver messages, the menu, the app button. */
export async function setUpBot(engine, token, url) {
  const telegram = engine.telegram(token);
  const me = await telegram.call("getMe");
  const secret = randomCode();
  if (url.startsWith("https://")) {
    await telegram.call("setWebhook", {
      url: `${url}/telegram`,
      secret_token: secret,
      allowed_updates: ["message", "callback_query", "my_chat_member"],
      max_connections: 5,
      drop_pending_updates: true,
    });
    await telegram.call("setChatMenuButton", { menu_button: { type: "web_app", text: t("en", "menuApp"), web_app: { url: `${url}/` } } });
  } else {
    await telegram.call("deleteWebhook");
  }
  for (const [lang, extra] of [["en", {}], ["bn", { language_code: "bn" }]]) {
    const commands = COMMANDS.map((c) => ({ command: c, description: t(lang, `cmd${c[0].toUpperCase()}${c.slice(1)}`) }));
    await telegram.call("setMyCommands", { commands, ...extra });
    await telegram.call("setMyShortDescription", { short_description: t(lang, "botAbout"), ...extra });
    await telegram.call("setMyDescription", { description: t(lang, "botAbout"), ...extra });
  }
  engine.setConfig("bot", { token, id: me.id, name: me.username, url, secret });
  return me.username;
}

export const botLink = (engine, start) => `https://t.me/${engine.bot.name}${start ? `?start=${start}` : ""}`;

export function saveCode(engine, kind, data, life = CODE_LIFE, code = randomCode()) {
  engine.db.all(
    "INSERT INTO codes (code, kind, data, expires) VALUES (?, ?, ?, ?) ON CONFLICT (code) DO UPDATE SET data = excluded.data, expires = excluded.expires",
    code, kind, JSON.stringify(data), engine.now() + life,
  );
  return code;
}

/** What a code stands for, or undefined if it is unknown or too old. Most codes work once. */
export function useCode(engine, kind, code, keep = false) {
  const row = engine.one("SELECT data FROM codes WHERE code = ? AND kind = ? AND expires > ?", String(code), kind, engine.now());
  if (row && !keep) engine.db.all("DELETE FROM codes WHERE code = ?", code);
  return row && JSON.parse(row.data);
}

/** A key that lets one browser act for this person. Only its fingerprint is stored. */
export async function newSession(engine, userId, label) {
  const token = randomCode(24);
  engine.db.all("INSERT INTO sessions (hash, user, label, created) VALUES (?, ?, ?, ?)", await sha256(token), userId, label, engine.now());
  return token;
}

/** A link that gives someone else a copy of an alert, without what is only about its owner. */
export async function shareLink(engine, watch) {
  // Whoever gets it decides for themselves about traders who are not verified, after reading the warning.
  const spec = { ...watch.spec, name: "", amount: null, blocked: [], when: "always", unverified: false };
  const code = (await sha256(JSON.stringify(spec))).slice(0, 20);
  saveCode(engine, "share", spec, SHARE_LIFE, code);
  return botLink(engine, `use_${code}`);
}

// ---------------------------------------------------------------- What it says

const nowLine = (lang, spec, price, skipped) =>
  price
    ? t(lang, spec.side === "SELL" ? "botNowSell" : "botNowBuy", { asset: spec.asset, rate: `<b>${fmtRate(price)}`, fiat: `${spec.fiat}</b>` })
    : noRateText(lang, spec, skipped);

/** An example target a little better than the current rate. */
const example = (spec, price) => {
  const step = auto("drop", price ?? 100);
  const goal = (price ?? 100) + (spec.side === "SELL" ? step : -step);
  return `<code>${fmtRate(goal).replaceAll(",", "")}</code>`;
};

async function hello(engine, user, watch) {
  const { lang } = user.profile;
  const { offers, skipped } = await engine.refresh(watch);
  const price = offers?.[0]?.price;
  await engine.say(
    user.id,
    message(
      [
        esc(t(lang, "botHello", { name: user.name })),
        price || !engine.blind ? nowLine(lang, watch.spec, price, skipped) : t(lang, "botBlind"),
        t(lang, "botHowTarget", { example: example(watch.spec, price) }),
        t(lang, "botAlso"),
      ].join("\n\n"),
      [[appButton(lang, engine.bot.url)]],
    ),
  );
}

/** Without rates of its own, this server needs someone's phone or browser. Says so if none is helping. */
const helpWanted = (engine, lang, series) => (engine.blind && !(series.checkedAt > engine.now() - FRESH) ? [t(lang, "botBlind")] : []);

/** The best rate and what to make of it, line by line. */
function overview(engine, user, { spec }, series) {
  const { lang, zone } = user.profile;
  const { price, rank, day, hours, checkedAt, skipped } = viewOf(spec, series, zone, engine.now());
  const lines = checkedAt || !engine.blind ? [nowLine(lang, spec, price, skipped)] : [];
  const other = price && alsoShown(skipped);
  if (other) lines.push(t(lang, "botSkipped", { rate: fmtRate(other.price) }));
  if (rank) lines.push(rankText(lang, rank));
  if (day) lines.push(t(lang, "botDay", { hi: fmtRate(day.hi), lo: fmtRate(day.lo) }));
  if (hours.gains) lines.push(t(lang, "botBestTime", { time: partOfDay(lang, hours.best) }));
  return [...lines, ...helpWanted(engine, lang, series)];
}

async function showRates(engine, user) {
  const { lang } = user.profile;
  const watches = engine.watches(user.id).slice(0, 3);
  if (!watches.length) return engine.say(user.id, message(t(lang, "botNone"), [[appButton(lang, engine.bot.url)]]));
  for (const watch of watches) {
    const series = await engine.refresh(watch);
    const offers = series.offers ?? [];
    const price = offers[0]?.price;
    const lines = overview(engine, user, watch, series);
    if (watch.spec.name) lines.unshift(esc(watch.spec.name));
    const value = worth(watch.spec, price);
    if (value) lines.push(value.text);
    offers.slice(0, 3).forEach((o, i) => {
      lines.push(
        "",
        `${i + 1}. <a href="${offerUrl(o)}"><b>${fmtRate(o.price)}</b></a> · ${esc(o.trader)}`,
        esc(o.methods.slice(0, 4).join(", ")),
        t(lang, "lineLimit", { min: fmtMoney(o.min), max: fmtMoney(o.max), fiat: watch.spec.fiat }),
      );
    });
    await engine.say(user.id, message(lines.join("\n"), [[{ text: t(lang, "btnMarket"), url: marketUrl(watch.spec) }, appButton(lang, engine.bot.url)]]));
  }
}

function alertList(engine, user) {
  const { lang } = user.profile;
  const watches = engine.watches(user.id);
  if (!watches.length) return message(t(lang, "botNone"), [[appButton(lang, engine.bot.url)]]);
  const blocks = watches.map((w, i) => {
    const price = engine.series(w.series).offers?.[0]?.price;
    const state = w.paused ? t(lang, "botStatePaused") : w.waiting ? t(lang, w.spec.side === "SELL" ? "botStateWaitingSell" : "botStateWaitingBuy") : "";
    const head = `${i + 1}. <b>${esc(watchTitle(lang, w.spec))}</b>${price ? ` · ${fmtRate(price)}` : ""}${state && ` (${state})`}`;
    return [head, ...ruleTexts(lang, w.spec, price).map((x) => `• ${esc(x)}`)].join("\n");
  });
  const buttons = watches.map((w, i) => {
    if (w.spec.when === "ready" && !w.paused) return { text: `${i + 1}. ${w.waiting ? readyText(lang, w.spec) : doneText(lang, w.spec)}`, callback_data: `${w.waiting ? "paid" : "done"}:${w.id}` };
    return { text: t(lang, w.paused ? "btnResume" : "btnPause", { n: i + 1 }), callback_data: `${w.paused ? "run" : "stop"}:${w.id}` };
  });
  const rows = [];
  while (buttons.length) rows.push(buttons.splice(0, 3));
  return message(blocks.join("\n\n"), [...rows, [appButton(lang, engine.bot.url)]]);
}

// ---------------------------------------------------------------- Only after a payment

/** "I got paid", or "I want to buy". */
const readyText = (lang, { side }) => t(lang, side === "SELL" ? "btnPaid" : "btnWant");

const digits = (text) => text.replace(/[০-৯]/g, (d) => d.charCodeAt(0) - 0x9e6);

/**
 * "500", "paid 500 usdt" or "60,000 taka" as { amount, unit }, or {} without a number: then it is the same
 * as last time. A second number is the rate they want: "500 134.5".
 */
export function readAmount(text, { fiat }) {
  const [first, second] = [...digits(text).matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([^\s\d.,]*)/g)].map(([, n, unit]) => [Number(n.replaceAll(",", "")), unit]);
  if (!(first?.[0] > 0 && first[0] <= 1e12)) return {};
  const money = first[1].toUpperCase() === fiat || (fiat === "BDT" && /^(taka|tk|টাকা)$/i.test(first[1]));
  return { amount: first[0], unit: money ? "fiat" : "asset", ...(second?.[0] > 0 && { target: second[0] }) };
}

/** The other way round, for the buttons that ask for something first. */
const given = ([amount, unit, target]) => (amount ? { amount: Number(amount), unit, ...(target && { target: Number(target) }) } : {});

/** Nobody can mean a rate this far from the market. */
const isFar = (rate, price) => Boolean(price) && (rate > price * 1.3 || rate < price * 0.7);

/** Is this target realistic, and if not, which one would be? */
function outlook(engine, user, { id, spec }, series, rate) {
  const { lang, zone } = user.profile;
  const { price, chart } = viewOf(spec, series, zone, engine.now());
  const chance = chanceOf({ price, week: chart.week }, spec.side, rate, engine.now());
  if (!chance || chance.level === "there") return { lines: [], buttons: [] };
  const better = chance.try && fmtRate(chance.try);
  return {
    lines: ["", chanceText(lang, chance, price), ...(better ? [t(lang, "chanceTry", { rate: better })] : [])],
    buttons: better ? [{ text: t(lang, "btnRaise", { rate: better }), callback_data: `tgt:${id}:${better.replaceAll(",", "")}` }] : [],
  };
}

const askWhich = (engine, user, watches, data) =>
  engine.say(user.id, message(t(user.profile.lang, "botWhichPaid"), watches.map((w) => [{ text: watchTitle(user.profile.lang, w.spec), callback_data: data(w) }])));

/** They always got every alert so far. `then` is what they just told us, so their yes can go on from there. */
const askWhen = (engine, user, then) =>
  engine.say(user.id, message(t(user.profile.lang, "botAskWhen"), [[{ text: t(user.profile.lang, "btnOnlyThen"), callback_data: `only:${then}` }, { text: t(user.profile.lang, "btnAlways"), callback_data: "always" }]]));

/** Someone got paid. */
async function paid(engine, user, text) {
  const mine = engine.watches(user.id).filter((w) => w.spec.when === "ready");
  const watches = mine.some((w) => w.waiting) ? mine.filter((w) => w.waiting) : mine;
  const said = (w) => Object.values(readAmount(text, w?.spec ?? engine.defaultSpec())).join(":");
  if (!watches.length) return askWhen(engine, user, `paid:${said()}`);
  if (watches.length > 1) return askWhich(engine, user, watches, (w) => `paid:${w.id}:${said(w)}`);
  return begin(engine, user, watches[0], readAmount(text, watches[0].spec));
}

async function sold(engine, user) {
  const mine = engine.watches(user.id).filter((w) => w.spec.when === "ready");
  const busy = mine.filter((w) => !w.waiting);
  if (!mine.length) return askWhen(engine, user, "sold");
  if (busy.length > 1) return askWhich(engine, user, busy, (w) => `done:${w.id}`);
  return rest(engine, user, busy[0] ?? mine[0]);
}

/** The alert starts, and they hear at once how things look. */
async function begin(engine, user, { id, series: known }, { target, ...rest }) {
  const { lang } = user.profile;
  const far = target && isFar(target, engine.series(known).offers?.[0]?.price);
  engine.setReady(user.id, id, { ...rest, ...(target && !far && { target }) });
  const watch = engine.watch(user.id, id);
  const series = await engine.refresh(watch);
  const { spec } = watch;
  const price = series.offers?.[0]?.price;
  const value = worth(spec, price);
  const goal = spec.rules.target;
  const { lines: hint, buttons } = goal.on ? outlook(engine, user, watch, series, goal.rate) : { lines: [], buttons: [] };
  const lines = [...(value ? [`<b>${value.text}</b>`] : []), ...overview(engine, user, watch, series), ""];
  if (goal.on) lines.push(t(lang, "botTargetIs", { rate: fmtRate(goal.rate), fiat: spec.fiat }), ...hint.slice(1));
  else lines.push(t(lang, spec.side === "SELL" ? "botWhichRateSell" : "botWhichRateBuy", { example: example(spec, price) }));
  lines.push("", t(lang, spec.side === "SELL" ? "botOnSell" : "botOnBuy"));
  if (!rest.amount && spec.side === "SELL") lines.push(t(lang, "botAmountSell"));
  await engine.say(user.id, message(lines.join("\n"), [buttons, [{ text: doneText(lang, spec), callback_data: `done:${id}` }, appButton(lang, engine.bot.url)]]));
  await engine.flush();
}

async function rest(engine, user, { id, spec }) {
  const { lang } = user.profile;
  engine.setWaiting(user.id, id);
  await engine.say(user.id, message(t(lang, spec.side === "SELL" ? "botRestSell" : "botRestBuy"), [[{ text: readyText(lang, spec), callback_data: `paid:${id}` }, appButton(lang, engine.bot.url)]]));
}

/** What people write instead of the command. Some Bangla letters can be typed in two ways, so both sides get the same form. */
const says = (words) => {
  const pattern = new RegExp(`^\\s*(i\\s+)?(just\\s+)?(${words})`.normalize("NFC"), "i");
  return (text) => pattern.test(text.normalize("NFC"));
};
const saysPaid = says("got paid|paid|received|পেমেন্ট পে|টাকা পে|ডলার পে|পেয়েছি|পেলাম");
const saysSold = says("sold|বিক্রি কর|বিক্রি হয়|বেচে");

// ---------------------------------------------------------------- Targets

/** "134", "134.5 bdt", "৳134" or "১৩৪" as a number, otherwise null. */
export function readRate(text) {
  const plain = digits(text);
  const found = plain.trim().match(/^[^\d.,]{0,6}(\d[\d,]*(?:\.\d+)?)[^\d]{0,8}$/);
  const n = found ? Number(found[1].replaceAll(",", "")) : NaN;
  return n > 0 ? n : null;
}

async function setTarget(engine, user, watch, rate) {
  const { lang } = user.profile;
  const series = await engine.refresh(watch);
  const price = series.offers?.[0]?.price;
  if (isFar(rate, price)) {
    const far = t(lang, "botTargetFar", { target: fmtRate(rate), rate: fmtRate(price) });
    const hint = watch.spec.when === "ready" && watch.spec.side === "SELL" ? `\n${t(lang, "botPaidHint", { amount: rate })}` : "";
    return engine.say(user.id, message(far + hint));
  }
  const spec = structuredClone(watch.spec);
  spec.rules.target = { ...spec.rules.target, on: true, rate };
  engine.saveWatch(user.id, { id: watch.id, spec });
  engine.setPaused(user.id, watch.id, false);
  const gap = price && (spec.side === "SELL" ? rate - price : price - rate);
  const lines = [
    `<b>${t(lang, "botTargetSet", { rate: fmtRate(rate), fiat: spec.fiat })}</b>`,
    t(lang, "botTargetFrom", { from: fmtRate(targetFrom(spec)) }),
  ];
  if (price) lines.push(gap > 0 ? t(lang, "botTargetLeft", { rate: fmtRate(price), gap: fmtGap(gap, price) }) : t(lang, "botTargetThere", { rate: fmtRate(price) }));
  const { lines: hint, buttons } = outlook(engine, user, { id: watch.id, spec }, series, rate);
  await engine.say(user.id, message([...lines, ...hint].join("\n"), [buttons, [{ text: t(lang, "btnNoTarget"), callback_data: `untgt:${watch.id}` }, appButton(lang, engine.bot.url)]]));
}

function removeTarget(engine, user, watch) {
  const spec = structuredClone(watch.spec);
  spec.rules.target.on = false;
  if (!Object.values(spec.rules).some((r) => r.on)) spec.rules.peak.on = true;
  engine.saveWatch(user.id, { id: watch.id, spec });
}

// ---------------------------------------------------------------- Calls

/** Explains what makes their Telegram ring, and who does it. */
function explainCalls(engine, user, { username }) {
  const { lang } = user.profile;
  if (!username) return engine.say(user.id, message(t(lang, "botCallNoName")));
  const rows = [[{ text: t(lang, "btnOpenCallMe"), url: ALLOW }], [{ text: t(lang, "btnCallNow"), callback_data: "ring" }], user.calls ? [{ text: t(lang, "btnNoCalls"), callback_data: "noring" }] : []];
  return engine.say(user.id, message(t(lang, "botCallHow", { username: esc(username) }), rows));
}

/** Switches calls on, for the target first of all, and rings once to try it. */
async function startCalls(engine, user, { username }) {
  const { lang } = user.profile;
  if (!username) return engine.say(user.id, message(t(lang, "botCallNoName")));
  if (!engine.allow(`ring ${user.id}`, 1)) return engine.say(user.id, message(t(lang, "callFailed")));
  engine.setCalls(user.id, true, username);
  for (const { id, spec } of engine.watches(user.id)) {
    if (Object.values(spec.rules).some((rule) => rule.call)) continue;
    engine.saveWatch(user.id, { id, spec: { ...spec, rules: { ...spec.rules, target: { ...spec.rules.target, loud: true, call: true } } } });
  }
  await engine.say(user.id, message(t(lang, "botCallRings")));
  engine.call(user.id, user.profile, { t: engine.now(), kind: "test", loud: true, call: true });
}

// ---------------------------------------------------------------- Messages from people

async function start(engine, user, payload, from) {
  const { lang } = user.profile;
  const [kind, code] = [payload.split("_", 1)[0], payload.slice(payload.indexOf("_") + 1)];

  if (kind === "own" && useCode(engine, "own", code)) {
    engine.setConfig("owner", user.id);
    engine.setStatus(user.id, "ok");
    user.status = "ok";
  }
  if (user.status === "gone") {
    engine.setStatus(user.id, "ok");
    user.status = "ok";
  }
  if (user.status !== "ok") return waiting(engine, user);

  if (kind === "link" && /^[\w-]{20,64}$/.test(code)) {
    return engine.say(
      user.id,
      message(esc(t(lang, "botLinkAsk")), [[{ text: t(lang, "btnYesLink"), callback_data: `link:${code}` }, { text: t(lang, "btnNoLink"), callback_data: "nolink" }]]),
    );
  }
  if (payload === "call" && engine.watches(user.id).length) return explainCalls(engine, user, from);
  let watches = engine.watches(user.id);
  if (kind === "use") {
    const spec = useCode(engine, "share", code, true);
    if (!spec) await engine.say(user.id, message(t(lang, "botExpired")));
    else if (watches.length >= MAX_WATCHES) return engine.say(user.id, message(t(lang, "botFull", { max: MAX_WATCHES })));
    else {
      engine.saveWatch(user.id, { spec });
      await engine.say(user.id, message(`${esc(t(lang, "botShared", { title: watchTitle(lang, spec) }))}\n${ruleTexts(lang, spec).map((x) => `• ${esc(x)}`).join("\n")}`));
    }
  }
  if (!engine.watches(user.id).length) engine.saveWatch(user.id, { spec: engine.defaultSpec() });
  watches = engine.watches(user.id);
  await hello(engine, user, watches.at(-1));
  if (kind === "own" && engine.isOwner(user.id)) await engine.say(user.id, message(esc(t(lang, "botOwner", { link: botLink(engine) }))));
}

async function waiting(engine, user) {
  if (user.status === "blocked") return;
  await engine.say(user.id, message(t(user.profile.lang, "botWaiting")));
  const owner = engine.user(engine.config("owner"));
  if (!owner || !engine.allow(`ask ${user.id}`, 1)) return;
  const { lang } = owner.profile;
  await engine.say(
    owner.id,
    message(esc(t(lang, "botAskOwner", { name: user.name })), [
      [{ text: t(lang, "btnAllow"), callback_data: `allow:${user.id}` }, { text: t(lang, "btnBlock"), callback_data: `block:${user.id}` }],
    ]),
  );
}

async function onMessage(engine, { chat, from, text = "" }) {
  if (chat.type !== "private" || from.is_bot || !engine.allow(`chat ${from.id}`, 20)) return;
  const user = engine.user(from.id) ?? engine.addUser(from, engine.config("access") === "approve" ? "waiting" : "ok");
  const { lang } = user.profile;
  const [, typed, more = ""] = text.match(/^\/(\w+)(?:@\w+)?(?:\s+(.*))?$/s) ?? [];
  const command = typed ?? (saysPaid(text) ? "paid" : saysSold(text) ? "sold" : undefined);
  if (command === "start" || user.status === "gone") return start(engine, user, more.trim(), from);
  if (user.status !== "ok") return waiting(engine, user);

  const watches = engine.watches(user.id);
  const pauseAll = (paused) => watches.forEach((w) => engine.setPaused(user.id, w.id, paused));
  switch (command) {
    case "rate":
      return showRates(engine, user);
    case "paid":
      return paid(engine, user, typed ? more : text);
    case "sold":
      return sold(engine, user);
    case "call":
      return explainCalls(engine, user, from);
    case "alerts":
      return engine.say(user.id, alertList(engine, user));
    case "pause":
      pauseAll(true);
      return engine.say(user.id, message(t(lang, "botPaused")));
    case "resume":
      pauseAll(false);
      return engine.say(user.id, message(t(lang, "botResumed")));
    case "app": {
      const url = `${engine.bot.url}/#login=${saveCode(engine, "login", user.id)}`;
      // Telegram makes no buttons for addresses that only exist on the owner's own computer.
      if (!url.startsWith("https://")) return engine.say(user.id, message(`${t(lang, "botLogin")}\n\n<code>${url}</code>`));
      return engine.say(user.id, message(t(lang, "botLogin"), [[{ text: t(lang, "btnBrowser"), url }]]));
    }
    case "stats":
      if (engine.isOwner(user.id)) return engine.say(user.id, message(statsText(engine, lang)));
  }

  const rate = command ? null : readRate(text);
  const first = watches[0] ?? { spec: engine.defaultSpec() };
  const known = first.series && engine.series(first.series).offers?.[0]?.price;
  if (rate && watches.length > 1) {
    const rows = watches.map((w) => [{ text: watchTitle(lang, w.spec), callback_data: `tgt:${w.id}:${rate}` }]);
    return engine.say(user.id, message(t(lang, "botWhich", { target: fmtRate(rate) }), rows));
  }
  if (rate) {
    const watch = watches[0] ?? engine.watch(user.id, engine.saveWatch(user.id, { spec: engine.defaultSpec() }));
    return setTarget(engine, user, watch, rate);
  }
  const key = command === "help" ? "botHelp" : "botUnknown";
  return engine.say(user.id, message(t(lang, key, { example: example(first.spec, known) }), [[appButton(lang, engine.bot.url)]]));
}

export function stats(engine) {
  const people = engine.one("SELECT COUNT(*) AS n FROM users WHERE status = 'ok'").n;
  const waitingFor = engine.db.all("SELECT id, name FROM users WHERE status = 'waiting' ORDER BY created LIMIT 20");
  const watches = engine.one("SELECT COUNT(*) AS n FROM watches WHERE paused = 0").n;
  const checked = engine.one("SELECT MAX(checked) AS at FROM series").at ?? 0;
  return { people, watches, checked, waiting: waitingFor, blind: engine.blind };
}

function statsText(engine, lang) {
  const now = stats(engine);
  return `${t(lang, "botStats", { users: now.people, watches: now.watches })} ${sightText(lang, now, engine.now())}`;
}

/** The owner lets someone in or keeps them out. */
export async function decide(engine, id, allowed) {
  const guest = engine.user(id);
  if (!guest || engine.isOwner(id)) return null;
  engine.setStatus(id, allowed ? "ok" : "blocked");
  if (allowed) await start(engine, { ...guest, status: "ok" }, "", guest);
  return guest;
}

// ---------------------------------------------------------------- Buttons

async function onButton(engine, { id, from, data = "", message: shown }) {
  const user = engine.user(from.id);
  const telegram = engine.telegram();
  const answer = (text) => telegram.call("answerCallbackQuery", { callback_query_id: id, ...(text && { text }) }).catch(() => {});
  if (!user || user.status !== "ok" || !engine.allow(`chat ${from.id}`, 20)) return answer();
  const { lang } = user.profile;
  const replace = (content) =>
    shown && telegram.call("editMessageText", { chat_id: from.id, message_id: shown.message_id, ...content }).catch(() => {});
  const [action, arg, ...more] = data.split(":");
  const [extra] = more;
  const watch = () => engine.watch(user.id, Number(arg));

  try {
    switch (action) {
      case "tgt":
        await answer();
        return await setTarget(engine, user, watch(), Number(extra));
      case "untgt":
        removeTarget(engine, user, watch());
        return await Promise.all([answer(), replace(message(t(lang, "botTargetOff"), [[appButton(lang, engine.bot.url)]]))]);
      case "paid":
        await answer();
        return await begin(engine, user, watch(), given(more));
      case "done":
        await answer();
        return await rest(engine, user, watch());
      case "only": { // from now on only after a payment
        await answer();
        const mine = engine.watches(user.id).filter((w) => w.spec.side === "SELL");
        for (const w of mine) await (arg === "paid" ? begin(engine, user, w, given(more)) : rest(engine, user, w));
        return;
      }
      case "ring":
        await answer();
        return await startCalls(engine, user, from);
      case "noring":
        engine.setCalls(user.id, false);
        return await Promise.all([answer(), replace(message(t(lang, "botCallOff")))]);
      case "always":
        return await Promise.all([answer(), replace(message(t(lang, "botAlways")))]);
      case "snz":
        engine.snooze(user.id, Number(arg), HOUR);
        return await answer(t(lang, "botSnoozed"));
      case "stop":
      case "run":
        engine.setPaused(user.id, Number(arg), action === "stop");
        return await Promise.all([answer(), replace(alertList(engine, user))]);
      case "link":
        if (!/^[\w-]{20,64}$/.test(arg)) return await answer();
        saveCode(engine, "link", await newSession(engine, user.id, "extension"), CODE_LIFE, arg);
        return await Promise.all([answer(), replace(message(t(lang, "botLinked")))]);
      case "nolink":
        return await Promise.all([answer(), replace(message(t(lang, "botNotLinked")))]);
      case "allow":
      case "block": {
        if (!engine.isOwner(user.id)) return await answer();
        const guest = await decide(engine, Number(arg), action === "allow");
        const text = guest && t(lang, action === "allow" ? "botAllowed" : "botBlocked", { name: guest.name });
        return await Promise.all([answer(), text && replace(message(esc(text)))]);
      }
      default:
        return await answer();
    }
  } catch (e) {
    if (e instanceof ApiError || e instanceof SpecError) return answer(t(lang, "botGone"));
    throw e;
  }
}

/** Handles one update from Telegram. */
export async function onUpdate(engine, update) {
  if (!engine.allow(`update ${update.update_id}`, 1)) return; // Telegram sometimes delivers one twice
  const { from } = update.message ?? update.callback_query ?? {};
  if (from) engine.keepUsername(from);
  if (update.message) await onMessage(engine, update.message);
  else if (update.callback_query) await onButton(engine, update.callback_query);
  else if (update.my_chat_member) {
    const { chat, new_chat_member: member } = update.my_chat_member;
    if (chat.type === "private" && member.status === "kicked" && engine.user(chat.id)?.status === "ok") engine.setStatus(chat.id, "gone");
  }
  await engine.flush();
}
