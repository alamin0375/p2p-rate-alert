// The question before traders count who are not verified merchants, like Binance asks it too.
import { button } from "./controls.js";
import { h, icon } from "./dom.js";

/** Shows the warning and resolves to true only if they want it anyway. Closing it any other way means no. */
export function acceptRisk(app, side) {
  return new Promise((done) => {
    const box = h(
      "dialog",
      { class: "ask", "aria-labelledby": "risk", onclose: () => (box.remove(), done(box.returnValue === "yes")), onclick: (e) => e.target === box && box.close() },
      h(
        "div",
        {},
        h("span", { class: "sign" }, icon("warn")),
        h("h2", { id: "risk" }, app.t("riskTitle")),
        h("p", {}, app.t("riskText")),
        h("ul", {}, h("li", {}, app.t(side === "SELL" ? "riskSell" : "riskBuy")), h("li", {}, app.t("riskChat"))),
        h("div", { class: "row" }, button(app.t("riskNo"), () => box.close(), { kind: "primary", autofocus: true }), button(app.t("riskYes"), () => box.close("yes"), { kind: "outline" })),
      ),
    );
    document.body.append(box);
    box.showModal();
  });
}
