import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { VideoProblem } from "@/components/shared/video-problem";

test("a video problem is an alert with what is wrong and why", () => {
  const html = renderToStaticMarkup(
    <VideoProblem
      className="aspect-video"
      detail="This video format cannot be played here."
      title="This video cannot be played"
    />
  );
  expect(html).toContain('role="alert"');
  expect(html).toContain("aspect-video");
  expect(html).toContain("This video cannot be played");
  expect(html).toContain("This video format cannot be played here.");
});
