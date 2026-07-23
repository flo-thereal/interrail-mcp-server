#!/usr/bin/env node
/**
 * Live smoke test against the real upstream APIs (Eurail timetable + exchange
 * rates). Runs weekly via .github/workflows/live-api-probe.yml; run locally
 * with `npm run probe` (requires `npm run build` first).
 *
 * Exits non-zero if an upstream API is unreachable or changed shape.
 */

import { findTrips, searchStations } from "../dist/eurail-client.js";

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
}

// 3. Exchange rate API
const res = await fetch("https://open.er-api.com/v6/latest/EUR");
const data = await res.json();
check("currency API responds successfully", data.result === "success");
check("currency API returns numeric rates", typeof data.rates?.CZK === "number");

if (failures > 0) {
  console.error(`\n${failures} live API check(s) failed`);
  process.exit(1);
}
console.log("\nAll live API checks passed");
