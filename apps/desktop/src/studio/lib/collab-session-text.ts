// What a person reads while they edit together: how a session ended, and
// what their seat in a Team plan allows. There is no way to buy a Team plan
// yet, so no text offers one.

import type { SeatProblem } from "@/collab/gateway";
import type { SessionEnd } from "@/collab/iroh-transport";

/** Host: why no session starts. */
export const NO_HOSTING_TEXT: Record<SeatProblem, string> = {
  noLicense:
    "Hosting a session needs a seat in a Team plan. If you have one, activate your license in Settings first.",
  noTeamPlan:
    "Hosting a session needs a seat in a Team plan. Your license is not part of one.",
  seatRemoved:
    "This computer has no seat in your Team plan any more. Ask the owner of the plan to free a seat, then activate your license again in Settings.",
  planEnded:
    "Your Team plan has ended, so you cannot host sessions. You can still join one and watch.",
  unreachable:
    "Our server does not answer, so your seat in the Team plan could not be checked. Check your internet connection and try again.",
};

/**
 * Host: what is different in the running session. `directOnly`: it began
 * without an answer of the server, on the word of an earlier one.
 */
export type HostNote = SeatProblem | "directOnly";

export const HOST_NOTE_TEXT: Record<HostNote, string> = {
  directOnly:
    "Our server does not answer, so this session has no relay. People can join when their computer reaches yours directly, for example on the same network.",
  noLicense:
    "Your license is not active any more. This session goes on, but you cannot invite more people.",
  noTeamPlan:
    "Your license is not part of a Team plan any more. This session goes on, but you cannot invite more people.",
  seatRemoved:
    "This computer has no seat in your Team plan any more. This session goes on, but you cannot invite more people.",
  planEnded:
    "Your Team plan has ended. This session goes on, but you cannot invite more people.",
  unreachable:
    "Our server does not answer, so the relay is off for now. New people can join when their computer reaches yours directly. We keep trying.",
};

/**
 * Guest with an invite to edit: why they only watch. `notConfirmed`: they
 * have a seat, but the host's app did not accept it.
 */
export type WatchReason = SeatProblem | "notConfirmed";

export const WATCH_REASON_TEXT: Record<WatchReason, string> = {
  noLicense:
    "Your invite allows editing, but that needs a seat in a Team plan. If you have one, activate your license in Settings, then check again.",
  noTeamPlan:
    "Your invite allows editing, but that needs a seat in a Team plan. Your license is not part of one.",
  seatRemoved:
    "This computer has no seat in your Team plan any more. Ask the owner of the plan to free a seat, then activate your license again in Settings.",
  planEnded: "Your Team plan has ended, and editing needs a seat in one.",
  unreachable:
    "Our server does not answer, so your seat in the Team plan could not be checked. We keep trying.",
  notConfirmed:
    "The host's app did not accept your seat in the Team plan. Check that the date and time of both computers are right and that both have the newest version of Backstage.",
};

/** What a guest reads when the session ends without them leaving it. */
export const SESSION_END_TEXT: Record<
  SessionEnd,
  { title: string; description: string }
> = {
  hostClosed: {
    title: "The host ended the session",
    description: "You keep the recording as it was at the end.",
  },
  removed: {
    title: "The host took your invite back",
    description: "You keep the recording as it was until now.",
  },
  notInvited: {
    title: "Your invite no longer works",
    description: "Ask the host for a new one to join again.",
  },
  inviteUsed: {
    title: "Your invite no longer works",
    description: "Someone else used it. Ask the host for a new one.",
  },
  wrongVersion: {
    title: "The session runs another version of Backstage",
    description: "Update Backstage on both computers, then join again.",
  },
};
