import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

const noop = () => undefined;

// The sounds module reads the app settings store, which needs a window. Every
// sound becomes a no-op (bun applies module mocks to the whole run).
const soundNames = [
  ...readFileSync(
    new URL("../../../lib/sounds.ts", import.meta.url),
    "utf8"
  ).matchAll(/^export (?:const|function) (\w+)/gm),
].map((match) => match[1]);
mock.module("@/lib/sounds", () =>
  Object.fromEntries(soundNames.map((name) => [name, noop]))
);

const { ColorField, ColorSwatch } = await import("./color-field");
const { CornerRadiusField } = await import("./corner-radius-field");
const { Field, FieldHeader, SliderInputRow, SliderRow } = await import(
  "./field-rows"
);
const { PillToggle, ToggleButton } = await import("./toggle-buttons");

describe("field rows", () => {
  test("Field puts a label above its control", () => {
    expect(
      renderToStaticMarkup(
        <Field className="flex-1" label="Size">
          <input />
        </Field>
      )
    ).toBe(
      '<div class="flex-1"><label class="mb-1 block text-muted-foreground text-xs">Size</label><input/></div>'
    );
  });

  test("FieldHeader spaces itself with mb-2 unless told otherwise", () => {
    const html = renderToStaticMarkup(
      <FieldHeader label="A">
        <b />
      </FieldHeader>
    );
    expect(html).toStartWith(
      '<div class="mb-2 flex items-center justify-between">'
    );
    expect(
      renderToStaticMarkup(
        <FieldHeader className="mb-1" label="A">
          <b />
        </FieldHeader>
      )
    ).toStartWith('<div class="mb-1 flex');
  });

  test("SliderRow shows label, value text and a slider", () => {
    const html = renderToStaticMarkup(
      <SliderRow
        label="Width"
        max={20}
        min={0}
        onChange={noop}
        value={4}
        valueClassName="tabular-nums"
        valueText="4px"
      />
    );
    expect(html).toContain(">Width</label>");
    expect(html).toContain(
      '<span class="text-muted-foreground text-xs tabular-nums">4px</span>'
    );
    expect(html).toContain('data-slot="slider"');
  });

  test("SliderInputRow pairs a slider with a number input", () => {
    const html = renderToStaticMarkup(
      <SliderInputRow label="Blur" max={50} min={0} onChange={noop} value={7} />
    );
    expect(html).toContain('data-slot="slider"');
    expect(html).toContain('type="number"');
    expect(html).toContain('value="7"');
  });
});

describe("toggle buttons", () => {
  test("ToggleButton is secondary when on and the off variant when off", () => {
    const on = renderToStaticMarkup(
      <ToggleButton active className="h-8" onClick={noop}>
        B
      </ToggleButton>
    );
    const off = renderToStaticMarkup(
      <ToggleButton active={false} className="h-8" onClick={noop}>
        B
      </ToggleButton>
    );
    expect(on).not.toBe(off);
    expect(on).toContain("bg-secondary");
  });

  test("PillToggle fills with the primary color when on", () => {
    const on = renderToStaticMarkup(
      <PillToggle active onClick={noop}>
        Fit
      </PillToggle>
    );
    expect(on).toContain("border-primary bg-primary text-primary-foreground");
    const off = renderToStaticMarkup(
      <PillToggle active={false} onClick={noop}>
        Fit
      </PillToggle>
    );
    expect(off).toContain("border-border bg-transparent");
  });
});

describe("color field", () => {
  test("ColorSwatch keeps the extra class between size and border", () => {
    expect(
      renderToStaticMarkup(<ColorSwatch className="shrink-0" color="#fff" />)
    ).toBe(
      '<div class="size-4 shrink-0 rounded border border-border" style="background-color:#fff"></div>'
    );
  });

  test("ColorField shows the color, or None for an empty optional color", () => {
    const set = renderToStaticMarkup(
      <ColorField onChange={noop} value="#123456" />
    );
    expect(set).toContain('<span class="truncate">#123456</span>');
    const empty = renderToStaticMarkup(
      <ColorField emptyValue="#00000000" onChange={noop} value="" />
    );
    expect(empty).toContain('<span class="truncate">None</span>');
    expect(empty).toContain("background-color:transparent");
  });
});

describe("CornerRadiusField", () => {
  test("uniform corners start linked with one slider", () => {
    const html = renderToStaticMarkup(
      <CornerRadiusField
        cornerRadius={6}
        label="Corner Radius"
        onChange={noop}
      />
    );
    expect(html).toContain(">Corner Radius</label>");
    expect(html).toContain(">6px</span>");
    expect(html).toContain('title="Unlink corners"');
    expect(html).toContain('data-slot="slider"');
  });

  test("mixed corners start unlinked with four inputs", () => {
    const html = renderToStaticMarkup(
      <CornerRadiusField cornerRadius={[1, 2, 3, 4]} onChange={noop} />
    );
    expect(html).toStartWith('<div class="space-y-2">');
    expect(html).toContain(">Mixed</span>");
    expect(html).toContain('title="Link corners"');
    expect(html.match(/type="number"/g)?.length).toBe(4);
  });
});
