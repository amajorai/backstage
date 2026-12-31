import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { findElement, renderOnce } from "@/test-support/element-tree";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { muteSounds } from "@/test-support/mute-sounds";

muteSounds();
const fake = await installFakeTauri();
const { toast } = await import("@yusufceng1z/ding-react");
const { HfTokenRow, removeSavedToken } = await import(
  "@/components/settings/hf-token-row"
);

const real = { error: toast.error, success: toast.success };
const shown: string[] = [];

beforeAll(() => {
  const show = (title: string) => {
    shown.push(title);
    return "toast-1";
  };
  toast.error = show;
  toast.success = show;
});

beforeEach(() => {
  fake.reset();
  shown.length = 0;
});

afterAll(() => {
  toast.error = real.error;
  toast.success = real.success;
});

describe("the Hugging Face token in Settings", () => {
  test("Enter in the empty field leaves the saved token alone", async () => {
    fake.commands.set("hf_token_remove", () => null);
    const row = renderOnce(() => HfTokenRow());
    const field = findElement(row, (props) => props.type === "password");
    const onKeyDown = field?.props.onKeyDown as (event: object) => void;
    onKeyDown({
      key: "Enter",
      nativeEvent: { isComposing: false, keyCode: 13 },
    });
    // The rest of a save would run in promise callbacks
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.calls).toEqual([]);
    expect(shown).toEqual([]);
  });

  test("a token that cannot be removed is told and stays saved", async () => {
    fake.commands.set("hf_token_remove", () => {
      throw new Error("keychain locked");
    });
    expect(await removeSavedToken()).toBe(false);
    expect(shown).toEqual(["Could not remove the token"]);
  });

  test("a removed token is told too", async () => {
    fake.commands.set("hf_token_remove", () => null);
    expect(await removeSavedToken()).toBe(true);
    expect(shown).toEqual(["Token removed"]);
  });
});
