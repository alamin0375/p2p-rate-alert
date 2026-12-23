// Light or dark, and the colour set.
import { COLORS, DEFAULT_PREFS } from "./prefs.js";

const dark = matchMedia("(prefers-color-scheme: dark)");
let current = DEFAULT_PREFS;

export const isDark = () => (current.theme === "auto" ? dark.matches : current.theme === "dark");

export function applyLook(prefs) {
  current = { ...DEFAULT_PREFS, ...prefs };
  const root = document.documentElement;
  root.dataset.theme = isDark() ? "dark" : "light";
  root.dataset.color = COLORS.includes(current.color) ? current.color : "pine";
}
dark.addEventListener("change", () => applyLook(current));
