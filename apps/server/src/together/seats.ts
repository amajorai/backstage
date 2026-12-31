import type { Document } from "mongodb";
import {
  digestOf,
  type Pass,
  readPass,
  seatIdOf,
  signPass,
  teamIdOf,
} from "./pass.js";
import {
  type Credential,
  checkCredential,
  deactivate,
  keysOwnedBy,
} from "./polar.js";
import { refuse, TogetherProblem } from "./problem.js";
import { count } from "./rate.js";
import { type SeatDoc, type Together, upsert } from "./store.js";

const SECOND = 1000;
const DAY = 24 * 3_600_000;
/** How long a seat is good for before the app asks again. */
const SEAT_LIFE = DAY;
/** How long a good license key counts as known (rate.ts). */
const KNOWN_LIFE = 30 * DAY;
/** Longer than any request that was on its way when the seat was freed. */
const RELEASED_LIFE = 7 * DAY;
const MAX_ENDPOINTS = 8;
const MAX_GUESTS = 32;

/** The entries of a list that did not end yet, without the one named `id`. */
const othersAlive = (input: unknown, id: string, now: Date) => ({
  $filter: {
    as: "entry",
    cond: {
      $and: [{ $gt: ["$$entry.expiresAt", now] }, { $ne: ["$$entry.id", id] }],
    },
    input,
  },
});

/** Remembers a host. The oldest one of the seat goes when there are too many. */
async function allowHost(
  { now, seats }: Together,
  { endpoint, exp, seat, team }: Pass
): Promise<boolean> {
  const expiresAt = new Date(exp * SECOND);
  const endpoints = { $ifNull: ["$endpoints", []] };
  // Asking again keeps the guests that are in.
  const guests = {
    $reduce: {
      in: {
        $cond: [{ $eq: ["$$this.id", endpoint] }, "$$this.guests", "$$value"],
      },
      initialValue: [],
      input: endpoints,
    },
  };
  const next = {
    $slice: [
      {
        $concatArrays: [
          othersAlive(endpoints, endpoint, now()),
          [{ expiresAt, guests, id: endpoint }],
        ],
      },
      -MAX_ENDPOINTS,
    ],
  };
  const change: Document[] = [
    { $set: { released: { $ifNull: ["$released", false] } } },
    {
      $set: {
        endpoints: { $cond: ["$released", [], next] },
        expiresAt: { $max: ["$expiresAt", expiresAt] },
        team,
      },
    },
  ];
  const doc = await upsert(() =>
    seats.findOneAndUpdate({ _id: seat }, change, {
      returnDocument: "after",
      upsert: true,
    })
  );
  return doc?.released === false;
}

export interface SeatRequest extends Credential {
  endpointId: string;
}

/** A seat for one computer, for as long as the plan runs and a day at most. */
export async function takeSeat(
  together: Together,
  { endpointId, ...credential }: SeatRequest
) {
  const { config, known, now } = together;
  const id = digestOf(
    "credential",
    `${credential.licenseKey}:${credential.activationId}`
  );
  const seen = await known.findOne({ _id: id, expiresAt: { $gt: now() } });
  if (!seen) {
    await count(together, "stranger", "all");
  }
  await count(together, "seat", id);
  const key = await checkCredential(
    together,
    credential,
    seen?.licenseKeyId ?? null
  );

  const planEnd = key.expires_at
    ? Date.parse(key.expires_at)
    : Number.POSITIVE_INFINITY;
  const exp = Math.floor(
    Math.min(now().getTime() + SEAT_LIFE, planEnd) / SECOND
  );
  const pass: Pass = {
    endpoint: endpointId,
    exp,
    seat: seatIdOf(credential.activationId),
    team: teamIdOf(key.id),
  };
  // The owner can free the seat while Polar still said yes to this request.
  if (!(await allowHost(together, pass))) {
    throw refuse("seat_removed");
  }
  await upsert(() =>
    known.updateOne(
      { _id: id },
      {
        $set: {
          expiresAt: new Date(now().getTime() + KNOWN_LIFE),
          licenseKeyId: key.id,
        },
      },
      { upsert: true }
    )
  );
  return {
    expiresAt: new Date(exp * SECOND).toISOString(),
    plan: "team",
    relays: config.relays,
    seat: signPass(config.signingKey, pass),
    seats: key.limit_activations,
  };
}

