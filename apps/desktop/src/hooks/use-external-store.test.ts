import { describe, expect, mock, test } from "bun:test";
import { createExternalStore } from "./use-external-store";

describe("createExternalStore", () => {
  test("setState updates, calls onChange, then notifies", () => {
    const calls: string[] = [];
    const store = createExternalStore({ a: 1, b: "x" }, (key, value) => {
      calls.push(`change ${String(key)}=${String(value)}`);
    });
    store.subscribe(() => calls.push(`notify a=${store.getState().a}`));
    store.setState("a", 2);
    expect(store.getState()).toEqual({ a: 2, b: "x" });
    expect(calls).toEqual(["change a=2", "notify a=2"]);
  });

  test("same value is a no-op", () => {
    const onChange = mock();
    const listener = mock();
    const store = createExternalStore({ a: 1 }, onChange);
    store.subscribe(listener);
    store.setState("a", 1);
    expect(onChange).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });

  test("unsubscribe stops notifications; notify reaches the rest", () => {
    const store = createExternalStore({ a: 1 });
    const first = mock();
    const second = mock();
    const off = store.subscribe(first);
    store.subscribe(second);
    off();
    store.getState().a = 5;
    store.notify();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
