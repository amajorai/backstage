import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { muteSounds } from "@/test-support/mute-sounds";

muteSounds();

const { AppErrorBoundary, AppErrorPage } = await import(
  "@/components/app-error-boundary"
);

const noop = () => undefined;

test("the error page shows the error id and the ways on", () => {
  const html = renderToStaticMarkup(
    <AppErrorPage errorId="abcd1234" onRetry={noop} />
  );
  expect(html).toContain('role="alert"');
  expect(html).toContain("abcd1234");
  for (const label of ["Try again", "Reload Backstage", "Report a problem"]) {
    expect(html).toContain(label);
  }
  // The window has no other bar to move it by.
  expect(html).toContain("data-tauri-drag-region");
});

test("no error id is shown when there is none", () => {
  const html = renderToStaticMarkup(
    <AppErrorPage errorId={null} onRetry={noop} />
  );
  expect(html).not.toContain("Error ID");
});

test("the app is drawn as it is while nothing fails", () => {
  expect(
    renderToStaticMarkup(
      <AppErrorBoundary>
        <p>The app</p>
      </AppErrorBoundary>
    )
  ).toBe("<p>The app</p>");
});
