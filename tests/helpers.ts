import { readFileSync } from "node:fs";
import { vi } from "vitest";

/** Load a JSON fixture from tests/fixtures. */
export function loadFixture<T = any>(name: string): T {
  return JSON.parse(
    readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")
  ) as T;
}

export const TEST_PRICING_VALIDITY_CASES = [
  ["4 days within 1 month", "4-days-1-month"],
  ["5 days within 1 month", "5-days-1-month"],
  ["7 days within 1 month", "7-days-1-month"],
  ["10 days within 2 months", "10-days-2-months"],
  ["15 days within 2 months", "15-days-2-months"],
  ["15 days", "15-days-continuous"],
  ["22 days", "22-days-continuous"],
  ["1 month", "1-month-continuous"],
  ["2 months", "2-months-continuous"],
  ["3 months", "3-months-continuous"],
] as const;

function pricingVariantKey(variant: any): string {
  return `${variant.age}|${variant.class}|${variant.validity?.validityDescription}`;
}

/** Expand a trimmed recorded pricing fixture into the complete paid-pass matrix. */
export function completePassPricingFixture(settings: any): any {
  const recordedVariants = new Map<string, any>(
    settings.variants.map((variant: any) => [pricingVariantKey(variant), variant])
  );
  const variants = ["adult", "youth", "senior"].flatMap((age) =>
    [1, 2].flatMap((travelClass) =>
      TEST_PRICING_VALIDITY_CASES.map(([description], index) => {
        const generated = {
          passType: "Global Pass",
          title: `Interrail Global Pass ${age}`,
          age,
          description,
          sku: `test-${age}-${travelClass}-${index}`,
          validity: {
            period: { days: 30, display: "30 Days" },
            validityDescription: description,
            traveldays: { days: index + 1, display: `${index + 1} Days` },
          },
          promotional: false,
          class: travelClass,
          price: {
            EUR: 300 + index,
            USD: 350 + index,
            GBP: 250 + index,
            AUD: 500 + index,
            CAD: 475 + index,
            CHF: 290 + index,
            KRW: 500_000 + index,
          },
        };
        const recorded = recordedVariants.get(pricingVariantKey(generated));
        return recorded
          ? {
              ...generated,
              ...recorded,
              price: { ...generated.price, ...recorded.price },
            }
          : generated;
      })
    )
  );
  return { variants, promoVariants: settings.promoVariants };
}

/** Build a fetch-compatible stub response. */
export function okJson(data: any, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

/**
 * Stub global fetch, routing by URL. Each route: { match, data, status? }.
 * Throws on unexpected URLs so tests fail loudly on wrong endpoints.
 */
export function stubFetchRoutes(
  routes: Array<{ match: (url: string) => boolean; data: any; status?: number }>
) {
  const fetchMock = vi.fn(async (input: any) => {
    const url = String(input);
    for (const route of routes) {
      if (route.match(url)) return okJson(route.data, route.status);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
