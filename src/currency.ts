// --- Currency conversion with 1-hour in-memory rate cache ---
export const CURRENCY_COUNTRIES: Record<string, string> = {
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
  BGN: "Bulgaria",
  TRY: "Turkey",
  RSD: "Serbia",
  BAM: "Bosnia and Herzegovina",
};

const RATES_CACHE: Map<string, { data: any; expires: number }> = new Map();
const RATES_TTL_MS = 3600000;

/** Test hook: empty the in-memory exchange rate cache. */
export function clearRatesCache(): void {
  RATES_CACHE.clear();
}

export async function fetchRates(baseCurrency: string): Promise<any> {
  const cached = RATES_CACHE.get(baseCurrency);
  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  const url = `https://open.er-api.com/v6/latest/${baseCurrency}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Exchange rate API returned ${response.status}`);
  const data = (await response.json()) as any;
  if (data.result !== "success") throw new Error("Failed to fetch exchange rates");

  RATES_CACHE.set(baseCurrency, { data, expires: Date.now() + RATES_TTL_MS });
  return data;
}

export async function convertCurrency(amount: number, from: string, to: string) {
  const fromCur = from.toUpperCase();
  const toCur = to.toUpperCase();

  if (fromCur === toCur) {
    return { amount, from: fromCur, to: toCur, rate: 1, result: amount };
  }

  const ratesData = await fetchRates(fromCur);
  const rate = ratesData.rates[toCur] as number | undefined;
  if (rate === undefined) throw new Error(`Unsupported currency: ${toCur}`);

  return {
    amount,
    from: fromCur,
    to: toCur,
    rate,
    result: Math.round(amount * rate * 100) / 100,
    country: CURRENCY_COUNTRIES[toCur] ?? null,
    lastUpdated: ratesData["time_last_update_utc"] ?? null,
  };
}
