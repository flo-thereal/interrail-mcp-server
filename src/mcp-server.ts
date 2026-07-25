import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { findTrips, isTrainLeg, searchStations } from "./eurail-client.js";
import { convertCurrency } from "./currency.js";
import { formatDate, formatEurailJourney } from "./formatting.js";
import { getPassPricing } from "./pricing.js";
import {
  findReservationRule,
  inferProduct,
  reservationFromEurailLeg,
} from "./reservations.js";

const TOOLS = [
  {
    name: "search_stations",
    description:
      "Search for train stations across Europe via the Interrail timetable API. " +
      "Returns UIC station IDs needed for find_journeys. " +
      "Always call this first. Examples: 'Barcelona Sants', 'Marseille St Charles', 'Berlin Hbf'.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Station or city name to search for.",
        },
        limit: {
          type: "number",
          description: "Maximum number of results (default 5, max 20).",
        },
        resultsOnlyStops: {
          type: "boolean",
          description: "If true, only return train stations (exclude city-level results). Default false.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "find_journeys",
    description:
      "Find train journeys between two stations using the Interrail timetable (api.timetable.eurail.com). " +
      "Returns legs with departure/arrival times, train names, operators, and reservation status. " +
      "Use search_stations first to get UIC station IDs, then call with fromId and toId.",
    inputSchema: {
      type: "object",
      properties: {
        fromId: {
          type: "string",
          description: "Departure station UIC ID (from search_stations).",
        },
        toId: {
          type: "string",
          description: "Arrival station UIC ID (from search_stations).",
        },
        departure: {
          type: "string",
          description: "ISO datetime for departure, e.g. '2026-07-15T08:00:00'. Defaults to now.",
        },
        results: {
          type: "number",
          description: "Maximum number of journeys to return (default 3, max 6).",
        },
      },
      required: ["fromId", "toId"],
    },
  },
  {
    name: "check_pass_validity",
    description:
      "Check if a train journey is covered by an Interrail pass and whether seat reservations are required. " +
      "Analyzes each leg of a journey to determine if a reservation is mandatory, optional, or not required, " +
      "and estimates total reservation costs. When the journey is bookable via Interrail's reservation service, " +
      "the exact live fee is included as liveReservationFee. Use search_stations to get station IDs, then pass fromId and toId.",
    inputSchema: {
      type: "object",
      properties: {
        fromId: {
          type: "string",
          description: "Departure station ID (from search_stations).",
        },
        toId: {
          type: "string",
          description: "Arrival station ID (from search_stations).",
        },
        departure: {
          type: "string",
          description: "ISO datetime for departure. Optional — uses now if omitted.",
        },
        results: {
          type: "number",
          description: "Maximum number of journeys to analyze (default 3, max 5).",
        },
        passType: {
          type: "string",
          enum: ["continuous", "flexi"],
          description: "Interrail pass type (default 'flexi').",
        },
      },
      required: ["fromId", "toId"],
    },
  },
  {
    name: "get_pass_pricing",
    description:
      "Look up Interrail Global Pass prices based on traveler age, travel class, and pass type. " +
      "Prices are fetched live from interrail.com (cached 24h) with an offline fallback table. " +
      "Covers all pass durations (4 days to 3 months, continuous and flexi). " +
      "Youth discount (under 28) and senior discount (60+) are applied automatically.",
    inputSchema: {
      type: "object",
      properties: {
        age: {
          type: "number",
          description: "Traveler's age in years.",
        },
        passType: {
          type: "string",
          enum: [
            "4-days-1-month",
            "5-days-1-month",
            "7-days-1-month",
            "10-days-2-months",
            "15-days-2-months",
            "15-days-continuous",
            "22-days-continuous",
            "1-month-continuous",
            "2-months-continuous",
            "3-months-continuous",
          ],
          description: "Specific pass type. Omit to get prices for all available types.",
        },
        class: {
          type: "string",
          enum: ["1st", "2nd"],
          description: "Travel class (default '2nd').",
        },
        currency: {
          type: "string",
          enum: ["EUR", "USD", "GBP", "AUD", "CAD", "CHF", "KRW"],
          description: "Currency for prices (default 'EUR'). Non-EUR currencies require live pricing; the offline fallback table only has EUR.",
        },
      },
      required: ["age"],
    },
  },
  {
    name: "convert_currency",
    description:
      "Convert an amount between currencies relevant for Interrail travel. " +
      "Covers all European currencies: EUR, CZK, HUF, PLN, SEK, NOK, DKK, CHF, GBP, RON, BGN, and more. " +
      "Uses live exchange rates with 1-hour caching.",
    inputSchema: {
      type: "object",
      properties: {
        amount: {
          type: "number",
          description: "Amount to convert from the source currency.",
        },
        from: {
          type: "string",
          description: "Source currency code (e.g. 'EUR', 'CZK', 'HUF', 'CHF').",
        },
        to: {
          type: "string",
          description: "Target currency code (e.g. 'EUR', 'PLN', 'SEK').",
        },
      },
      required: ["amount", "from", "to"],
    },
  },
];

