import { APIError } from "better-auth/api";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { DownloadEmailBudget } from "../download-email/budget.js";

const BODY_MAX = 4096;

const requestBody = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(200),
});

/**
 * Mails the download link to a visitor who asked for it on the site. `send`
 * throws an APIError when the mail surely did not go out.
 */
export function sendDownloadRouter(
  budget: DownloadEmailBudget,
  send: (email: string, name: string) => Promise<void>
) {
  const router = new Hono();

  router.use(
    bodyLimit({
      maxSize: BODY_MAX,
      onError: (c) => c.json({ error: "Request too large" }, 413),
    })
  );

  router.post("/", async (c) => {
    const { data } = requestBody.safeParse(
      await c.req.json().catch(() => null)
    );
    if (!data) {
      return c.json({ error: "Invalid email or name" }, 400);
    }
    const now = new Date();
    const allowed = await budget
      .reserve(data.email, now)
      .catch(() => undefined);
    if (allowed === undefined) {
      return c.json(
        {
          error:
            "Email service temporarily unavailable. Download directly from GitHub releases.",
        },
        503
      );
    }
    if (!allowed) {
      return c.json(
        {
          error:
            "Download email limit reached. Download directly from GitHub releases.",
        },
        429
      );
    }
    try {
      await send(data.email, data.name);
    } catch (error) {
      if (error instanceof APIError) {
        // A refused mail does not count. The answer is the same when that fails.
        await budget.giveBack(data.email, now).catch(() => undefined);
        return c.json({ error: "Failed to send email" }, 502);
      }
      // It may have gone out all the same, so it still counts.
      return c.json(
        {
          error:
            "The mail service did not answer. Look in your inbox, or download directly from GitHub releases.",
        },
        504
      );
    }
    return c.json({ ok: true });
  });

  return router;
}
