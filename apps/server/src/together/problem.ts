/**
 * Why somebody gets no seat or no place. The app reads these, so the words
 * stay as they are.
 */
export type TogetherReason =
  | "no_team_plan"
  | "pass_ended"
  | "plan_ended"
  | "seat_removed"
  | "session_full";

/** An answer that says no, in words to show to a person. */
export class TogetherProblem extends Error {
  readonly reason: TogetherReason | undefined;
  readonly status: 400 | 403 | 404 | 429 | 502;

  constructor(
    status: TogetherProblem["status"],
    message: string,
    reason?: TogetherReason
  ) {
    super(message);
    this.name = "TogetherProblem";
    this.reason = reason;
    this.status = status;
  }
}

const REFUSALS: Record<TogetherReason, string> = {
  no_team_plan: "This license has no Team plan.",
  pass_ended: "This invite has ended. Ask for a new one.",
  plan_ended: "The Team plan of this license has ended.",
  seat_removed: "This computer no longer has a seat in the team.",
  session_full: "This session is full.",
};

export const refuse = (reason: TogetherReason) =>
  new TogetherProblem(403, REFUSALS[reason], reason);

/** Polar gave no clear answer. Nothing is known about the license then. */
export const polarDown = () =>
  new TogetherProblem(
    502,
    "We could not check the license just now. Try again in a moment."
  );
