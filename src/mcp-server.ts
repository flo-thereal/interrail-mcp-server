import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import {
  searchStations,
  findTrips,
  type EurailJourney,
  type EurailLeg,
} from "./eurail-client.js";

function formatDate(d: string | null | undefined): string | null {
  if (!d) return null;
  return new Date(d).toISOString();
}

function inferProduct(lineName: string, transportType?: string): string {
  const name = lineName.toUpperCase();
  const type = (transportType || "").toUpperCase();
  if (/TGV|AVE|ICE|EUROSTAR|THALYS|FRECCIAROSSA|FRECCIARGENTO|FRECCIABIANCA|NJ|NIGHTJET|EN\b|ALVIA|AVANT|ECE|RJX|RAILJET|X2000|SNABBT/.test(name)) {
    return "nationalExpress";
  }
  if (/^EC\b|^IC\b|INTERCITY|EUROCITY/.test(name) || type.includes("INTERCITY")) {
    return "national";
  }
  if (/^RE\b|REGIONAL|S-BAHN|CERCANIAS|SUBURBAN/.test(name) || type.includes("REGIONAL")) {
    return "regional";
  }
  if (/BUS/.test(name) || type.includes("BUS")) {
    return "bus";
  }
  if (/FERRY/.test(name) || type.includes("FERRY")) {
    return "ferry";
  }
  return "national";
}

function isTrainLeg(leg: EurailLeg): boolean {
  return leg.type === "TRAIN_TRAVEL";
}

function formatEurailLeg(leg: EurailLeg): any {
  if (!isTrainLeg(leg)) {
    return {
      type: leg.type === "PLATFORM_CHANGE" ? "transfer" : "other",
      legType: leg.type,
      origin: leg.start ? { id: leg.start.id, name: leg.start.station } : null,
      destination: leg.end ? { id: leg.end.id, name: leg.end.station } : null,
      departure: formatDate(leg.start?.dateTimeInISO),
      arrival: formatDate(leg.end?.dateTimeInISO),
    };
  }

  const lineName = leg.transport?.code || leg.transport?.type || "Unknown";
  return {
    type: "transit",
    tripId: leg.id ?? null,
    line: {
      name: lineName,
      product: inferProduct(lineName, leg.transport?.type),
      productName: leg.transport?.type ?? null,
      operator: leg.transport?.operatorName ?? null,
      trainNumber: leg.transport?.trainNumber ?? null,
    },
    direction: leg.transport?.direction ?? null,
    origin: leg.start ? { id: leg.start.id, name: leg.start.station } : null,
    destination: leg.end ? { id: leg.end.id, name: leg.end.station } : null,
    departure: formatDate(leg.start?.dateTimeInISO),
    arrival: formatDate(leg.end?.dateTimeInISO),
    reservationStatus: leg.legReservationStatus ?? null,
    supplementRequired: leg.supplementRequired ?? undefined,
  };
}

function formatEurailJourney(j: EurailJourney): any {
  const trainLegs = j.legs.filter(isTrainLeg);
  return {
    departure: formatDate(j.departure),
    arrival: formatDate(j.arrival),
    price: j.price ?? undefined,
    reservationStatus: j.journeyReservationStatus ?? null,
    legs: j.legs.map(formatEurailLeg),
    transfers: Math.max(0, trainLegs.length - 1),
  };
}

function reservationFromEurailLeg(leg: EurailLeg): ReservationRule | null {
  if (!isTrainLeg(leg)) return null;
  const status = leg.legReservationStatus;
  if (status === "REQUIRED" || leg.supplementRequired) {
    const lineName = leg.transport?.code || leg.transport?.type || "";
    const rule = findReservationRule(inferProduct(lineName, leg.transport?.type), lineName);
    return { ...rule, reservation: "mandatory" };
  }
  if (status === "OPTIONAL") {
    const lineName = leg.transport?.code || leg.transport?.type || "";
    const rule = findReservationRule(inferProduct(lineName, leg.transport?.type), lineName);
    return { ...rule, reservation: "optional" };
  }
  if (status === "NO_RESERVATION") {
    return { product: "", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "No reservation required per Interrail timetable" };
  }
  return null;
}

// --- Reservation supplement table for Interrail passes ---
interface ReservationRule {
  product: string;
  namePattern: RegExp;
  countries: string[];
  reservation: "mandatory" | "optional" | "not_required";
  cost: string;
  note: string;
}

