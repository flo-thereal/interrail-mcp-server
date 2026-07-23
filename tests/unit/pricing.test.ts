import { describe, expect, it } from "vitest";
import { getAgeCategory, getPassPricing, PASS_PRICING } from "../../src/pricing.js";

describe("getAgeCategory", () => {
  it.each([
    [12, "youth"],
    [27, "youth"],
    [28, "adult"],
    [59, "adult"],
    [60, "senior"],
    [85, "senior"],
  ])("age %i → %s", (age, expected) => {
    expect(getAgeCategory(age)).toBe(expected);
  });
});

describe("getPassPricing", () => {
  it("returns all 8 pass types when passType is omitted", () => {
    const result = getPassPricing(25);
    expect(result.traveler).toEqual({ age: 25, category: "youth", class: "2nd" });
    expect(result.passes).toHaveLength(8);
    const sevenDay = result.passes!.find((p) => p.type === "7-days-1-month");
    expect(sevenDay).toEqual({ type: "7-days-1-month", price: 234, currency: "EUR" });
  });

  it("returns a single pass when passType is given", () => {
    const result = getPassPricing(30, "1st", "10-days-2-months");
    expect(result.traveler.category).toBe("adult");
    expect(result.pass).toEqual({ type: "10-days-2-months", price: 490, currency: "EUR" });
  });

  it("applies senior pricing at 60+", () => {
    const result = getPassPricing(65, "2nd", "1-month-continuous");
    expect(result.traveler.category).toBe("senior");
    expect(result.pass!.price).toBe(419);
  });

  it("defaults to 2nd class", () => {
    const result = getPassPricing(40, undefined, "4-days-1-month");
    expect(result.traveler.class).toBe("2nd");
    expect(result.pass!.price).toBe(212);
  });

  it("every table entry is reachable for every age category", () => {
    for (const travelClass of Object.keys(PASS_PRICING)) {
      for (const passType of Object.keys(PASS_PRICING[travelClass])) {
        for (const age of [20, 40, 70]) {
          const result = getPassPricing(age, travelClass, passType);
          expect(result.pass!.price).toBeGreaterThan(0);
        }
      }
    }
  });

  it("includes the children and last-updated notes", () => {
    const result = getPassPricing(25);
    expect(result.notes.childrenUnder12).toContain("Children under 12");
    expect(result.notes.lastUpdated).toContain("2026");
  });

  it("throws a specific error for an invalid pass type", () => {
    expect(() => getPassPricing(25, "2nd", "3-days-1-week")).toThrow(
      "Invalid pass type: 3-days-1-week"
    );
  });

  it("throws a specific error for an invalid class", () => {
    expect(() => getPassPricing(25, "3rd")).toThrow("Invalid class: 3rd");
  });
});
