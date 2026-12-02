import { describe, expect, test } from "bun:test";
import { composeRefs } from "@/lib/compose-refs";

describe("composeRefs", () => {
  test("sets object refs and calls callback refs; null refs are skipped", () => {
    const object = { current: null as string | null };
    const seen: (string | null)[] = [];
    const ref = composeRefs<string>(object, (node) => {
      seen.push(node);
    }, null, undefined);

    expect(ref("node")).toBeUndefined();
    expect(object.current).toBe("node");
    expect(seen).toEqual(["node"]);
  });

  test("with a React 19 cleanup, the cleanup runs it and clears the others", () => {
    const object = { current: null as string | null };
    const calls: string[] = [];
    const plain: (string | null)[] = [];
    const ref = composeRefs<string>(
      object,
      (node) => {
        calls.push(`set ${node}`);
        return () => {
          calls.push("cleanup");
        };
      },
      (node) => {
        plain.push(node);
      }
    );

    const cleanup = ref("node");
    expect(typeof cleanup).toBe("function");
    (cleanup as () => void)();

    expect(calls).toEqual(["set node", "cleanup"]);
    expect(object.current).toBeNull();
    expect(plain).toEqual(["node", null]);
  });
});
