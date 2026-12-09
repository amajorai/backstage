import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Preset } from "@/lib/presets/preset-collection";
import { muteSounds } from "@/test-support/mute-sounds";

muteSounds();

const { PresetList } = await import("@/components/presets/preset-list");

interface Tone {
  color: string;
}

const AT = "2026-12-09T00:00:00.000Z";
const DISABLED_SAVE = /<button[^>]*disabled=""[^>]*>.*Save current/;
const DISABLED_APPLY =
  /<button aria-label="Apply the tone &quot;Warm&quot;"[^>]*disabled=""/;
const tone = (id: string, name: string, color: string): Preset<Tone> => ({
  id,
  name,
  createdAt: AT,
  updatedAt: AT,
  value: { color },
});

const idle = () => Promise.resolve();

const render = (
  props: Partial<Parameters<typeof PresetList<Tone>>[0]> = {}
): string =>
  renderToStaticMarkup(
    <PresetList<Tone>
      describe={(value) => `Colour ${value.color}`}
      kindLabel="tone"
      loaded
      lock={null}
      nameBase="Tone"
      onApply={idle}
      onDelete={idle}
      onRename={idle}
      onSave={idle}
      onUpdate={idle}
      presets={[tone("a", "Warm", "#f80"), tone("b", "Cold", "#08f")]}
      renderSwatch={(value) => <i data-swatch={value.color} />}
      title="Tones"
      {...props}
    />
  );

describe("PresetList", () => {
  test("lists each preset with its swatch, name and description", () => {
    const html = render();
    expect(html).toContain(">Tones</h4>");
    expect(html).toContain('aria-label="Apply the tone &quot;Warm&quot;"');
    expect(html).toContain('data-swatch="#f80"');
    expect(html).toContain(">Cold</span>");
    expect(html).toContain(">Colour #08f</span>");
    expect(html).toContain("Save current");
    expect(html).not.toContain("No saved tones yet.");
  });

  test("says so when there are no presets", () => {
    expect(render({ presets: [] })).toContain("No saved tones yet.");
    // Not before the list has been read.
    expect(render({ presets: [], loaded: false })).not.toContain(
      "No saved tones yet."
    );
  });

  test("a locked list explains why and cannot save", () => {
    const html = render({ lock: "newer" });
    expect(html).toContain("Saved by a newer version of Backstage.");
    expect(html).toMatch(DISABLED_SAVE);
    expect(render({ lock: "unreadable" })).toContain("could not be read");
  });

  test("blocked apply and capture are shown and disable the controls", () => {
    const html = render({
      applyBlocked: "Select a text layer first.",
      captureBlocked: "Nothing to save.",
    });
    expect(html).toContain("Select a text layer first.");
    expect(html).toContain('title="Nothing to save."');
    expect(html).toMatch(DISABLED_APPLY);
  });
});
