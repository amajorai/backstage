import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  type ProblemRecord,
  type Problems,
  storeProblem,
} from "../problems/log.js";

/** A report with an attached app log has at most 100,000 characters. */
const BODY_MAX = 512 * 1024;
const LOG_MAX = 100_000;
const TEXT_MAX = 50_000;
/** Lines everybody together may add in a minute. */
const PER_MINUTE = 120;
const MINUTE_MS = 60_000;

/** Plain names, so a field can never be an instruction to the database. */
const FIELD = /^[a-z]\w{0,39}$/i;
/** Fields the server fills in by itself. */
const OWN_FIELDS = new Set(["accountId", "at", "hasLog", "log"]);

const value = z.union([
  z.string().max(TEXT_MAX),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string().max(1000)).max(100),
]);
const requestBody = z.object({
  log: z.string().max(LOG_MAX).optional(),
  record: z
    .record(z.string(), value)
    .refine(
      (record) =>
        typeof record.event === "string" &&
        Object.keys(record).length <= 40 &&
        Object.keys(record).every(
          (name) => FIELD.test(name) && !OWN_FIELDS.has(name)
        )
    ),
});

/**
 * The website hands its error lines and the desktop app's reports over to be
 * kept. It has scrubbed them and limited them per visitor. Nothing here can be
 * read back over the internet; find-problem.ts reads it on the server. As on
 * the site, anyone can send a line, so the size, the pace and the total are
 * bounded.
 */
export function problemsRouter(lines: Problems, now = () => Date.now()) {
  const router = new Hono();
  let minute = 0;
  let count = 0;

  router.use(
    bodyLimit({
      maxSize: BODY_MAX,
      onError: (c) => c.json({ error: "Request too large" }, 413),
    })
  );

  router.post("/", async (c) => {
    const current = Math.floor(now() / MINUTE_MS);
    if (current !== minute) {
      minute = current;
      count = 0;
    }
    count += 1;
    if (count > PER_MINUTE) {
      return c.json({ kept: false, notKept: "busy" }, 429);
    }
    const { data } = requestBody.safeParse(
      await c.req.json().catch(() => null)
    );
    if (!data) {
      return c.json({ error: "Not an error line" }, 400);
    }
    const notKept = await storeProblem(
      lines,
      data.record as ProblemRecord,
      data.log
    );
    return c.json({ kept: !notKept, notKept });
  });

  return router;
}
