import { describe, expect, test } from "bun:test";
import { NETWORK_LIMITS } from "@backstage/social/networks";
import { captionFor, draftOf, draftProblems, newDraft, toBody } from "./draft";
import {
  canCancel,
  canEdit,
  isMoving,
  matchesFilter,
  mergePosts,
  postStatus,
} from "./status";
import {
  addMonths,
  dayKey,
  fromField,
  inAnHour,
  monthDays,
  readDay,
  toField,
  tomorrowMorning,
} from "./time";
import type { SocialAccount, SocialPost, TargetStatus } from "./types";
import { viewFrom, viewQuery } from "./view";

const NOW = new Date(2027, 0, 5, 14, 32);

const account = (id: string, network: SocialAccount["network"]) => ({
  endsAt: null,
  id,
  limits: NETWORK_LIMITS[network],
  name: `@${id}`,
  network,
  status: "ok" as const,
});
const ANN = account("ann", "bluesky");
const BEN = account("ben", "mastodon");

const post = (...statuses: TargetStatus[]): SocialPost => ({
  alt: "",
  dueAt: NOW.toISOString(),
  id: "post",
  media: null,
  targets: statuses.map((status, index) => ({
    accountId: index === 0 ? "ann" : "ben",
    dueAt: NOW.toISOString(),
    error: null,
    link: null,
    name: "@ann",
    network: "bluesky",
    postedAt: null,
    status,
    text: "Hello",
  })),
  text: "Hello",
  version: 1,
});

describe("the state of a post", () => {
  test("shows what needs a person first", () => {
    expect(postStatus(post("posted", "failed"))).toBe("failed");
    expect(postStatus(post("scheduled", "unknown"))).toBe("unknown");
    expect(postStatus(post("cancelled", "posted"))).toBe("posted");
  });

  test("can change only before an account has it", () => {
    expect(canEdit(post("scheduled", "failed"))).toBe(true);
    expect(canEdit(post("cancelled"))).toBe(true);
    expect(canEdit(post("scheduled", "posted"))).toBe(false);
    expect(canEdit(post("unknown"))).toBe(false);
    expect(canCancel(post("scheduled", "posted"))).toBe(true);
    expect(canCancel(post("posted"))).toBe(false);
  });

  test("a filter finds every post it names", () => {
    expect(matchesFilter(post("posted", "failed"), "posted")).toBe(true);
    expect(matchesFilter(post("posted", "unknown"), "failed")).toBe(true);
    expect(matchesFilter(post("sending"), "scheduled")).toBe(true);
    expect(matchesFilter(post("cancelled"), "scheduled")).toBe(false);
    expect(matchesFilter(post("cancelled"), "all")).toBe(true);
  });

  test("only a post about to go out is watched", () => {
    const early = new Date(NOW.getTime() - 3_600_000);
    expect(isMoving(post("scheduled"), NOW)).toBe(true);
    expect(isMoving(post("scheduled"), early)).toBe(false);
    expect(isMoving(post("sending"), early)).toBe(true);
    expect(isMoving(post("posted"), NOW)).toBe(false);
  });

  test("an older copy never replaces a newer one", () => {
    const newer = { ...post("posted"), version: 3 };
    expect(mergePosts([newer], [post("scheduled")])).toEqual([newer]);
    expect(mergePosts([post("scheduled")], [newer])).toEqual([newer]);
  });
});

describe("the calendar", () => {
  test("shows whole weeks from Monday on", () => {
    // January 2027 starts on a Friday and ends on a Sunday.
    const days = monthDays(NOW);
    expect(days).toHaveLength(35);
    expect(days.map(dayKey).at(0)).toBe("2026-12-28");
    expect(days.map(dayKey).at(-1)).toBe("2027-01-31");
    expect(monthDays(new Date(2027, 1, 9))).toHaveLength(28);
  });

  test("goes over the end of a year", () => {
    expect(dayKey(addMonths(NOW, -1))).toBe("2026-12-01");
    expect(dayKey(addMonths(new Date(2026, 11, 31), 2))).toBe("2027-02-01");
  });

  test("reads only real days near today", () => {
    expect(readDay("2027-02-28", NOW)).toEqual(new Date(2027, 1, 28));
    expect(readDay("2027-02-31", NOW)).toBeNull();
    expect(readDay("1900-01-01", NOW)).toBeNull();
    expect(readDay("soon", NOW)).toBeNull();
    expect(readDay(null, NOW)).toBeNull();
  });
});

describe("the time field", () => {
  test("gives back the minute it was given", () => {
    expect(toField(NOW)).toBe("2027-01-05T14:32");
    expect(fromField("2027-01-05T14:32")).toEqual(NOW);
    expect(fromField("")).toBeNull();
  });

  test("the quick choices are round and ahead", () => {
    expect(toField(inAnHour(NOW))).toBe("2027-01-05T15:35");
    expect(toField(tomorrowMorning(NOW))).toBe("2027-01-06T09:00");
  });
});

describe("a draft", () => {
  test("starts with the account when there is only one", () => {
    expect(newDraft([ANN], NOW).accounts).toEqual(["ann"]);
    expect(newDraft([ANN, BEN], NOW).accounts).toEqual([]);
  });

  test("sends each account its own caption or the shared one", () => {
    const draft = {
      ...newDraft([], NOW),
      accounts: ["ann", "ben"],
      own: { ann: "Short", gone: "Not sent" },
      text: "Shared",
    };
    expect(captionFor(draft, "ben")).toBe("Shared");
    expect(toBody(draft, NOW).targets).toEqual([
      { accountId: "ann", text: "Short" },
      { accountId: "ben", text: "Shared" },
    ]);
    expect(toBody({ ...draft, now: true }, NOW).dueAt).toBe(NOW.toISOString());
  });

  test("names what each network will not take", () => {
    const draft = {
      ...newDraft([], NOW),
      accounts: ["ann", "ben"],
      text: "a".repeat(400),
    };
    const problems = draftProblems(draft, [ANN, BEN], NOW);
    expect(problems.post).toEqual([]);
    expect(Object.keys(problems.accounts)).toEqual(["ann"]);
  });

  test("needs an account and a time ahead", () => {
    const late = { ...newDraft([], NOW), at: "2027-01-05T14:00" };
    expect(draftProblems(late, [], NOW).post).toEqual([
      "Choose at least one account.",
      "This time has passed. Choose a later one.",
    ]);
    expect(draftProblems({ ...late, at: "" }, [], NOW).post).toContain(
      "Choose a day and a time."
    );
    expect(draftProblems({ ...late, now: true }, [], NOW).post).toHaveLength(1);
  });

  test("of a scheduled post leaves out accounts that are gone", () => {
    const written = post("scheduled", "scheduled");
    expect(draftOf(written, [ANN]).accounts).toEqual(["ann"]);
    expect(draftOf(written, [ANN]).own).toEqual({});
  });
});

describe("the address of the posts page", () => {
  test("says how the page is set", () => {
    const view = { filter: "failed", layout: "calendar" } as const;
    const query = viewQuery(view, "2027-01-05");
    expect(query).toBe("?show=failed&view=calendar&day=2027-01-05");
    expect(viewFrom(new URLSearchParams(query))).toEqual(view);
  });

  test("falls back to the plain view for words it does not know", () => {
    expect(viewFrom(new URLSearchParams("?show=x&view=y"))).toEqual({
      filter: "all",
      layout: "list",
    });
    expect(viewFrom(new URLSearchParams("?day=2027-01-05"))).toBeNull();
  });
});
