// Reads public Binance P2P offers. No login, no cookies.
import { DOLLARS, gain } from "./core.js";

const BASE = "https://p2p.binance.com/bapi/c2c";
const SEARCH = "/v2/friendly/c2c/adv/search"; // what Binance's own P2P page uses
const PUBLIC = "/v1/public/c2c/agent/ad-list"; // documented by Binance; top 20 only, used as a backup
const METHODS = "/v1/public/c2c/agent/trade-methods";

const ROWS = 20;
const MAX_PAGES = 5;
const SHOWN = 8;
const TINY = 10; // dollars

export class MarketError extends Error {}

const fromSearch = ({ adv, advertiser }) => ({
  id: adv.advNo,
  price: Number(adv.price),
  min: Number(adv.minSingleTransAmount),
  max: Number(adv.dynamicMaxSingleTransAmount ?? adv.maxSingleTransAmount),
  methods: (adv.tradeMethods ?? []).map((m) => m.tradeMethodName || m.identifier).filter(Boolean),
  methodIds: (adv.tradeMethods ?? []).map((m) => m.identifier),
  trader: advertiser.nickName,
  merchant: advertiser.userType === "merchant",
  orders: Number(advertiser.monthOrderCount ?? 0),
  finish: Number(advertiser.monthFinishRate ?? 0) * 100,
});

// This feed gives limits in coin, not in currency.
const fromPublic = (ad) => ({
  id: ad.adNo,
  price: Number(ad.price),
  min: Math.round(ad.minTransAmount * ad.price),
  max: Math.round(ad.maxTransAmount * ad.price),
  methods: ad.tradeMethods ?? [],
  methodIds: ad.tradeMethods ?? [],
  trader: ad.advertiser.nickName,
  merchant: ad.advertiser.userType === "merchant",
  orders: Number(ad.advertiser.monthOrderCount ?? 0),
  finish: Number(ad.advertiser.monthFinishRate ?? 0) * 100,
});

/** Why an offer does not count for this alert, or null if it does. */
export function rejects(spec, ad) {
  if (spec.blocked.includes(ad.trader)) return "blocked";
  if (ad.orders < spec.minOrders) return "orders";
  if (ad.finish + 1e-9 < spec.minFinish) return "finish";
  if (spec.merchantOnly && !ad.merchant) return "merchant";
  if (spec.payTypes.length && !spec.payTypes.some((p) => ad.methodIds.includes(p.id))) return "method";
  if (spec.amount) {
    const total = spec.unit === "asset" ? spec.amount * ad.price : spec.amount;
    if (total < ad.min || total > ad.max) return "limit";
  } else if (DOLLARS.includes(spec.asset) && ad.max < TINY * ad.price) return "tiny";
  return null;
}

/** In a browser: never send a Binance session, even if this browser has one. */
const withoutCookies = (url, init) => globalThis.fetch(url, { ...init, credentials: "omit" });

/** One Market lives for one round of checks: identical requests inside a round are only sent once. */
export class Market {
  constructor({ fetch = withoutCookies, budget = Infinity } = {}) {
    this.fetch = fetch;
    this.budget = budget; // how many requests this round may still send
    this.pages = new Map();
    this.searchDown = false;
  }

  async request(path, body) {
    if (this.budget <= 0) throw new MarketError("budget");
    this.budget--;
    let res;
    try {
      res = await this.fetch(BASE + path, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new MarketError("unreachable");
    }
    if (!res.ok) throw new MarketError(`http ${res.status}`);
    const json = await res.json().catch(() => null);
    if (json?.code !== "000000") throw new MarketError(json?.message || "unreadable");
    return json.data;
  }

  page(spec, page) {
    const body = {
      page,
      rows: ROWS,
      asset: spec.asset,
      fiat: spec.fiat,
      tradeType: spec.side,
      payTypes: spec.payTypes.map((p) => p.id).sort(),
      transAmount: spec.amount && spec.unit === "fiat" ? String(spec.amount) : "",
      publisherType: spec.merchantOnly ? "merchant" : null,
    };
    const key = JSON.stringify(body);
    if (!this.pages.has(key)) this.pages.set(key, this.loadPage(body));
    return this.pages.get(key);
  }

  async loadPage(body) {
    let problem;
    if (!this.searchDown) {
      try {
        const ads = ((await this.request(SEARCH, body)) ?? []).map(fromSearch);
        return { ads, more: ads.length === ROWS };
      } catch (e) {
        if (e.message === "budget") throw e;
        problem = e;
        this.searchDown = true;
      }
    }
    if (body.page > 1) return { ads: [], more: false };
    try {
      const query = new URLSearchParams({ fiat: body.fiat, asset: body.asset, tradeType: body.tradeType, limit: String(ROWS) });
      for (const id of body.payTypes) query.append("tradeMethodIdentifiers", id);
      const data = await this.request(`${PUBLIC}?${query}`);
      return { ads: (data?.items ?? []).map(fromPublic), more: false };
    } catch (e) {
      throw e.message === "budget" || !problem ? e : problem;
    }
  }

  /**
   * Offers that count for this alert, best first, plus better-looking offers that were
   * skipped and why. Binance sorts by price but can put promoted offers on top, so this
   * keeps paging until no later page could beat the best match.
   */
  async offers(spec) {
    const found = new Map();
    const skipped = new Map();
    const byPrice = (a, b) => gain(spec.side, b.price, a.price);
    let best = null;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { ads, more } = await this.page(spec, page);
      for (const ad of ads) {
        if (!(ad.price > 0)) continue;
        const why = rejects(spec, ad);
        if (why) skipped.set(ad.id, { ...ad, why });
        else found.set(ad.id, ad);
      }
      best = [...found.values()].sort(byPrice)[0];
      if (!more || (best && gain(spec.side, best.price, ads.at(-1).price) >= 0)) break;
    }
    return {
      side: spec.side,
      offers: [...found.values()].sort(byPrice).slice(0, SHOWN),
      skipped: [...skipped.values()]
        .filter((ad) => !best || gain(spec.side, ad.price, best.price) > 0)
        .sort(byPrice)
        .slice(0, 3),
    };
  }

  /** Payment methods for a currency as [{ id, name }], most used first. */
  async methods(fiat) {
    const list = (await this.request(`${METHODS}?fiat=${encodeURIComponent(fiat)}`)) ?? [];
    return list.filter((m) => m.identifier).map((m) => ({ id: m.identifier, name: m.tradeMethodName || m.identifier }));
  }
}

/** The exact offer on Binance. */
export const offerUrl = (ad) => `https://c2c.binance.com/en/adv?code=${encodeURIComponent(ad.id)}`;

/** All offers for this market on Binance. */
export const marketUrl = (s) =>
  s.side === "SELL"
    ? `https://p2p.binance.com/en/trade/sell/${s.asset}?fiat=${s.fiat}&payment=all-payments`
    : `https://p2p.binance.com/en/trade/all-payments/${s.asset}?fiat=${s.fiat}`;
