import { describe, expect, test } from "bun:test";
import { DialogContainerContext } from "@repo/ui/dialog-container";
import { useContext } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WindowDialogs } from "@/components/shared/window-dialogs";

const Place = () => (
  <p>{useContext(DialogContainerContext) ? "in the window" : "in the page"}</p>
);

describe("WindowDialogs", () => {
  test("gives its dialogs a place of their own, outside every page", () => {
    expect(renderToStaticMarkup(<Place />)).toBe("<p>in the page</p>");
    expect(
      renderToStaticMarkup(
        <WindowDialogs>
          <Place />
        </WindowDialogs>
      )
    ).toBe('<div data-dialog-container="window"></div><p>in the window</p>');
  });
});
