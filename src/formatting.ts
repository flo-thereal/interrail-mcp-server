import { isRide, type Journey, type Leg, type Stop } from "./eurail-client.js";
import { checkLeg, isPassValid } from "./pass-check.js";

const TIMES_NOTE = "All times are local time at each station.";

function place(stop: Stop | undefined) {
  return stop ? { id: stop.id, name: stop.station, country: stop.country } : null;
}

function formatLeg(leg: Leg) {
  const stops = {
    from: place(leg.start),
    to: place(leg.end),
    departure: leg.start?.dateTimeInISO ?? null,
    arrival: leg.end?.dateTimeInISO ?? null,
  };
  if (!isRide(leg)) return { type: "transfer", ...stops };
  return {
    type: "ride",
    train: leg.transport?.code ?? null,
    trainType: leg.transport?.type ?? null,
    operator: leg.transport?.operatorName ?? null,
    direction: leg.transport?.direction ?? null,
    ...stops,
    ...checkLeg(leg),
  };
}

function formatJourney(journey: Journey) {
  const rides = journey.legs.filter(isRide).length;
  return {
    departure: journey.departure,
    arrival: journey.arrival,
    transfers: Math.max(0, rides - 1),
    passValid: isPassValid(journey),
    legs: journey.legs.map(formatLeg),
  };
}

export function formatJourneys(journeys: Journey[]) {
  return { times: TIMES_NOTE, journeys: journeys.map(formatJourney) };
}

/** The short version for the pass check: rides only, plus the reservation fee. */
export function formatPassCheck(journeys: Journey[]) {
  return {
    times: TIMES_NOTE,
    journeys: journeys.map((journey) => ({
      departure: journey.departure,
      arrival: journey.arrival,
      passValid: isPassValid(journey),
      reservationFee: journey.price ? { amount: journey.price, currency: "EUR" } : null,
      rides: journey.legs.filter(isRide).map((leg) => ({
        train: leg.transport?.code ?? null,
        trainType: leg.transport?.type ?? null,
        from: leg.start?.station ?? null,
        to: leg.end?.station ?? null,
        ...checkLeg(leg),
      })),
    })),
  };
}
