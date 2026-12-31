import { createHash, timingSafeEqual } from "node:crypto";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { endpointId, publicId } from "../together/pass.js";
import { TogetherProblem } from "../together/problem.js";
import {
  letGuestIn,
  listTeams,
  mayRelay,
  releaseSeat,
  takeSeat,
} from "../together/seats.js";
import type { Together } from "../together/store.js";

const BODY_MAX = 4 * 1024;

const seatBody = z.object({
  activationId: z.uuid().toLowerCase(),
  endpointId,
  licenseKey: z.string().trim().min(1).max(200),
});
const guestBody = z.object({ endpointId, pass: z.string().max(1000) });
const releaseBody = z.object({ memberId: publicId, teamId: publicId });

/** The body of a request. What is wrong with it is not said, nor logged. */
async function readBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const { data } = schema.safeParse(await c.req.json().catch(() => null));
  if (data === undefined) {
    throw new TogetherProblem(400, "This request is not complete.");
  }
  return data;
}

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Compares two secrets in the same time, whatever they have in common. */
const isSame = (one: string, other: string) =>
  timingSafeEqual(digest(one), digest(other));

/**
 * Backstage Together: who holds a paid seat, and which computers may use our
 * relay. `together` is null when it is not set up. `ownerOf` gives the
 * verified email of the signed-in person, or null.
 */
export function togetherRouter(
  together: Together | null,
  ownerOf: (request: Request) => Promise<string | null>
) {
  const router = new Hono();

  router.use(async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });
  if (!together) {
    router.all("*", (c) =>
      c.json({ error: "Backstage Together is not available." }, 503)
    );
    return router;
  }

  router.onError((error, c) => {
    if (error instanceof TogetherProblem) {
      return c.json(
        { error: error.message, reason: error.reason },
        error.status
      );
    }
    // The server's own handler logs it and hides the details.
    throw error;
  });

  /** iroh-relay asks this for every computer that connects to it. */
  router.post("/relay-access", async (c) => {
    const { relayToken } = together.config;
    if (!relayToken) {
      return c.json({ error: "No relay is set up." }, 503);
    }
    if (!isSame(c.req.header("authorization") ?? "", `Bearer ${relayToken}`)) {
      return c.json({ error: "Wrong token." }, 401);
    }
    const id = endpointId.safeParse(c.req.header("x-iroh-endpoint-id")).data;
    return c.text(String(id ? await mayRelay(together, id) : false));
  });

  router.use(bodyLimit({ maxSize: BODY_MAX }));

  router.post("/seat", async (c) =>
    c.json(await takeSeat(together, await readBody(c, seatBody)))
  );

  router.post("/guest", async (c) =>
    c.json(await letGuestIn(together, await readBody(c, guestBody)))
  );

  router.get("/team", async (c) => {
    const email = await ownerOf(c.req.raw);
    return email
      ? c.json({ teams: await listTeams(together, email) })
      : c.json({ error: "Verified account required" }, 401);
  });

  router.post("/team/release", async (c) => {
    const email = await ownerOf(c.req.raw);
    if (!email) {
      return c.json({ error: "Verified account required" }, 401);
    }
    await releaseSeat(together, email, await readBody(c, releaseBody));
    return c.json({ ok: true });
  });

  return router;
}
