// The buttons and form fields every screen uses.
import { h, icon } from "./dom.js";

export const button = (text, onclick, { kind = "", lead, ...rest } = {}) =>
  h("button", { type: "button", class: `btn ${kind}`, onclick, ...rest }, lead && icon(lead), h("span", {}, text));

export const round = (name, label, onclick, { dot, kind = "", ...rest } = {}) =>
  h("button", { type: "button", class: `round ${kind}`, title: label, "aria-label": label, onclick, ...rest }, icon(name), dot && h("i", { class: "dot" }));

export const link = (text, href, { kind = "btn", tail = "open" } = {}) =>
  h("a", { class: kind, href, target: "_blank", rel: "noopener" }, h("span", {}, text), tail && icon(tail));

export const toggle = (label, checked, onchange, hint) =>
  h(
    "label",
    { class: "toggle" },
    h("span", {}, label, hint && h("small", {}, hint)),
    h("input", { type: "checkbox", role: "switch", checked, onchange: (e) => onchange(e.target.checked) }),
  );

let groups = 0;
/** A few choices side by side. `options` is [[value, text, icon?], ...]. */
export function choice(label, options, value, onchange, kind = "") {
  const name = `choice${++groups}`;
  return h(
    "div",
    { class: `choice ${kind}`, role: "radiogroup", "aria-label": label },
    options.map(([id, text, lead]) =>
      h("label", {}, h("input", { type: "radio", name, checked: id === value, onchange: () => onchange(id) }), h("span", {}, lead && icon(lead), text)),
    ),
  );
}

/** A drop-down list. `options` is [[value, text], ...]. */
export function select(options, value, onchange, props = {}) {
  const el = h("select", { ...props, onchange: (e) => onchange(options[e.target.selectedIndex][0]) }, options.map(([, text]) => h("option", {}, text)));
  el.selectedIndex = Math.max(0, options.findIndex(([id]) => id === value));
  return el;
}

/** A drop-down that looks like a small pill. */
export const pill = (options, value, onchange, label) => h("span", { class: "pill" }, select(options, value, onchange, { "aria-label": label }), icon("chevron"));

export const field = (label, control, hint) => h("div", { class: "field" }, h("label", {}, h("span", {}, label), control), hint && h("small", {}, hint));

export const number = (name, value, onchange, { unit, placeholder } = {}) =>
  h(
    "span",
    { class: "box" },
    h("input", { type: "text", inputMode: "decimal", autocomplete: "off", "data-field": name, value: value ?? "", placeholder: placeholder ?? "", oninput: (e) => onchange(readNumber(e.target.value)) }),
    unit && h("em", {}, unit),
  );

/** Accepts Bangla digits and thousands separators. Empty = null; nonsense stays text, so saving can point at it. */
export function readNumber(text) {
  const plain = text.replace(/[০-৯]/g, (d) => d.charCodeAt(0) - 0x9e6).replace(/[,\s]/g, "");
  if (!plain) return null;
  return Number.isFinite(Number(plain)) ? Number(plain) : plain;
}

export const card = (title, ...children) => h("section", { class: "card" }, title && h("h2", {}, title), ...children);
