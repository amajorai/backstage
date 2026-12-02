import { describe, expect, test } from "bun:test";
import { bulkActionTitle } from "@/components/gallery/bulk-action-titles";

describe("bulkActionTitle", () => {
  test("regression: one selected project is one item, not 1 items", () => {
    expect(bulkActionTitle.duplicated(1)).toBe("Duplicated 1 item");
    expect(bulkActionTitle.trashed(1)).toBe("Moved 1 item to trash");
    expect(bulkActionTitle.archived(1)).toBe("Archived 1 item");
    expect(bulkActionTitle.queuedBackgroundRemoval(1)).toBe(
      "Added 1 item to processing queue"
    );
    expect(bulkActionTitle.queuedColorBackground(1)).toBe(
      "Added 1 item to color background queue"
    );
    expect(bulkActionTitle.queuedRename(1)).toBe(
      "Added 1 item to rename queue"
    );
  });

  test("several projects stay plural", () => {
    expect(bulkActionTitle.duplicated(3)).toBe("Duplicated 3 items");
    expect(bulkActionTitle.trashed(2)).toBe("Moved 2 items to trash");
    expect(bulkActionTitle.queuedRename(12)).toBe(
      "Added 12 items to rename queue"
    );
  });
});
