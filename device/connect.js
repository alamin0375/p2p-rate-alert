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
