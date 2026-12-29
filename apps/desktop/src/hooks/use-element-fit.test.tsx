import { describe, expect, test } from "bun:test";
import { useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useElementFit } from "./use-element-fit";

const fitFor = (width: number) => (width < 500 ? "small" : "large");

function Probe({ initialWidth }: { initialWidth: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const fit = useElementFit(ref, fitFor, initialWidth);
  return <div ref={ref}>{fit}</div>;
}

describe("useElementFit", () => {
  test("starts with the layout for the initial width", () => {
    // Effects do not run on the server, so no ResizeObserver is needed here.
    expect(renderToStaticMarkup(<Probe initialWidth={400} />)).toBe(
      "<div>small</div>"
    );
    expect(renderToStaticMarkup(<Probe initialWidth={800} />)).toBe(
      "<div>large</div>"
    );
  });
});
