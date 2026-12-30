import { randomBytes, randomUUID } from "node:crypto";
import { NETWORK_NAMES, type Network } from "@backstage/social/networks";
import type { LinkedAccount, Login, Tokens } from "./networks/adapter.js";
import { linkBluesky } from "./networks/bluesky.js";
import { ADAPTERS, SIGN_INS } from "./networks/index.js";
import { LinkProblem, NetworkFailure, SocialProblem } from "./problem.js";
import { digest, seal, unseal } from "./seal.js";
import type { AccountDoc, Social } from "./store.js";

const MINUTE = 60_000;
const LINK_LIFE = 15 * MINUTE;
const LOCK_LIFE = 90_000;
const RENEW_BEFORE = 5 * MINUTE;
const LOCK_LOOK = 500;
const LOCK_LOOKS = 40;
const MAX_ACCOUNTS = 20;
const IDLE_AT_ONCE = 20;

type AccountKey = Pick<AccountDoc, "externalId" | "network" | "userId">;

function purposeOf({ externalId, network, userId }: AccountKey): string {
  return `account:${userId}:${network}:${externalId}`;
}

/** Whether the login ends for good on its own, unlike one that renews. */
function endsForGood(network: Network): boolean {
  return ADAPTERS[network].renew === undefined;
}

/** What the site may know about a linked account. Never the login. */
export function publicAccount(account: AccountDoc) {
  return {
    endsAt: endsForGood(account.network) ? account.expiresAt : null,
    id: account._id,
    limits: account.limits,
    name: account.name,
    network: account.network,
    status: account.status,
  };
}

export async function listAccounts(social: Social, userId: string) {
  return await social.accounts
    .find({ network: { $in: social.config.networks }, userId })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
}

async function saveAccount(
  social: Social,
  userId: string,
  network: Network,
  linked: LinkedAccount
) {
  const key = { externalId: linked.externalId, network, userId };
  const known = await social.accounts.findOne(key);
  if (
    !known &&
    (await social.accounts.countDocuments({ userId })) >= MAX_ACCOUNTS
  ) {
    throw new LinkProblem(
      409,
      `You can link ${MAX_ACCOUNTS} accounts. Unlink one first.`,
      "full"
    );
  }
  await social.accounts.updateOne(
    key,
    {
      $set: {
        expiresAt: linked.expiresAt,
        limits: linked.limits,
        lockUntil: null,
        name: linked.name,
        renewAt: linked.renewAt,
        secret: seal(social.config.key, purposeOf(key), linked.tokens),
        server: linked.server,
        status: "ok",
      },
      $setOnInsert: { _id: randomUUID(), createdAt: social.now() },
    },
    { upsert: true }
  );
}

function requireNetwork(social: Social, network: Network) {
  if (!social.config.networks.includes(network)) {
    throw new LinkProblem(
      404,
      `${NETWORK_NAMES[network]} is not available here.`,
      "closed"
    );
  }
}

export async function linkWithPassword(
  social: Social,
  userId: string,
  input: { handle: string; password: string }
) {
  requireNetwork(social, "bluesky");
  await saveAccount(
    social,
    userId,
    "bluesky",
    await linkBluesky(social, input)
  );
}

/** Starts a sign-in at the network and returns the page to open. */
export async function startLink(
  social: Social,
  userId: string,
  network: Exclude<Network, "bluesky">,
  server: string
): Promise<string> {
  requireNetwork(social, network);
  if (
    network === "mastodon" &&
    !social.config.mastodonServers.includes(server)
  ) {
    throw new SocialProblem(400, "Choose one of the servers in the list.");
  }
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const url = await SIGN_INS[network].start(social, {
    server,
    state,
    verifier,
  });
  const id = digest(state);
  await social.links.insertOne({
    _id: id,
    expiresAt: new Date(social.now().getTime() + LINK_LIFE),
    network,
    secret: seal(social.config.key, `link:${id}`, verifier),
    server,
    userId,
  });
  return url;
}

/**
 * Ends a sign-in with the code the network sent back. A link works once, and
 * only for the person who started it, so nobody can slip their own account
 * into somebody else's list.
 */
export async function finishLink(
  social: Social,
  userId: string,
  network: Exclude<Network, "bluesky">,
  input: { code: string; state: string }
) {
  const id = digest(input.state);
  const link = await social.links.findOneAndDelete({
    _id: id,
    expiresAt: { $gt: social.now() },
    network,
    userId,
  });
  const verifier =
    link && unseal<string>(social.config.key, `link:${id}`, link.secret);
  if (!(link && verifier)) {
    throw new LinkProblem(
      409,
      "This sign-in is no longer good. Start again.",
      "old"
    );
  }
  requireNetwork(social, network);
  await saveAccount(
    social,
    userId,
    network,
    await SIGN_INS[network].finish(social, {
      code: input.code,
      server: link.server,
      verifier,
    })
  );
}

function readTokensOf(social: Social, account: AccountDoc): Tokens | null {
  return unseal<Tokens>(social.config.key, purposeOf(account), account.secret);
}

