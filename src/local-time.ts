// The timetable works in local station time and has no time zones: "08:04" is what the
// clock at the station shows. So times stay plain strings and never become a Date,
// because a Date would shift them by the time zone of the computer this runs on.

const LOCAL_TIME = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

/** Most of the Interrail network runs on this time zone, so "now" means now there. */
const DEFAULT_ZONE = "Europe/Brussels";

/** Returns "YYYY-MM-DDTHH:MM:00". A time zone in the input is ignored. */
export function parseDeparture(input: string): string {
  const match = LOCAL_TIME.exec(input.trim());
  const local = match && `${match[1]}T${match[2] ?? "00:00"}:00`;
  // Going through a UTC date and back catches days and hours that don't exist, like 31 February.
  const date = local ? new Date(`${local}Z`) : null;
  if (!local || !date || Number.isNaN(date.getTime()) || !date.toISOString().startsWith(local)) {
    throw new Error(`Can't read the departure "${input}". Use a format like 2027-07-15T08:00.`);
  }
  return local;
}

export function nowInEurope(now = new Date()): string {
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: DEFAULT_ZONE,
    dateStyle: "short",
    timeStyle: "medium",
  }).format(now);
  return parseDeparture(local);
}
