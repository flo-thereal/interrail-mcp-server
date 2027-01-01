import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { clearRatesCache } from "../../src/currency.js";
import { createMcpServer } from "../../src/mcp-server.js";
import { clearPricingCache } from "../../src/pricing.js";
import {
  completePassPricingFixture,
  loadFixture,
  stubFetchRoutes,
  TEST_PRICING_VALIDITY_CASES,
} from "../helpers.js";

const locations = loadFixture("locations.json");
// Recorded from the live timetable on 1 January 2027, cut down to the fields we use.
const parisLyon = loadFixture("trip-paris-lyon.json");
const zurichMilan = loadFixture("trip-zurich-milan.json");
const ouigo = loadFixture("trip-madrid-barcelona-ouigo.json");
const ave = loadFixture("trip-madrid-barcelona-ave.json");
const viennaVenice = loadFixture("trip-vienna-venice.json");
const rates = loadFixture("rates-eur.json");
const passPricing = completePassPricingFixture(loadFixture("pass-pricing-settings.json"));

let server: McpServer;
let client: Client;

beforeEach(async () => {
  clearRatesCache();
  clearPricingCache();
  server = createMcpServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test-client", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

afterEach(async () => {
  await client.close();
  await server.close();
  vi.unstubAllGlobals();
});

interface ToolCallResult {
  data: any;
  text: string;
  isError: boolean;
}

async function callTool(name: string, args: Record<string, any> = {}): Promise<ToolCallResult> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ type: string; text: string }>)[0].text;
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    // error payloads are plain text
  }
  return { data, text, isError: result.isError === true };
}

const isTimetable = (url: string) => url.includes("api.timetable.eurail.com/v2/timetable");
const isLocations = (url: string) => url.includes("api.timetable.eurail.com/v2/locations");
const isRates = (url: string) => url.includes("open.er-api.com");
const isPricing = (url: string) => url.includes("pass_innovator.settings");

describe("tools/list", () => {
  it("exposes exactly the five documented tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "check_pass_validity",
      "convert_currency",
      "find_journeys",
      "get_pass_pricing",
      "search_stations",
    ]);
  });
});

describe("get_pass_pricing", () => {
  it("returns live pass prices fetched from interrail.com", async () => {
    const fetchMock = stubFetchRoutes([{ match: isPricing, data: passPricing }]);
    const { data, isError } = await callTool("get_pass_pricing", { age: 25 });
    expect(isError).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("pass_innovator.settings");
    expect(data.traveler).toEqual({ age: 25, category: "youth", class: "2nd" });
    expect(data.passes.map((p: any) => p.type)).toEqual(
      TEST_PRICING_VALIDITY_CASES.map(([, passType]) => passType)
    );
    expect(data.passes[2]).toEqual({ type: "7-days-1-month", price: 286, currency: "EUR" });
    expect(data.notes.source).toBe("live (interrail.com)");
  });

  it("returns a single live pass price, flagged when promotional", async () => {
    stubFetchRoutes([{ match: isPricing, data: passPricing }]);
    const { data } = await callTool("get_pass_pricing", {
      age: 30,
      class: "2nd",
      passType: "7-days-1-month",
    });
    expect(data.pass).toEqual({
      type: "7-days-1-month",
      price: 335,
      currency: "EUR",
      promotional: true,
    });
  });

  it("supports non-EUR currencies from the live data", async () => {
    stubFetchRoutes([{ match: isPricing, data: passPricing }]);
    const { data } = await callTool("get_pass_pricing", {
      age: 25,
      passType: "7-days-1-month",
      currency: "GBP",
    });
    expect(data.pass).toEqual({ type: "7-days-1-month", price: 252, currency: "GBP" });
  });

  it("serves the labeled offline fallback when live pricing is unreachable", async () => {
    stubFetchRoutes([]); // any fetch throws
    const { data, isError } = await callTool("get_pass_pricing", { age: 25 });
    expect(isError).toBe(false);
    expect(data.passes).toHaveLength(8);
    const sevenDay = data.passes.find((p: any) => p.type === "7-days-1-month");
    expect(sevenDay).toEqual({ type: "7-days-1-month", price: 234, currency: "EUR" });
    expect(data.notes.source).toContain("offline fallback");
  });
});

describe("search_stations", () => {
  it("returns stations and cities from the timetable API", async () => {
    stubFetchRoutes([{ match: isLocations, data: locations }]);
    const { data, isError } = await callTool("search_stations", { query: "Paris" });
    expect(isError).toBe(false);
    expect(data).toHaveLength(3);
    expect(data[0]).toMatchObject({
      id: "8758600",
      name: "Paris Gare de l'Est",
      type: "station",
      latitude: 48.8774,
      longitude: 2.3595,
    });
    expect(data[1].type).toBe("city");
  });

  it("filters out cities when resultsOnlyStops is true", async () => {
    stubFetchRoutes([{ match: isLocations, data: locations }]);
    const { data } = await callTool("search_stations", { query: "Paris", resultsOnlyStops: true });
    expect(data).toHaveLength(2);
    expect(data.every((s: any) => s.type === "station")).toBe(true);
  });
});

