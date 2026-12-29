import { randomUUID } from "node:crypto";
import { endLogin, openAccount, renewIdle } from "./accounts.js";
import { cleanMedia, loadMedia } from "./media.js";
import { ADAPTERS } from "./networks/index.js";
import { NetworkFailure, SocialProblem } from "./problem.js";
import type { PostDoc, PostTarget, Social } from "./store.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const LOOK_EVERY = 10 * SECOND;
const CHORES_EVERY = 60 * MINUTE;
/** How long a worker holds a target without a sign of life. */
const LEASE = 90 * SECOND;
const BEAT = 20 * SECOND;
const PREPARE_LIMIT = 15 * MINUTE;
const STOP_LIMIT = 8 * SECOND;
const AT_ONCE = 2;
const TRIES = 3;
const TRY_AGAIN_AFTER = [MINUTE, 5 * MINUTE];
const TOO_LATE = 60 * MINUTE;
const SAVE_TRIES = 5;

export interface Job {
  claimId: string;
  post: PostDoc;
  target: PostTarget;
}

function later(social: Social, ms: number): Date {
  return new Date(social.now().getTime() + ms);
}

/**
 * Takes the next due target. The database changes one document in one step,
 * so of any number of servers exactly one gets it.
 */
export async function claimNext(social: Social): Promise<Job | null> {
  const claimId = randomUUID();
  const post = await social.posts.findOneAndUpdate(
    {
      targets: {
        $elemMatch: { dueAt: { $lte: social.now() }, status: "scheduled" },
      },
    },
    {
      $inc: { "targets.$.tries": 1, version: 1 },
      $set: {
        "targets.$.claimId": claimId,
        "targets.$.leaseUntil": later(social, LEASE),
        "targets.$.phase": "preparing",
        "targets.$.status": "sending",
        updatedAt: social.now(),
      },
    },
    { returnDocument: "after", sort: { "targets.dueAt": 1 } }
  );
  const target = post?.targets.find((entry) => entry.claimId === claimId);
  return post && target ? { claimId, post, target } : null;
}

/**
 * Looks after targets whose worker is gone. Before the publishing request
 * nothing was public, so those simply go again. After it nobody can know, so
 * those are left for the person to look at and are never sent again alone.
 */
export async function recoverLost(social: Social) {
  const now = social.now();
  const lost = (phase: "preparing" | "publishing") => ({
    find: {
      targets: {
        $elemMatch: { leaseUntil: { $lte: now }, phase, status: "sending" },
      },
    } as const,
    options: {
      arrayFilters: [
        {
          "target.leaseUntil": { $lte: now },
          "target.phase": phase,
          "target.status": "sending",
        },
      ],
    },
  });
  const preparing = lost("preparing");
  await social.posts.updateMany(
    preparing.find,
    {
      $inc: { version: 1 },
      $set: {
        "targets.$[target].claimId": null,
        "targets.$[target].leaseUntil": null,
        "targets.$[target].phase": null,
        "targets.$[target].status": "scheduled",
        updatedAt: now,
      },
    },
    preparing.options
  );
  const publishing = lost("publishing");
  await social.posts.updateMany(
    publishing.find,
    {
      $inc: { version: 1 },
      $set: {
        "targets.$[target].error":
          "Backstage stopped while the post went out. It may be public.",
        "targets.$[target].leaseUntil": null,
        "targets.$[target].status": "unknown",
        updatedAt: now,
      },
    },
    publishing.options
  );
}

async function changeClaimed(
  social: Social,
  job: Job,
  where: Partial<Pick<PostTarget, "phase" | "status">>,
  change: Partial<PostTarget>
): Promise<boolean> {
  const { modifiedCount } = await social.posts.updateOne(
    {
      _id: job.post._id,
      targets: { $elemMatch: { ...where, claimId: job.claimId } },
    },
    {
      $inc: { version: 1 },
      $set: {
        ...Object.fromEntries(
          Object.entries(change).map(([field, value]) => [
            `targets.$.${field}`,
            value,
          ])
        ),
        updatedAt: social.now(),
      },
    }
  );
  return modifiedCount === 1;
}

/**
 * Writes the end of a try. It keeps trying for a few seconds: when a post is
 * public and this is lost, the person is asked instead of told.
 */
async function finish(social: Social, job: Job, change: Partial<PostTarget>) {
  for (let left = SAVE_TRIES; left > 0; left -= 1) {
    try {
      await changeClaimed(
        social,
        job,
        {},
        { leaseUntil: null, phase: null, ...change }
      );
      return;
    } catch (error) {
      if (left === 1) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, SECOND));
    }
  }
}

/** Uploads what belongs to the post and returns the step that publishes it. */
async function prepare(social: Social, { post, target }: Job) {
  if (!social.config.networks.includes(target.network)) {
    throw new NetworkFailure("refused", "This network is not available now.");
  }
  const { account, tokens } = await openAccount(social, target.accountId);
  const doc = post.mediaId
    ? await social.media.findOne({ _id: post.mediaId, userId: post.userId })
    : null;
  if (post.mediaId && !doc) {
    throw new NetworkFailure(
      "refused",
      "The picture or video is no longer here. Write the post again."
    );
  }
  return await ADAPTERS[target.network].prepare(social, {
    account,
    alt: post.alt,
    media: doc ? { bytes: await loadMedia(social, doc), doc } : null,
    signal: AbortSignal.timeout(PREPARE_LIMIT),
    target,
    tokens,
  });
}

