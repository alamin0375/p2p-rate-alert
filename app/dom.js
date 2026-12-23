// Builds page elements. Text always goes in as text, so names from Binance can never run as code.
import { ICONS } from "./icons.js";

const NS = "http://www.w3.org/2000/svg";
const SVG = new Set(["svg", "g", "path", "line", "circle", "rect", "text", "polyline", "polygon", "ellipse"]);

export function h(tag, props = {}, ...children) {
  const svg = SVG.has(tag);
  const el = svg ? document.createElementNS(NS, tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (!svg && key in el && key !== "list") el[key === "class" ? "className" : key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== undefined && c !== null && c !== false && c !== ""));
  return el;
}

export const icon = (name) =>
  h("svg", { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, ICONS[name].map(([tag, attrs]) => h(tag, attrs)));