/** Lets a guest use the relay because its host has a seat. */
export async function letGuestIn(
  together: Together,
  { endpointId, pass: text }: { endpointId: string; pass: string }
) {
  const { config, now, seats } = together;
  const pass = readPass(config.publicKey, text);
  if (!pass || pass.exp * SECOND <= now().getTime()) {
    throw refuse("pass_ended");
  }
  await count(together, "guest", `${pass.seat}:${pass.endpoint}`);

  const at = now();
  const expiresAt = new Date(pass.exp * SECOND);
  const others = othersAlive("$$host.guests", endpointId, at);
  const guests = {
    $cond: [
      { $lt: [{ $size: others }, MAX_GUESTS] },
      { $concatArrays: [others, [{ expiresAt, id: endpointId }]] },
      others,
    ],
  };
  // Only while the host itself is allowed, in the same step as the change.
  const doc = await seats.findOneAndUpdate(
    {
      _id: pass.seat,
      endpoints: { $elemMatch: { expiresAt: { $gt: at }, id: pass.endpoint } },
      team: pass.team,
    },
    [
      {
        $set: {
          endpoints: {
            $map: {
              as: "host",
              in: {
                $cond: [
                  { $eq: ["$$host.id", pass.endpoint] },
                  { $mergeObjects: ["$$host", { guests }] },
                  "$$host",
                ],
              },
              input: "$endpoints",
            },
          },
        },
      },
    ],
    { returnDocument: "after" }
  );
  if (!doc) {
    throw refuse("pass_ended");
  }
  const host = doc.endpoints.find((entry) => entry.id === pass.endpoint);
  if (!host?.guests.some((guest) => guest.id === endpointId)) {
    throw refuse("session_full");
  }
  return { expiresAt: expiresAt.toISOString(), relays: config.relays };
}

/** Whether this computer may use our relay now, as a host or as a guest. */
export async function mayRelay(
  { now, seats }: Together,
  id: string
): Promise<boolean> {
  // The database clears what ended with a delay, so the time counts here too.
  const alive = { $elemMatch: { expiresAt: { $gt: now() }, id } };
  const doc = await seats.findOne(
    { $or: [{ endpoints: alive }, { "endpoints.guests": alive }] },
    { projection: { _id: 1 } }
  );
  return doc !== null;
}

/** The Team plans of an account and who sits where. */
export async function listTeams(together: Together, email: string) {
  await count(together, "list", digestOf("owner", email));
  const keys = await keysOwnedBy(together, email);
  return keys.map((key) => ({
    displayKey: key.display_key,
    expiresAt: key.expires_at,
    id: teamIdOf(key.id),
    members: key.activations.map((activation) => ({
      id: seatIdOf(activation.id),
      label: activation.label,
      since: activation.created_at,
    })),
    seats: key.limit_activations,
    used: key.activations.length,
  }));
}

/** Frees one seat of a team this account owns. */
export async function releaseSeat(
  together: Together,
  email: string,
  { memberId, teamId }: { memberId: string; teamId: string }
) {
  const { now, seats } = together;
  await count(together, "release", digestOf("owner", email));
  const keys = await keysOwnedBy(together, email);
  const key = keys.find((item) => teamIdOf(item.id) === teamId);
  if (!key) {
    throw new TogetherProblem(404, "This team is not on your account.");
  }
  const activation = key.activations.find(
    (item) => seatIdOf(item.id) === memberId
  );
  const released: Omit<SeatDoc, "_id"> = {
    endpoints: [],
    expiresAt: new Date(now().getTime() + RELEASED_LIFE),
    released: true,
    team: teamId,
  };
  if (!activation) {
    // Freed before, and perhaps the last try stopped half way. The team has to
    // match: the id of a seat is no secret, and it can be of another team.
    await seats.updateOne({ _id: memberId, team: teamId }, { $set: released });
    return;
  }
  // Polar first: if that fails nothing changed, and the owner can try again.
  await deactivate(together, key, activation.id);
  await upsert(() =>
    seats.updateOne({ _id: memberId }, { $set: released }, { upsert: true })
  );
}
