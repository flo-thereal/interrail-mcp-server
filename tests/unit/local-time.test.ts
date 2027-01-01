import { describe, expect, it } from "vitest";
import { nowInEurope, parseDeparture } from "../../src/local-time.js";

describe("parseDeparture", () => {
  it.each([
    ["2027-07-15T08:00", "2027-07-15T08:00:00"],
    ["2027-07-15 08:00", "2027-07-15T08:00:00"],
    ["2027-07-15T08:00:30", "2027-07-15T08:00:00"],
    ["2027-07-15", "2027-07-15T00:00:00"],
  ])("reads %s", (input, expected) => {
    expect(parseDeparture(input)).toBe(expected);
  });

  it.each(["2027-07-15T08:00:00Z", "2027-07-15T08:00:00.000Z", "2027-07-15T08:00+02:00"])(
    "keeps the clock time of %s, whatever the time zone",
    (input) => {
      expect(parseDeparture(input)).toBe("2027-07-15T08:00:00");
    }
  );

  it.each(["tomorrow", "", "15.07.2027", "2027-02-31", "2027-07-15T25:00"])(
    "refuses '%s' with a helpful message",
    (input) => {
      expect(() => parseDeparture(input)).toThrow("Use a format like 2027-07-15T08:00");
    }
  );
});

describe("nowInEurope", () => {
  it("gives European clock time in summer and winter", () => {
    expect(nowInEurope(new Date("2027-07-15T06:30:00Z"))).toBe("2027-07-15T08:30:00");
    expect(nowInEurope(new Date("2027-01-15T23:30:00Z"))).toBe("2027-01-16T00:30:00");
  });
});
