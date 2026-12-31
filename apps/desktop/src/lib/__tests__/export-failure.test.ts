import { afterEach, describe, expect, test } from "bun:test";
import { toast } from "@yusufceng1z/ding-react";
import { clearExportFailure, showExportFailure } from "@/lib/export-failure";

/** The messages a person sees, without the ones that are on their way out. */
const shown = () =>
  toast
    .getState()
    .toasts.filter((t) => t.phase === "enter" || t.phase === "open")
    .map((t) => (t.description ? `${t.title}: ${t.description}` : t.title));

afterEach(() => {
  clearExportFailure();
  toast.dismiss(undefined, { immediate: true });
});

describe("the message of a failed export", () => {
  test("takes the place of its running message and stays", () => {
    const id = toast.loading("Exporting...", { duration: 0 });
    showExportFailure("Export failed", new Error("The disk is full"), id);
    expect(shown()).toEqual(["Export failed: The disk is full"]);
    expect(toast.getState().toasts.at(-1)?.duration).toBe(0);
  });

  test("goes when the next export starts, also without a running message", () => {
    showExportFailure("Export failed", "No access");
    expect(shown()).toEqual(["Export failed: No access"]);
    clearExportFailure();
    expect(shown()).toEqual([]);
  });

  test("leaves the errors of other features alone", () => {
    toast.error("Failed to save");
    showExportFailure("GIF export failed", new Error("Out of memory"));
    toast.error("The image could not be read");
    clearExportFailure();
    expect(shown()).toEqual(["Failed to save", "The image could not be read"]);
  });

  test("an export that went well is not taken away by the next one", () => {
    showExportFailure("Export failed", new Error("No access"));
    clearExportFailure();
    toast.success("Export successful");
    clearExportFailure();
    expect(shown()).toEqual(["Export successful"]);
  });
});
