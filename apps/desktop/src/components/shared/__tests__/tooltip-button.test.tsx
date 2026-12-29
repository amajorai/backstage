import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { muteSounds } from "@/test-support/mute-sounds";

const noop = () => undefined;

muteSounds();

const { TooltipButton } = await import("../TooltipButton");

describe("TooltipButton", () => {
  test("regression: an icon button is named after its tooltip", () => {
    const html = renderToStaticMarkup(
      <TooltipButton onClick={noop} size="icon-sm" tooltip="Show folder badges">
        <svg />
      </TooltipButton>
    );
    expect(html).toContain('aria-label="Show folder badges"');
  });

  test("a name of its own wins over the tooltip", () => {
    const html = renderToStaticMarkup(
      <TooltipButton
        aria-label="Archive"
        onClick={noop}
        size="icon-sm"
        tooltip="Archive (A)"
      >
        <svg />
      </TooltipButton>
    );
    expect(html).toContain('aria-label="Archive"');
    expect(html).not.toContain('aria-label="Archive (A)"');
  });

  test("a button with words keeps them as its name", () => {
    const html = renderToStaticMarkup(
      <TooltipButton onClick={noop} size="sm" tooltip="Pick some projects">
        Select
      </TooltipButton>
    );
    expect(html).not.toContain("aria-label");
  });
});
