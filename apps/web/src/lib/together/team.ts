/** One computer that holds a seat. */
export interface TeamMember {
  id: string;
  /** The name the app gave this computer when it took the seat. */
  label: string;
  since: string;
}

/** A Team plan of the signed-in account. */
export interface Team {
  /** The license key with all but its end hidden. */
  displayKey: string;
  expiresAt: string | null;
  id: string;
  members: TeamMember[];
  seats: number;
  used: number;
}

/** The app names a computer `Desktop-1767000000000` when it knows no better. */
const NO_NAME = /^desktop-\d+$/i;

export function memberName({ label }: TeamMember): string {
  const name = label.trim();
  return name && !NO_NAME.test(name) ? name : "A computer";
}

export function seatsWords({ seats, used }: Team): string {
  return `${used} of ${seats} ${seats === 1 ? "seat" : "seats"} in use.`;
}

/** Such as "20 December 2026 at 14:05". */
export const MOMENT: Intl.DateTimeFormatOptions = {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "long",
  year: "numeric",
};