/** Marks a login as ended, unless the person linked it again meanwhile. */
export async function endLogin(social: Social, account: AccountDoc) {
  await social.accounts.updateOne(
    { _id: account._id, secret: account.secret },
    { $set: { lockUntil: null, status: "expired" } }
  );
}

function ended(network: Network): NetworkFailure {
  return new NetworkFailure(
    "unlinked",
    `${NETWORK_NAMES[network]} ended the login. Link the account again.`
  );
}

/**
 * Trades the login while this server holds the account's lock. A refresh
 * token works once at most networks, so two servers must never both use it.
 */
async function renewLocked(
  social: Social,
  account: AccountDoc,
  tokens: Tokens
): Promise<Login> {
  const renew = ADAPTERS[account.network].renew;
  if (!renew) {
    throw ended(account.network);
  }
  try {
    const login = await renew(social, account, tokens);
    await social.accounts.updateOne(
      { _id: account._id, secret: account.secret },
      {
        $set: {
          expiresAt: login.expiresAt,
          lockUntil: null,
          renewAt: login.renewAt,
          secret: seal(social.config.key, purposeOf(account), {
            // A network may keep the old refresh token and not repeat it.
            refresh: tokens.refresh,
            ...login.tokens,
          }),
          status: "ok",
        },
      }
    );
    return login;
  } catch (error) {
    if (error instanceof NetworkFailure && error.kind !== "later") {
      await endLogin(social, account);
      throw ended(account.network);
    }
    await social.accounts.updateOne(
      { _id: account._id, secret: account.secret },
      { $set: { lockUntil: null } }
    );
    throw error;
  }
}

function needsRenewal(social: Social, account: AccountDoc): boolean {
  return (
    account.expiresAt !== null &&
    account.expiresAt.getTime() - social.now().getTime() < RENEW_BEFORE
  );
}

/** The tokens of an account, renewed first when they are about to end. */
export async function openAccount(
  social: Social,
  accountId: string,
  force = false
): Promise<{ account: AccountDoc; tokens: Tokens }> {
  let old: string | null = null;
  for (let look = 0; look < LOCK_LOOKS; look += 1) {
    const account = await social.accounts.findOne({ _id: accountId });
    if (!account) {
      throw new NetworkFailure("unlinked", "This account is not linked now.");
    }
    const tokens = readTokensOf(social, account);
    if (!tokens || account.status === "expired") {
      await endLogin(social, account);
      throw ended(account.network);
    }
    // Forced once: another server may have renewed it while this one waited.
    const forced = force && (old === null || old === account.secret);
    old ??= account.secret;
    if (!(forced || needsRenewal(social, account))) {
      return { account, tokens };
    }
    if (!tokens.refresh) {
      if (account.expiresAt && account.expiresAt <= social.now()) {
        await endLogin(social, account);
        throw ended(account.network);
      }
      return { account, tokens };
    }
    const now = social.now();
    const locked = await social.accounts.updateOne(
      {
        _id: accountId,
        secret: account.secret,
        $or: [{ lockUntil: null }, { lockUntil: { $lte: now } }],
      },
      { $set: { lockUntil: new Date(now.getTime() + LOCK_LIFE) } }
    );
    if (locked.modifiedCount === 1) {
      const login = await renewLocked(social, account, tokens);
      return { account, tokens: login.tokens };
    }
    await new Promise((resolve) => setTimeout(resolve, LOCK_LOOK));
  }
  throw new NetworkFailure("later", "The login is being renewed.");
}

/** Renews logins that no post used for a while, so they do not run out. */
export async function renewIdle(social: Social) {
  const due = await social.accounts
    .find({
      network: { $in: social.config.networks },
      renewAt: { $lte: social.now() },
      status: "ok",
    })
    .limit(IDLE_AT_ONCE)
    .toArray();
  for (const account of due) {
    await openAccount(social, account._id, true).catch((error) => {
      if (!(error instanceof NetworkFailure)) {
        throw error;
      }
    });
  }
}

/** Forgets the account here first, then asks the network to do the same. */
export async function removeAccount(
  social: Social,
  userId: string,
  accountId: string
) {
  const account = await social.accounts.findOneAndDelete({
    _id: accountId,
    userId,
  });
  if (!account) {
    throw new SocialProblem(404, "This account is not linked.");
  }
  const tokens = readTokensOf(social, account);
  if (tokens) {
    await ADAPTERS[account.network]
      .revoke?.(social, account, tokens)
      // It is gone here either way. The network ends the login in its time.
      .catch(() => undefined);
  }
}

/** Why this account cannot take a post at that time, or null. */
export function accountProblem(
  social: Social,
  account: AccountDoc,
  dueAt: Date
): string | null {
  const name = NETWORK_NAMES[account.network];
  if (!social.config.networks.includes(account.network)) {
    return `${name} is not available right now.`;
  }
  if (account.status === "expired") {
    return `${name} ended the login. Link the account again.`;
  }
  if (
    endsForGood(account.network) &&
    account.expiresAt &&
    account.expiresAt <= dueAt
  ) {
    return `This ${name} login ends before then. Link the account again, or choose an earlier time.`;
  }
  return null;
}
