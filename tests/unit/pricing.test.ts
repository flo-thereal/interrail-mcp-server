import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPricingCache,
  getAgeCategory,
  getPassPricing,
  parsePricingPayload,
  PASS_PRICING,
} from "../../src/pricing.js";
import {
  completePassPricingFixture,
  loadFixture,
  stubFetchRoutes,
  TEST_PRICING_VALIDITY_CASES,
} from "../helpers.js";

const settings = loadFixture("pass-pricing-settings.json");

const isPricing = (url: string) => url.includes("pass_innovator.settings");

function completeSettingsPayload(): any {
  return completePassPricingFixture(settings);
}

function stubPricingFetch(data: any = completeSettingsPayload()) {
  return stubFetchRoutes([{ match: isPricing, data }]);
}

beforeEach(() => {
  clearPricingCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("getAgeCategory", () => {
  it.each([
    [12, "youth"],
    [27, "youth"],
    [28, "adult"],
    [59, "adult"],
    [60, "senior"],
    [85, "senior"],
  ])("age %i → %s", (age, expected) => {
    expect(getAgeCategory(age)).toBe(expected);
  });
});

describe("parsePricingPayload", () => {
  it("maps every supported validity description and paid traveler combination", () => {
    const entries = parsePricingPayload(completeSettingsPayload());
    expect(entries).toHaveLength(60);
    expect([...new Set(entries.map((e) => e.age))].sort()).toEqual(["adult", "senior", "youth"]);
    expect(
      entries
        .filter((e) => e.age === "youth" && e.travelClass === "2nd")
        .map((e) => e.passType)
    ).toEqual(TEST_PRICING_VALIDITY_CASES.map(([, passType]) => passType));
    expect(
      entries.find(
        (e) => e.age === "youth" && e.travelClass === "2nd" && e.passType === "4-days-1-month"
      )
    ).toMatchObject({
      prices: { EUR: 212, USD: 246, GBP: 187 },
      promotional: false,
    });
  });

  it("rejects an incomplete paid-pass matrix", () => {
    const incomplete = completeSettingsPayload();
    incomplete.variants = incomplete.variants.filter(
      (variant: any) =>
        !(
          variant.age === "senior" &&
          variant.class === 1 &&
          variant.validity.validityDescription === "3 months"
        )
    );
    expect(() => parsePricingPayload(incomplete)).toThrow("Incomplete pricing data");
  });

  it("rejects a known paid-pass variant without a numeric EUR price", () => {
    const malformed = completeSettingsPayload();
    const variant = malformed.variants.find(
      (candidate: any) =>
        candidate.age === "adult" &&
        candidate.class === 2 &&
        candidate.validity.validityDescription === "2 months"
    );
    variant.price.EUR = "not-a-number";
    expect(() => parsePricingPayload(malformed)).toThrow("Incomplete pricing data");
  });

  it("lets promo variants override regular prices", () => {
    const entries = parsePricingPayload(completeSettingsPayload());
    const adult7Day = entries.find(
      (e) => e.age === "adult" && e.travelClass === "2nd" && e.passType === "7-days-1-month"
    );
    expect(adult7Day).toMatchObject({ prices: { EUR: 335 }, promotional: true });
  });

  it("throws on unexpected payload shapes", () => {
    expect(() => parsePricingPayload({})).toThrow("Unexpected pricing data shape");
    expect(() => parsePricingPayload({ variants: [] })).toThrow("No usable pass variants");
    expect(() => parsePricingPayload(null)).toThrow("Unexpected pricing data shape");
  });
});

describe("getPassPricing (live)", () => {
  it("returns live prices for all matching pass types in canonical order", async () => {
    stubPricingFetch();
    const result = await getPassPricing(25);
    expect(result.traveler).toEqual({ age: 25, category: "youth", class: "2nd" });
    expect(result.passes!.map((p) => p.type)).toEqual(
      TEST_PRICING_VALIDITY_CASES.map(([, passType]) => passType)
    );
    expect(result.passes![0]).toEqual({ type: "4-days-1-month", price: 212, currency: "EUR" });
    expect(result.notes.source).toBe("live (interrail.com)");
    expect(result.notes.lastUpdated).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("returns a single pass with the correct price", async () => {
    stubPricingFetch();
    const result = await getPassPricing(30, "1st", "7-days-1-month");
    expect(result.traveler.category).toBe("adult");
    expect(result.pass).toEqual({ type: "7-days-1-month", price: 495, currency: "EUR" });
  });

  it("flags promotional prices from promoVariants", async () => {
    stubPricingFetch();
    const result = await getPassPricing(30, "2nd", "7-days-1-month");
    expect(result.pass).toEqual({
      type: "7-days-1-month",
      price: 335,
      currency: "EUR",
      promotional: true,
    });
  });

  it("returns prices in a requested non-EUR currency", async () => {
    stubPricingFetch();
    const result = await getPassPricing(65, "2nd", "7-days-1-month", "gbp");
    expect(result.traveler.category).toBe("senior");
    expect(result.pass).toEqual({ type: "7-days-1-month", price: 302, currency: "GBP" });
  });

  it("throws for a currency the live data does not offer", async () => {
    stubPricingFetch();
    await expect(getPassPricing(30, "2nd", undefined, "JPY")).rejects.toThrow(
      "Unsupported currency: JPY"
    );
  });

  it("rejects an all-passes currency missing from any returned pass", async () => {
    const payload = completeSettingsPayload();
    const variant = payload.variants.find(
      (candidate: any) =>
        candidate.age === "youth" &&
        candidate.class === 2 &&
        candidate.validity.validityDescription === "3 months"
    );
    delete variant.price.GBP;
    stubPricingFetch(payload);
    await expect(getPassPricing(25, "2nd", undefined, "GBP")).rejects.toThrow(
      "Unsupported currency: GBP"
    );
  });

  it("reports a missing single-pass currency as unsupported", async () => {
    const payload = completeSettingsPayload();
    const variant = payload.variants.find(
      (candidate: any) =>
        candidate.age === "youth" &&
        candidate.class === 2 &&
        candidate.validity.validityDescription === "3 months"
    );
    delete variant.price.GBP;
    stubPricingFetch(payload);
    await expect(
      getPassPricing(25, "2nd", "3-months-continuous", "GBP")
    ).rejects.toThrow("Unsupported currency: GBP");
  });

  it("caches pricing for 24 hours", async () => {
    const fetchMock = stubPricingFetch();
    await getPassPricing(25);
    await getPassPricing(40, "1st", "7-days-1-month", "USD");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refetches after the cache expires", async () => {
    vi.useFakeTimers();
    const fetchMock = stubPricingFetch();
    await getPassPricing(25);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1);
    await getPassPricing(25);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws a specific error for an invalid pass type", async () => {
    stubPricingFetch();
    await expect(getPassPricing(25, "2nd", "3-days-1-week")).rejects.toThrow(
      "Invalid pass type: 3-days-1-week"
    );
  });

  it("throws a specific error for an invalid class", async () => {
    stubPricingFetch();
    await expect(getPassPricing(25, "3rd")).rejects.toThrow("Invalid class: 3rd");
  });
});

describe("getPassPricing (offline fallback)", () => {
  function stubFailingFetch() {
    return stubFetchRoutes([]); // any fetch throws → fallback
  }

  it("serves the hardcoded table, clearly labeled, when the fetch fails", async () => {
    stubFailingFetch();
    const result = await getPassPricing(25);
    expect(result.passes).toHaveLength(8);
    const sevenDay = result.passes!.find((p) => p.type === "7-days-1-month");
    expect(sevenDay).toEqual({ type: "7-days-1-month", price: 234, currency: "EUR" });
    expect(result.notes.source).toBe("offline fallback (2026 season)");
    expect(result.notes.lastUpdated).toContain("2026");
  });

  it("falls back when the endpoint returns an HTTP error", async () => {
    stubFetchRoutes([{ match: isPricing, data: {}, status: 503 }]);
    const result = await getPassPricing(30, "1st", "10-days-2-months");
    expect(result.pass).toEqual({ type: "10-days-2-months", price: 490, currency: "EUR" });
    expect(result.notes.source).toContain("fallback");
  });

  it("falls back when the payload shape changed unexpectedly", async () => {
    stubFetchRoutes([{ match: isPricing, data: { unexpected: true } }]);
    const result = await getPassPricing(65, "2nd", "1-month-continuous");
    expect(result.pass!.price).toBe(419);
    expect(result.notes.source).toContain("fallback");
  });

  it("serves EUR with an explanatory note when a non-EUR currency is requested", async () => {
    stubFailingFetch();
    const result = await getPassPricing(40, "2nd", "4-days-1-month", "GBP");
    expect(result.pass).toEqual({ type: "4-days-1-month", price: 212, currency: "EUR" });
    expect(result.notes.currencyNote).toContain("GBP");
  });

  it("only knows the 8 fallback pass types", async () => {
    stubFailingFetch();
    await expect(getPassPricing(30, "2nd", "2-months-continuous")).rejects.toThrow(
      "Invalid pass type: 2-months-continuous"
    );
  });

  it("every fallback table entry is reachable for every age category", async () => {
    stubFailingFetch();
    for (const travelClass of Object.keys(PASS_PRICING)) {
      for (const passType of Object.keys(PASS_PRICING[travelClass])) {
        for (const age of [20, 40, 70]) {
          const result = await getPassPricing(age, travelClass, passType);
          expect(result.pass!.price).toBeGreaterThan(0);
        }
      }
    }
  });

  it("includes the children note", async () => {
    stubFailingFetch();
    const result = await getPassPricing(25);
    expect(result.notes.childrenUnder12).toContain("Children under 12");
  });
});
