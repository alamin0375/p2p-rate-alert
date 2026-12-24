// Lets someone's Telegram ring. Bots cannot call people, so this uses CallMeBot (https://www.callmebot.com),
// a free service by someone else. It only calls people who have allowed it by writing to its own bot,
// and it learns their Telegram username and the sentence it reads out, nothing more.
const SERVICE = "https://api.callmebot.com/start.php";
export const ALLOW = "https://t.me/CallMeBot_txtbot?start=start";
export const CALL_PAUSE = 70e3; // it makes at most one call a minute

const VOICES = { en: "en-US-Standard-B", bn: "bn-IN-Standard-A" };

/** It answers nearly everything with "OK" and explains in words what went wrong. */
const PROBLEMS = [
  ["permission denied", "callNotAllowed"],
  ["not activated", "callNotAllowed"],
  ["as spam", "callNotAllowed"],
  ["calls disabled", "callPrivacy"],
  ["too many requests", "busy"],
  ["there was an error", "callFailed"],
];

/** Resolves when the call is over: null if it went out, "busy", or the name of a text that says why not. */
export async function ring(fetch, username, text, lang) {
  const query = new URLSearchParams({ user: `@${username}`, text: text.slice(0, 250), lang: VOICES[lang] ?? VOICES.en, rpt: "2", cc: "no", timeout: "40" });
  try {
    const res = await fetch(`${SERVICE}?${query}`, { signal: AbortSignal.timeout(90000) });
    if (res.status === 503) return "busy";
    const page = (await res.text()).toLowerCase();
    const problem = PROBLEMS.find(([words]) => page.includes(words))?.[1];
    if (problem) return problem;
    return res.status === 200 ? null : "callFailed"; // 203 and 208 mean that nothing was sent
  } catch {
    return "callFailed";
  }
}
