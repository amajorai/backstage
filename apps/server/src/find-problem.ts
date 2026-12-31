import { parseArgs } from "node:util";
import { client } from "@backstage/db";
import { openProblems, parseWhen, problemFilter } from "./problems/log.js";

/**
 * Finds what happened to a person: the error lines of the site and the
 * desktop app's reports of the last 30 days. Runs in the server's container.
 *
 *   bun find-problem.js <error id or request id>
 *   bun find-problem.js --account <account id> --since 7d
 *   bun find-problem.js --since 2026-12-16T08:00Z --until 2026-12-16T09:00Z
 */

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    account: { type: "string" },
    limit: { default: "20", type: "string" },
    since: { type: "string" },
    until: { type: "string" },
  },
});

function when(name: "since" | "until"): Date | undefined {
  const text = values[name];
  if (!text) {
    return;
  }
  const date = parseWhen(text);
  if (!date) {
    console.error(`--${name} takes 30m, 24h, 7d or a date, not "${text}"`);
    process.exit(2);
  }
  return date;
}

const id = positionals[0];
if (!(id || values.account || values.since)) {
  console.error("Give an error id, a request id, --account or --since.");
  process.exit(2);
}

const found = await openProblems(client)
  .find(
    problemFilter({
      account: values.account,
      id,
      since: when("since"),
      until: when("until"),
    }),
    { projection: { _id: 0, hasLog: 0 } }
  )
  .sort({ at: -1 })
  .limit(Number(values.limit) || 20)
  .toArray();

for (const { at, event, log, stack, steps, ...rest } of found) {
  console.log(`\n${at.toISOString()}  ${event}`);
  for (const [name, value] of Object.entries(rest)) {
    console.log(`  ${name}: ${value}`);
  }
  if (Array.isArray(steps)) {
    console.log(`  steps:\n    ${steps.join("\n    ")}`);
  }
  if (typeof stack === "string") {
    console.log(`  stack:\n    ${stack.replaceAll("\n", "\n    ")}`);
  }
  if (typeof log === "string") {
    console.log(`  app log:\n    ${log.replaceAll("\n", "\n    ")}`);
  }
}
console.log(`\n${found.length} found`);
process.exit(0);
