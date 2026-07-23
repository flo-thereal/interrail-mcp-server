import { isTrainLeg, type EurailLeg } from "./eurail-client.js";

export function inferProduct(lineName: string, transportType?: string): string {
  const name = lineName.toUpperCase();
  const type = (transportType || "").toUpperCase();
  if (/TGV|AVE|ICE|EUROSTAR|THALYS|FRECCIAROSSA|FRECCIARGENTO|FRECCIABIANCA|NJ|NIGHTJET|EN\b|ALVIA|AVANT|ECE|RJX|RAILJET|X2000|SNABBT/.test(name)) {
    return "nationalExpress";
  }
  if (/^EC\b|^IC\b|INTERCITY|EUROCITY/.test(name) || type.includes("INTERCITY")) {
    return "national";
  }
  if (/^RE\b|REGIONAL|S-BAHN|CERCANIAS|SUBURBAN/.test(name) || type.includes("REGIONAL")) {
    return "regional";
  }
  if (/BUS/.test(name) || type.includes("BUS")) {
    return "bus";
  }
  if (/FERRY/.test(name) || type.includes("FERRY")) {
    return "ferry";
  }
  return "national";
}

// --- Reservation supplement table for Interrail passes ---
export interface ReservationRule {
  product: string;
  namePattern: RegExp;
  countries: string[];
  reservation: "mandatory" | "optional" | "not_required";
  cost: string;
  note: string;
}

export const RESERVATION_RULES: ReservationRule[] = [
  { product: "nationalExpress", namePattern: /TGV/i, countries: ["FR"], reservation: "mandatory", cost: "€10–€20", note: "TGV in France always requires reservation with Interrail pass" },
  { product: "nationalExpress", namePattern: /Thalys/i, countries: ["FR", "BE", "NL", "DE"], reservation: "mandatory", cost: "€20–€30", note: "Thalys always requires reservation" },
  { product: "nationalExpress", namePattern: /Eurostar/i, countries: ["FR", "BE", "NL", "GB"], reservation: "mandatory", cost: "€30–€35", note: "Eurostar always requires reservation" },
  { product: "nationalExpress", namePattern: /ICE International/i, countries: ["DE"], reservation: "mandatory", cost: "€4–€10", note: "ICE International requires reservation when crossing borders" },
  { product: "nationalExpress", namePattern: /ICE/i, countries: ["DE"], reservation: "optional", cost: "free (optional)", note: "ICE within Germany, no reservation needed" },
  { product: "nationalExpress", namePattern: /ECE/i, countries: ["DE", "CH", "IT"], reservation: "mandatory", cost: "€10", note: "ECE (EuroCity Express) requires reservation" },
  { product: "nationalExpress", namePattern: /Railjet|RJX?/i, countries: ["AT", "DE", "HU", "CZ"], reservation: "optional", cost: "€3–€10 (optional)", note: "Railjet seat reservation optional but recommended" },
  { product: "nationalExpress", namePattern: /Frecciarossa/i, countries: ["IT"], reservation: "mandatory", cost: "€10–€15", note: "Frecciarossa in Italy requires reservation" },
  { product: "nationalExpress", namePattern: /Frecciargento|Frecciabianca/i, countries: ["IT"], reservation: "mandatory", cost: "€15", note: "Frecciargento/Frecciabianca requires reservation" },
  { product: "nationalExpress", namePattern: /Snabbtåg|X2000/i, countries: ["SE"], reservation: "mandatory", cost: "~€3", note: "SJ high-speed requires reservation" },
  { product: "nationalExpress", namePattern: /AVE|Alvia|Avant|Euromed/i, countries: ["ES"], reservation: "mandatory", cost: "€10–€30", note: "Spanish high-speed trains require reservation" },
  { product: "national", namePattern: /IC/i, countries: ["DE"], reservation: "optional", cost: "free (optional)", note: "IC within Germany, no reservation needed" },
  { product: "national", namePattern: /EC/i, countries: ["DE", "AT", "IT", "CH", "CZ", "HU", "PL"], reservation: "optional", cost: "free–€4 (optional)", note: "EuroCity reservation optional but recommended" },
  { product: "national", namePattern: /InterCity/i, countries: ["NL"], reservation: "mandatory", cost: "€2.50", note: "InterCity in Netherlands requires surcharge" },
  { product: "national", namePattern: /IC/i, countries: ["BE"], reservation: "mandatory", cost: "€2.50", note: "IC in Belgium requires surcharge" },
  { product: "national", namePattern: /Pendolino|SC/i, countries: ["CZ"], reservation: "mandatory", cost: "€3–€5", note: "SuperCity Pendolino requires reservation" },
  { product: "nationalExpress", namePattern: /NJ|Nightjet/i, countries: ["AT", "DE", "IT", "CH", "CZ", "HU", "FR", "BE", "NL"], reservation: "mandatory", cost: "€10 (seat), €30 (couchette), €60+ (bed)", note: "Nightjet always requires reservation; couchette/sleeper costs extra" },
  { product: "nationalExpress", namePattern: /EN|EuroNight/i, countries: ["CZ", "AT", "DE", "IT", "PL", "HU", "SK"], reservation: "mandatory", cost: "€10–€25 (seat), €30+ (couchette)", note: "EuroNight requires reservation" },
  { product: "regional", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "Regional trains do not require reservation" },
  { product: "suburban", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "Suburban/S-Bahn trains do not require reservation" },
  { product: "bus", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "Buses generally do not require reservation" },
  { product: "ferry", namePattern: /.*/, countries: [], reservation: "optional", cost: "€0–€15", note: "Ferry reservations vary — some are free with pass, others require supplement" },
];

export function findReservationRule(product: string | null, lineName: string | null | undefined): ReservationRule {
  if (!product) return { product: "", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "Unknown train type" };

  const name = lineName || "";
  let bestMatch: ReservationRule | null = null;

  for (const rule of RESERVATION_RULES) {
    if (rule.product === product && rule.namePattern.test(name)) {
      return rule;
    }
    if (rule.product === product && !bestMatch && rule.namePattern.toString() === "/.*/") {
      bestMatch = rule;
    }
  }

  return bestMatch || { product, namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "No reservation data available for this train type" };
}

export function reservationFromEurailLeg(leg: EurailLeg): ReservationRule | null {
  if (!isTrainLeg(leg)) return null;
  const status = leg.legReservationStatus;
  if (status === "REQUIRED" || leg.supplementRequired) {
    const lineName = leg.transport?.code || leg.transport?.type || "";
    const rule = findReservationRule(inferProduct(lineName, leg.transport?.type), lineName);
    return { ...rule, reservation: "mandatory" };
  }
  if (status === "OPTIONAL") {
    const lineName = leg.transport?.code || leg.transport?.type || "";
    const rule = findReservationRule(inferProduct(lineName, leg.transport?.type), lineName);
    return { ...rule, reservation: "optional" };
  }
  if (status === "NO_RESERVATION") {
    return { product: "", namePattern: /.*/, countries: [], reservation: "not_required", cost: "free", note: "No reservation required per Interrail timetable" };
  }
  return null;
}
