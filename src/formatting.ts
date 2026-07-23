import { isTrainLeg, type EurailJourney, type EurailLeg } from "./eurail-client.js";
import { inferProduct } from "./reservations.js";

export function formatDate(d: string | null | undefined): string | null {
  if (!d) return null;
  return new Date(d).toISOString();
}

export function formatEurailLeg(leg: EurailLeg): any {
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

export function formatEurailJourney(j: EurailJourney): any {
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
