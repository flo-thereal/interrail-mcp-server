import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { convertCurrency } from "./currency.js";
import { findTrips, searchStations } from "./eurail-client.js";
import { formatJourneys, formatPassCheck } from "./formatting.js";
import { parseDeparture } from "./local-time.js";
import { getPassPricing, PASS_TYPES } from "./pricing.js";
import { VERSION } from "./version.js";

const route = {
  fromId: z.string().min(1).describe("Departure station ID from search_stations."),
  toId: z.string().min(1).describe("Arrival station ID from search_stations."),
  departure: z
    .string()
    .optional()
    .describe("Local time at the departure station, e.g. '2027-07-15T08:00'. Default: now."),
  results: z.number().int().min(1).max(6).default(3).describe("Number of journeys."),
};

const currencyCode = z.string().regex(/^[A-Za-z]{3}$/, "Use a three-letter code like EUR or CZK");

/** Runs a tool and turns its result, or its error, into an MCP answer. */
async function answer(run: () => Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await run(), null, 2) }] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text" as const, text: `Error: ${message}` }], isError: true };
  }
}

function trips(args: { fromId: string; toId: string; departure?: string; results: number }) {
  const departure = args.departure ? parseDeparture(args.departure) : undefined;
  return findTrips(args.fromId, args.toId, { departure, results: args.results });
}

export function createMcpServer(): McpServer {
  const server = new McpServer({ name: "interrail-mcp-server", version: VERSION });

  server.registerTool(
    "search_stations",
    {
      description:
        "Find train stations in Europe and their IDs. Call this first, the other train tools need the IDs.",
      inputSchema: {
        query: z.string().min(1).describe("Station or city, e.g. 'Berlin Hbf'."),
        limit: z.number().int().min(1).max(20).default(5).describe("Number of results."),
        resultsOnlyStops: z.boolean().default(false).describe("Leave out whole cities."),
      },
    },
    ({ query, limit, resultsOnlyStops }) =>
      answer(async () => {
        const stations = await searchStations(query, { limit, stationsOnly: resultsOnlyStops });
        return stations.map((s) => ({
          id: s.id,
          name: s.name,
          type: s.trainStation ? "station" : "city",
          latitude: s.lat,
          longitude: s.lng,
        }));
      })
  );

  server.registerTool(
    "find_journeys",
    {
      description:
        "Find train journeys between two stations, with every train, change and reservation. " +
        "Times are local time at each station.",
      inputSchema: route,
    },
    (args) => answer(async () => formatJourneys(await trips(args)))
  );

  server.registerTool(
    "check_pass_validity",
    {
      description:
        "Check whether an Interrail pass is valid on a route and which trains need a reservation. " +
        "passValid is true, false, or null when the timetable doesn't say; never present null as valid. " +
        "It doesn't know the traveller's own pass: travel days left, or the limit of one journey out " +
        "of and one back into the home country.",
      inputSchema: route,
    },
    (args) => answer(async () => formatPassCheck(await trips(args)))
  );

  server.registerTool(
    "get_pass_pricing",
    {
      description:
        "Interrail Global Pass prices by age and class. Live from interrail.com; if that fails, " +
        "a fixed price table is used and notes.source says so.",
      inputSchema: {
        age: z.number().int().min(0).max(120).describe("Age on the first travel day."),
        passType: z.enum(PASS_TYPES).optional().describe("Leave out for all passes."),
        class: z.enum(["1st", "2nd"]).default("2nd").describe("Travel class."),
        currency: z
          .enum(["EUR", "USD", "GBP", "AUD", "CAD", "CHF", "KRW"])
          .default("EUR")
          .describe("The fixed price table only has EUR."),
      },
    },
    (args) => answer(() => getPassPricing(args.age, args.class, args.passType, args.currency))
  );

  server.registerTool(
    "convert_currency",
    {
      description: "Convert an amount between currencies with today's exchange rate.",
      inputSchema: {
        amount: z.number().describe("Amount in the first currency."),
        from: currencyCode.describe("E.g. 'EUR'."),
        to: currencyCode.describe("E.g. 'CZK'."),
      },
    },
    ({ amount, from, to }) => answer(() => convertCurrency(amount, from, to))
  );

  return server;
}