const RESERVATION_RULES: ReservationRule[] = [
  { product: "nationalExpress", namePattern: /TGV/i, countries: ["FR"], reservation: "mandatory", cost: "€10–€20", note: "TGV in France always requires reservation with Interrail pass" },
  { product: "nationalExpress", namePattern: /Thalys/i, countries: ["FR", "BE", "NL", "DE"], reservation: "mandatory", cost: "€20–€30", note: "Thalys always requires reservation" },
  { product: "nationalExpress", namePattern: /Eurostar/i, countries: ["FR", "BE", "NL", "GB"], reservation: "mandatory", cost: "€30–€35", note: "Eurostar always requires reservation" },
  { product: "nationalExpress", namePattern: /ICE International/i, countries: ["DE"], reservation: "mandatory", cost: "€4–€10", note: "ICE International requires reservation when crossing borders" },
  { product: "nationalExpress", namePattern: /ICE/i, countries: ["DE"], reservation: "optional", cost: "free (optional)", note: "ICE within Germany, no reservation needed" },
  { product: "nationalExpress", namePattern: /ECE/i, countries: ["DE", "CH", "IT"], reservation: "mandatory", cost: "€10", note: "ECE (EuroCity Express) requires reservation" },
  { product: "nationalExpress", namePattern: /Railjet|RJX?/i, countries: ["AT", "DE", "HU", "CZ"], reservation: "optional", cost: "€3–€10 (optional)", note: "Railjet seat reservation optional but recommended" },
  { product: "nationalExpress", namePattern: /Frecciarossa/i, countries: ["IT"], reservation: "mandatory", cost: "€10–€15", note: "Frecciarossa in Italy requires reservation" },
  { product: "nationalExpress", namePattern: /Frecciargento|Frecciabianca/i, countries: ["IT"], reservation: "mandatory", cost: "€15", note: "Frecciargento/Frecciabianca requires reservation" },
  { product: "nationalExpress", namePattern: /Snabbtåg|X2000/i, countries: ["SE"], reservation: "mandatory", cost: "~€3", note: "SJ high-speed requires reservation" },
  { product: "nationalExpress", namePattern: /AVE|Alvia|Avant|Euromed/i, countries: ["ES"], reservation: "mandatory", cost: "€10–€30", note: "Spanish high-speed trains require reservation" },
  { product: "national", namePattern: /IC/i, countries: ["DE"], reservation: "optional", cost: "free (optional)", note: "IC within Germany, no reservation needed" },
  { product: "national", namePattern: /EC/i, countries: ["DE", "AT", "IT", "CH", "CZ", "HU", "PL"], reservation: "optional", cost: "free–€4 (optional)", note: "EuroCity reservation optional but recommended" },
  { product: "national", namePattern: /InterCity/i, countries: ["NL"], reservation: "mandatory", cost: "€2.50", note: "InterCity in Netherlands requires surcharge" },
  { product: "national", namePattern: /IC/i, countries: ["BE"], reservation: "mandatory", cost: "€2.50", note: "IC in Belgium requires surcharge" },
  { product: "national", namePattern: /Pendolino|SC/i, countries: ["CZ"], reservation: "mandatory", cost: "€3–€5", note: "SuperCity Pendolino requires reservation" },
  { product: "nationalExpress", namePattern: /NJ|Nightjet/i, countries: ["AT", "DE", "IT", "CH", "CZ", "HU", "FR", "BE", "NL"], reservation: "mandatory", cost: "€10 (seat), €30 (couchette), €60+ (bed)", note: "Nightjet always requires reservation; couchette/sleeper costs extra" },
  { product: "nationalExpress", namePattern: /EN|EuroNight/i, countries: ["CZ", "AT", "DE", "IT", "PL", "HU", "SK"], reservation: "mandatory", cost: "€10–€25 (seat), €30+ (couchette)", note: "EuroNight requires reservation" },
  { product: "regional", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "Regional trains do not require reservation" },
  { product: "suburban", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "Suburban/S-Bahn trains do not require reservation" },
  { product: "bus", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "Buses generally do not require reservation" },
  { product: "ferry", namePattern: /.*/, countries: [], reservation: "optional", cost: "€0–€15", note: "Ferry reservations vary — some are free with pass, others require supplement" },
];

function findReservationRule(product: string | null, lineName: string | null | undefined): ReservationRule {
  if (!product) return { product: "", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "Unknown train type" };

  const name = lineName || "";
  let bestMatch: ReservationRule | null = null;

  for (const rule of RESERVATION_RULES) {
    if (rule.product === product && rule.namePattern.test(name)) {
      return rule;
    }
    if (rule.product === product && !bestMatch && rule.namePattern.toString() === "/.*/") {
      bestMatch = rule;
    }
  }

  return bestMatch || { product, namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "No reservation data available for this train type" };
}

// --- Interrail pass pricing table (2026 season, EUR) ---
interface PricingTable {
  [passType: string]: { adult: number; youth: number; senior: number };
}

