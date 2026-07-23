// --- Interrail pass pricing table (2026 season, EUR) ---
export interface PricingTable {
  [passType: string]: { adult: number; youth: number; senior: number };
}

export type AgeCategory = "adult" | "youth" | "senior";

export const PASS_PRICING: Record<string, PricingTable> = {
  "1st": {
    "4-days-1-month": { adult: 285, youth: 228, senior: 243 },
    "5-days-1-month": { adult: 332, youth: 266, senior: 283 },
    "7-days-1-month": { adult: 396, youth: 317, senior: 337 },
    "10-days-2-months": { adult: 490, youth: 392, senior: 417 },
    "15-days-2-months": { adult: 584, youth: 468, senior: 496 },
    "15-days-continuous": { adult: 525, youth: 420, senior: 446 },
    "22-days-continuous": { adult: 596, youth: 477, senior: 507 },
    "1-month-continuous": { adult: 668, youth: 535, senior: 568 },
  },
  "2nd": {
    "4-days-1-month": { adult: 212, youth: 169, senior: 181 },
    "5-days-1-month": { adult: 246, youth: 197, senior: 210 },
    "7-days-1-month": { adult: 293, youth: 234, senior: 249 },
    "10-days-2-months": { adult: 362, youth: 290, senior: 308 },
    "15-days-2-months": { adult: 429, youth: 344, senior: 365 },
    "15-days-continuous": { adult: 388, youth: 310, senior: 330 },
    "22-days-continuous": { adult: 440, youth: 352, senior: 374 },
    "1-month-continuous": { adult: 493, youth: 395, senior: 419 },
  },
};

export function getAgeCategory(age: number): AgeCategory {
  if (age < 28) return "youth";
  if (age >= 60) return "senior";
  return "adult";
}

const CHILDREN_NOTE = "Children under 12 travel free with an adult pass holder.";
const PRICING_SEASON = "2026 season pricing";

export function getPassPricing(age: number, travelClass = "2nd", passType?: string) {
  const classPricing = PASS_PRICING[travelClass];
  if (!classPricing) throw new Error(`Invalid class: ${travelClass}`);
  const category = getAgeCategory(age);

  if (passType) {
    const price = classPricing[passType]?.[category];
    if (price === undefined) throw new Error(`Invalid pass type: ${passType}`);
    return {
      traveler: { age, category, class: travelClass },
      pass: { type: passType, price, currency: "EUR" },
      notes: {
        childrenUnder12: CHILDREN_NOTE,
        lastUpdated: PRICING_SEASON,
      },
    };
  }

  return {
    traveler: { age, category, class: travelClass },
    passes: Object.entries(classPricing).map(([type, prices]) => ({
      type,
      price: prices[category],
      currency: "EUR",
    })),
    notes: {
      childrenUnder12: CHILDREN_NOTE,
      flexi: "'X days in Y months' passes allow travel on any X days within a Y-month window.",
      continuous: "Continuous passes allow unlimited travel every day for the duration.",
      lastUpdated: PRICING_SEASON,
    },
  };
}
