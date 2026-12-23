import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReleaseDay, releaseDay } from "./release-day";

const ISO = "2026-12-20T20:14:29Z";
const SCRIPT = /<script[^>]*>(.*)<\/script>/;

describe("the release day", () => {
  test("is the day in the zone given", () => {
    expect(releaseDay(ISO, "UTC")).toBe("20 December 2026");
    expect(releaseDay(ISO, "Asia/Tokyo")).toBe("21 December 2026");
    expect(releaseDay(ISO, "America/Los_Angeles")).toBe("20 December 2026");
  });

  test("is empty without a date", () => {
    expect(releaseDay(undefined)).toBe("");
    expect(releaseDay("soon")).toBe("");
  });

  test("the page script writes the same words React writes in the browser", () => {
    const html = renderToStaticMarkup(<ReleaseDay iso={ISO} />);
    const time = { dateTime: ISO, textContent: "" };
    const run = new Function("document", SCRIPT.exec(html)?.[1] ?? "");
    run({ currentScript: { previousElementSibling: time } });
    expect(time.textContent).toBe(releaseDay(ISO));
  });
});
