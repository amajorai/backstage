import { targetProblems } from "@backstage/social/check";
import { accountProblem, removeAccount } from "./accounts.js";
import { holdMedia, publicMedia } from "./media.js";
import { makeRecordKey } from "./networks/bluesky.js";
import { SocialProblem } from "./problem.js";
import { allow } from "./rate.js";
import {
  isDuplicate,
  type MediaDoc,
  type PostDoc,
  type PostTarget,
  type Social,
  type TargetStatus,
} from "./store.js";

const MINUTE = 60_000;
const YEAR = 366 * 24 * 60 * MINUTE;
const MAX_WAITING = 200;
const MAX_LISTED = 500;
/** From here on a post is out, or may be, so its words are fixed. */
const FIXED: TargetStatus[] = ["sending", "posted", "unknown"];
const CHANGED =
  "This post changed in the meantime. Look at it again before you go on.";
const ALREADY =
  "You scheduled this post before, with other words, accounts, media or another time. Find it in your posts to change it. If this one is a new post, press the button again.";

export interface PostInput {
  alt: string;
  dueAt: Date;
  mediaId: string | null;
  targets: { accountId: string; text: string }[];
  text: string;
}

/** A target back in the queue, with nothing left of an earlier try. */
const REST = {
  claimId: null,
  error: null,
  leaseUntil: null,
  link: null,
  phase: null,
  postedAt: null,
  status: "scheduled",
  tries: 0,
} as const;

function checkTime(social: Social, dueAt: Date) {
  const ahead = dueAt.getTime() - social.now().getTime();
  if (ahead < -MINUTE) {
    throw new SocialProblem(400, "This time has passed. Choose a later one.");
  }
  if (ahead > YEAR) {
    throw new SocialProblem(400, "Choose a time within the next year.");
  }
}

/** Checks the post for every account and builds what will be sent to each. */
async function makeTargets(
  social: Social,
  userId: string,
  input: PostInput
): Promise<PostTarget[]> {
  checkTime(social, input.dueAt);
  const ids = input.targets.map((target) => target.accountId);
  if (ids.length === 0 || new Set(ids).size !== ids.length) {
    throw new SocialProblem(400, "Choose at least one account.");
  }
  const media: MediaDoc | null = input.mediaId
    ? await holdMedia(social, userId, input.mediaId)
    : null;
  const found = await social.accounts
    .find({ _id: { $in: ids }, userId })
    .toArray();
  const accounts = new Map(found.map((account) => [account._id, account]));
  const problems: Record<string, string[]> = {};
  const targets: PostTarget[] = [];
  for (const { accountId, text } of input.targets) {
    const account = accounts.get(accountId);
    if (!account) {
      throw new SocialProblem(404, "One of these accounts is not linked now.");
    }
    const problem = accountProblem(social, account, input.dueAt);
    const wrong = [
      ...(problem ? [problem] : []),
      ...targetProblems({
        alt: input.alt,
        limits: account.limits,
        media,
        network: account.network,
        text,
      }),
    ];
    if (wrong.length > 0) {
      problems[accountId] = wrong;
    }
    targets.push({
      ...REST,
      accountId,
      dueAt: input.dueAt,
      key: makeRecordKey(social.now(), Math.floor(Math.random() * 1024)),
      name: account.name,
      network: account.network,
      text,
    });
  }
  if (Object.keys(problems).length > 0) {
    throw new SocialProblem(
      400,
      "Some networks will not take this post as it is.",
      problems
    );
  }
  return targets;
}

async function countTargets(social: Social, userId: string, amount: number) {
  if (!(await allow(social, "target", userId, amount))) {
    throw new SocialProblem(
      429,
      "That is a lot of posts for one day. Go on tomorrow."
    );
  }
}

async function ownPost(
  social: Social,
  userId: string,
  id: string
): Promise<PostDoc> {
  const post = await social.posts.findOne({ _id: id, userId });
  if (!post) {
    throw new SocialProblem(404, "This post is not here.");
  }
  return post;
}

/**
 * Whether a post is what the form asks for now. Two times that are both here
 * already are the same: "Post now" gives each press its own.
 */
