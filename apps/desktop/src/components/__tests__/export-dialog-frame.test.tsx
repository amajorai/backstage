import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  Credenza,
  CredenzaContent,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import type { ReactElement, ReactNode } from "react";
import { ExportDialogFrame } from "../export-dialog-frame";

type Element = ReactElement<{
  children?: ReactNode;
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  "data-slot"?: string;
}>;

const childrenOf = (element: Element): Element[] =>
  ([] as ReactNode[])
    .concat(element.props.children)
    .filter((c): c is Element => typeof c === "object" && c !== null);

const frame = (onClose = () => undefined): Element =>
  ExportDialogFrame({
    children: <p>options</p>,
    footer: <button type="button">Export</button>,
    onClose,
    title: "Export Image",
  }) as Element;

describe("Export dialog frame", () => {
  test("is the app's Credenza, so Select menus open above it", () => {
    const root = frame();
    expect(root.type).toBe(Credenza);
    expect(root.props.open).toBe(true);
    const [content] = childrenOf(root);
    expect(content.type).toBe(CredenzaContent);
    const [header, body, footer] = childrenOf(content);
    expect(header.type).toBe(CredenzaHeader);
    expect(childrenOf(header)[0].type).toBe(CredenzaTitle);
    expect(childrenOf(header)[0].props.children).toBe("Export Image");
    expect(footer.type).toBe(CredenzaFooter);
    expect(body.props["data-slot"]).toBe("export-dialog-body");
  });

  test("closing the Credenza (Escape, backdrop, close button) calls onClose", () => {
    let closed = 0;
    const root = frame(() => {
      closed++;
    });
    root.props.onOpenChange?.(true);
    expect(closed).toBe(0);
    root.props.onOpenChange?.(false);
    expect(closed).toBe(1);
  });

  test("the options scroll inside a dialog no taller than the window", () => {
    const [content] = childrenOf(frame());
    expect(content.props.className).toContain("max-h-[calc(100%-2rem)]");
    expect(content.props.className).toContain("flex-col");
    const body = childrenOf(content)[1];
    expect(body.props.className).toContain("overflow-y-auto");
    expect(body.props.className).toContain("min-h-0");
  });

  test("the Export dialog no longer draws its own z-[1100] overlay", () => {
    const source = readFileSync(
      new URL("../ExportDialog.tsx", import.meta.url),
      "utf8"
    );
    expect(source).toContain("<ExportDialogFrame");
    expect(source).not.toContain("z-[1100]");
  });
});
