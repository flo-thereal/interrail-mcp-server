import { readFileSync } from "node:fs";
import { vi } from "vitest";

/** Load a JSON fixture from tests/fixtures. */
export function loadFixture<T = any>(name: string): T {
  return JSON.parse(
    readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")
  ) as T;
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
