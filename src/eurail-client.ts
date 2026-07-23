const BASE_URL = "https://api.timetable.eurail.com/v2";
const TIMEOUT_MS = 30_000;

const DEFAULT_HEADERS = {
  Accept: "application/json",
  Origin: "https://www.interrail.com",
  Referer: "https://www.interrail.com/en/plan-your-trip/interrail-timetable",
  "User-Agent": "interrail-mcp-server/2.0.0",
};

export interface EurailStation {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  trainStation: boolean;
  city: boolean;
}

export interface EurailTransport {
  type?: string;
  code?: string;
  operatorName?: string;
  direction?: string;
  trainNumber?: string;
  trainType?: string;
}

export interface EurailLeg {
  id?: string;
  type: string;
  start?: {
    station?: string;
    id?: string;
    dateTimeInISO?: string;
    country?: string;
    geocoordinates?: { lat: number; lon: number };
  };
  end?: {
    station?: string;
    id?: string;
    dateTimeInISO?: string;
    country?: string;
    geocoordinates?: { lat: number; lon: number };
  };
  transport?: EurailTransport;
  legReservationStatus?: string;
  supplementRequired?: boolean;
  duration?: { hours: number; minutes: number };
}

export interface EurailJourney {
  departure: string;
  arrival: string;
  price?: number;
  journeyReservationStatus?: string;
  legs: EurailLeg[];
}

export function isTrainLeg(leg: EurailLeg): boolean {
  return leg.type === "TRAIN_TRAVEL";
}

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: DEFAULT_HEADERS, signal: controller.signal });
    const data = (await res.json()) as T & { resultCode?: number; resultMessage?: string };
    if (!res.ok || (data.resultCode && data.resultCode >= 400)) {
      throw new Error(data.resultMessage || `Eurail API returned ${res.status}`);
    }
    return data;
  } catch (err: any) {
    if (err.name === "AbortError") {
      throw new Error(`Interrail timetable request timed out after ${TIMEOUT_MS / 1000}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function parseStation(raw: any): EurailStation {
  return {
    id: String(raw.id),
    name: raw.station,
    lat: raw.geocoordinates?.lat ?? null,
    lng: raw.geocoordinates?.lon ?? null,
    trainStation: !!raw.trainStation,
    city: !!raw.city,
  };
}

export async function searchStations(query: string, limit = 8): Promise<EurailStation[]> {
  const url = `${BASE_URL}/locations?input=${encodeURIComponent(query)}`;
  const data = await fetchJson<any[]>(url);
  if (!Array.isArray(data)) return [];
  return data.slice(0, limit).map(parseStation);
}

export async function findTrips(
  originId: string,
  destinationId: string,
  options: { when?: Date; results?: number; lang?: string } = {}
): Promise<EurailJourney[]> {
  const when = options.when ?? new Date();
  const params = new URLSearchParams({
    origin: originId,
    destination: destinationId,
    tripsNumber: String(Math.min(options.results ?? 3, 6)),
    currency: "EUR",
    timestamp: when.toISOString(),
    lang: options.lang ?? "en",
  });
  const url = `${BASE_URL}/timetable?${params}`;
  const data = await fetchJson<EurailJourney[] | { resultCode: number; resultMessage: string }>(url);
  if (!Array.isArray(data)) return [];
  return data;
}
