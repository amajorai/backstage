import { describe, expect, test } from "bun:test";
import { placeItem } from "@/studio/lib/editing/tracks";
import { BUILT_IN_TITLES } from "@/studio/presets/built-in-titles";
import {
  contextOf,
  LENGTH_MS,
  talk,
  videoOf,
} from "@/studio/presets/edit-style/__tests__/samples";
import { applyEditStyle, withParts } from "@/studio/presets/edit-style/apply";
import { buildEditStyle } from "@/studio/presets/edit-style/build";
import { checkEdit } from "@/studio/presets/edit-style/check";
import { cutTarget, paceOf } from "@/studio/presets/edit-style/pace";
import { titlesOf } from "@/studio/presets/edit-style/titles";
import type { EditStyle } from "@/studio/presets/edit-style/types";
import { titleFromStyle } from "@/studio/presets/title-style";
import { createDefaultEdit, type VideoEdit } from "@/studio/types";

const style = buildEditStyle("liked", [videoOf("a"), videoOf("b")]);
const edit = createDefaultEdit(LENGTH_MS);

const missed = (result: VideoEdit, wanted: EditStyle, name?: string) =>
  checkEdit(result, wanted, contextOf(name)).filter(({ matches }) => !matches);

const withTitle = (start: number, name = "headline"): VideoEdit => {
  const look = BUILT_IN_TITLES.find(({ id }) => id === name)?.look;
  if (!look) {
    throw new Error(`no title ${name}`);
  }
  return placeItem(
    edit,
    {
      primaryDurationMs: LENGTH_MS,
      createId: () => "track",
      primaryAudioMediaIds: [],
    },
    titleFromStyle(look, `title-${start}`, start, 2000),
    { kind: "overlay" }
  ).edit;
};

describe("applyEditStyle", () => {
  test("gives a new project every number of the style", () => {
    const result = applyEditStyle(edit, style, contextOf());
    expect(missed(edit, style).length).toBeGreaterThan(4);
    expect(missed(result, style)).toEqual([]);
    expect(result.frame.aspect).toBe("9:16");
    expect(result.captions.enabled).toBe(true);
    expect(titlesOf(result)[0].text.content).toBe("HOW WE SHIP");
  });

  test("applying it again changes nothing", () => {
    const once = applyEditStyle(edit, style, contextOf());
    const twice = applyEditStyle(once, style, contextOf());
    const plain = ({ zooms, ...rest }: VideoEdit) => ({
      ...rest,
      zooms: zooms.map(({ id: _id, ...zoom }) => zoom),
    });
    expect(plain(twice)).toEqual(plain(once));
  });

  test("another style swaps the cuts of the first", () => {
    const calm = buildEditStyle("calm", [
      videoOf("c", { pace: { cutsPerMinute: 4, hookCuts: 0 } }),
    ]);
    const quick = applyEditStyle(edit, style, contextOf());
    const slowed = applyEditStyle(quick, calm, contextOf());
    expect(slowed.zooms.length).toBeLessThan(quick.zooms.length);
    expect(missed(slowed, withParts(calm, ["pace"]))).toEqual([]);
  });

  test("changes only the chosen parts", () => {
    const result = applyEditStyle(
      edit,
      withParts(style, ["captions"]),
      contextOf()
    );
    expect(result).toEqual({ ...edit, captions: result.captions });
    expect(applyEditStyle(edit, withParts(style, []), contextOf())).toEqual(
      edit
    );
  });

  test("keeps the user's own zooms and camera", () => {
    const own = {
      id: "own",
      start: 20_000,
      end: 24_000,
      scale: 2,
      focus: { mode: "fixed", x: 0.2, y: 0.2 },
      origin: "manual",
      easeInMs: 400,
      easeOutMs: 400,
    } as const;
    const before: VideoEdit = {
      ...edit,
      camera: { ...edit.camera, size: 0.4 },
      zooms: [own],
    };
    const result = applyEditStyle(before, style, contextOf());
    expect(result.zooms.find(({ id }) => id === "own")).toEqual(own);
    expect(result.camera).toEqual(before.camera);
    expect(missed(result, withParts(style, ["pace"]))).toEqual([]);
  });

  test("leaves a locked video track uncut", () => {
    const locked: VideoEdit = { ...edit, mainTrack: { locked: true } };
    const result = applyEditStyle(locked, style, contextOf());
    expect(result.clips).toEqual(edit.clips);
    expect(result.zooms).toEqual([]);
  });

  test("does not switch captions on without words", () => {
    const silent = contextOf("How we ship", { words: [], silences: [] });
    const result = applyEditStyle(edit, style, silent);
    expect(result.captions.enabled).toBe(false);
    expect(
      checkEdit(result, style, silent).find(({ key }) => key === "captionsOn")
    ).toMatchObject({ actual: "No transcript yet", matches: false });
  });
});

describe("titles", () => {
  test("restyles the titles that are there and adds no second opening", () => {
    const result = applyEditStyle(withTitle(1000), style, contextOf());
    const titles = titlesOf(result);
    expect(titles.length).toBe(1);
    expect(titles[0].text).toMatchObject({
      content: "Big headline\nA short line under it",
      color: "#ffe600",
    });
    expect(titles[0].transform?.y).toBe(0.3);
  });

  test("writes no automatic name into the video", () => {
    const name = "Recording 2 Jan 2027 17:06";
    const result = applyEditStyle(edit, style, contextOf(name));
    expect(titlesOf(result)).toEqual([]);
    expect(missed(result, style, name)).toMatchObject([
      { key: "openingTitle", actual: "Name the project first" },
    ]);
  });
});

describe("the pace", () => {
  test("cuts between words, and never into one", () => {
    const result = applyEditStyle(
      edit,
      withParts(style, ["pace"]),
      contextOf()
    );
    const { words } = talk();
    for (const zoom of result.zooms) {
      for (const at of [zoom.start, zoom.end]) {
        const inside = words.some(
          ({ start, end }) => at > start + 1 && at < end - 1
        );
        expect({ at, inside }).toEqual({ at, inside: false });
      }
    }
    for (const word of words) {
      expect(
        result.clips.some(
          ({ sourceStart, sourceEnd }) =>
            sourceStart <= word.start && sourceEnd >= word.end
        )
      ).toBe(true);
    }
  });

  test("meets the number from calm to very quick", () => {
    for (const cutsPerMinute of [3, 8, 15, 25, 40]) {
      const wanted = buildEditStyle("liked", [
        videoOf("a", { pace: { cutsPerMinute, hookCuts: 1 } }),
      ]);
      const result = applyEditStyle(
        edit,
        withParts(wanted, ["pace"]),
        contextOf()
      );
      const pace = paceOf(result, contextOf());
      const rule = wanted.pace?.value;
      if (!rule) {
        throw new Error("no pace");
      }
      const { total } = cutTarget(rule, pace.durationMs);
      expect(Math.abs(pace.cuts.length - total)).toBeLessThanOrEqual(1);
      expect(pace.longestSilenceMs).toBeLessThanOrEqual(700);
    }
  });
});
