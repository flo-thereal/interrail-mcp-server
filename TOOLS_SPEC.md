# Custom Tools Spec — Interrail MCP Server

Reference for Interrail-specific MCP tools in `src/mcp-server.ts`. Journey search uses the
Interrail timetable API (`api.timetable.eurail.com/v2`) — the same backend as
[interrail.com/timetable](https://www.interrail.com/en/plan-your-trip/interrail-timetable).
Station IDs are UIC codes (7 digits).

---

## Tool A: `check_pass_validity`

Check if trains on a route require a supplement/reservation with an Interrail pass.

### Input Schema

```json
{
  "type": "object",
  "properties": {
    "fromId": {
      "type": "string",
      "description": "Departure station ID (from search_stations)."
    },
    "toId": {
      "type": "string",
      "description": "Arrival station ID (from search_stations)."
    },
    "departure": {
      "type": "string",
      "description": "ISO datetime for departure, e.g. '2026-07-15T08:00:00'."
    },
    "results": {
      "type": "number",
      "description": "Maximum number of journeys to analyze (default 3, max 5)."
    },
    "passType": {
      "type": "string",
      "enum": ["continuous", "flexi"],
      "description": "Interrail pass type. Default 'flexi'."
    }
  },
  "required": ["fromId", "toId"]
}
```

### Logic

1. Call the Interrail timetable API (`findTrips`) internally to get route options.
2. For each journey leg, use `legReservationStatus` from the API when available, then fall back to the supplement table using train name (`transport.code`) and inferred product type.
3. Look up reservation requirements from a hard-coded supplement table (see below).
4. Calculate total estimated reservation cost per journey.
5. When the timetable API returns a journey-level `price`, surface it as `liveReservationFee` — the exact reservation fee charged by Interrail's reservation service (only present for journeys bookable through it, e.g. TGV, Eurostar, international ICE; `null` otherwise).

### Supplement Table

Reservations are determined by train type + country. Use `line.product` as primary key.

| `line.product` | `line.name` pattern | Country | Reservation | Cost |
|---|---|---|---|---|
| `nationalExpress` | `TGV*` | France | Mandatory | €10–€20 |
| `nationalExpress` | `Thalys*` | BE/NL/DE/FR | Mandatory | €20–€30 |
| `nationalExpress` | `Eurostar*` | BE/FR/UK/NL | Mandatory | €30–€35 |
| `nationalExpress` | `ICE International*` | DE→border | Mandatory | €4–€10 |
| `nationalExpress` | `ICE*` | DE domestic | Optional | Free |
| `nationalExpress` | `ECE*` | DE/CH/IT | Mandatory | €10 |
| `nationalExpress` | `RJ*` (Railjet) | AT/DE/HU/CZ | Optional (recommended) | €3–€10 seat |
| `nationalExpress` | `RJX*` (Railjet Xpress) | AT | Optional (recommended) | €3 |
| `nationalExpress` | `Frecciarossa*` | IT | Mandatory | €10 |
| `nationalExpress` | `Frecciargento*` | IT | Mandatory | €15 |
| `nationalExpress` | `Frecciabianca*` | IT | Mandatory | €15 |
| `nationalExpress` | `SJ Snabbtåg*` | SE | Mandatory | ~€3 |
| `national` | `IC*` | DE domestic | Optional | Free |
| `national` | `EC*` | DE/AT/IT/CH | Optional (recommended) | Free–€4 |
| `national` | `InterCity*` | NL | Mandatory | €2.50 |
| `national` | `IC*` | BE | Mandatory | €2.50 |
| `national` | `IC-È*` | CH→IT | Mandatory | €12 |
| `national` | `ICL*` (InterCity Lugano) | CH | Optional | — |
| `night` / `nationalExpress` | `NJ*` (Nightjet) | AT/DE/IT/CH | Mandatory | €10 (seat), €30 (couchette), €60+ (bed) |
| `night` / `nationalExpress` | `EN*` (EuroNight) | Various | Mandatory | €10–€25 seat, €30+ couchette |
| `night` | `CNL*` (City Night Line) | DE | Discontinued | — |
| `regional` | any | any | Not required | Free |
| `suburban` | any | any | Not required | Free |
| `bus` | any | any | Varies | €0–€5 |
| `ferry` | any | any | Varies | €0–€15 |

### Country-Level Rules (fallback when train type is ambiguous)

| Country | Pass Validity Notes |
|---|---|
| France | TGV mandatory reservation. TER regional = no reservation. |
| Italy | All Frecciarossa/argento/bianca = mandatory. Regionale/IC = free. |
| Spain | AVE/Alvia/Euromed = mandatory €10-€30. MD/Regional = free. |
| UK | Eurostar only; domestic trains not covered by Interrail. |
| Switzerland | No reservation required on any SBB train. |
| Germany | ICE domestic = optional/free. ICE International = mandatory. Regional = free. |
| Austria | ÖBB RJ/RJX = optional. NJ = mandatory. Regional = free. |
| Netherlands | IC = mandatory €2.50. Sprinter = free. |
| Belgium | IC = mandatory €2.50. Local = free. |
| Czech Republic | SC Pendolino = mandatory. Osobní/spěšný = free. |
| Hungary | All domestic MA/V dealt locally. International = reservation varies. |
| Scandinavia | SJ high-speed = mandatory. Regional = free. |
| Poland | EIP/EIC = mandatory. TLK/IC = optional. Regional = free. |

### Output Format

```json
{
  "from": { "id": "8100002", "name": "Paris Gare de l'Est" },
  "to": { "id": "8000112", "name": "Stuttgart Hbf" },
  "journeys": [
    {
      "departure": "2026-07-15T08:25:00.000Z",
      "arrival": "2026-07-15T11:15:00.000Z",
      "legs": [
        {
          "train": "TGV 9510",
          "product": "nationalExpress",
          "from": "Paris Gare de l'Est",
          "to": "Stuttgart Hbf",
          "reservation": "mandatory",
          "reservationCost": "€10–€20",
          "passCoverage": "full",
          "note": "TGV in France always requires reservation with Interrail pass"
        }
      ],
      "totalReservationCost": "€10–€20",
      "liveReservationFee": {
        "amount": 21,
        "currency": "EUR",
        "source": "live (Interrail reservation service)"
      },
      "passValid": true
    }
  ]
}
```

### Implementation Notes

- The supplement table should be a `Map<string, ReservationInfo>` keyed by `line.product` + optional `line.name` regex.
- Priority: exact name match → product match → country-level fallback.
- For night trains, include seat/couchette/bed price tiers.
- Call the Interrail timetable API internally with the same options as `find_journeys` but limit to 3 results.
- Include a `passValid: boolean` per journey (true if Interrail pass covers all legs, false if any leg is a bus replacement or otherwise uncovered).

---

## Tool B: `get_pass_pricing`

Look up Interrail Global Pass prices based on age, class, and duration. Prices are fetched
**live from interrail.com** — the same JSON endpoint the official Global Pass page uses —
cached in memory for 24 hours, with a hardcoded offline fallback table when the endpoint
is unreachable.

### Input Schema

```json
{
  "type": "object",
  "properties": {
    "age": {
      "type": "number",
      "description": "Traveler's age in years."
    },
    "passType": {
      "type": "string",
      "enum": [
        "4-days-1-month",
        "5-days-1-month",
        "7-days-1-month",
        "10-days-2-months",
        "15-days-2-months",
        "15-days-continuous",
        "22-days-continuous",
        "1-month-continuous",
        "2-months-continuous",
        "3-months-continuous"
      ],
      "description": "Specific pass type. Omit to get prices for all types."
    },
    "class": {
      "type": "string",
      "enum": ["1st", "2nd"],
      "description": "Travel class. Default '2nd'."
    },
    "currency": {
      "type": "string",
      "enum": ["EUR", "USD", "GBP", "AUD", "CAD", "CHF", "KRW"],
      "description": "Currency for prices. Default 'EUR'. Non-EUR currencies require live pricing; the offline fallback table only has EUR."
    }
  },
  "required": ["age"]
}
```

### Live Data Source

```
GET https://www.interrail.com/content/interrail/en/interrail-passes/global-pass/jcr:content/root/container/pass_innovator.settings
```

Unauthenticated JSON used by the interrail.com Global Pass page itself. Relevant shape:

- `variants[]`: one entry per (pass type × class × age group) with
  - `age`: `adult` | `youth` | `senior` | `child` (child variants are skipped — children travel free)
  - `class`: `1` | `2`
  - `validity.validityDescription`: e.g. `"7 days within 1 month"` (flexi) or `"1 month"` (continuous)
  - `price`: map of currency → amount (`EUR`, `USD`, `GBP`, `AUD`, `CAD`, `CHF`, `KRW`)
  - `promotional`: boolean
- `promoVariants[]`: same shape; populated during sales and **overrides** the matching regular variant (output flagged with `promotional: true`)

Description → pass type mapping:

| `validityDescription` | pass type key |
|---|---|
| `4 days within 1 month` | `4-days-1-month` |
| `5 days within 1 month` | `5-days-1-month` |
| `7 days within 1 month` | `7-days-1-month` |
| `10 days within 2 months` | `10-days-2-months` |
| `15 days within 2 months` | `15-days-2-months` |
| `15 days` | `15-days-continuous` |
| `22 days` | `22-days-continuous` |
| `1 month` | `1-month-continuous` |
| `2 months` | `2-months-continuous` |
| `3 months` | `3-months-continuous` |

### Logic

1. Determine age category: Youth (<28), Adult (28-59), Senior (60+).
2. Fetch the live pricing payload (24h in-memory cache; 30s timeout).
   - Require all 60 paid traveler/class/pass combinations; incomplete or malformed live data
     falls back to the hardcoded 2026-season table and is labeled with
     `source: "offline fallback (2026 season)"`.
3. Pick the price for the requested `currency` (live mode only). Every returned pass must have
   that currency; otherwise return `Unsupported currency`. The fallback is EUR-only and adds a
   `currencyNote` when a non-EUR currency was requested.
4. If `passType` is omitted, return all available options with prices.

### Offline Fallback Table (2026 Season, EUR)

Only used when live pricing is unreachable. Does not include the 2/3-month continuous passes.

#### 2nd Class

| Pass Type | Adult (28+) | Youth (<28) | Senior (60+) |
|---|---|---|---|
| 4 days in 1 month | 212 | 169 | 181 |
| 5 days in 1 month | 246 | 197 | 210 |
| 7 days in 1 month | 293 | 234 | 249 |
| 10 days in 2 months | 362 | 290 | 308 |
| 15 days in 2 months | 429 | 344 | 365 |
| 15 days continuous | 388 | 310 | 330 |
| 22 days continuous | 440 | 352 | 374 |
| 1 month continuous | 493 | 395 | 419 |

#### 1st Class

| Pass Type | Adult (28+) | Youth (<28) | Senior (60+) |
|---|---|---|---|
| 4 days in 1 month | 285 | 228 | 243 |
| 5 days in 1 month | 332 | 266 | 283 |
| 7 days in 1 month | 396 | 317 | 337 |
| 10 days in 2 months | 490 | 392 | 417 |
| 15 days in 2 months | 584 | 468 | 496 |
| 15 days continuous | 525 | 420 | 446 |
| 22 days continuous | 596 | 477 | 507 |
| 1 month continuous | 668 | 535 | 568 |

### Output Format

**Single pass (live, promotional price active):**

```json
{
  "traveler": { "age": 30, "category": "adult", "class": "2nd" },
  "pass": {
    "type": "7-days-1-month",
    "price": 335,
    "currency": "EUR",
    "promotional": true
  },
  "notes": {
    "childrenUnder12": "Children under 12 travel free with an adult pass holder.",
    "lastUpdated": "2026-07-24T10:15:00.000Z",
    "source": "live (interrail.com)"
  }
}
```

**All passes (passType omitted), offline fallback active:**

```json
{
  "traveler": { "age": 25, "category": "youth", "class": "2nd" },
  "passes": [
    { "type": "4-days-1-month", "price": 169, "currency": "EUR" },
    { "type": "5-days-1-month", "price": 197, "currency": "EUR" },
    { "type": "7-days-1-month", "price": 234, "currency": "EUR" },
    { "type": "10-days-2-months", "price": 290, "currency": "EUR" },
    { "type": "15-days-2-months", "price": 344, "currency": "EUR" },
    { "type": "15-days-continuous", "price": 310, "currency": "EUR" },
    { "type": "22-days-continuous", "price": 352, "currency": "EUR" },
    { "type": "1-month-continuous", "price": 395, "currency": "EUR" }
  ],
  "notes": {
    "childrenUnder12": "Children under 12 travel free with an adult pass holder.",
    "flexi": "'X days in Y months' passes allow travel on any X days within a Y-month window.",
    "continuous": "Continuous passes allow unlimited travel every day for the duration.",
    "lastUpdated": "2026 season pricing",
    "source": "offline fallback (2026 season)",
    "currencyNote": "Requested currency GBP is unavailable in offline fallback — showing EUR."
  }
}
```

### Implementation Notes

- `fetchLivePricing()` in `src/pricing.ts` fetches and parses the settings payload; results are
  cached in memory for 24h (`clearPricingCache()` test hook mirrors `clearRatesCache()`).
- `parsePricingPayload()` maps variants to `PricingEntry[]` keyed by
  `class|passType|age`, requires the complete 60-entry paid-pass matrix, and then applies promo
  variants so they override regular prices.
- `notes.source` is `"live (interrail.com)"` or `"offline fallback (2026 season)"` — always
  surface it to users so stale data is never presented as current.
- `notes.lastUpdated` is the ISO fetch time in live mode, or the fallback season string.
- Unknown pass types / classes / currencies throw `Invalid pass type: X`,
  `Invalid class: X`, `Unsupported currency: X` respectively.
- The weekly live-API probe (`scripts/probe-live-api.mjs`) checks the settings endpoint's
  shape so upstream changes fail loudly in CI.

---

## Tool C: `convert_currency`

Quick currency conversion for budgeting across European countries.

### Input Schema

```json
{
  "type": "object",
  "properties": {
    "amount": {
      "type": "number",
      "description": "Amount to convert."
    },
    "from": {
      "type": "string",
      "description": "Source currency code, e.g. 'EUR', 'CZK', 'HUF', 'SEK', 'NOK', 'PLN', 'CHF', 'GBP', 'DKK', 'RON', 'BGN', 'TRY'."
    },
    "to": {
      "type": "string",
      "description": "Target currency code."
    }
  },
  "required": ["amount", "from", "to"]
}
```

### Logic

1. Fetch exchange rates from `https://open.er-api.com/v6/latest/{from}` (free, no API key needed).
2. Cache the response in memory for 1 hour (simple TTL cache).
3. Calculate `amount * rate`.

### Common Interrail Currencies

| Country | Currency | Code |
|---|---|---|
| Eurozone (FR, DE, IT, ES, NL, BE, AT, PT, GR, FI, IE, LV, LT, EE, SK, SI, LU, MT, CY, HR) | Euro | EUR |
| Czech Republic | Czech Koruna | CZK |
| Hungary | Forint | HUF |
| Poland | Zloty | PLN |
| Sweden | Krona | SEK |
| Norway | Krone | NOK |
| Denmark | Krone | DKK |
| Switzerland | Franc | CHF |
| UK | Pound | GBP |
| Romania | Leu | RON |
| Bulgaria | Lev | BGN |
| Turkey | Lira | TRY |
| Serbia | Dinar | RSD |
| Bosnia | Mark | BAM |
| North Macedonia | Denar | MKD |
| Montenegro | Euro | EUR |

### Output Format

```json
{
  "amount": 100,
  "from": "EUR",
  "to": "CZK",
  "rate": 25.12,
  "result": 2512.0,
  "country": "Czech Republic",
  "lastUpdated": "2026-06-08T12:00:00Z"
}
```

### Implementation Notes

- Use a simple in-memory cache: `const ratesCache: Map<string, { data: any; expires: number }>`.
- TTL: 3600000ms (1 hour).
- If `from === to`, return immediately without API call.
- If the API fails, return an error with a helpful message.
- The `country` field is optional — only populated if `to` matches a known Interrail country from the table above.

---

## Implementation Order

1. **`get_pass_pricing`** — Simplest, pure data lookup, no timetable dependency.
2. **`convert_currency`** — Simple API call with caching, no timetable dependency.
3. **`check_pass_validity`** — Most complex, calls the Interrail timetable API internally, requires the full supplement table.

All three tools should be added to the `TOOLS` array in `src/mcp-server.ts` and handled in the `CallToolRequestSchema` handler's switch statement.
