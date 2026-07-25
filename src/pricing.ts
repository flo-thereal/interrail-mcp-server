// --- Interrail pass pricing: live from interrail.com, with a hardcoded offline fallback ---
export interface PricingTable {
  [passType: string]: { adult: number; youth: number; senior: number };
}

export type AgeCategory = "adult" | "youth" | "senior";

/** Offline fallback table (2026 season, EUR). Used when live pricing is unreachable. */
export const PASS_PRICING: Record<string, PricingTable> = {
  "1st": {
    "4-days-1-month": { adult: 285, youth: 228, senior: 243 },
    "5-days-1-month": { adult: 332, youth: 266, senior: 283 },
    "7-days-1-month": { adult: 396, youth: 317, senior: 337 },
    "10-days-2-months": { adult: 490, youth: 392, senior: 417 },
    "15-days-2-months": { adult: 584, youth: 468, senior: 496 },
    "15-days-continuous": { adult: 525, youth: 420, senior: 446 },
    "22-days-continuous": { adult: 596, youth: 477, senior: 507 },
    "1-month-continuous": { adult: 668, youth: 535, senior: 568 },
  },
  "2nd": {
    "4-days-1-month": { adult: 212, youth: 169, senior: 181 },
    "5-days-1-month": { adult: 246, youth: 197, senior: 210 },
    "7-days-1-month": { adult: 293, youth: 234, senior: 249 },
    "10-days-2-months": { adult: 362, youth: 290, senior: 308 },
    "15-days-2-months": { adult: 429, youth: 344, senior: 365 },
    "15-days-continuous": { adult: 388, youth: 310, senior: 330 },
    "22-days-continuous": { adult: 440, youth: 352, senior: 374 },
    "1-month-continuous": { adult: 493, youth: 395, senior: 419 },
  },
};

export function getAgeCategory(age: number): AgeCategory {
  if (age < 28) return "youth";
  if (age >= 60) return "senior";
  return "adult";
}

const CHILDREN_NOTE = "Children under 12 travel free with an adult pass holder.";
const FALLBACK_SEASON = "2026 season pricing";

// --- Live pricing from the interrail.com Global Pass page (same endpoint its frontend uses) ---
export const PRICING_SETTINGS_URL =
  "https://www.interrail.com/content/interrail/en/interrail-passes/global-pass/jcr:content/root/container/pass_innovator.settings";
const TIMEOUT_MS = 30_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h — prices change a few times per year

const DEFAULT_HEADERS = {
  Accept: "application/json",
  "User-Agent": "interrail-mcp-server/2.1.0",
};

/** Maps the API's validity descriptions to the pass-type keys used by this server. */
const DESCRIPTION_TO_PASS_TYPE: Record<string, string> = {
  "4 days within 1 month": "4-days-1-month",
  "5 days within 1 month": "5-days-1-month",
  "7 days within 1 month": "7-days-1-month",
  "10 days within 2 months": "10-days-2-months",
  "15 days within 2 months": "15-days-2-months",
  "15 days": "15-days-continuous",
  "22 days": "22-days-continuous",
  "1 month": "1-month-continuous",
  "2 months": "2-months-continuous",
  "3 months": "3-months-continuous",
};

const PASS_TYPE_ORDER = Object.values(DESCRIPTION_TO_PASS_TYPE);

export interface PricingEntry {
  travelClass: string;
  passType: string;
  age: AgeCategory;
  prices: Record<string, number>;
  promotional: boolean;
}

let pricingCache: { entries: PricingEntry[]; fetchedAt: string; expires: number } | null = null;

/** Test hook: empty the in-memory pricing cache. */
export function clearPricingCache(): void {
  pricingCache = null;
}

function parseVariant(raw: any): PricingEntry | null {
  const age = raw?.age;
  if (age !== "adult" && age !== "youth" && age !== "senior") return null;
  const travelClass = raw?.class === 1 ? "1st" : raw?.class === 2 ? "2nd" : null;
  if (!travelClass) return null;
  const passType = DESCRIPTION_TO_PASS_TYPE[raw?.validity?.validityDescription];
  if (!passType) return null;
  const rawPrices = raw?.price;
  if (!rawPrices || typeof rawPrices.EUR !== "number") return null;
  const prices: Record<string, number> = {};
  for (const [currency, value] of Object.entries(rawPrices)) {
    if (typeof value === "number") prices[currency] = value;
  }
  return { travelClass, passType, age, prices, promotional: raw.promotional === true };
}

/** Parse the settings payload; promo variants override regular ones for the same pass. */
export function parsePricingPayload(data: any): PricingEntry[] {
  if (!data || !Array.isArray(data.variants)) {
    throw new Error("Unexpected pricing data shape");
  }
  const byKey = new Map<string, PricingEntry>();
  for (const raw of data.variants) {
    const entry = parseVariant(raw);
    if (entry) byKey.set(`${entry.travelClass}|${entry.passType}|${entry.age}`, entry);
  }
  if (byKey.size === 0) throw new Error("No usable pass variants in pricing data");

  const missingKeys = ["1st", "2nd"].flatMap((travelClass) =>
    PASS_TYPE_ORDER.flatMap((passType) =>
      (["adult", "youth", "senior"] as AgeCategory[])
        .map((age) => `${travelClass}|${passType}|${age}`)
        .filter((key) => !byKey.has(key))
    )
  );
  if (missingKeys.length > 0) {
    throw new Error(`Incomplete pricing data: missing ${missingKeys.join(", ")}`);
  }

  if (Array.isArray(data.promoVariants)) {
    for (const raw of data.promoVariants) {
      const entry = parseVariant(raw);
      if (entry) byKey.set(`${entry.travelClass}|${entry.passType}|${entry.age}`, entry);
    }
  }

  return [...byKey.values()];
}

