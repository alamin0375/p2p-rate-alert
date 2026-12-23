// How things look as Telegram messages.
import { auto } from "./core.js";
import { describe, fmtRate, fmtTime, watchTitle } from "./alerts.js";
import { marketUrl, offerUrl } from "./market.js";
import { esc } from "./telegram.js";
import { t } from "./words.js";

/** A chat message; `rows` are rows of buttons. */
export const message = (text, rows = []) => ({
  text,
  parse_mode: "HTML",
  link_preview_options: { is_disabled: true },
  reply_markup: { inline_keyboard: rows.map((row) => row.filter(Boolean)).filter((row) => row.length) },
});

/** Opens the app inside Telegram. Telegram only allows this for https addresses. */
export const appButton = (lang, app) => app?.startsWith("https://") && { text: t(lang, "btnApp"), web_app: { url: `${app}/` } };

/** "I sold it", or "I bought it". */
export const doneText = (lang, { side }) => t(lang, side === "SELL" ? "btnSold" : "btnBought");

/** `app` is the server's address. Without one, there is nobody to answer the buttons, so only links are shown. */
export function alertMessage({ lang, zone }, entry, app) {
  const { title, lines, offer } = describe(lang, zone, entry);
  const text = [`<b>${esc(title)}</b>`, ...lines.map(esc), ...(offer.length ? ["", ...offer.map(esc)] : [])].join("\n");
  if (!entry.pair) return message(text, [[appButton(lang, app)]]);

  const goal = entry.events.find((e) => e.target)?.target;
  const next = goal && goal + (entry.pair.side === "SELL" ? 1 : -1) * auto("drop", goal);
  const links = [
    { text: t(lang, "btnOffer"), url: offerUrl(entry.offer) },
    { text: t(lang, "btnMarket"), url: marketUrl(entry.pair) },
  ];
  if (!app) return message(text, [links]);
  return message(text, [
    links,
    [
      next > 0 && { text: t(lang, "btnRaise", { rate: fmtRate(next) }), callback_data: `tgt:${entry.watch}:${Number(next.toPrecision(10))}` },
      { text: t(lang, "btnSnooze"), callback_data: `snz:${entry.watch}` },
      !next && appButton(lang, app),
    ],
    entry.pair.when === "ready" ? [{ text: doneText(lang, entry.pair), callback_data: `done:${entry.watch}` }] : [],
  ]);
}

/** One message for everything that was held back during quiet hours. */
export function digestMessage({ lang, zone }, entries, now, app) {
  const several = new Set(entries.map((e) => e.watch)).size > 1;
  const list = entries.map((entry) => {
    const about = several && entry.pair ? `${watchTitle(lang, entry.pair)}: ` : "";
    return `• ${fmtTime(lang, zone, entry.t, now.t)} · ${esc(about + describe(lang, zone, entry).title)}`;
  });
  const end = now.price && !several ? ["", t(lang, "digestNow", { rate: fmtRate(now.price), fiat: entries[0].pair.fiat })] : [];
  return message([`<b>${t(lang, "digestTitle")}</b>`, ...list, ...end].join("\n"), [[appButton(lang, app)]]);
}
