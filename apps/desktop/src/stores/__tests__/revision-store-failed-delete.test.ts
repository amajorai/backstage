// A deletion of revisions that fails, or stops halfway: the caller hears of it
// and the list and the size show what is still on the disk.
import {
  afterAll,
  afterEach,
  describe,
  expect,
  setSystemTime,
  test,
} from "bun:test";
import type { Page } from "@/stores/use-editor-store";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { APP_DATA_DIR } from "@/test-support/fake-tauri-state";

// The real toasts are not shown here, only written down.
const { toast } = await import("@yusufceng1z/ding-react");
const { error, success } = toast;
const messages: string[] = [];
Object.assign(toast, {
  error: (title: string, options?: { description?: unknown }) => {
    messages.push(`${title}: ${options?.description}`);
    return "toast-1";
  },
  success: (title: string) => {
    messages.push(title);
    return "toast-1";
  },
});
afterAll(() => {
  Object.assign(toast, { error, success });
});

const fake = await installFakeTauri();
const { useRevisionStore } = await import("@/stores/use-revision-store");
const { purgeRevisionHistory, readRevisionSize } = await import(
  "@/components/settings/revision-history"
);
const { closeDb } = await import("@/lib/db");

const REVISIONS = `${APP_DATA_DIR}/revisions`;
const initial = useRevisionStore.getState();
const store = () => useRevisionStore.getState();
const names = () =>
  store()
    .revisions.map((r) => r.name)
    .sort();
const fileOf = (name: string) => {
  const rev = store().revisions.find((r) => r.name === name);
  return `${REVISIONS}/${rev?.projectId}/${rev?.id}.json`;
};

let clock = 1_000_000;
/** Saves a revision, each one a second later than the one before. */
const create = async (projectId: string, name: string) => {
  clock += 1000;
  setSystemTime(new Date(clock));
  const pages = [{ id: name }] as unknown as Page[];
  await store().createRevision(
    projectId,
    { canvasHeight: 720, canvasWidth: 1280, pages },
    name
  );
};

/** Every removal fails; the files in `first` are gone by then. */
const failRemoving = (first: string[] = []) => {
  fake.fsFault = (operation) => {
    if (operation === "remove") {
      for (const path of first) {
        fake.files.delete(path);
      }
      throw new Error("Access is denied");
    }
  };
};
const failDeletingRows = () => {
  fake.sqlFault = (query) => {
    if (query.startsWith("DELETE FROM project_revisions")) {
      throw new Error("database is locked");
    }
  };
};

afterEach(async () => {
  messages.length = 0;
  useRevisionStore.setState(initial, true);
  await closeDb();
  fake.reset();
  setSystemTime();
});

describe("a failed deletion of revisions", () => {
  test("one revision: throws and stays listed", async () => {
    await create("p1", "A");
    const id = store().revisions[0]?.id ?? "";
    failRemoving();
    await expect(store().deleteRevision(id, "p1")).rejects.toThrow(
      "Access is denied"
    );
    expect(names()).toEqual(["A"]);
    await store().loadRevisions("p1");
    expect(names()).toEqual(["A"]);
  });

  test("one project that stops halfway: lists only what is left", async () => {
    await create("p1", "A");
    await create("p1", "B");
    await create("p2", "C");
    failRemoving([fileOf("A")]);
    await expect(store().purgeProjectRevisions("p1")).rejects.toThrow(
      "Access is denied"
    );
    expect(names()).toEqual(["B", "C"]);
    // The row of A is still in the database, but A cannot be restored.
    await store().loadRevisions("p1");
    expect(names()).toEqual(["B", "C"]);
  });

  test("rows that cannot be deleted: throws, and the deleted files are not listed", async () => {
    await create("p1", "A");
    failDeletingRows();
    await expect(store().purgeAllRevisions()).rejects.toThrow(
      "database is locked"
    );
    expect(names()).toEqual([]);
    await store().loadRevisions("p1");
    expect(names()).toEqual([]);
  });

  test("an old revision that cannot be cleaned up does not stop a save", async () => {
    for (let i = 0; i < 10; i++) {
      await create("p1", `v${i}`);
    }
    failRemoving();
    await create("p1", "new");
    expect(names()).toContain("new");
    expect(store().revisions).toHaveLength(11);

    // The next save cleans up what was left.
    fake.fsFault = null;
    await create("p1", "newer");
    expect(names()).toContain("newer");
    expect(names()).not.toContain("v0");
    expect(store().revisions).toHaveLength(10);
  });
});

describe("purging the history in the settings", () => {
  test("says that it worked and answers an empty size", async () => {
    await create("p1", "A");
    expect(await purgeRevisionHistory()).toBe(0);
    expect(messages).toEqual(["All revision history deleted"]);
  });

  test("a purge that stops halfway shows the error and the size that is left", async () => {
    await create("p1", "A");
    await create("p2", "B");
    const left = fake.files.get(fileOf("B"))?.byteLength ?? 0;
    expect(left).toBeGreaterThan(0);
    failRemoving([fileOf("A")]);

    expect(await purgeRevisionHistory()).toBe(left);
    expect(messages).toEqual([
      "Failed to purge revision history: Access is denied",
    ]);
    expect(names()).toEqual(["B"]);
  });

  test("a size that cannot be read is not shown as empty", async () => {
    await create("p1", "A");
    fake.fsFault = (operation) => {
      if (operation === "size") {
        throw new Error("Access is denied");
      }
    };
    expect(await readRevisionSize()).toBe("unknown");
  });
});
