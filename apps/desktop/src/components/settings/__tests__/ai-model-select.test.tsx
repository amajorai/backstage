import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { muteSounds } from "@/test-support/mute-sounds";

muteSounds();

const { ModelSelect } = await import("@/components/settings/ai-model-select");

const TEXT_BOX = 'aria-label="Model or deployment name"';
const REFRESH = 'aria-label="Refresh model list"';

/** The model field in a new session, before any list was read. */
const render = (providerId: string, value: string): string =>
  renderToStaticMarkup(
    <ModelSelect
      capability="text"
      onChange={() => undefined}
      providerId={providerId}
      value={value}
    />
  );

describe("the model field of a provider without a list", () => {
  test("a saved Azure deployment name can still be changed", () => {
    const html = render("azure", "my-deployment");
    expect(html).toContain(TEXT_BOX);
    expect(html).toContain('value="my-deployment"');
    // Azure has no list to read.
    expect(html).not.toContain(REFRESH);
  });

  test("so can a saved Ollama or custom model, with a button to read the list", () => {
    for (const id of ["ollama", "lmstudio", "custom"]) {
      const html = render(id, "my-model");
      expect(html).toContain(TEXT_BOX);
      expect(html).toContain('value="my-model"');
      expect(html).toContain(REFRESH);
    }
  });

  test("a provider with known models keeps its list", () => {
    const html = render("bedrock", "us.amazon.nova-pro-v1:0");
    expect(html).not.toContain(TEXT_BOX);
    expect(html).toContain("Amazon Nova Pro");
    expect(html).toContain(REFRESH);
  });
});
