import { describe, expect, it } from "vitest";
import type { EurailLeg } from "../../src/eurail-client.js";
import {
  findReservationRule,
  inferProduct,
  reservationFromEurailLeg,
} from "../../src/reservations.js";

describe("inferProduct", () => {
  it.each([
    ["TGV 9510", "nationalExpress"],
    ["ICE 105", "nationalExpress"],
    ["ICE International 105", "nationalExpress"],
    ["Eurostar 9014", "nationalExpress"],
    ["Thalys 9300", "nationalExpress"],
    ["NJ 420", "nationalExpress"],
    ["EN 40465", "nationalExpress"],
    ["RJX 60", "nationalExpress"],
    ["Railjet 60", "nationalExpress"],
    ["Frecciarossa 1000", "nationalExpress"],
    ["AVE 3010", "nationalExpress"],
    ["IC 2311", "national"],
    ["EC 172", "national"],
    ["InterCity 1544", "national"],
    ["RE 10", "regional"],
    ["S-Bahn S1", "regional"],
    ["BUS 123", "bus"],
    ["FERRY 1", "ferry"],
  ])("maps %s to %s", (lineName, expected) => {
    expect(inferProduct(lineName)).toBe(expected);
  });

  it("falls back to transport type when the name does not match", () => {
    expect(inferProduct("Unknown", "REGIONAL_TRAIN")).toBe("regional");
    expect(inferProduct("Unknown", "Bus")).toBe("bus");
    expect(inferProduct("Unknown", "INTERCITY")).toBe("national");
  });

  it("defaults to national for unrecognized trains", () => {
    expect(inferProduct("Some Mystery Train")).toBe("national");
  });
});

describe("findReservationRule", () => {
  it("matches TGV as mandatory with a cost range", () => {
    const rule = findReservationRule("nationalExpress", "TGV 9510");
    expect(rule.reservation).toBe("mandatory");
    expect(rule.cost).toBe("€10–€20");
  });

  it("prefers ICE International over generic ICE (rule ordering)", () => {
    const rule = findReservationRule("nationalExpress", "ICE International 105");
    expect(rule.reservation).toBe("mandatory");
    expect(rule.cost).toBe("€4–€10");
  });

  it("treats domestic ICE as optional and free", () => {
    const rule = findReservationRule("nationalExpress", "ICE 105");
    expect(rule.reservation).toBe("optional");
    expect(rule.cost).toBe("free (optional)");
  });

  it("matches night trains with tiered pricing", () => {
    const rule = findReservationRule("nationalExpress", "NJ 420");
    expect(rule.reservation).toBe("mandatory");
    expect(rule.cost).toContain("couchette");
  });

  it("matches regional trains via the wildcard fallback", () => {
    const rule = findReservationRule("regional", "RE 10");
    expect(rule.reservation).toBe("not_required");
    expect(rule.cost).toBe("free");
  });

  it("returns a default rule for a known product with no matching name", () => {
    const rule = findReservationRule("nationalExpress", "MysteryExpress 1");
    expect(rule.reservation).toBe("not_required");
    expect(rule.note).toBe("No reservation data available for this train type");
  });

  it("returns a default rule when the product is null", () => {
    const rule = findReservationRule(null, "X");
    expect(rule.reservation).toBe("not_required");
    expect(rule.note).toBe("Unknown train type");
  });
});

function trainLeg(overrides: Partial<EurailLeg> = {}): EurailLeg {
  return {
    type: "TRAIN_TRAVEL",
    transport: { code: "TGV 9510", type: "HIGH_SPEED_TRAIN" },
    ...overrides,
  };
}

describe("reservationFromEurailLeg", () => {
  it("returns null for non-train legs", () => {
    expect(reservationFromEurailLeg({ type: "PLATFORM_CHANGE" })).toBeNull();
  });

  it("maps REQUIRED to mandatory, keeping the matched rule's cost", () => {
    const rule = reservationFromEurailLeg(trainLeg({ legReservationStatus: "REQUIRED" }));
    expect(rule).not.toBeNull();
    expect(rule!.reservation).toBe("mandatory");
    expect(rule!.cost).toBe("€10–€20");
  });

  it("treats supplementRequired as mandatory even without a status", () => {
    const rule = reservationFromEurailLeg(trainLeg({ supplementRequired: true }));
    expect(rule!.reservation).toBe("mandatory");
  });

  it("maps OPTIONAL to optional", () => {
    const rule = reservationFromEurailLeg(
      trainLeg({ legReservationStatus: "OPTIONAL", transport: { code: "ICE 105" } })
    );
    expect(rule!.reservation).toBe("optional");
  });

  it("maps NO_RESERVATION to not_required", () => {
    const rule = reservationFromEurailLeg(trainLeg({ legReservationStatus: "NO_RESERVATION" }));
    expect(rule!.reservation).toBe("not_required");
    expect(rule!.cost).toBe("free");
  });

  it("returns null when the API gives no reservation information", () => {
    expect(reservationFromEurailLeg(trainLeg())).toBeNull();
  });
});
