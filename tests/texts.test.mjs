// Both languages have every text, with the same blanks, and nothing on the screens is missing.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { ICONS } from "../app/icons.js";
import { TEXTS } from "../app/texts.js";
import { ICON } from "../app/updates.js";
import { describe } from "../shared/alerts.js";
import { RULE_OF } from "../shared/core.js";
import { COLORS } from "../app/prefs.js";
import { SOUNDS } from "../app/sounds.js";
import { VERSION } from "../app/version.js";
import { WORDS } from "../shared/words.js";

const root = new URL("..", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const blanks = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();

for (const [name, { en, bn }] of Object.entries({ screens: TEXTS, messages: WORDS })) {
  test(`${name}: English and Bangla match`, () => {
    assert.deepEqual(Object.keys(bn), Object.keys(en));
    for (const key of Object.keys(en)) assert.equal(blanks(bn[key]), blanks(en[key]), key);
  });
}

const code = [...readdirSync(new URL("app/", root)).filter((f) => f.endsWith(".js") && f !== "texts.js").map((f) => `app/${f}`), "device/page.js", "android/web/engine.js"].map(read).join("\n");

test("every text used on a screen exists", () => {
  const used = [...code.matchAll(/\b(?:t|rich)\("(\w+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 150);
  for (const key of used) assert.ok(key in TEXTS.en, key);
  for (const color of COLORS) assert.ok(TEXTS.en[`color_${color}`], color);
  for (const sound of Object.keys(SOUNDS)) assert.ok(TEXTS.en[`sound_${sound}`], sound);
});

test("no text is left over", () => {
  const built = /^(nav_|skip_|error_|color_|sound_)|(Sell|Buy)$/; // put together from parts in the code
  for (const key of Object.keys(TEXTS.en)) if (!built.test(key)) assert.ok(code.includes(`"${key.replace("_phone", "")}"`), key);
});

test("every problem the server or the extension can report has words", () => {
  const sources = ["server/api.js", "server/engine.js", "device/local.js", "device/connect.js", "device/keeper.js", "app/cloud.js", "shared/core.js"].map(read).join("\n");
  const codes = [...sources.matchAll(/(?:ApiError\(\d+, |ApiProblem\(|SpecError\()"(\w+)"/g)].map((m) => m[1]);
  const technical = new Set(["badRequest", "tooBig", "notFound", "broken"]); // only for programs, shown as "that didn't work"
  assert.ok(codes.length > 15);
  for (const x of codes) assert.ok(technical.has(x) || `error_${x}` in TEXTS.en, x);
});

test("the version is the same everywhere", () => {
  assert.equal(JSON.parse(read("manifest.json")).version, VERSION);
  assert.equal(JSON.parse(read("package.json")).version, VERSION);
});

test("every kind of update has words and an icon, also one from a newer server", () => {
  const sources = ["shared/core.js", "shared/step.js", "server/engine.js", "server/api.js", "device/keeper.js", "device/local.js"].map(read).join("\n");
  const kinds = new Set([...Object.keys(RULE_OF), ...[...sources.matchAll(/kind: "(\w+)"/g)].map((m) => m[1])]);
  assert.ok(kinds.has("alone") && kinds.has("test"));
  for (const kind of kinds) assert.ok(ICONS[ICON[kind]], kind);
  for (const kind of ["problem", "back", "alone", "together", "test", "fromTheFuture"]) {
    for (const lang of ["en", "bn"]) {
      const { title, lines } = describe(lang, "Asia/Dhaka", { t: 1, kind, loud: true });
      assert.ok(title && lines[0] && !/undefined|alert[A-Z]/.test(`${title} ${lines[0]}`), `${lang} ${kind}`);
    }
  }
});
