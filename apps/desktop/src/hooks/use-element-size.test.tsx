import { describe, expect, test } from "bun:test";
import { useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useElementSize } from "./use-element-size";

function Probe() {
  const ref = useRef<HTMLDivElement>(null);
  const { width, height } = useElementSize(ref, { width: 800, height: 600 });
  return (
    <div ref={ref}>
      {width}x{height}
    </div>
  );
}

describe("useElementSize", () => {
  test("starts at the initial size before any measurement", () => {
    // Effects do not run on the server, so no ResizeObserver is needed here.
    expect(renderToStaticMarkup(<Probe />)).toBe("<div>800x600</div>");
  });
});
