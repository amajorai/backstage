import { describe, expect, test } from "bun:test";
import { ARRANGE_MENU_ACTIONS } from "@/components/editor/layer-menu-actions";
import {
  groupLayer,
  pageBackground,
  rectLayer,
  storeWithLayers,
} from "@/test-support/editor-layers";

const card = () =>
  storeWithLayers([
    pageBackground(1280, 720),
    groupLayer("card"),
    rectLayer("card-bg", { groupId: "card" }),
    rectLayer("badge", { groupId: "card" }),
    rectLayer("title", { groupId: "card" }),
    rectLayer("sticker"),
  ]);

const runMenu = (
  store: ReturnType<typeof card>,
  label: string,
  layerId: string
) => {
  const action = ARRANGE_MENU_ACTIONS.find((a) => a.label === label);
  if (!action) {
    throw new Error(`no menu action ${label}`);
  }
  action.run(store.getState(), layerId);
};

const stack = (store: ReturnType<typeof card>) =>
  store.getState().layers.map((l) => `${l.id}${l.groupId ? `@${l.groupId}` : ""}`);

describe("canvas menu arrange actions (B9)", () => {
  test("Bring to Front on a group child keeps it in its group, on top of it", () => {
    const store = card();
    runMenu(store, "Bring to Front", "card-bg");
    expect(stack(store)).toEqual([
      "bg",
      "card",
      "badge@card",
      "title@card",
      "card-bg@card",
      "sticker",
    ]);
    expect(store.getState().historyPast.at(-1)?.label).toBe("Bring to Front");
  });

  test("Send to Back on a group child keeps it in its group, under its siblings", () => {
    const store = card();
    runMenu(store, "Send to Back", "title");
    expect(stack(store)).toEqual([
      "bg",
      "card",
      "title@card",
      "card-bg@card",
      "badge@card",
      "sticker",
    ]);
  });

  test("Bring to Front on a group header moves the whole group", () => {
    const store = card();
    runMenu(store, "Bring to Front", "card");
    expect(stack(store)).toEqual([
      "bg",
      "sticker",
      "card",
      "card-bg@card",
      "badge@card",
      "title@card",
    ]);
  });

  test("Move Forward and Move Backward step among siblings", () => {
    const store = card();
    runMenu(store, "Move Forward", "card-bg");
    expect(stack(store).slice(2, 5)).toEqual([
      "badge@card",
      "card-bg@card",
      "title@card",
    ]);
    runMenu(store, "Move Backward", "card-bg");
    expect(stack(store).slice(2, 5)).toEqual([
      "card-bg@card",
      "badge@card",
      "title@card",
    ]);
  });

  test("Bring to Front on the top child is no step at all", () => {
    const store = card();
    runMenu(store, "Bring to Front", "title");
    expect(store.getState().historyPast).toHaveLength(0);
  });

  test("the menu lists the four steps in order", () => {
    expect(ARRANGE_MENU_ACTIONS.map((a) => a.label)).toEqual([
      "Bring to Front",
      "Move Forward",
      "Move Backward",
      "Send to Back",
    ]);
  });
});
