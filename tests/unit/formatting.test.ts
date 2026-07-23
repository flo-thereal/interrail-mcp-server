import { describe, expect, it } from "vitest";
import type { EurailJourney, EurailLeg } from "../../src/eurail-client.js";
import { formatDate, formatEurailJourney, formatEurailLeg } from "../../src/formatting.js";
import { loadFixture } from "../helpers.js";

const tgvJourneys = loadFixture<EurailJourney[]>("timetable-tgv.json");
const regionalJourneys = loadFixture<EurailJourney[]>("timetable-regional.json");

describe("formatDate", () => {
  it("normalizes datetimes to ISO strings", () => {
    expect(formatDate("2026-07-15T08:00:00Z")).toBe("2026-07-15T08:00:00.000Z");
  });

  it.each([null, undefined, ""])("returns null for %s", (value) => {
    expect(formatDate(value)).toBeNull();
  });
});

describe("formatEurailLeg", () => {
  it("formats a train leg with line, product, and reservation info", () => {
    const leg = formatEurailLeg(tgvJourneys[0].legs[0]);
    expect(leg).toMatchObject({
      type: "transit",
      tripId: "leg-1",
      line: {
        name: "TGV 9510",
        product: "nationalExpress",
        productName: "HIGH_SPEED_TRAIN",
        operator: "SNCF",
        trainNumber: "9510",
      },
      direction: "München Hbf",
      origin: { id: "8758600", name: "Paris Gare de l'Est" },
      destination: { id: "8000098", name: "Stuttgart Hbf" },
      departure: "2026-07-15T06:25:00.000Z",
      arrival: "2026-07-15T09:15:00.000Z",
      reservationStatus: "REQUIRED",
      supplementRequired: true,
    });
  });

  it("formats a platform change as a transfer", () => {
    const leg = formatEurailLeg(regionalJourneys[0].legs[1]);
    expect(leg.type).toBe("transfer");
    expect(leg.legType).toBe("PLATFORM_CHANGE");
    expect(leg.origin.name).toBe("Mannheim Hbf");
  });

  it("handles legs with missing transport and stations", () => {
    const leg = formatEurailLeg({ type: "TRAIN_TRAVEL" } as EurailLeg);
    expect(leg.line.name).toBe("Unknown");
    expect(leg.line.product).toBe("national");
    expect(leg.origin).toBeNull();
    expect(leg.destination).toBeNull();
    expect(leg.reservationStatus).toBeNull();
    expect(leg.supplementRequired).toBeUndefined();
  });
});

describe("formatEurailJourney", () => {
  it("counts transfers from train legs only", () => {
    const journey = formatEurailJourney(regionalJourneys[0]);
    expect(journey.transfers).toBe(1);
    expect(journey.legs).toHaveLength(3);
    expect(journey.reservationStatus).toBe("NO_RESERVATION");
  });

  it("reports zero transfers for a direct journey", () => {
    const journey = formatEurailJourney(tgvJourneys[0]);
    expect(journey.transfers).toBe(0);
  });
});
