import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRatesCache, convertCurrency } from "../../src/currency.js";
import { loadFixture, okJson } from "../helpers.js";

const rates = loadFixture("rates-eur.json");

function stubRatesFetch() {
  const fetchMock = vi.fn(async () => okJson(rates));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  clearRatesCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("convertCurrency", () => {
  it("short-circuits same-currency conversions without fetching", async () => {
    const fetchMock = stubRatesFetch();
    const result = await convertCurrency(42, "eur", "EUR");
    expect(result).toEqual({ amount: 42, from: "EUR", to: "EUR", rate: 1, result: 42 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("converts using the fetched rate and rounds to 2 decimals", async () => {
    stubRatesFetch();
    const result = await convertCurrency(100, "EUR", "CZK");
    expect(result).toMatchObject({
      amount: 100,
      from: "EUR",
      to: "CZK",
      rate: 25.12,
      result: 2512,
      country: "Czech Republic",
      lastUpdated: rates.time_last_update_utc,
    });
  });

  it("normalizes lowercase currency codes", async () => {
    stubRatesFetch();
    const result = await convertCurrency(10, "eur", "chf");
    expect(result.from).toBe("EUR");
    expect(result.to).toBe("CHF");
    expect(result.result).toBe(9.4);
  });

  it("maps unknown target currencies to a null country", async () => {
    stubRatesFetch();
    const result = await convertCurrency(10, "EUR", "USD");
    expect(result.country).toBeNull();
  });

  it("throws for currencies missing from the rate table", async () => {
    stubRatesFetch();
    await expect(convertCurrency(10, "EUR", "XXX")).rejects.toThrow(
      "Unsupported currency: XXX"
    );
  });

  it("caches rates per base currency for 1 hour", async () => {
    const fetchMock = stubRatesFetch();
    await convertCurrency(10, "EUR", "CZK");
    await convertCurrency(20, "EUR", "PLN");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await convertCurrency(10, "CHF", "EUR");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refetches after the cache expires", async () => {
    vi.useFakeTimers();
    const fetchMock = stubRatesFetch();
    await convertCurrency(10, "EUR", "CZK");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(3_600_001);
    await convertCurrency(10, "EUR", "CZK");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws when the rates API responds with an HTTP error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson({}, 503)));
    await expect(convertCurrency(10, "EUR", "CZK")).rejects.toThrow(
      "The exchange rate service returned 503"
    );
  });

  it("throws when the rates API reports failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson({ result: "error" })));
    await expect(convertCurrency(10, "EUR", "CZK")).rejects.toThrow(
      "No exchange rates for EUR"
    );
  });
});
