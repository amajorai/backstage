import { describe, expect, test } from "bun:test";
import {
  getProvider,
  type ProviderDefinition,
} from "@/lib/ai-providers/catalog";
import { endpointReady } from "@/lib/ai-providers/sdk";
import type { ProviderEndpoints } from "@/lib/ai-providers/settings";
import { muteSounds } from "@/test-support/mute-sounds";

muteSounds();

const { ProviderKeyDialog, withEndpoint } = await import(
  "@/components/settings/provider-key-dialog"
);

const provider = (id: string) => getProvider(id) as ProviderDefinition;

const SAVED: ProviderEndpoints = {
  azure: { resourceName: "my-resource" },
  bedrock: { region: "us-east-1" },
  custom: { baseUrl: "https://example.com/v1" },
};

describe("the address field of a provider", () => {
  // Save and Test are off while the endpoint is not ready
  test("an emptied field does not keep the saved address", () => {
    for (const id of ["azure", "bedrock", "custom"]) {
      expect(endpointReady(provider(id), SAVED)).toBe(true);
      const draft = withEndpoint(provider(id), SAVED, "  ");
      expect(endpointReady(provider(id), draft)).toBe(false);
    }
  });

  test("a typed address replaces only its own", () => {
    expect(withEndpoint(provider("bedrock"), SAVED, " eu-west-1 ")).toEqual({
      ...SAVED,
      bedrock: { region: "eu-west-1" },
    });
  });
});

describe("the key dialog", () => {
  /** React drops the dialog's state, late results too, when this changes. */
  const identity = (id: string | null) =>
    ProviderKeyDialog({
      onOpenChange: () => undefined,
      open: id !== null,
      provider: id ? provider(id) : null,
    }).key;

  test("starts fresh for another provider, so no late result shows there", () => {
    const keys = ["openai", "anthropic", null].map(identity);
    expect(new Set(keys).size).toBe(3);
  });
});
