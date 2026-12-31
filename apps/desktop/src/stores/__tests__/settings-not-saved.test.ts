import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { installFakeBrowser } from "@/test-support/fake-browser";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The toast library adds its CSS when it loads if a document exists, so it
// loads before the browser fakes.
const { toast } = await import("@yusufceng1z/ding-react");
const browser = installFakeBrowser();
const fake = await installFakeTauri();
const { useAppSettingsStore } = await import("@/stores/use-app-settings-store");
const { useAiSettingsStore } = await import("@/stores/use-ai-settings-store");

const blank = {
  app: useAppSettingsStore.getState(),
  ai: useAiSettingsStore.getState(),
};
const showError = toast.error;
const shown: { title: string; description?: unknown }[] = [];

beforeEach(() => {
  shown.length = 0;
  toast.error = (title: string, options?: object) => {
    shown.push({ title, ...options });
    return "toast-1";
  };
  fake.serveSecureStorage();
});

afterEach(() => {
  useAppSettingsStore.setState(blank.app, true);
  useAiSettingsStore.setState(blank.ai, true);
  fake.reset();
  browser.reset();
});

afterAll(() => {
  toast.error = showError;
});

const failSaves = () => {
  fake.storeFault = (operation) => {
    if (operation === "save") {
      throw new Error("disk full");
    }
  };
};

const ROUTE = {
  kind: "provider",
  providerId: "openai",
  modelId: "gpt-test",
} as const;

describe("a setting that cannot be saved", () => {
  test("the end of the first setup says why it does not close", async () => {
    failSaves();
    await useAppSettingsStore.getState().setOnboardingCompleted(true);
    expect(useAppSettingsStore.getState().onboardingCompleted).toBe(false);
    expect(shown).toMatchObject([
      { title: "Could not save the setting", description: "disk full" },
    ]);
  });

  test("an AI setting says that it is kept only until Backstage closes", async () => {
    await useAiSettingsStore.getState().load();
    failSaves();
    await useAiSettingsStore.getState().setTextRoute(ROUTE);
    expect(useAiSettingsStore.getState().settings.routing.text).toEqual(ROUTE);
    expect(shown).toMatchObject([
      {
        title: "Could not save the AI settings",
        description:
          "Your change works until you close Backstage. Try again to keep it.",
      },
    ]);
  });

  test("saved settings show no message", async () => {
    await useAppSettingsStore.getState().setPersistTabs(true);
    await useAiSettingsStore.getState().setTextRoute(ROUTE);
    expect(shown).toEqual([]);
  });
});
