import { describe, expect, test } from "bun:test";
import { videoOf } from "@/studio/presets/edit-style/__tests__/samples";
import { describeFindings } from "@/studio/references/findings";
import {
  sanitizeReferenceCollection,
  UNREADABLE_FINDINGS,
} from "@/studio/references/sanitize-reference";
import type { ReferenceMeasurement } from "@/studio/references/types";

const found = (
  parts: Parameters<typeof videoOf>[1] = {}
): ReferenceMeasurement => {
  const { measurement } = videoOf("a", parts);
  if (!measurement) {
    throw new Error("no measurement");
  }
  return measurement;
};

describe("findings in words", () => {
  test("say what was found, how sure it is and what is missing", () => {
    const { rows, missing } = describeFindings(found({ captions: null }));
    expect(rows.map(({ key }) => key)).toEqual(["pace", "titles", "layout"]);
    expect(missing).toEqual(["captions", "colours", "sound"]);
    const [pace] = rows;
    expect(pace.lines[0]).toContain("20 cuts a minute");
    expect(pace.sureness).toBe("Sure");
    expect(pace.moments).toEqual([{ atMs: 1200, frame: "0001.jpg" }]);
  });

  test("say how the zooms look, when they were looked for", () => {
    const { rows } = describeFindings(
      found({ zooms: { kind: "slow", strength: 1.2, durationMs: 4000 } })
    );
    const zooms = rows.find(({ key }) => key === "zooms");
    expect(zooms?.lines.join(" ")).toContain("slow pushes");
    expect(zooms?.lines.join(" ")).toContain("20%");
    expect(describeFindings(found({ zooms: null })).missing).toContain("zooms");
    expect(describeFindings(found()).missing).not.toContain("zooms");
  });

  test("say that a guess stays out of styles", () => {
    const { rows } = describeFindings(found({ confidence: 0.2 }));
    expect(rows[0].sureness).toContain("left out of styles");
  });

  test("show each still once", () => {
    const { rows } = describeFindings(found({ titles: [{}, { y: 0.8 }] }));
    const titles = rows.find(({ key }) => key === "titles");
    expect(titles?.title).toBe("2 titles");
    expect(titles?.moments).toHaveLength(1);
  });
});

describe("stored collections", () => {
  test("come back the same", () => {
    const collection = {
      references: [
        videoOf("a"),
        videoOf("b", { zooms: {}, loudness: -14, thumbnail: {} }),
      ],
    };
    expect(
      sanitizeReferenceCollection(JSON.parse(JSON.stringify(collection)))
    ).toEqual(collection);
  });

  test("lose references that point outside their folder", () => {
    const clean = sanitizeReferenceCollection({
      references: [
        videoOf("../up"),
        { ...videoOf("a"), poster: "../../secret.jpg" },
        videoOf("a"),
        { id: "b" },
        null,
      ],
    });
    expect(clean?.references.map(({ id }) => id)).toEqual(["a"]);
    expect(clean?.references[0].poster).toBeUndefined();
    expect(sanitizeReferenceCollection("damaged")).toBeNull();
  });

  test("ask to read a video again when its findings are damaged", () => {
    const clean = sanitizeReferenceCollection({
      references: [{ ...videoOf("a"), measurement: { pace: 1 } }],
    });
    expect(clean?.references[0]).toMatchObject({
      status: "failed",
      problem: UNREADABLE_FINDINGS,
    });
  });
});
