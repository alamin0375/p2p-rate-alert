// The first visit: the few answers that matter most, instead of the long form.
import { fmtRate } from "../shared/alerts.js";
import { isStandard } from "../shared/core.js";
import { Editor } from "./editor.js";
import { button, card, number } from "./controls.js";
import { h, icon } from "./dom.js";
import { outlook } from "./outlook.js";

/** True until the first questions are answered or skipped, or the alert was changed in any other way. */
export const isNew = ({ snap, host }) => !host.prefs.welcomed && snap.watches.length === 1 && isStandard(snap.watches[0].spec);

/** Kept while it is open, so nothing gets lost when the screen is drawn again. */
export function welcome(app) {
  app.first ??= new Welcome(app, app.snap.watches[0], structuredClone(app.snap.watches[0].spec));
  return app.first.el;
}

class Welcome extends Editor {
  build() {
    const { target } = this.spec.rules;
    const { price } = this.watch.view;
    const wish = (rate) => {
      Object.assign(target, { rate, on: rate !== null });
      this.note.show(rate);
    };
    const goal = number("target", null, wish, { unit: this.spec.fiat, placeholder: price ? fmtRate(price) : "" });
    const input = goal.querySelector("input");
    input.setAttribute("aria-label", this.t("welcomeTarget"));
    this.note = outlook(this.app, () => this.look(), (rate) => {
      input.value = fmtRate(rate).replaceAll(",", "");
      wish(Number(input.value));
    });
    this.goalHint = h("small", {});
    this.drawRuns();
    return [
      h("div", { class: "title" }, h("div", {}, h("h1", {}, this.t("welcomeTitle")), h("p", {}, this.t("welcomeHint")))),
      card(this.t("welcomeSide"), this.market()),
      card(this.t("welcomePay"), this.pays),
      card(this.t("welcomeWhen"), this.runs),
      card(this.t("welcomeTarget"), goal, this.note.el, this.goalHint),
      h("p", { class: "who-counts" }, icon("shield"), h("span", {}, this.t("onlyVerified"), " ", this.t("changeLater"))),
      this.preview,
      h("div", { class: "actions" }, h("button", { class: "btn primary", type: "submit" }, this.t("welcomeGo")), button(this.t("welcomeSkip"), () => this.finish(), { kind: "outline" })),
    ];
  }

  /** Buying or selling changes a few words, so this is drawn again with them. */
  drawRuns() {
    super.drawRuns();
    this.runs.firstChild.remove(); // the card already asks the question
    if (this.goalHint) this.goalHint.textContent = this.t(this.spec.side === "SELL" ? "welcomeTargetHint" : "welcomeTargetHintBuy");
  }

  saved() {
    this.finish();
    this.app.toast(this.t("welcomeDone"));
  }

  finish() {
    const { phone } = this.app.host;
    if (phone && !phone.state().notifications) phone.fix("notifications");
    clearTimeout(this.timer);
    this.app.first = null;
    this.app.savePrefs({ welcomed: true });
    this.app.main.scrollTop = 0;
    this.app.render(true);
  }
}
