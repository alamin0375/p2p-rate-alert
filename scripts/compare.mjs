// Does the app still find what Binance itself lists? Runs once a day on GitHub (.github/workflows/binance.yml),
// so a change at Binance gets noticed before people miss alerts.
//
//   npm run compare
import { pathToFileURL } from "node:url";
import { DEFAULT_SPEC, cleanSpec, gain } from "../shared/core.js";
import { Market, MarketError } from "../shared/market.js";

const MARKETS = [
  { fiat: "BDT", side: "SELL" },
  { fiat: "BDT", side: "BUY" },
  { fiat: "BDT", side: "SELL", payTypes: [{ id: "bKash", name: "bKash" }], amount: 10000, unit: "fiat" },
  { fiat: "INR", side: "SELL" },
  { fiat: "PKR", side: "BUY" },
];
const LOOKS = 4; // Rates change all the time. A difference only counts if it is there every time.

/** What Binance's own page shows. */
async function listed(fetch, { asset, fiat, side, payTypes, amount }, publisherType) {
  const body = { page: 1, rows: 20, asset, fiat, tradeType: side, payTypes: payTypes.map((p) => p.id), transAmount: amount ? String(amount) : "", publisherType };
  const res = await fetch("https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) throw new MarketError("unreachable");
  if (!res.ok) throw new MarketError(`http ${res.status}`);
  const { data } = await res.json();
  return data.map(({ adv, advertiser }) => ({ id: adv.advNo, price: Number(adv.price), merchant: advertiser.userType === "merchant" })).sort((a, b) => gain(side, b.price, a.price));
}

/** Looks once. Returns { app, binance, problem }, with the best rate of both. */
export async function compare(market, fetch = globalThis.fetch) {
  const spec = cleanSpec({ ...DEFAULT_SPEC, ...market });
  const [{ offers, skipped }, verified, everyone] = await Promise.all([new Market({ fetch }).offers(spec), listed(fetch, spec, "merchant"), listed(fetch, spec, null)]);
  const [top] = verified;
  const result = { app: offers[0]?.price, binance: top?.price };
  const problem = () => {
    if (!top) return "Binance lists no verified merchants";
    if (verified.some((ad) => !ad.merchant)) return "Binance's filter for verified merchants lets others through";
    if (everyone.some((ad) => ad.merchant && gain(spec.side, ad.price, top.price) > 0)) return "Binance's filter for verified merchants leaves some out";
    if (skipped.some((ad) => ["method", "limit", "merchant"].includes(ad.why))) return "Binance's filters let through what they should not";
    if (![offers[0], ...skipped].some((ad) => ad?.price === top.price)) return "the app does not show Binance's best rate";
    return null;
  };
  return { ...result, problem: problem() };
}

async function main() {
  let failed = false;
  for (const market of MARKETS) {
    const name = [market.side, "USDT", market.fiat, market.payTypes?.[0].name, market.amount].filter(Boolean).join(" ");
    let result;
    for (let look = 1; look <= LOOKS; look++) {
      if (look > 1) await new Promise((r) => setTimeout(r, 4000));
      result = await compare(market).catch((e) => ({ problem: e.message }));
      if (!result.problem) break;
    }
    const { app, binance, problem } = result;
    if (/^(http (401|403|429|451)|unreachable)$/.test(problem)) {
      console.log(`::warning::Binance does not answer this computer (${problem}), so there is nothing to compare.`);
      return;
    }
    console.log(problem ? `::error::${name}: ${problem} (app ${app}, Binance ${binance})` : `${name}: app ${app}, Binance ${binance}${app === binance ? "" : ", which is shown with the reason why it doesn't count"}`);
    failed ||= Boolean(problem);
  }
  process.exitCode = failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