async function fetchLivePricing(): Promise<{ entries: PricingEntry[]; fetchedAt: string }> {
  if (pricingCache && pricingCache.expires > Date.now()) {
    return pricingCache;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(PRICING_SETTINGS_URL, {
      headers: DEFAULT_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Interrail pricing endpoint returned ${res.status}`);
    const entries = parsePricingPayload(await res.json());
    pricingCache = {
      entries,
      fetchedAt: new Date().toISOString(),
      expires: Date.now() + CACHE_TTL_MS,
    };
    return pricingCache;
  } finally {
    clearTimeout(timer);
  }
}

function fallbackEntries(): PricingEntry[] {
  return Object.entries(PASS_PRICING).flatMap(([travelClass, table]) =>
    Object.entries(table).flatMap(([passType, prices]) =>
      (Object.entries(prices) as [AgeCategory, number][]).map(([age, price]) => ({
        travelClass,
        passType,
        age,
        prices: { EUR: price },
        promotional: false,
      }))
    )
  );
}

export interface PassPrice {
  type: string;
  price: number;
  currency: string;
  promotional?: boolean;
}

export interface PassPricingResult {
  traveler: { age: number; category: AgeCategory; class: string };
  pass?: PassPrice;
  passes?: PassPrice[];
  notes: {
    childrenUnder12: string;
    flexi?: string;
    continuous?: string;
    lastUpdated: string;
    source: string;
    currencyNote?: string;
  };
}

export async function getPassPricing(
  age: number,
  travelClass = "2nd",
  passType?: string,
  currency = "EUR"
): Promise<PassPricingResult> {
  const category = getAgeCategory(age);
  let entries: PricingEntry[];
  let source: string;
  let lastUpdated: string;
  let servedCurrency = currency.toUpperCase();
  let currencyNote: string | undefined;

  try {
    const live = await fetchLivePricing();
    entries = live.entries;
    source = "live (interrail.com)";
    lastUpdated = live.fetchedAt;
  } catch {
    entries = fallbackEntries();
    source = "offline fallback (2026 season)";
    lastUpdated = FALLBACK_SEASON;
    if (servedCurrency !== "EUR") {
      currencyNote = `Requested currency ${servedCurrency} is unavailable in offline fallback — showing EUR.`;
      servedCurrency = "EUR";
    }
  }

  if (!entries.some((e) => e.travelClass === travelClass)) {
    throw new Error(`Invalid class: ${travelClass}`);
  }

  const relevant = entries
    .filter((e) => e.travelClass === travelClass && e.age === category)
    .sort(
      (a, b) => PASS_TYPE_ORDER.indexOf(a.passType) - PASS_TYPE_ORDER.indexOf(b.passType)
    );

  const toPassPrice = (e: PricingEntry): PassPrice => ({
    type: e.passType,
    price: e.prices[servedCurrency],
    currency: servedCurrency,
    ...(e.promotional ? { promotional: true } : {}),
  });

  if (passType) {
    const entry = relevant.find((e) => e.passType === passType);
    if (!entry) throw new Error(`Invalid pass type: ${passType}`);
    if (source.startsWith("live") && entry.prices[servedCurrency] === undefined) {
      const available = Object.keys(entry.prices).sort();
      throw new Error(
        `Unsupported currency: ${servedCurrency} (available: ${available.join(", ")})`
      );
    }
    return {
      traveler: { age, category, class: travelClass },
      pass: toPassPrice(entry),
      notes: {
        childrenUnder12: CHILDREN_NOTE,
        lastUpdated,
        source,
        ...(currencyNote ? { currencyNote } : {}),
      },
    };
  }

  if (
    source.startsWith("live") &&
    !relevant.every((entry) => entry.prices[servedCurrency] !== undefined)
  ) {
    const available = Object.keys(relevant[0]?.prices ?? {})
      .filter((candidate) =>
        relevant.every((entry) => entry.prices[candidate] !== undefined)
      )
      .sort();
    throw new Error(
      `Unsupported currency: ${servedCurrency} (available: ${available.join(", ")})`
    );
  }

  return {
    traveler: { age, category, class: travelClass },
    passes: relevant.map(toPassPrice),
    notes: {
      childrenUnder12: CHILDREN_NOTE,
      flexi: "'X days in Y months' passes allow travel on any X days within a Y-month window.",
      continuous: "Continuous passes allow unlimited travel every day for the duration.",
      lastUpdated,
      source,
      ...(currencyNote ? { currencyNote } : {}),
    },
  };
}
