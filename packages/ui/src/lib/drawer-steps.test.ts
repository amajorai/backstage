import { describe, expect, test } from "bun:test";
import { keyboardRoom, pullEnd } from "./drawer-steps";

const long = { full: 800, half: 420, velocity: 0 };
const short = { full: 200, half: 200, velocity: 0 };

describe("where a pull ends", () => {
  test("a slow pull goes to the nearer height", () => {
    expect(pullEnd({ ...long, seen: 700, start: 420 })).toBe("full");
    expect(pullEnd({ ...long, seen: 500, start: 420 })).toBe("half");
    expect(pullEnd({ ...long, seen: 560, start: 800 })).toBe("half");
    expect(pullEnd({ ...long, seen: 760, start: 800 })).toBe("full");
  });

  test("a flick up makes it full, a flick down half and then closed", () => {
    expect(pullEnd({ ...long, seen: 470, start: 420, velocity: 1 })).toBe(
      "full"
    );
    expect(pullEnd({ ...long, seen: 740, start: 800, velocity: -1 })).toBe(
      "half"
    );
    expect(pullEnd({ ...long, seen: 390, start: 420, velocity: -1 })).toBe(
      "closed"
    );
  });

  test("one long pull from full closes, one that stops at half does not", () => {
    expect(pullEnd({ ...long, seen: 380, start: 800, velocity: -1 })).toBe(
      "half"
    );
    expect(pullEnd({ ...long, seen: 200, start: 800 })).toBe("closed");
  });

  test("a short drawer stays or closes, and never grows", () => {
    expect(pullEnd({ ...short, seen: 190, start: 200 })).toBe("half");
    expect(pullEnd({ ...short, seen: 120, start: 200 })).toBe("closed");
  });

  test("a pull below half that flicks back up returns to half", () => {
    expect(pullEnd({ ...long, seen: 300, start: 420, velocity: 1 })).toBe(
      "half"
    );
  });
});

describe("room the keyboard takes", () => {
  const view = { height: 500, innerHeight: 844, offsetTop: 0, scale: 1 };

  test("the drawer rises by what the keyboard hides", () => {
    expect(keyboardRoom(view)).toEqual({ above: 0, below: 344 });
    expect(keyboardRoom({ ...view, offsetTop: 100 })).toEqual({
      above: 100,
      below: 244,
    });
  });

  test("the browser's own bar and a zoomed page are no keyboard", () => {
    expect(keyboardRoom({ ...view, height: 790 })).toEqual({
      above: 0,
      below: 0,
    });
    expect(keyboardRoom({ ...view, scale: 2 })).toEqual({
      above: 0,
      below: 0,
    });
  });
});
