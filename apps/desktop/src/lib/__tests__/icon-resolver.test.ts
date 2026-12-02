import { describe, expect, test } from "bun:test";
import { icons as LucideIcons } from "lucide-react";
import { getFluentEmojiUrl } from "@/lib/fluent-emoji-manifest";
import {
  ICON_CATEGORIES,
  iconToDataUrl,
  matchKey,
  resolveFormattedEmoji,
  resolveIconKeyword,
  resolveIconToDataUrl,
  searchIcons,
} from "@/lib/icon-resolver";
import { getLoadedIconResolver, loadIconResolver } from "@/lib/icon-resolver-lazy";

const svgOf = (dataUrl: string) =>
  Buffer.from(dataUrl.replace("data:image/svg+xml;base64,", ""), "base64").toString(
    "utf8"
  );

describe("matchKey", () => {
  test("case, spaces, dashes and underscores do not matter", () => {
    expect(matchKey("Arrow Right")).toBe("arrowright");
    expect(matchKey("arrow-right")).toBe("arrowright");
    expect(matchKey(" ARROW__right ")).toBe("arrowright");
  });
});

describe("resolveIconKeyword", () => {
  test("an exact Lucide name in any spelling", () => {
    expect(resolveIconKeyword("arrow-right")).toEqual({
      name: "ArrowRight",
      library: "lucide",
    });
    expect(resolveIconKeyword("Star")).toEqual({ name: "Star", library: "lucide" });
  });

  test("a part of a name finds an icon that contains it", () => {
    const found = resolveIconKeyword("rocke");
    expect(found?.name.toLowerCase()).toContain("rocke");
  });

  test("nothing usable resolves to nothing (regression)", () => {
    expect(resolveIconKeyword("")).toBeNull();
    expect(resolveIconKeyword(" - _ ")).toBeNull();
    expect(resolveIconKeyword("zzqqxxnotanicon")).toBeNull();
  });
});

describe("searchIcons", () => {
  test("the exact match comes first, then names that contain the query", () => {
    const results = searchIcons("star");
    expect(results[0]).toEqual({
      name: "Star",
      library: "lucide",
      categories: ["social"],
    });
    for (const result of results) {
      expect(result.name.toLowerCase()).toContain("star");
    }
  });

  test("a kebab case query finds the icon, as the prompt suggests (regression)", () => {
    expect(searchIcons("arrow-right")[0]).toMatchObject({
      name: "ArrowRight",
      library: "lucide",
    });
    expect(searchIcons("arrow right")[0]?.name).toBe("ArrowRight");
  });

  test("at most `limit` results, no name twice", () => {
    const results = searchIcons("arrow", 7);
    expect(results).toHaveLength(7);
    expect(new Set(results.map((r) => r.name)).size).toBe(7);
  });

  test("HugeIcons fill in after Lucide", () => {
    const results = searchIcons("arrow", 2000);
    const libraries = results.map((r) => r.library);
    expect(libraries).toContain("huge");
    expect(libraries.indexOf("huge")).toBeGreaterThan(
      libraries.lastIndexOf("lucide")
    );
  });

  test("a blank query finds nothing (regression)", () => {
    expect(searchIcons("")).toEqual([]);
    expect(searchIcons("   ")).toEqual([]);
  });
});

describe("ICON_CATEGORIES", () => {
  test("every example is a Lucide icon under its current name (regression)", () => {
    // lucide-react renamed icons (CheckCircle is CircleCheck, Home is House);
    // `icons` has only the current names, so an old one never matched.
    const lucide = LucideIcons as Record<string, unknown>;
    const names = Object.values(ICON_CATEGORIES).flat();
    expect(names.filter((name) => !lucide[name])).toEqual([]);
  });

  test("no example is listed twice in a category", () => {
    for (const names of Object.values(ICON_CATEGORIES)) {
      expect(new Set(names).size).toBe(names.length);
    }
  });

  test("an example gets its categories in search results", () => {
    expect(searchIcons("circle-check")[0]).toEqual({
      name: "CircleCheck",
      library: "lucide",
      categories: ["actions"],
    });
  });
});

describe("iconToDataUrl", () => {
  test("renders a Lucide icon as an SVG data URL with a namespace", () => {
    const url = iconToDataUrl("Star", "lucide", 64, "#ff0000");
    const svg = svgOf(url ?? "");
    expect(svg).toStartWith("<svg");
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('width="64"');
    expect(svg).toContain('stroke="#ff0000"');
    expect(svg).toContain('stroke-width="2"');
  });

  test("renders a HugeIcons icon", () => {
    const huge = searchIcons("home", 2000).find((r) => r.library === "huge");
    expect(huge).toBeDefined();
    expect(svgOf(iconToDataUrl(huge?.name ?? "", "huge") ?? "")).toStartWith(
      "<svg"
    );
  });

  test("an unknown name is null", () => {
    expect(iconToDataUrl("NoSuchIcon", "lucide")).toBeNull();
    expect(iconToDataUrl("NoSuchIcon", "huge")).toBeNull();
  });

  test("resolveIconToDataUrl resolves then renders", () => {
    const result = resolveIconToDataUrl("heart", 32);
    expect(result?.iconName).toBe("Heart");
    expect(result?.library).toBe("lucide");
    expect(svgOf(result?.dataUrl ?? "")).toContain('width="32"');
    expect(resolveIconToDataUrl("zzqqxxnotanicon")).toBeNull();
  });
});

describe("resolveFormattedEmoji", () => {
  test("an exact name in any spelling", () => {
    expect(resolveFormattedEmoji("fire")).toEqual({
      name: "Fire",
      url: getFluentEmojiUrl("Travel and places", "Fire"),
    });
  });

  test("a kebab case name, as the prompt suggests, is found (regression)", () => {
    expect(resolveFormattedEmoji("thumbs-up")?.name).toBe("Thumbs Up");
  });

  test("a part of a name, then nothing", () => {
    expect(resolveFormattedEmoji("rocke")?.name).toBe("Rocket");
    expect(resolveFormattedEmoji("")).toBeNull();
    expect(resolveFormattedEmoji("  ")).toBeNull();
    expect(resolveFormattedEmoji("zzqqxx")).toBeNull();
  });
});

describe("icon-resolver-lazy", () => {
  // Another file (the carousel generator) may have loaded it already in this
  // run, so only what holds either way is checked.
  test("loads the module once and keeps it", async () => {
    const [first, second] = await Promise.all([
      loadIconResolver(),
      loadIconResolver(),
    ]);
    expect(first).toBe(second);
    expect(first.searchIcons).toBe(searchIcons);
    expect(getLoadedIconResolver()).toBe(first);
    expect(await loadIconResolver()).toBe(first);
  });
});
