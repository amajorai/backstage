import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

const noop = () => undefined;

// The sounds module reads the app settings store, which needs a window. Every
// sound becomes a no-op (bun applies module mocks to the whole run).
const soundsSource = readFileSync(
  new URL("../../lib/sounds.ts", import.meta.url),
  "utf8"
);
// `export const { click, success, ... } = createSounds(...)`
const soundNames = (soundsSource.match(/export const \{([^}]*)\}/)?.[1] ?? "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
mock.module("@/lib/sounds", () =>
  Object.fromEntries(soundNames.map((name) => [name, noop]))
);

const { ExportChoiceButton } = await import("../export-choice-button");
const { ExportOutputOptions } = await import("../export-output-options");
const { ExportUpscaleOptions } = await import("../export-upscale-options");

const upscale = (enabled: boolean) =>
  renderToStaticMarkup(
    <ExportUpscaleOptions
      enabled={enabled}
      model="realesrgan-x4plus-anime"
      onEnabledChange={noop}
      onModelChange={noop}
      onScaleChange={noop}
      scale={4}
    />
  );

/** The `<button ...>` tag whose text is `label`. */
const buttonTag = (html: string, label: string): string => {
  const match = [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].find(
    (m) => m[1] === label
  );
  if (!match) {
    throw new Error(`no button "${label}" in ${html}`);
  }
  return match[0];
};

describe("Export dialog AI Upscale card", () => {
  test("the on/off control is the app's Switch, not a hand-made toggle", () => {
    const html = upscale(false);
    expect(html).toContain('role="switch"');
    expect(html).toContain('data-slot="switch"');
    expect(html).toContain('aria-checked="false"');
    // The old toggle painted its track with hsl(var(--input)), which is not a
    // colour now that the theme is oklch, so the track never showed.
    expect(html).not.toContain("hsl(var(");
    expect(html).not.toContain("Scale");
  });

  test("the label names the switch and the hint has no em dash", () => {
    const html = upscale(false);
    expect(html).toContain('for="export-upscale"');
    expect(html).toContain("Real-ESRGAN, applied after rendering");
    expect(html).not.toContain("—");
  });

  test("on, it shows the scale choices and the model by its name", () => {
    const html = upscale(true);
    expect(html).toContain('aria-checked="true"');
    expect(buttonTag(html, "4x")).toContain('aria-pressed="true"');
    expect(buttonTag(html, "4x")).toContain("bg-foreground");
    expect(buttonTag(html, "2x")).toContain('aria-pressed="false"');
    expect(html).toContain("Anime / Illustration");
    expect(html).not.toContain(">realesrgan-x4plus-anime<");
  });
});

describe("Export dialog choice buttons", () => {
  test("chosen is filled with the foreground colour, others borderless", () => {
    const on = renderToStaticMarkup(
      <ExportChoiceButton onSelect={noop} selected>
        PNG
      </ExportChoiceButton>
    );
    const off = renderToStaticMarkup(
      <ExportChoiceButton onSelect={noop} selected={false}>
        PNG
      </ExportChoiceButton>
    );
    expect(on).toContain("bg-foreground text-background");
    expect(on).toContain('aria-pressed="true"');
    expect(off).toContain("border-0");
    expect(off).not.toContain("bg-foreground");
  });

  test("the Size row uses the same choice buttons as the format row", () => {
    const html = renderToStaticMarkup(
      <ExportOutputOptions
        format="png"
        onPixelRatioChange={noop}
        onTransparentBackgroundChange={noop}
        outputSize={{ width: 3840, height: 2160 }}
        pixelRatio={2}
        transparentBackground={false}
      />
    );
    expect(buttonTag(html, "2x")).toContain('aria-pressed="true"');
    expect(buttonTag(html, "2x")).toContain("bg-foreground text-background");
    expect(buttonTag(html, "1x")).toContain("border-0");
    expect(html).toContain("3840 × 2160 px");
  });
});