function isSamePost(post: PostDoc, input: PostInput, now: Date): boolean {
  const soon = now.getTime() + MINUTE;
  const [was, wanted] = [post.dueAt.getTime(), input.dueAt.getTime()];
  const words = new Map(
    input.targets.map((target) => [target.accountId, target.text])
  );
  return (
    (was === wanted || Math.max(was, wanted) <= soon) &&
    post.alt === input.alt &&
    post.mediaId === input.mediaId &&
    post.text === input.text &&
    post.targets.length === words.size &&
    post.targets.every((target) => words.get(target.accountId) === target.text)
  );
}

/**
 * Schedules a post. The same id twice, as after a double click, is one post.
 * The same id for another post is refused: saying yes would lose that post.
 */
export async function createPost(
  social: Social,
  userId: string,
  id: string,
  input: PostInput
): Promise<void> {
  const refuseOther = (post: PostDoc) => {
    if (!isSamePost(post, input, social.now())) {
      throw new SocialProblem(409, ALREADY);
    }
  };
  const before = await social.posts.findOne({ _id: id, userId });
  if (before) {
    refuseOther(before);
    return;
  }
  const waiting = await social.posts.countDocuments({
    "targets.status": "scheduled",
    userId,
  });
  if (waiting >= MAX_WAITING) {
    throw new SocialProblem(
      409,
      `You have ${MAX_WAITING} posts waiting. Let some go out first.`
    );
  }
  const targets = await makeTargets(social, userId, input);
  await countTargets(social, userId, targets.length);
  const now = social.now();
  try {
    await social.posts.insertOne({
      _id: id,
      alt: input.alt,
      createdAt: now,
      dueAt: input.dueAt,
      mediaId: input.mediaId,
      targets,
      text: input.text,
      updatedAt: now,
      userId,
      version: 1,
    });
  } catch (error) {
    if (!isDuplicate(error)) {
      throw error;
    }
    // The other click was faster, or the id belongs to somebody else.
    refuseOther(await ownPost(social, userId, id));
  }
}

/** Replaces a post that has not started to go out. */
export async function editPost(
  social: Social,
  userId: string,
  id: string,
  version: number,
  input: PostInput
) {
  const post = await ownPost(social, userId, id);
  if (post.targets.some((target) => FIXED.includes(target.status))) {
    throw new SocialProblem(
      409,
      "This post already went out to an account, so it cannot change any more."
    );
  }
  const targets = await makeTargets(social, userId, input);
  await countTargets(social, userId, targets.length);
  const { modifiedCount } = await social.posts.updateOne(
    // A send that starts right now raises the version, and the edit loses.
    { _id: id, "targets.status": { $nin: FIXED }, userId, version },
    {
      $inc: { version: 1 },
      $set: {
        alt: input.alt,
        dueAt: input.dueAt,
        mediaId: input.mediaId,
        targets,
        text: input.text,
        updatedAt: social.now(),
      },
    }
  );
  if (modifiedCount === 0) {
    throw new SocialProblem(409, CHANGED);
  }
}

/** Everything about a target that a person can still stop. */
const STOPPABLE = [
  { status: "scheduled" },
  { status: "failed" },
  { phase: "preparing", status: "sending" },
] as const;

/** The same conditions, written for a named element of the list. */
function stoppableFilter(accountId?: string) {
  return {
    $or: STOPPABLE.map((rule) =>
      Object.fromEntries(
        Object.entries(rule).map(([field, value]) => [`target.${field}`, value])
      )
    ),
    ...(accountId ? { "target.accountId": accountId } : {}),
  };
}

const STOPPED = {
  "targets.$[target].claimId": null,
  "targets.$[target].leaseUntil": null,
  "targets.$[target].phase": null,
  "targets.$[target].status": "cancelled",
} as const;

/** Stops a post for all its accounts, or for one, where it is not out yet. */
export async function cancelPost(
  social: Social,
  userId: string,
  id: string,
  accountId?: string
) {
  await ownPost(social, userId, id);
  const { modifiedCount } = await social.posts.updateOne(
    {
      _id: id,
      targets: {
        $elemMatch: {
          $or: [...STOPPABLE],
          ...(accountId ? { accountId } : {}),
        },
      },
      userId,
    },
    {
      $inc: { version: 1 },
      $set: {
        ...STOPPED,
        "targets.$[target].error": null,
        updatedAt: social.now(),
      },
    },
    { arrayFilters: [stoppableFilter(accountId)] }
  );
  if (modifiedCount === 0) {
    throw new SocialProblem(409, "This post is already on its way out.");
  }
}

