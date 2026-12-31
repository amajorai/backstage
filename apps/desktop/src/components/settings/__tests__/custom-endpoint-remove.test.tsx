import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  getProvider,
  type ProviderDefinition,
} from "@/lib/ai-providers/catalog";
import { findElement, renderOnce } from "@/test-support/element-tree";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { muteSounds } from "@/test-support/mute-sounds";
import { until } from "@/test-support/until";

muteSounds();
const fake = await installFakeTauri();
const { toast } = await import("@yusufceng1z/ding-react");
const { useAiSettingsStore } = await import("@/stores/use-ai-settings-store");
const { ProviderRow } = await import("@/components/settings/ai-provider-row");

const FORGET = "provider_http_forget_custom_endpoint";
const KEY_NAME = "ai_provider_key_custom";
const ENDPOINT = { baseUrl: "https://example.com/v1" };

const custom = getProvider("custom") as ProviderDefinition;
const blank = useAiSettingsStore.getState();
const real = { error: toast.error, success: toast.success };
const shown: string[] = [];

const savedEndpoint = () =>
  useAiSettingsStore.getState().settings.endpoints.custom;

/** Clicks the row's Remove button and waits for its message. */
const remove = async () => {
  const row = renderOnce(() =>
    ProviderRow({
      onConnect: () => undefined,
      provider: custom,
      status: "connected",
    })
  );
  const button = findElement(
    row,
    (props) => props["aria-label"] === "Remove Custom endpoint"
  );
  if (!button) {
    throw new Error("The row has no Remove button");
  }
  (button.props.onClick as () => void)();
  await until(() => shown.length > 0, "a message after Remove");
};

beforeAll(() => {
  const show = (title: string) => {
    shown.push(title);
    return "toast-1";
  };
  toast.error = show;
  toast.success = show;
});

beforeEach(async () => {
  shown.length = 0;
  fake.serveSecureStorage();
  fake.secureStorage.set(KEY_NAME, "test");
  await useAiSettingsStore.getState().setEndpoints({ custom: ENDPOINT });
});

afterEach(() => {
  useAiSettingsStore.setState(blank, true);
  fake.reset();
});

afterAll(() => {
  toast.error = real.error;
  toast.success = real.success;
});

describe("removing the custom endpoint", () => {
  test("forgets its key, its permission and its address", async () => {
    fake.commands.set(FORGET, () => null);
    await remove();
    expect(shown).toEqual(["Custom endpoint removed"]);
    expect(fake.secureStorage.has(KEY_NAME)).toBe(false);
    expect(fake.calls.some(({ command }) => command === FORGET)).toBe(true);
    expect(savedEndpoint()).toBeUndefined();
    expect(useAiSettingsStore.getState().isReady("custom")).toBe(false);
  });

  test("keeps the address when the permission cannot be withdrawn", async () => {
    fake.commands.set(FORGET, () => {
      throw new Error("keychain locked");
    });
    await remove();
    expect(shown).toEqual(["Could not remove the Custom endpoint"]);
    expect(savedEndpoint()).toEqual(ENDPOINT);
  });
});
