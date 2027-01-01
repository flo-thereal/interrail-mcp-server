import { fetchJson } from "./http.js";
import { nowInEurope } from "./local-time.js";
import { USER_AGENT } from "./version.js";

const BASE_URL = "https://api.timetable.eurail.com/v2";

const HEADERS = {
  Accept: "application/json",
  Origin: "https://www.interrail.com",
  Referer: "https://www.interrail.com/en/plan-your-trip/interrail-timetable",
  "User-Agent": USER_AGENT,
};

export interface Station {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  trainStation: boolean;
}

/** One end of a leg. `dateTimeInISO` is local station time without a time zone. */
export interface Stop {
  station?: string;
  id?: string;
  dateTimeInISO?: string;
  country?: string;
}

export interface Leg {
  type: string;
  start?: Stop;
  end?: Stop;
  transport?: {
    type?: string;
    code?: string;
    operatorName?: string;
    direction?: string;
    trainNumber?: string;
  };
  legReservationStatus?: string;
  supplementRequired?: boolean;
}

export interface Journey {
  departure: string;
  arrival: string;
  /** Reservation fee in EUR, only for trains that interrail.com can book. */
  price?: number;
  journeyReservationStatus?: string;
  legs: Leg[];
}

interface RawStation {
  id: string | number;
  station: string;
  trainStation?: boolean;
  geocoordinates?: { lat?: number; lon?: number };
}

/** The timetable reports some errors inside a 200 response. */
async function fetchList<T>(path: string): Promise<T[]> {
  const data = await fetchJson("The Interrail timetable", `${BASE_URL}/${path}`, HEADERS);
  if (Array.isArray(data)) return data as T[];
  const { resultCode, resultMessage } = (data ?? {}) as {
    resultCode?: number;
    resultMessage?: string;
  };
  if (resultCode && resultCode >= 400) {
    // The message can run on with internal details, the first line says enough.
    throw new Error(resultMessage?.split("\n")[0] || `The Interrail timetable returned ${resultCode}`);
  }
  return [];
}

export function isRide(leg: Leg): boolean {
  return leg.type === "TRAIN_TRAVEL";
}

export async function searchStations(
  query: string,
  { limit = 5, stationsOnly = false } = {}
): Promise<Station[]> {
  const raw = await fetchList<RawStation>(`locations?input=${encodeURIComponent(query)}`);
  return raw
    .filter((s) => !stationsOnly || s.trainStation)
    .slice(0, limit)
    .map((s) => ({
      id: String(s.id),
      name: s.station,
      lat: s.geocoordinates?.lat ?? null,
      lng: s.geocoordinates?.lon ?? null,
      trainStation: !!s.trainStation,
    }));
}

/** `departure` is local station time, see local-time.ts. */
export async function findTrips(
  originId: string,
  destinationId: string,
  { departure = nowInEurope(), results = 3 } = {}
): Promise<Journey[]> {
  const params = new URLSearchParams({
    origin: originId,
    destination: destinationId,
    tripsNumber: String(results),
    currency: "EUR",
    // The API wants a "Z" here but reads the time as local station time.
    timestamp: `${departure}.000Z`,
    lang: "en",
  });
  return fetchList<Journey>(`timetable?${params}`);
}
