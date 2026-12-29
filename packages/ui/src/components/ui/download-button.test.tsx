import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DownloadButton } from "./download-button";

const HREF = "https://example.com/app.exe";

test("it is a real link before any script runs", () => {
  const html = renderToStaticMarkup(
    <DownloadButton className="site-look" download href={HREF}>
      Download for Windows
    </DownloadButton>
  );
  expect(html).toStartWith("<a ");
  expect(html).toContain(`href="${HREF}"`);
  expect(html).toContain('download=""');
  expect(html).toContain('class="site-look"');
  expect(html).toContain('data-state="ready"');
});

test("the started text is there for its width only, not in the name", () => {
  const html = renderToStaticMarkup(
    <DownloadButton href={HREF}>Download the kit</DownloadButton>
  );
  expect(html).toContain('<span data-shown="">Download the kit</span>');
  expect(html).toContain('<span aria-hidden="true">Download started</span>');
  expect(html).toContain('<output data-slot="download-status"></output>');
});

test("a detail takes the started text, and the label stays", () => {
  const html = renderToStaticMarkup(
    <DownloadButton detail="8.2 MB" href={HREF}>
      MSI package
    </DownloadButton>
  );
  expect(html).toContain('<span data-shown="">8.2 MB</span>');
  expect(html).toContain('<span aria-hidden="true">Started</span>');
  expect(html).not.toContain("Download started");
});

test("a small button can show its state with the icon alone", () => {
  const html = renderToStaticMarkup(
    <DownloadButton href={HREF} startedLabel={null}>
      PNG
    </DownloadButton>
  );
  expect(html).not.toContain("tarted");
});

test("the help is a plain link to the same file, hidden until a start", () => {
  const html = renderToStaticMarkup(
    <DownloadButton href={HREF} note="Installer (.exe), 8.2 MB">
      Download for Windows
    </DownloadButton>
  );
  expect(html).toContain('<span data-shown="">Installer (.exe), 8.2 MB</span>');
  expect(html).toContain(
    `<span aria-hidden="true">Download did not start? <a href="${HREF}">Try again</a></span>`
  );
});

test("offline, it stops the click before any other script hears it", () => {
  const drawn: ReturnType<typeof DownloadButton>[] = [];
  function Probe() {
    const button = DownloadButton({ children: "Kit", href: HREF });
    drawn.push(button);
    return button;
  }
  renderToStaticMarkup(<Probe />);
  const [link] = drawn[0]?.props.children ?? [];
  // A handler on the way up can come after the visit counter's, which by then
  // has already sent the browser to the file.
  expect(link.props.onClick).toBeUndefined();

  const before = Object.getOwnPropertyDescriptor(navigator, "onLine");
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: false,
  });
  let stopped = false;
  link.props.onClickCapture({
    button: 0,
    preventDefault: () => {
      stopped = true;
    },
  });
  if (before) {
    Object.defineProperty(navigator, "onLine", before);
  } else {
    Reflect.deleteProperty(navigator, "onLine");
  }
  expect(stopped).toBe(true);
});

test("it never claims progress", () => {
  const html = renderToStaticMarkup(
    <DownloadButton detail="8.2 MB" href={HREF} note="For Windows">
      Installer
    </DownloadButton>
  );
  expect(html).not.toContain("%");
  expect(html).not.toContain("progress");
});
