import { describe, expect, it } from "vitest";
import type { Journey } from "../../src/eurail-client.js";
import { formatJourneys } from "../../src/formatting.js";
import { loadFixture } from "../helpers.js";

const zurichMilan = loadFixture<Journey[]>("trip-zurich-milan.json");

describe("formatJourneys", () => {
  const [journey] = formatJourneys(zurichMilan).journeys;

  it("leaves the times exactly as the timetable gives them", () => {
    expect(journey.departure).toBe("2027-03-02T08:05:00");
    expect(journey.legs[0].departure).toBe("2027-03-02T08:05:00");
  });

  it("counts changes between trains, not walks across the station", () => {
    expect(journey.legs.map((leg) => leg.type)).toEqual([
      "ride",
      "transfer",
      "ride",
      "transfer",
      "ride",
    ]);
    expect(journey.transfers).toBe(2);
  });

  it("describes each train", () => {
    expect(journey.legs[2]).toMatchObject({
      train: "IC 663",
      trainType: "Intercity",
      passCovered: true,
      reservation: "optional",
    });
  });

  it("copes with missing details", () => {
    const bare: Journey = { departure: "", arrival: "", legs: [{ type: "TRAIN_TRAVEL" }] };
    const [{ legs, passValid }] = formatJourneys([bare]).journeys;
    expect(legs[0]).toMatchObject({ train: null, from: null, departure: null, passCovered: null });
    expect(passValid).toBeNull();
  });
});
