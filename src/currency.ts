import { fetchJson } from "./http.js";

const CURRENCY_COUNTRIES: Record<string, string> = {
  EUR: "Eurozone",
  CZK: "Czech Republic",
  HUF: "Hungary",
  PLN: "Poland",
  SEK: "Sweden",
  NOK: "Norway",
  DKK: "Denmark",
  CHF: "Switzerland",
  GBP: "United Kingdom",
  RON: "Romania",
  TRY: "Turkey",
  RSD: "Serbia",
  BAM: "Bosnia and Herzegovina",
};

interface Rates {
  result: string;
  rates: Record<string, number>;
  time_last_update_utc?: string;
}

const RATES_TTL_MS = 60 * 60 * 1000;
const ratesCache = new Map<string, { data: Rates; expires: number }>();

/** Test hook: empty the in-memory exchange rate cache. */
export function clearRatesCache(): void {
  ratesCache.clear();
}

async function fetchRates(baseCurrency: string): Promise<Rates> {
  const cached = ratesCache.get(baseCurrency);
  if (cached && cached.expires > Date.now()) return cached.data;

  const data = (await fetchJson(
    "The exchange rate service",
    `https://open.er-api.com/v6/latest/${encodeURIComponent(baseCurrency)}`
  )) as Rates;
  if (data.result !== "success") throw new Error(`No exchange rates for ${baseCurrency}`);

  ratesCache.set(baseCurrency, { data, expires: Date.now() + RATES_TTL_MS });
  return data;
}

export async function convertCurrency(amount: number, from: string, to: string) {
  const fromCur = from.toUpperCase();
  const toCur = to.toUpperCase();

  if (fromCur === toCur) {
    return { amount, from: fromCur, to: toCur, rate: 1, result: amount };
  }

  const ratesData = await fetchRates(fromCur);
  const rate = ratesData.rates[toCur];
  if (rate === undefined) throw new Error(`Unsupported currency: ${toCur}`);

  return {
    amount,
    from: fromCur,
    to: toCur,
    rate,
    result: Math.round(amount * rate * 100) / 100,
    country: CURRENCY_COUNTRIES[toCur] ?? null,
    lastUpdated: ratesData.time_last_update_utc ?? null,
  };
}
