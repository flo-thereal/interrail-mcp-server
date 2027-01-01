import { isRide, type Journey, type Leg } from "./eurail-client.js";

export type Reservation = "required" | "recommended" | "optional" | "not_required" | "unknown";

export interface LegCheck {
  /** null = the timetable doesn't say. Never guess "yes" here, a wrong yes means a fine. */
  passCovered: boolean | null;
  reservation: Reservation;
  note?: string;
}

const CHECK_YOURSELF = "The timetable doesn't say. Check this train on interrail.com before you travel.";

/** What the status codes mean. interrail.com shows "Pass not valid" for INVALID. */
const STATUS: Record<string, LegCheck> = {
  REQUIRED: { passCovered: true, reservation: "required" },
  RECOMMENDED: { passCovered: true, reservation: "recommended" },
  OPTIONAL: { passCovered: true, reservation: "optional" },
  NO_RESERVATION: { passCovered: true, reservation: "not_required" },
  INVALID: {
    passCovered: false,
    reservation: "unknown",
    note: "An Interrail pass isn't valid here. Buy a normal ticket or take another train.",
  },
};

export function checkLeg(leg: Leg): LegCheck {
  const known = STATUS[leg.legReservationStatus ?? ""];
  const check = known ?? { passCovered: null, reservation: "unknown", note: CHECK_YOURSELF };
  if (leg.supplementRequired && check.passCovered) {
    return { ...check, note: "You pay a supplement on top of the pass." };
  }
  return check;
}

/** Valid only if every ride is covered; one unknown ride makes the whole journey unknown. */
export function isPassValid(journey: Journey): boolean | null {
  const covered = journey.legs.filter(isRide).map((leg) => checkLeg(leg).passCovered);
  if (covered.includes(false)) return false;
  if (covered.length === 0 || covered.includes(null)) return null;
  return true;
}