function ownTarget(post: PostDoc, accountId: string): PostTarget {
  const target = post.targets.find((entry) => entry.accountId === accountId);
  if (!target) {
    throw new SocialProblem(404, "This post does not go to that account.");
  }
  return target;
}

async function changeTarget(
  social: Social,
  post: PostDoc,
  target: PostTarget,
  change: Partial<PostTarget>
) {
  const { modifiedCount } = await social.posts.updateOne(
    {
      _id: post._id,
      targets: {
        $elemMatch: { accountId: target.accountId, status: target.status },
      },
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
  if (modifiedCount === 0) {
    throw new SocialProblem(409, CHANGED);
  }
}

/**
 * Sends a failed post again, now. When it is unclear whether the first one is
 * public, the person has to say so: a second one is then their choice.
 */
export async function retryTarget(
  social: Social,
  userId: string,
  id: string,
  input: { accountId: string; checked: boolean }
) {
  const post = await ownPost(social, userId, id);
  const target = ownTarget(post, input.accountId);
  const again = target.status === "unknown" && input.checked;
  if (!(target.status === "failed" || again)) {
    throw new SocialProblem(409, CHANGED);
  }
  const account = await social.accounts.findOne({
    _id: input.accountId,
    userId,
  });
  if (!account) {
    throw new SocialProblem(409, "This account is not linked now.");
  }
  const now = social.now();
  const problem = accountProblem(social, account, now);
  if (problem) {
    throw new SocialProblem(409, problem);
  }
  if (post.mediaId) {
    await holdMedia(social, userId, post.mediaId);
  }
  await countTargets(social, userId, 1);
  await changeTarget(social, post, target, { ...REST, dueAt: now });
}

/** The person looked: the post with the unclear answer is public. */
export async function confirmTarget(
  social: Social,
  userId: string,
  id: string,
  accountId: string
) {
  const post = await ownPost(social, userId, id);
  const target = ownTarget(post, accountId);
  if (target.status !== "unknown") {
    throw new SocialProblem(409, CHANGED);
  }
  await changeTarget(social, post, target, {
    claimId: null,
    error: null,
    postedAt: target.dueAt,
    status: "posted",
  });
}

/** Unlinks an account and stops what was still waiting for it. */
export async function unlinkAccount(
  social: Social,
  userId: string,
  accountId: string
) {
  await removeAccount(social, userId, accountId);
  await social.posts.updateMany(
    {
      targets: { $elemMatch: { $or: [...STOPPABLE], accountId } },
      userId,
    },
    {
      $inc: { version: 1 },
      $set: {
        ...STOPPED,
        "targets.$[target].error": "You unlinked this account.",
        updatedAt: social.now(),
      },
    },
    { arrayFilters: [stoppableFilter(accountId)] }
  );
}

function publicPost(post: PostDoc, media: MediaDoc | undefined) {
  return {
    alt: post.alt,
    dueAt: post.dueAt,
    id: post._id,
    media: media ? publicMedia(media) : null,
    targets: post.targets.map((target) => ({
      accountId: target.accountId,
      dueAt: target.dueAt,
      error: target.error,
      link: target.link,
      name: target.name,
      network: target.network,
      postedAt: target.postedAt,
      status: target.status,
      text: target.text,
    })),
    text: post.text,
    version: post.version,
  };
}

export type PublicPost = ReturnType<typeof publicPost>;

async function withMedia(social: Social, posts: PostDoc[]) {
  const ids = posts.flatMap((post) => (post.mediaId ? [post.mediaId] : []));
  const files = await social.media.find({ _id: { $in: ids } }).toArray();
  const byId = new Map(files.map((file) => [file._id, file]));
  return posts.map((post) =>
    publicPost(post, post.mediaId ? byId.get(post.mediaId) : undefined)
  );
}

export async function listPosts(
  social: Social,
  userId: string,
  range: { from: Date; to: Date }
): Promise<PublicPost[]> {
  const posts = await social.posts
    .find({ dueAt: { $gte: range.from, $lt: range.to }, userId })
    .sort({ dueAt: 1 })
    .limit(MAX_LISTED)
    .toArray();
  return await withMedia(social, posts);
}

export async function readPost(
  social: Social,
  userId: string,
  id: string
): Promise<PublicPost> {
  const post = await ownPost(social, userId, id);
  const [shown] = await withMedia(social, [post]);
  if (!shown) {
    throw new SocialProblem(404, "This post is not here.");
  }
  return shown;
}
