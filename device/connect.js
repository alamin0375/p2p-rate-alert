// Connects this device to an alert server, so the alerts keep running when it is off.
import { cleanSpec, isStandard } from "../shared/core.js";
import { ApiProblem, cloudApi } from "../app/cloud.js";

/** "rates.me.workers.dev" as "https://rates.me.workers.dev" */
export function readAddress(text) {
  const full = /^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`;
  const url = URL.canParse(full) ? new URL(full) : null;
  const local = url?.hostname === "localhost";
  if (!url || (url.protocol !== "https:" && !local) || (!url.hostname.includes(".") && !local)) throw new ApiProblem("badAddress");
  return url.origin;
}

/** The first half: finds the bot and makes up a code that the user then confirms in Telegram. */
export async function startLink(address, now) {
  const url = readAddress(address);
  const info = await cloudApi(url)("GET", "/info").catch(() => null);
  if (typeof info?.ready !== "boolean") throw new ApiProblem("noServer");
  if (!info.ready) throw new ApiProblem("notReady");
  const code = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { url, bot: info.bot, code, until: now + 10 * 60e3 };
}

const same = (a, b) => JSON.stringify(cleanSpec(a)) === JSON.stringify(cleanSpec(b));

/** Takes this device's alerts and settings along. Returns the server's new state. */
export async function moveAlerts(cloud, mine) {
  const { watches: theirs } = await cloud("GET", "/state");
  const missing = mine.watches.filter((m) => !theirs.some((w) => same(w.spec, m.spec)));
  let moved = 0;
  for (const { spec, paused, waiting } of missing) {
    try {
      const { id } = await cloud("POST", "/watch", { spec });
      if (spec.when === "ready" && !waiting) await cloud("POST", "/watch/ready", { id });
      if (paused) await cloud("POST", "/watch/pause", { id, paused });
      moved++;
    } catch (e) {
      if (e.code !== "full") throw e;
      break;
    }
  }
  // Everyone starts with a standard alert. It is only in the way once someone brings their own.
  if (moved) {
    for (const { id, spec } of theirs.filter((w) => isStandard(w.spec))) {
      if (!mine.watches.some((m) => same(m.spec, spec))) await cloud("POST", "/watch/delete", { id });
    }
  }
  const { lang, zone, quiet } = mine.me;
  return cloud("POST", "/profile", { lang, zone, quiet });
}

/** Is the server gone or broken? Any other problem is an answer from it. */
export const isSilent = (problem) => problem.code === "offline" || problem.code === "broken";

/** What a person can change about an alert. */
const settled = ({ spec, paused, waiting, snooze }) => JSON.stringify([cleanSpec(spec), paused, waiting, snooze]);
const manners = ({ lang, zone, quiet }) => ({ lang, zone, quiet });

/**
 * After the server was silent for a while: passes on what was changed on this device in the meantime.
 * `before` is what the server knew back then, `theirs` what it knows now. If the connection breaks in between,
 * this can simply be done again.
 */
export async function passOn(cloud, before, mine, theirs) {
  const change = (path, body) =>
    cloud("POST", path, body).catch((e) => {
      if (isSilent(e)) throw e;
      return null; // it does not want this one, for example because there are too many alerts
    });
  if (JSON.stringify(manners(mine.me)) !== JSON.stringify(manners(before.me))) await change("/profile", manners(mine.me));
  for (const watch of mine.watches) {
    const { id, spec, paused, waiting, snooze } = watch;
    const old = before.watches.find((w) => w.id === id);
    let there = theirs.watches.find((w) => (old ? w.id === id : same(w.spec, spec)));
    if (old && (!there || settled(old) === settled(watch))) continue;
    if (!there || !same(there.spec, spec)) {
      const answer = await change("/watch", { id: there?.id, spec });
      there = answer?.watches.find((w) => w.id === answer.id);
      if (!there) continue;
    }
    if (spec.when === "ready" && waiting !== there.waiting) await change(waiting ? "/watch/done" : "/watch/ready", { id: there.id });
    if (paused !== there.paused) await change("/watch/pause", { id: there.id, paused });
    if (snooze !== there.snooze && !paused) await change("/watch/snooze", { id: there.id, ms: Math.max(snooze - Date.now(), 0) });
  }
  const gone = before.watches.filter(({ id }) => !mine.watches.some((w) => w.id === id) && theirs.watches.some((w) => w.id === id));
  for (const { id } of gone) await change("/watch/delete", { id });
}
