import { expect, test } from "bun:test";
import {
  LAUNCH_ENDS_AT as DESKTOP_ENDS_AT,
  LAUNCH_PRICE as DESKTOP_LAUNCH_PRICE,
  LIST_PRICE as DESKTOP_LIST_PRICE,
  isLaunchPrice as desktopIsLaunch,
} from "../../../../desktop/src/lib/launch-price";
import {
  isLaunchPrice,
  LAUNCH_ENDS_AT,
  LAUNCH_ENDS_ISO,
  LAUNCH_PRICE,
  LIST_PRICE,
  priceAnchor,
  priceAt,
} from "./price";

test("the launch price ends at 16 Dec 2026, 23:59:59 SGT", () => {
  expect(LAUNCH_ENDS_ISO).toBe("2026-12-16T15:59:59.000Z");
});

test("the launch price applies up to the last second, then the list price", () => {
  expect(isLaunchPrice(LAUNCH_ENDS_AT - 1000)).toBe(true);
  expect(isLaunchPrice(LAUNCH_ENDS_AT)).toBe(true);
  expect(isLaunchPrice(LAUNCH_ENDS_AT + 1)).toBe(false);
  expect(priceAt(LAUNCH_ENDS_AT)).toBe(29);
  expect(priceAt(LAUNCH_ENDS_AT + 1)).toBe(69);
});

test("the anchor names both prices during the launch, only the list after", () => {
  expect(priceAnchor(true)).toBe("$69, $29 until 16 Dec");
  expect(priceAnchor(false)).toBe("$69");
});

test("the desktop app's copy of the price matches the website's", () => {
  expect(DESKTOP_LIST_PRICE).toBe(LIST_PRICE);
  expect(DESKTOP_LAUNCH_PRICE).toBe(LAUNCH_PRICE);
  expect(DESKTOP_ENDS_AT).toBe(LAUNCH_ENDS_AT);
  expect(desktopIsLaunch(LAUNCH_ENDS_AT + 1)).toBe(false);
});