export function createMcpServer() {
  const server = new Server(
    {
      name: "interrail-mcp-server",
      version: "2.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: TOOLS };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const args = (request.params.arguments || {}) as Record<string, any>;

    try {
      switch (request.params.name) {
        case "search_stations": {
          const query = (args.query as string) || "";
          const limit = Math.min((args.limit as number) || 5, 20);
          let stations = await searchStations(query, limit);
          if (args.resultsOnlyStops) {
            stations = stations.filter((s) => s.trainStation);
          }
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  stations.map((s) => ({
                    id: s.id,
                    name: s.name,
                    type: s.trainStation ? "station" : "city",
                    latitude: s.lat,
                    longitude: s.lng,
                  })),
                  null,
                  2
                ),
              },
            ],
          };
        }

        case "find_journeys": {
          const fromId = args.fromId as string;
          const toId = args.toId as string;
          const when = args.departure ? new Date(args.departure as string) : new Date();
          const journeys = await findTrips(fromId, toId, {
            when,
            results: Math.min((args.results as number) || 3, 6),
          });
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({ journeys: journeys.map(formatEurailJourney) }, null, 2),
              },
            ],
          };
        }

        case "check_pass_validity": {
          if (!args.fromId || !args.toId) {
            throw new Error("fromId and toId are required");
          }
          const when = args.departure ? new Date(args.departure as string) : new Date();
          const journeys = await findTrips(args.fromId as string, args.toId as string, {
            when,
            results: Math.min((args.results as number) || 3, 5),
          });

          const analyzed = journeys.map((journey) => {
            const legs = journey.legs
              .filter(isTrainLeg)
              .map((leg) => {
                const lineName = leg.transport?.code || leg.transport?.type || "Unknown";
                const eurailRule = reservationFromEurailLeg(leg);
                const rule =
                  eurailRule ||
                  findReservationRule(inferProduct(lineName, leg.transport?.type), lineName);
                return {
                  type: "transit",
                  train: lineName,
                  product: inferProduct(lineName, leg.transport?.type),
                  from: leg.start?.station ?? null,
                  to: leg.end?.station ?? null,
                  departure: formatDate(leg.start?.dateTimeInISO),
                  arrival: formatDate(leg.end?.dateTimeInISO),
                  reservation: rule.reservation,
                  reservationCost: rule.cost,
                  passCoverage: "full",
                  note: rule.note,
                  timetableReservationStatus: leg.legReservationStatus ?? null,
                };
              });

            const totalCost =
              legs.filter((l) => l.reservation === "mandatory").length > 0
                ? legs
                    .filter((l) => l.reservation === "mandatory")
                    .map((l) => l.reservationCost)
                    .join(" + ")
                : "free";

            return {
              departure: formatDate(journey.departure),
              arrival: formatDate(journey.arrival),
              legs,
              totalReservationCost: totalCost,
              liveReservationFee:
                typeof journey.price === "number" && journey.price > 0
                  ? {
                      amount: journey.price,
                      currency: "EUR",
                      source: "live (Interrail reservation service)",
                    }
                  : null,
              passValid: true,
              journeyReservationStatus: journey.journeyReservationStatus ?? null,
            };
          });

          const firstTrainLeg = journeys[0]?.legs.find(isTrainLeg);
          const lastJourney = journeys[0];
          const lastTrainLeg = lastJourney?.legs.filter(isTrainLeg).at(-1);

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    from: firstTrainLeg?.start?.station ?? args.fromId,
                    to: lastTrainLeg?.end?.station ?? args.toId,
                    journeys: analyzed,
                    passType: (args.passType as string) || "flexi",
                  },
                  null,
                  2
                ),
              },
            ],
          };
        }

        case "get_pass_pricing": {
          const result = await getPassPricing(
            args.age as number,
            (args.class as string) || "2nd",
            args.passType as string | undefined,
            (args.currency as string) || "EUR"
          );
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(result, null, 2),
              },
            ],
          };
        }

        case "convert_currency": {
          const result = await convertCurrency(
            args.amount as number,
            args.from as string,
            args.to as string
          );
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(result, null, 2),
              },
            ],
          };
        }

        default:
          throw new Error(`Unknown tool: ${request.params.name}`);
      }
    } catch (err: any) {
      const isTimeout = err.message?.includes("timed out");
      return {
        content: [
          {
            type: "text",
            text: isTimeout
              ? `Request timed out. The Interrail timetable API is slow or unresponsive. ` +
                `Try again with fewer results, or try a simpler query.`
              : `Error: ${err.message}`,
          },
        ],
        isError: true,
      };
    }
  });

  return server;
}
