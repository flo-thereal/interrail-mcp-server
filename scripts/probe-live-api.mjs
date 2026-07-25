#!/usr/bin/env node
/**
 * Live smoke test against the real upstream APIs (Eurail timetable + exchange
 * rates). Runs weekly via .github/workflows/live-api-probe.yml; run locally
 * with `npm run probe` (requires `npm run build` first).
 *
 * Exits non-zero if an upstream API is unreachable or changed shape.
 */

import { findTrips, searchStations } from "../dist/eurail-client.js";
import { parsePricingPayload, PRICING_SETTINGS_URL } from "../dist/pricing.js";

let failures = 0;

function check(label, condition, detail = "") {
  if (condition) {
    console.log(`ok   - ${label}`);
  } else {
    failures++;
    console.error(`FAIL - ${label}${detail ? ` (${detail})` : ""}`);
  }
}

// 1. Station search
const stations = await searchStations("Paris");
check("station search returns results", stations.length > 0, `got ${stations.length}`);
check(
  "stations have id and name",
  stations.every((s) => s.id && s.name)
);

// 2. Journey search between two dynamically resolved stations
const from = stations.find((s) => s.trainStation) ?? stations[0];
const toStations = await searchStations("Stuttgart");
const to = toStations.find((s) => s.trainStation) ?? toStations[0];
const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);

const journeys = await findTrips(from.id, to.id, { when: tomorrow, results: 3 });
check("journey search returns an array", Array.isArray(journeys));
if (journeys.length === 0) {
  console.warn(
    `warn - no journeys ${from.name} -> ${to.name} for ${tomorrow.toISOString().slice(0, 10)} (may be legitimate)`
  );
} else {
  check(
    "journeys have legs and times",
    journeys.every((j) => Array.isArray(j.legs) && j.departure && j.arrival)
  );
  check(
    "journey price is a number or absent",
    journeys.every((j) => j.price == null || typeof j.price === "number")
  );
}

// 3. Exchange rate API
const res = await fetch("https://open.er-api.com/v6/latest/EUR");
const data = await res.json();
check("currency API responds successfully", data.result === "success");
check("currency API returns numeric rates", typeof data.rates?.CZK === "number");

// 4. Pass pricing endpoint (interrail.com Global Pass settings)
const pricingRes = await fetch(PRICING_SETTINGS_URL, {
  headers: { Accept: "application/json" },
});
check("pass pricing endpoint responds", pricingRes.ok, `status ${pricingRes.status}`);
const pricingData = await pricingRes.json();
let pricingEntries = [];
let pricingError = "";
try {
  pricingEntries = parsePricingPayload(pricingData);
} catch (err) {
  pricingError = err.message;
}
check(
  "pass pricing payload parses into variants",
  pricingEntries.length > 0,
  pricingError || `got ${pricingEntries.length}`
);
check(
  "pricing covers all 60 paid traveler/class/pass combinations",
  pricingEntries.length === 60 &&
    ["adult", "youth", "senior"].every((a) => pricingEntries.some((e) => e.age === a)) &&
    ["1st", "2nd"].every((c) => pricingEntries.some((e) => e.travelClass === c)) &&
    [
      "4-days-1-month",
      "5-days-1-month",
      "7-days-1-month",
      "10-days-2-months",
      "15-days-2-months",
      "15-days-continuous",
      "22-days-continuous",
      "1-month-continuous",
      "2-months-continuous",
      "3-months-continuous",
    ].every((passType) => pricingEntries.some((entry) => entry.passType === passType))
);
check(
  "pricing variants have all advertised currencies",
  ["EUR", "USD", "GBP", "AUD", "CAD", "CHF", "KRW"].every((currency) =>
    pricingEntries.every((entry) => typeof entry.prices?.[currency] === "number")
  )
);

if (failures > 0) {
  console.error(`\n${failures} live API check(s) failed`);
  process.exit(1);
}
console.log("\nAll live API checks passed");
