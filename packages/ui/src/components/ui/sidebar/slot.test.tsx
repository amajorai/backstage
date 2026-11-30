import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SidebarGroupLabel, SidebarHeader, SidebarInset } from "./layout";
import { SidebarMenuSubButton } from "./menu";
import { createSidebarSlot } from "./slot";

describe("createSidebarSlot", () => {
  test("renders the tag with base classes, markers and caller props", () => {
    const Box = createSidebarSlot("section", "box", "p-2");
    const html = renderToStaticMarkup(
      <Box className="extra" id="b">
        hi
      </Box>
    );
    expect(html).toBe(
      '<section class="p-2 extra" data-sidebar="box" data-slot="sidebar-box" id="b">hi</section>'
    );
  });

  test("caller props override the markers", () => {
    const html = renderToStaticMarkup(<SidebarHeader data-slot="custom" />);
    expect(html).toContain('data-slot="custom"');
    expect(html).toContain('data-sidebar="header"');
  });

  test("markSidebar false leaves out data-sidebar", () => {
    const html = renderToStaticMarkup(<SidebarInset />);
    expect(html.startsWith("<main")).toBe(true);
    expect(html).toContain('data-slot="sidebar-inset"');
    expect(html).not.toContain("data-sidebar");
  });
});

describe("useSidebarRender", () => {
  test("renders the default tag with slot and sidebar markers", () => {
    const html = renderToStaticMarkup(
      <SidebarGroupLabel className="extra">Label</SidebarGroupLabel>
    );
    expect(html.startsWith("<div")).toBe(true);
    expect(html).toContain('data-slot="sidebar-group-label"');
    expect(html).toContain('data-sidebar="group-label"');
    expect(html).toContain("extra");
  });

  test("passes extra state such as size and active", () => {
    const html = renderToStaticMarkup(
      <SidebarMenuSubButton isActive size="sm" />
    );
    expect(html.startsWith("<a")).toBe(true);
    expect(html).toContain('data-size="sm"');
    expect(html).toContain("data-active");
  });
});
