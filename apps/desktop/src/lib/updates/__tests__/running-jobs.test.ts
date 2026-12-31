import { describe, expect, test } from "bun:test";
import { beginJob, onJobsChange, runningJob } from "@/lib/updates/running-jobs";

describe("running jobs", () => {
  test("none running by default", () => {
    expect(runningJob()).toBeNull();
  });

  test("a job counts until it ends", () => {
    const end = beginJob("An export");
    expect(runningJob()).toBe("An export");
    end();
    expect(runningJob()).toBeNull();
  });

  test("the oldest running job is named; ending one keeps the other", () => {
    const endExport = beginJob("An export");
    const endBackup = beginJob("A backup export");
    expect(runningJob()).toBe("An export");
    endExport();
    expect(runningJob()).toBe("A backup export");
    endBackup();
    expect(runningJob()).toBeNull();
  });

  test("two jobs with the same label are counted apart", () => {
    const first = beginJob("An export");
    const second = beginJob("An export");
    first();
    expect(runningJob()).toBe("An export");
    second();
    expect(runningJob()).toBeNull();
  });

  test("ending a job twice does nothing more", () => {
    const end = beginJob("An export");
    end();
    end();
    expect(runningJob()).toBeNull();
  });

  test("a listener hears each start and end once, until it stops", () => {
    const seen: (string | null)[] = [];
    const stop = onJobsChange(() => seen.push(runningJob()));
    const end = beginJob("An export");
    end();
    end();
    expect(seen).toEqual(["An export", null]);
    stop();
    beginJob("A backup export")();
    expect(seen).toHaveLength(2);
  });
});