const ROUTE = { fromId: "1111111", toId: "2222222" };

describe("find_journeys", () => {
  it("searches from the local time it was given and returns local times", async () => {
    const fetchMock = stubFetchRoutes([{ match: isTimetable, data: parisLyon }]);
    const { data, isError } = await callTool("find_journeys", {
      ...ROUTE,
      departure: "2027-03-02T08:00",
    });
    expect(isError).toBe(false);
    const asked = new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("timestamp");
    expect(asked).toBe("2027-03-02T08:00:00.000Z");
    expect(data.journeys[0].departure).toBe("2027-03-02T09:00:00");
    expect(data.journeys[0].legs[0]).toMatchObject({
      train: "TGV 6607",
      reservation: "required",
      passCovered: true,
    });
  });

  it("explains a departure it can't read", async () => {
    stubFetchRoutes([]);
    const { text, isError } = await callTool("find_journeys", { ...ROUTE, departure: "tomorrow" });
    expect(isError).toBe(true);
    expect(text).toContain("Use a format like 2027-07-15T08:00");
  });
});

describe("check_pass_validity", () => {
  async function check(journeys: any) {
    stubFetchRoutes([{ match: isTimetable, data: journeys }]);
    const { data } = await callTool("check_pass_validity", ROUTE);
    return data.journeys[0];
  }

  it("TGV: valid, needs a reservation, with the fee", async () => {
    const journey = await check(parisLyon);
    expect(journey.passValid).toBe(true);
    expect(journey.reservationFee).toEqual({ amount: 12, currency: "EUR" });
    expect(journey.rides[0].reservation).toBe("required");
  });

  it("Zurich to Milan with regional trains: valid without a reservation", async () => {
    const journey = await check(zurichMilan);
    expect(journey.passValid).toBe(true);
    expect(journey.reservationFee).toBeNull();
    expect(journey.rides.map((r: any) => r.reservation)).toEqual([
      "not_required",
      "optional",
      "not_required",
    ]);
  });

  it("Ouigo in Spain: the pass isn't valid", async () => {
    const journey = await check(ouigo);
    expect(journey.passValid).toBe(false);
    expect(journey.rides[0]).toMatchObject({ passCovered: false });
    expect(journey.rides[0].note).toContain("isn't valid");
  });

  it("AVE without details: says it doesn't know", async () => {
    const journey = await check(ave);
    expect(journey.passValid).toBeNull();
    expect(journey.rides[0].reservation).toBe("unknown");
  });

  it("Vienna to Venice: mentions the supplement", async () => {
    const journey = await check(viennaVenice);
    expect(journey.passValid).toBe(true);
    expect(journey.rides[0].note).toContain("supplement");
  });

  it("needs both stations", async () => {
    const { text, isError } = await callTool("check_pass_validity", { fromId: "1111111" });
    expect(isError).toBe(true);
    expect(text).toContain("toId");
  });
});

describe("convert_currency", () => {
  it("converts via live rates with country info", async () => {
    stubFetchRoutes([{ match: isRates, data: rates }]);
    const { data, isError } = await callTool("convert_currency", {
      amount: 100,
      from: "EUR",
      to: "CZK",
    });
    expect(isError).toBe(false);
    expect(data).toMatchObject({
      rate: 25.12,
      result: 2512,
      country: "Czech Republic",
      lastUpdated: rates.time_last_update_utc,
    });
  });

  it("short-circuits same-currency conversions", async () => {
    const fetchMock = stubFetchRoutes([]);
    const { data } = await callTool("convert_currency", { amount: 5, from: "EUR", to: "EUR" });
    expect(data.rate).toBe(1);
    expect(data.result).toBe(5);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("error handling", () => {
  it("returns isError for unknown tools", async () => {
    const { text, isError } = await callTool("book_nightjet", {});
    expect(isError).toBe(true);
    expect(text).toContain("book_nightjet");
  });

  it("returns isError with the upstream message when the timetable API fails", async () => {
    stubFetchRoutes([
      { match: isTimetable, data: { resultCode: 500, resultMessage: "Upstream exploded" } },
    ]);
    const { text, isError } = await callTool("find_journeys", { fromId: "1", toId: "2" });
    expect(isError).toBe(true);
    expect(text).toBe("Error: Upstream exploded");
  });

  it("returns a friendly message on timetable timeouts", async () => {
    const fetchMock = vi.fn(async () => {
      const err = new Error("The operation was aborted");
      err.name = "AbortError";
      throw err;
    });
    vi.stubGlobal("fetch", fetchMock);

    const { text, isError } = await callTool("find_journeys", { fromId: "1", toId: "2" });
    expect(isError).toBe(true);
    expect(text).toContain("timed out after 30s");
  });
});
