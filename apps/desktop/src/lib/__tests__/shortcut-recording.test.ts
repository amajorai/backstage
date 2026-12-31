import { describe, expect, test } from "bun:test";
import {
  recordKeys,
  watchForLeaving,
  watchKeysFirst,
} from "@/lib/shortcut-recording";

const press = (page: EventTarget, type = "keydown"): Event => {
  const event = new Event(type, { cancelable: true });
  page.dispatchEvent(event);
  return event;
};

describe("recordKeys", () => {
  test("keeps the keys from every other shortcut while it records", () => {
    const page = new EventTarget();
    const heard: string[] = [];
    watchKeysFirst(page);
    // As the command menu does: on the window, long before a field records.
    page.addEventListener("keydown", () => heard.push("menu"), true);

    press(page);
    expect(heard).toEqual(["menu"]);

    const stop = recordKeys(
      {
        onKeyDown: () => heard.push("field"),
        onKeyUp: () => heard.push("field up"),
      },
      page
    );
    // Also stops the page reload of Ctrl+Shift+R.
    expect(press(page).defaultPrevented).toBe(true);
    press(page, "keyup");
    expect(heard).toEqual(["menu", "field", "field up"]);

    stop();
    expect(press(page).defaultPrevented).toBe(false);
    expect(heard).toEqual(["menu", "field", "field up", "menu"]);
  });

  test("the field before does not end the recording of the next one", () => {
    const page = new EventTarget();
    const heard: string[] = [];
    const field = (name: string) => ({
      onKeyDown: () => heard.push(name),
      onKeyUp: () => undefined,
    });
    const stopFirst = recordKeys(field("first"), page);
    const stopSecond = recordKeys(field("second"), page);
    stopFirst();
    press(page);
    stopSecond();
    expect(heard).toEqual(["second"]);
  });
});

describe("watchForLeaving", () => {
  test("ends on a press outside the field and when the window is left", () => {
    const page = new EventTarget();
    let inField = true;
    let stops = 0;
    const end = watchForLeaving(
      () => inField,
      () => {
        stops += 1;
      },
      page
    );
    press(page, "pointerdown");
    expect(stops).toBe(0);
    inField = false;
    press(page, "pointerdown");
    expect(stops).toBe(1);
    press(page, "blur");
    expect(stops).toBe(2);
    end();
    press(page, "pointerdown");
    press(page, "blur");
    expect(stops).toBe(2);
  });
});
