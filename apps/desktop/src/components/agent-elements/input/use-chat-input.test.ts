import { describe, expect, test } from "bun:test";
import { fitTextareaHeight } from "./use-chat-input";

function fakeTextarea(contentHeight: number) {
  return {
    scrollHeight: contentHeight,
    style: { height: "", overflowX: "", overflowY: "" },
  };
}

describe("fitTextareaHeight", () => {
  test("fits short content without a scrollbar", () => {
    const el = fakeTextarea(44);
    fitTextareaHeight(el);
    expect(el.style).toEqual({
      height: "44px",
      overflowX: "hidden",
      overflowY: "hidden",
    });
  });

  test("caps tall content at 120px and lets it scroll", () => {
    const el = fakeTextarea(300);
    fitTextareaHeight(el);
    expect(el.style.height).toBe("120px");
    expect(el.style.overflowY).toBe("auto");
  });

  test("uses a custom max height", () => {
    const el = fakeTextarea(80);
    fitTextareaHeight(el, 60);
    expect(el.style.height).toBe("60px");
    expect(el.style.overflowY).toBe("auto");
  });
});
