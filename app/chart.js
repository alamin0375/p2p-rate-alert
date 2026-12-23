// The two charts: the rate over time, and the best part of the day.
import { HOUR, zoneOffset } from "../shared/core.js";
import { h } from "./dom.js";

const PAD = { top: 26, right: 14, bottom: 24, left: 52 };

/** Round steps between two values, e.g. 133.8, 134.0, 134.2. */
function ticks(lo, hi, count) {
  const raw = (hi - lo) / count || Math.abs(hi) / 100 || 1;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((x) => x * unit).find((x) => x >= raw);
  const list = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) list.push(Number(v.toPrecision(12)));
  return list;
}

/** Calls draw(width) now and whenever the space for the chart changes. */
function fit(el, draw) {
  let last = 0;
  new ResizeObserver(([{ contentRect }]) => {
    const width = Math.round(contentRect.width);
    if (width && width !== last) draw((last = width));
  }).observe(el);
}

/**
 * `points` is [[time, rate], ...]; a pause longer than `gap` breaks the line.
 * `fmt` = { rate(n), time(t), tick(t) } writes numbers and times the way the reader is used to.
 */
export function rateChart({ points, gap, stepHours, target, targetName, highIsBest, zone, label, fmt, height = 230 }) {
  const plot = h("div", { class: "plot", tabIndex: 0, role: "img", "aria-label": label });
  const tip = h("div", { class: "tip", hidden: true }, h("b", {}), h("span", {}));
  const box = h("div", { class: "chart" }, plot, tip);

  const values = points.map((p) => p[1]);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const spread = Math.max(hi - lo, hi * 0.0008);
  // The target only stretches the scale while it is near; far away it would flatten the line.
  const near = target && target < hi + spread * 1.5 && target > lo - spread * 1.5;
  if (near) [lo, hi] = [Math.min(lo, target), Math.max(hi, target)];
  const room = Math.max(hi - lo, hi * 0.0008) * 0.12;
  [lo, hi] = [lo - room, hi + room];
  const [from, to] = [points[0][0], points.at(-1)[0]];
  const peak = points.reduce((a, b) => ((highIsBest ? b[1] >= a[1] : b[1] <= a[1]) ? b : a));

  fit(plot, (width) => {
    const x = (t) => PAD.left + ((t - from) / (to - from || 1)) * (width - PAD.left - PAD.right);
    const y = (v) => PAD.top + ((hi - v) / (hi - lo)) * (height - PAD.top - PAD.bottom);
    const base = height - PAD.bottom;

    const runs = [];
    points.forEach((p, i) => (i && p[0] - points[i - 1][0] <= gap ? runs.at(-1).push(p) : runs.push([p])));
    const path = (run) => run.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)} ${y(v).toFixed(1)}`).join("");

    const shift = zoneOffset(zone, to) * 60e3;
    const every = stepHours * HOUR * (width < 460 && (to - from) / HOUR / stepHours > 4 ? 2 : 1);
    const times = [];
    for (let t = Math.ceil((from + shift) / every) * every - shift; t <= to; t += every) times.push(t);

    const chip = fmt.rate(peak[1]);
    const chipWidth = chip.length * 7 + 14;
    const chipX = Math.min(Math.max(x(peak[0]) - chipWidth / 2, PAD.left), width - chipWidth - 2);
    const chipY = Math.max(y(peak[1]) - 27, 2);
    const cursor = h("g", { class: "cursor", visibility: "hidden" }, h("line", { y1: PAD.top, y2: base }), h("circle", { r: 5 }));
    const end = points.at(-1);

    plot.replaceChildren(
      h(
        "svg",
        { width, height, viewBox: `0 0 ${width} ${height}` },
        ticks(lo, hi, 4).map((v) => [
          h("line", { class: "grid", x1: PAD.left, x2: width - PAD.right, y1: y(v), y2: y(v) }),
          h("text", { class: "axis", x: 0, y: y(v) + 4 }, fmt.rate(v)),
        ]),
        times.map((t) => h("text", { class: "axis", x: x(t), y: height - 6, "text-anchor": x(t) > width - 30 ? "end" : "middle" }, fmt.tick(t))),
        near && [
          h("line", { class: "goal", x1: PAD.left, x2: width - PAD.right, y1: y(target), y2: y(target) }),
          h("text", { class: "goalname", x: PAD.left + 4, y: y(target) - 6 }, `${targetName} ${fmt.rate(target)}`),
        ],
        runs.map((run) => h("path", { class: "area", d: `${path(run)}L${x(run.at(-1)[0]).toFixed(1)} ${base}L${x(run[0][0]).toFixed(1)} ${base}Z` })),
        runs.map((run) => (run.length > 1 ? h("path", { class: "rate", d: path(run) }) : h("circle", { class: "end", r: 3, cx: x(run[0][0]), cy: y(run[0][1]) }))),
        h("circle", { class: "end", r: 5, cx: x(end[0]), cy: y(end[1]) }),
        h("g", { class: "chip" }, h("rect", { x: chipX, y: chipY, width: chipWidth, height: 20, rx: 6 }), h("text", { x: chipX + chipWidth / 2, y: chipY + 14, "text-anchor": "middle" }, chip)),
        cursor,
      ),
    );

    let at = points.length - 1;
    const show = (i) => {
      at = Math.min(Math.max(i, 0), points.length - 1);
      const [t, v] = points[at];
      cursor.setAttribute("visibility", "visible");
      cursor.setAttribute("transform", `translate(${x(t)} 0)`);
      cursor.lastChild.setAttribute("cy", y(v));
      tip.hidden = false;
      tip.firstChild.textContent = fmt.rate(v);
      tip.lastChild.textContent = fmt.time(t);
      tip.style.left = `${Math.min(Math.max(x(t), 44), width - 44)}px`;
      tip.style.top = `${Math.max(y(v) - 14, 34)}px`;
    };
    const hide = () => {
      cursor.setAttribute("visibility", "hidden");
      tip.hidden = true;
    };
    plot.onpointermove = plot.onpointerdown = (e) => {
      const t = from + ((e.clientX - plot.getBoundingClientRect().left - PAD.left) / (width - PAD.left - PAD.right)) * (to - from);
      let best = 0;
      points.forEach((p, i) => Math.abs(p[0] - t) < Math.abs(points[best][0] - t) && (best = i));
      show(best);
    };
    plot.onpointerleave = plot.onblur = hide;
    plot.onfocus = () => plot.matches(":focus-visible") && show(at);
    plot.onkeydown = (e) => {
      const move = { ArrowLeft: -1, ArrowRight: 1, PageUp: -12, PageDown: 12, Home: -1e9, End: 1e9 }[e.key];
      if (!move) return;
      e.preventDefault();
      show(at + move);
    };
  });
  return box;
}

/** Eight bars, one per 3 hours. `bars` is [{ name, value, text, title }], measured from the weakest part of the day. */
export function dayChart({ bars, best, label, fmt, height = 210 }) {
  const top = Math.max(...bars.map((b) => b.value)) || 1;
  const plot = h("div", { class: "plot", role: "img", "aria-label": label });
  const tip = h("div", { class: "tip", hidden: true }, h("b", {}), h("span", {}));
  fit(plot, (width) => {
    const left = 44;
    const slot = (width - left) / bars.length;
    const wide = Math.min(24, slot * 0.6);
    // With little room, only every second or third name is written, so they never touch.
    const every = Math.ceil((Math.max(...bars.map((b) => b.name.length)) * 6.2 + 8) / slot);
    const y = (v) => 24 + ((top - v) / top) * (height - 24 - 34);
    const base = y(0);
    plot.replaceChildren(
      h(
        "svg",
        { width, height, viewBox: `0 0 ${width} ${height}` },
        ticks(0, top, 3).map((v) => [h("line", { class: "grid", x1: left, x2: width, y1: y(v), y2: y(v) }), h("text", { class: "axis", x: 0, y: y(v) + 4 }, fmt(v))]),
        bars.map((bar, i) => {
          const x = left + slot * i + (slot - wide) / 2;
          const tall = Math.max(base - y(bar.value), 3);
          const show = () => {
            tip.hidden = false;
            tip.firstChild.textContent = bar.text;
            tip.lastChild.textContent = bar.title;
            tip.style.left = `${Math.min(Math.max(x + wide / 2, 60), width - 60)}px`;
            tip.style.top = `${Math.max(base - tall - 8, 40)}px`;
          };
          const hide = () => (tip.hidden = true);
          return h(
            "g",
            { class: `bar ${i === best ? "best" : ""}`, tabindex: 0, onpointerenter: show, onpointerleave: hide, onfocus: show, onblur: hide, "aria-label": `${bar.title}: ${bar.text}` },
            h("rect", { class: "hit", x: left + slot * i, y: 0, width: slot, height: base }),
            h("rect", { class: "fill", x, y: base - tall - 2, width: wide, height: tall, rx: Math.min(8, tall / 2) }),
            i === best && h("text", { class: "value", x: x + wide / 2, y: base - tall - 9, "text-anchor": "middle" }, bar.text),
            i % every === 0 && h("text", { class: "axis", x: x + wide / 2, y: height - 8, "text-anchor": "middle" }, bar.name),
          );
        }),
      ),
    );
  });
  return h("div", { class: "chart" }, plot, tip);
}

/** The same numbers as rows, for anyone who prefers reading to looking. */
export const chartTable = (heads, rows) =>
  h("div", { class: "scroll short" }, h("table", { class: "plain" }, h("thead", {}, h("tr", {}, heads.map((x) => h("th", { scope: "col" }, x)))), h("tbody", {}, rows.map((r) => h("tr", {}, r.map((x) => h("td", {}, x)))))));
