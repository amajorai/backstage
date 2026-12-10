/**
 * zod 4 compiles object schemas with `new Function` when it can. Before it
 * does, it probes for eval support once, and under our CSP (no
 * 'unsafe-eval') that probe is what logs the "blocked eval" violation at
 * startup. jitless mode skips the probe and uses the plain parser, which
 * gives the same results.
 *
 * zod keeps this setting on globalThis, so it reaches every zod copy in the
 * bundle. Import this module first, before anything that builds a schema.
 */
import { config } from "zod";

config({ jitless: true });
