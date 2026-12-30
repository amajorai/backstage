import { isNetwork, type Network } from "@backstage/social/networks";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  finishLink,
  linkWithPassword,
  listAccounts,
  publicAccount,
  startLink,
} from "../social/accounts.js";
import {
  finishMedia,
  PART_BYTES,
  publicMedia,
  putPart,
  startMedia,
} from "../social/media.js";
import {
  cancelPost,
  confirmTarget,
  createPost,
  editPost,
  listPosts,
  readPost,
  retryTarget,
  unlinkAccount,
} from "../social/posts.js";
import {
  LinkProblem,
  type LinkReason,
  NetworkFailure,
  SocialProblem,
} from "../social/problem.js";
import { allow, type RateKind } from "../social/rate.js";
import type { Social } from "../social/store.js";
import { bodies, postInput, readBody, readRange } from "./social/input.js";
import { sendMedia } from "./social/send-media.js";

interface Env {
  Variables: { userId: string };
}

const BODY_MAX = 256 * 1024;
const PART = /^\d{1,3}$/;

function readNetwork(value: string): Exclude<Network, "bluesky"> {
  if (!isNetwork(value) || value === "bluesky") {
    throw new SocialProblem(404, "Backstage does not know this network.");
  }
  return value;
}

/**
 * Scheduled social posts. `social` is null when the owner set nothing up: the
 * site then learns that the feature is off, and nothing else is there.
 */
export function socialRouter(
  social: Social | null,
  who: (request: Request) => Promise<string | null>
) {
  const router = new Hono<Env>();
  if (!social) {
    router.get("/", (c) => c.json({ enabled: false }));
    return router;
  }

  router.onError((error, c) => {
    if (error instanceof SocialProblem) {
      return c.json(
        { accounts: error.accounts, error: error.message },
        error.status
      );
    }
    if (error instanceof NetworkFailure) {
      return c.json({ error: error.message }, 502);
    }
    // The server's own handler logs it and hides the details.
    throw error;
  });

  /** Counts one use for this person before a route does its work. */
  const count = async (c: Context<Env>, kind: RateKind) => {
    if (!(await allow(social, kind, c.get("userId")))) {
      throw new SocialProblem(429, "That was a lot at once. Wait a moment.");
    }
  };

  // The network sends people here from its own page. They see a page of the
  // site next in every case, never an answer meant for a program.
  router.get("/callback/:network", async (c) => {
    const network = readNetwork(c.req.param("network"));
    const back = (result: "failed" | "linked", why?: LinkReason) =>
      c.redirect(
        `${social.config.siteOrigin}/social/accounts?${result}=${network}${why ? `&why=${why}` : ""}`
      );
    const userId = await who(c.req.raw);
    const code = c.req.query("code");
    const state = c.req.query("state");
    if (!(userId && code && state)) {
      return back("failed");
    }
    try {
      c.set("userId", userId);
      await count(c, "link");
      await finishLink(social, userId, network, { code, state });
      return back("linked");
    } catch (error) {
      if (error instanceof LinkProblem) {
        return back("failed", error.why);
      }
      if (error instanceof SocialProblem || error instanceof NetworkFailure) {
        return back("failed");
      }
      throw error;
    }
  });

  router.use(async (c, next) => {
    const userId = await who(c.req.raw);
    if (!userId) {
      return c.json({ error: "Sign in to go on." }, 401);
    }
    c.set("userId", userId);
    await next();
  });

  const takesPart = bodyLimit({ maxSize: PART_BYTES });
  router.post("/media/:id/parts/:part", takesPart, async (c) => {
    await count(c, "part");
    const { id, part } = c.req.param();
    if (!PART.test(part)) {
      throw new SocialProblem(400, "This part does not fit the file.");
    }
    const data = new Uint8Array(await c.req.arrayBuffer());
    await putPart(social, c.get("userId"), id, Number(part), data);
    return c.json({ ok: true });
  });

  router.use(bodyLimit({ maxSize: BODY_MAX }));

  router.get("/", async (c) => {
    await count(c, "read");
    const accounts = await listAccounts(social, c.get("userId"));
    return c.json({
      accounts: accounts.map(publicAccount),
      enabled: true,
      mastodonServers: social.config.mastodonServers,
      networks: social.config.networks,
    });
  });

  router.post("/accounts/bluesky", async (c) => {
    await count(c, "link");
    const input = await readBody(c, bodies.bluesky);
    await linkWithPassword(social, c.get("userId"), input);
    return c.json({ ok: true });
  });

  router.post("/accounts/:network/start", async (c) => {
    await count(c, "link");
    const network = readNetwork(c.req.param("network"));
    const { server } = await readBody(c, bodies.start);
    return c.json({
      url: await startLink(social, c.get("userId"), network, server),
    });
  });

  router.post("/accounts/:id/unlink", async (c) => {
    await count(c, "write");
    await unlinkAccount(social, c.get("userId"), c.req.param("id"));
    return c.json({ ok: true });
  });

  router.post("/media", async (c) => {
    await count(c, "upload");
    const input = await readBody(c, bodies.media);
    return c.json(await startMedia(social, c.get("userId"), input));
  });

  router.post("/media/:id/finish", async (c) => {
    await count(c, "write");
    const doc = await finishMedia(social, c.get("userId"), c.req.param("id"));
    return c.json(publicMedia(doc));
  });

  router.get("/media/:id", async (c) => {
    await count(c, "read");
    const { id } = c.req.param();
    return await sendMedia(social, c.get("userId"), id, c.req.header("range"));
  });

  router.get("/posts", async (c) => {
    await count(c, "read");
    const range = readRange(c);
    return c.json({ posts: await listPosts(social, c.get("userId"), range) });
  });

  router.post("/posts", async (c) => {
    await count(c, "write");
    const body = await readBody(c, bodies.create);
    await createPost(social, c.get("userId"), body.id, postInput(body));
    return c.json({ id: body.id });
  });

  router.get("/posts/:id", async (c) => {
    await count(c, "read");
    return c.json(await readPost(social, c.get("userId"), c.req.param("id")));
  });

  router.post("/posts/:id", async (c) => {
    await count(c, "write");
    const { id } = c.req.param();
    const body = await readBody(c, bodies.edit);
    const input = postInput(body);
    await editPost(social, c.get("userId"), id, body.version, input);
    return c.json({ id });
  });

  router.post("/posts/:id/cancel", async (c) => {
    await count(c, "write");
    const { id } = c.req.param();
    const { accountId } = await readBody(c, bodies.cancel);
    await cancelPost(social, c.get("userId"), id, accountId);
    return c.json({ id });
  });

  router.post("/posts/:id/retry", async (c) => {
    await count(c, "write");
    const { id } = c.req.param();
    const input = await readBody(c, bodies.retry);
    await retryTarget(social, c.get("userId"), id, input);
    return c.json({ id });
  });

  router.post("/posts/:id/confirm", async (c) => {
    await count(c, "write");
    const { id } = c.req.param();
    const { accountId } = await readBody(c, bodies.confirm);
    await confirmTarget(social, c.get("userId"), id, accountId);
    return c.json({ id });
  });

  return router;
}
