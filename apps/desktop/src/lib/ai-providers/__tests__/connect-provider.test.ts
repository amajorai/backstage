import { beforeEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const { setProviderKey } = await import("@/lib/ai-providers/keys");
const { connectProvider } = await import("@/lib/ai-providers/sdk");

const BOTH = {
  azure: { resourceName: "acme" },
  bedrock: { region: "eu-west-1" },
};

beforeEach(async () => {
  fake.reset();
  fake.serveSecureStorage();
  await setProviderKey("azure", "azure-test");
  await setProviderKey("bedrock", "bedrock-test");
});

describe("connecting with Azure and Bedrock both set up", () => {
  test("Bedrock gets its region, not the Azure resource name", async () => {
    expect(await connectProvider("bedrock", BOTH)).toMatchObject({
      apiKey: "bedrock-test",
      setting: "eu-west-1",
    });
  });

  test("Azure gets its resource name", async () => {
    expect(await connectProvider("azure", BOTH)).toMatchObject({
      apiKey: "azure-test",
      setting: "acme",
    });
  });
});
