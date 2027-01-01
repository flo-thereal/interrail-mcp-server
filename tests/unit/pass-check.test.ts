import { describe, expect, it } from "vitest";
import type { Journey, Leg } from "../../src/eurail-client.js";
import { checkLeg, isPassValid } from "../../src/pass-check.js";

const ride = (legReservationStatus?: string, supplementRequired = false): Leg => ({
  type: "TRAIN_TRAVEL",
  legReservationStatus,
  supplementRequired,
});
const walk: Leg = { type: "PLATFORM_CHANGE" };
const journey = (...legs: Leg[]): Journey => ({ departure: "", arrival: "", legs });

describe("checkLeg", () => {
  it.each([
    ["REQUIRED", "required"],
    ["RECOMMENDED", "recommended"],
    ["OPTIONAL", "optional"],
    ["NO_RESERVATION", "not_required"],
  ])("%s is covered by the pass, reservation: %s", (status, reservation) => {
    expect(checkLeg(ride(status))).toEqual({ passCovered: true, reservation });
  });

  it("says no when the pass isn't valid", () => {
    expect(checkLeg(ride("INVALID"))).toMatchObject({ passCovered: false });
  });

  it.each(["UNCLEAR", "SOMETHING_NEW", undefined])("doesn't guess for %s", (status) => {
    const check = checkLeg(ride(status));
    expect(check.passCovered).toBeNull();
    expect(check.reservation).toBe("unknown");
    expect(check.note).toContain("interrail.com");
  });

  it("mentions a supplement, but not on a train the pass doesn't cover", () => {
    expect(checkLeg(ride("RECOMMENDED", true)).note).toContain("supplement");
    expect(checkLeg(ride("INVALID", true)).note).toContain("isn't valid");
  });
});

describe("isPassValid", () => {
  it("is true only when every ride is covered", () => {
    expect(isPassValid(journey(ride("REQUIRED"), walk, ride("NO_RESERVATION")))).toBe(true);
  });

  it("is false as soon as one ride isn't covered, even if another is unknown", () => {
    expect(isPassValid(journey(ride("OPTIONAL"), ride("UNCLEAR"), ride("INVALID")))).toBe(false);
  });

  it("is null when a ride is unknown or there is nothing to check", () => {
    expect(isPassValid(journey(ride("OPTIONAL"), ride("UNCLEAR")))).toBeNull();
    expect(isPassValid(journey(walk))).toBeNull();
  });
});
