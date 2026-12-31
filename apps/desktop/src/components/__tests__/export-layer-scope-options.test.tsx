import { describe, expect, test } from "bun:test";
import { RadioGroup } from "@repo/ui/radio-group";
import {
  Children,
  type ComponentProps,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { group, rect } from "@/lib/__tests__/layer-fixtures";
import type { LayerScope } from "@/lib/export-options";
import type { Layer, ShapeLayer } from "@/stores/use-editor-store";
import { ExportLayerScopeOptions } from "../export-layer-scope-options";

type Props = ComponentProps<typeof ExportLayerScopeOptions>;

const box = (id: string, extra: Partial<ShapeLayer> = {}) =>
  rect(id, 0, 0, 10, 10, extra);

const layers = [
  box("Old sky", { visible: false }),
  group("Card"),
  box("Photo", { groupId: "Card" }),
  box("Title"),
];

const noop = () => undefined;

const options = (shown: Layer[], over: Partial<Props> = {}): Props => ({
  layers: shown,
  onScopeChange: noop,
  onSelectedIndexChange: noop,
  onSelectedIndicesChange: noop,
  scope: "composite",
  selectedIndex: 0,
  selectedIndices: new Set(),
  ...over,
});

/** Chooses All layers, Single or Pick layers at the top of the card. */
const choose = (scope: LayerScope, props: Props) => {
  const card = ExportLayerScopeOptions(props) as ReactElement<{
    children: ReactNode;
  }>;
  const radios = Children.toArray(card.props.children).find(
    (child) => isValidElement(child) && child.type === RadioGroup
  ) as ReactElement<{ onValueChange: (value: string) => void }>;
  radios.props.onValueChange(scope);
};

describe("Layer Export card", () => {
  test("Pick layers lists the layers that show, no hidden ones or group rows", () => {
    const html = renderToStaticMarkup(
      <ExportLayerScopeOptions {...options(layers, { scope: "select" })} />
    );
    expect(html).toContain("Photo");
    expect(html).toContain("Title");
    expect(html).not.toContain("Old sky");
    expect(html).not.toContain("Card");
  });

  test("Pick layers starts with the listed layers only", () => {
    const picked: number[] = [];
    choose(
      "select",
      options(layers, {
        onSelectedIndicesChange: (next) => {
          picked.push(...next);
        },
      })
    );
    expect(picked).toEqual([2, 3]);
  });

  test("Single moves off a layer that draws nothing or is on another page", () => {
    const chosen: number[] = [];
    for (const selectedIndex of [0, 9, 3]) {
      choose(
        "single",
        options(layers, {
          onSelectedIndexChange: (i) => {
            chosen.push(i);
          },
          selectedIndex,
        })
      );
    }
    // Index 3 draws something, so it stays
    expect(chosen).toEqual([1, 1]);
  });

  test("one layer that shows leaves nothing to choose", () => {
    const shown = [box("Old sky", { visible: false }), box("Title")];
    expect(ExportLayerScopeOptions(options(shown))).toBeNull();
  });
});