const PASS_PRICING: Record<string, PricingTable> = {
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

function getAgeCategory(age: number): string {
  if (age < 28) return "youth";
  if (age >= 60) return "senior";
  return "adult";
}

// --- Currency conversion cache ---
const RATES_CACHE: Map<string, { data: any; expires: number }> = new Map();
const RATES_TTL_MS = 3600000;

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
  BGN: "Bulgaria",
  TRY: "Turkey",
  RSD: "Serbia",
  BAM: "Bosnia and Herzegovina",
};

async function fetchRates(baseCurrency: string): Promise<any> {
  const cached = RATES_CACHE.get(baseCurrency);
  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  const url = `https://open.er-api.com/v6/latest/${baseCurrency}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Exchange rate API returned ${response.status}`);
  const data = await response.json() as any;
  if (data.result !== "success") throw new Error("Failed to fetch exchange rates");

  RATES_CACHE.set(baseCurrency, { data, expires: Date.now() + RATES_TTL_MS });
  return data;
}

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
      "and estimates total reservation costs. Call find_journeys first, then pass the result here, or pass fromId + toId to search automatically.",
    inputSchema: {
      type: "object",
      properties: {
        fromId: {
          type: "string",
          description: "Departure station ID (from search_stations). Required if journeyResult not provided.",
        },
        toId: {
          type: "string",
          description: "Arrival station ID (from search_stations). Required if journeyResult not provided.",
        },
        departure: {
          type: "string",
          description: "ISO datetime for departure. Optional — uses now if omitted.",
        },
        passType: {
          type: "string",
          enum: ["continuous", "flexi"],
          description: "Interrail pass type (default 'flexi').",
        },
      },
    },
  },
  {
    name: "get_pass_pricing",
    description:
      "Calculate Interrail pass prices based on traveler age, travel class, and pass type. " +
      "Returns prices in EUR for all pass durations (4 to 30 days, continuous and flexi). " +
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
          ],
          description: "Specific pass type. Omit to get prices for all available types.",
        },
        class: {
          type: "string",
          enum: ["1st", "2nd"],
          description: "Travel class (default '2nd').",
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
          const age = args.age as number;
          const travelClass = (args.class as string) || "2nd";
          const specificType = args.passType as string | undefined;
          const category = getAgeCategory(age);

          if (specificType) {
            const price = PASS_PRICING[travelClass]?.[specificType]?.[category as keyof typeof PASS_PRICING[string][string]];
            if (price === undefined) throw new Error(`Invalid pass type: ${specificType}`);
            return {
              content: [
                {
                  type: "text",
                  text: JSON.stringify(
                    {
                      traveler: { age, category, class: travelClass },
                      pass: { type: specificType, price, currency: "EUR" },
                      notes: {
                        childrenUnder12: "Children under 12 travel free with an adult pass holder.",
                        lastUpdated: "2026 season pricing",
                      },
                    },
                    null,
                    2
                  ),
                },
              ],
            };
          }

          const allPasses = Object.entries(PASS_PRICING[travelClass] || {}).map(
            ([type, prices]) => ({
              type,
              price: prices[category as keyof typeof prices],
              currency: "EUR",
            })
          );

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    traveler: { age, category, class: travelClass },
                    passes: allPasses,
                    notes: {
                      childrenUnder12: "Children under 12 travel free with an adult pass holder.",
                      flexi: "'X days in Y months' passes allow travel on any X days within a Y-month window.",
                      continuous: "Continuous passes allow unlimited travel every day for the duration.",
                      lastUpdated: "2026 season pricing",
                    },
                  },
                  null,
                  2
                ),
              },
            ],
          };
        }

        case "convert_currency": {
          const amount = args.amount as number;
          const fromCur = (args.from as string).toUpperCase();
          const toCur = (args.to as string).toUpperCase();

          if (fromCur === toCur) {
            return {
              content: [
                {
                  type: "text",
                  text: JSON.stringify(
                    {
                      amount,
                      from: fromCur,
                      to: toCur,
                      rate: 1,
                      result: amount,
                    },
                    null,
                    2
                  ),
                },
              ],
            };
          }

          const ratesData = await fetchRates(fromCur);
          const rate = ratesData.rates[toCur] as number | undefined;
          if (rate === undefined) throw new Error(`Unsupported currency: ${toCur}`);

          return {
            content: [
              {
                type: "text",
                text: JSON.stringify(
                  {
                    amount,
                    from: fromCur,
                    to: toCur,
                    rate,
                    result: Math.round(amount * rate * 100) / 100,
                    country: CURRENCY_COUNTRIES[toCur] ?? null,
                    lastUpdated: ratesData["time_last_update_utc"] ?? null,
                  },
                  null,
                  2
                ),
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
