import { expect, test } from "bun:test";
import { tabPage } from "@/lib/error-capture";
import { listenForErrors } from "@/lib/listen-for-errors";
import type { TabEntry } from "@/stores/use-tabs-store";

test("reports errors and promises nobody caught, until it is stopped", () => {
  const target = new EventTarget();
  const reported: [string, unknown][] = [];
  const stop = listenForErrors(target, (kind, thrown) => {
    reported.push([kind, thrown]);
    return null;
  });
  const thrown = new Error("not caught");
  target.dispatchEvent(Object.assign(new Event("error"), { error: thrown }));
  target.dispatchEvent(
    Object.assign(new Event("error"), { error: null, message: "Only words" })
  );
  target.dispatchEvent(
    Object.assign(new Event("unhandledrejection"), { reason: "refused" })
  );
  expect(reported).toEqual([
    ["error", thrown],
    ["error", "Only words"],
    ["rejection", "refused"],
  ]);
  stop();
  target.dispatchEvent(Object.assign(new Event("error"), { error: thrown }));
  expect(reported).toHaveLength(3);
});

test("a tab is named by its page or kind, never by its title", () => {
  expect(tabPage(undefined)).toBe("gallery");
  expect(
    tabPage({ id: "a", kind: "page", page: "trash" } as unknown as TabEntry)
  ).toBe("trash");
  expect(
    tabPage({
      id: "b",
      kind: "project",
      title: "My notes",
    } as unknown as TabEntry)
  ).toBe("project");
});