/** Turns any error into what it means for the post. */
function asFailure(error: unknown, publishing: boolean): NetworkFailure {
  if (error instanceof NetworkFailure) {
    return error;
  }
  if (error instanceof SocialProblem) {
    return new NetworkFailure("refused", error.message);
  }
  const name = error instanceof Error ? error.name : "unknown";
  console.error(
    JSON.stringify({
      time: new Date().toISOString(),
      level: "error",
      event: "social_delivery_error",
      service: "backstage-server",
      message: name,
    })
  );
  return publishing
    ? new NetworkFailure("unknown", "Backstage lost track of this post.")
    : new NetworkFailure("later", "Backstage had a problem.");
}

/**
 * A login can end before its time. The first time, a fresh one is tried; the
 * network did not take the post, so nothing is sent twice.
 */
async function renewAfterRefusal(social: Social, job: Job): Promise<boolean> {
  try {
    const { account } = await openAccount(social, job.target.accountId);
    if (job.target.tries === 1 && ADAPTERS[account.network].renew) {
      await openAccount(social, account._id, true);
      return true;
    }
    await endLogin(social, account);
  } catch (error) {
    if (!(error instanceof NetworkFailure)) {
      throw error;
    }
  }
  return false;
}

async function settleFailure(
  social: Social,
  job: Job,
  failure: NetworkFailure
) {
  const { tries } = job.target;
  const error = failure.message;
  if (failure.kind === "unknown") {
    await finish(social, job, {
      error: `${error} It may be public.`,
      status: "unknown",
    });
    return;
  }
  const again =
    (failure.kind === "later" && tries < TRIES) ||
    (failure.kind === "unlinked" && (await renewAfterRefusal(social, job)));
  if (!again) {
    await finish(social, job, { claimId: null, error, status: "failed" });
    return;
  }
  const wait =
    failure.kind === "later" ? (TRY_AGAIN_AFTER[tries - 1] ?? MINUTE) : 0;
  await finish(social, job, {
    claimId: null,
    dueAt: later(social, wait),
    error,
    status: "scheduled",
  });
}

/** Sends one claimed target, start to end. */
export async function deliver(social: Social, job: Job): Promise<void> {
  const { target } = job;
  if (social.now().getTime() - target.dueAt.getTime() > TOO_LATE) {
    await finish(social, job, {
      claimId: null,
      error:
        "Backstage could not send this in time, and an hour later it did not want to surprise you. Send it now, or choose a new time.",
      status: "failed",
    });
    return;
  }
  if (target.tries > TRIES) {
    await finish(social, job, {
      claimId: null,
      error: "Backstage could not prepare this post.",
      status: "failed",
    });
    return;
  }
  const beat = setInterval(() => {
    changeLease(social, job).catch(() => undefined);
  }, BEAT);
  let publishing = false;
  try {
    const publish = await prepare(social, job);
    // The last gate: only the worker that still holds the target may pass,
    // and only once. A cancel or another server closes it.
    const mayPublish = await changeClaimed(
      social,
      job,
      { phase: "preparing", status: "sending" },
      { leaseUntil: later(social, LEASE), phase: "publishing" }
    );
    if (!mayPublish) {
      return;
    }
    publishing = true;
    const { link } = await publish();
    await finish(social, job, {
      claimId: null,
      error: null,
      link,
      postedAt: social.now(),
      status: "posted",
    });
  } catch (error) {
    await settleFailure(social, job, asFailure(error, publishing));
  } finally {
    clearInterval(beat);
  }
}

/** Tells the other servers that this one is still at work on the target. */
async function changeLease(social: Social, job: Job) {
  await social.posts.updateOne(
    {
      _id: job.post._id,
      targets: { $elemMatch: { claimId: job.claimId, status: "sending" } },
    },
    { $set: { "targets.$.leaseUntil": later(social, LEASE) } }
  );
}

function logProblem(error: unknown) {
  console.error(
    JSON.stringify({
      time: new Date().toISOString(),
      level: "error",
      event: "social_scheduler_error",
      service: "backstage-server",
      message: error instanceof Error ? error.message.slice(0, 500) : "unknown",
    })
  );
}

/** Looks for due posts every few seconds until it is stopped. */
export function startScheduler(social: Social) {
  const running = new Set<Promise<void>>();
  let looking = false;
  let stopped = false;
  let choresAt = 0;

  /** The slow work nobody waits for. It must not hold up a post. */
  async function doChores() {
    choresAt = Date.now() + CHORES_EVERY;
    await cleanMedia(social);
    await renewIdle(social);
  }

  async function look() {
    if (looking || stopped) {
      return;
    }
    looking = true;
    try {
      await recoverLost(social);
      while (!stopped && running.size < AT_ONCE) {
        const job = await claimNext(social);
        if (!job) {
          break;
        }
        const work: Promise<void> = deliver(social, job)
          .catch(logProblem)
          .finally(() => {
            running.delete(work);
            look();
          });
        running.add(work);
      }
      if (Date.now() >= choresAt) {
        doChores().catch(logProblem);
      }
    } catch (error) {
      logProblem(error);
    } finally {
      looking = false;
    }
  }

  const timer = setInterval(look, LOOK_EVERY);
  look();

  return {
    /** Takes nothing new and gives a post on its way a moment to arrive. */
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await Promise.race([
        Promise.allSettled(running),
        new Promise((resolve) => setTimeout(resolve, STOP_LIMIT)),
      ]);
    },
  };
}
