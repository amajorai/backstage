import { By } from "selenium-webdriver";
import {
  buttonLabelled,
  buttonWithText,
  cleanup,
  clickOn,
  closeProject,
  createProject,
  initialize,
  PROJECT_CARD,
  waitGone,
  waitVisible,
} from "./setup.js";

const TRASHED_CARD = By.css("[data-trash-id]");
const EMPTY_TRASH = By.xpath("//*[normalize-space(text())='Trash is empty']");

/** The button of the open question, not the toolbar button with the same name. */
const confirmButton = (label) =>
  By.xpath(
    `//*[@role='alertdialog' or @role='dialog']//button[normalize-space(.)='${label}']`
  );

describe("Trash Page", function () {
  this.timeout(180_000);

  before(async () => {
    await initialize();
  });

  after(async () => {
    await cleanup();
  });

  it("should move a project from the gallery to the trash", async () => {
    await createProject();
    await closeProject();

    await clickOn(buttonWithText("Select"));
    await clickOn(PROJECT_CARD);
    await clickOn(buttonLabelled("Move to Trash"));
    await clickOn(confirmButton("Move to Trash"));
    await waitGone(confirmButton("Move to Trash"));

    await clickOn(buttonLabelled("Trash"));
    await waitVisible(TRASHED_CARD);
  });

  it("should toggle selection mode", async () => {
    await clickOn(buttonLabelled("Enter Selection Mode"));
    await clickOn(buttonLabelled("Clear Selection"));
    await waitVisible(buttonLabelled("Enter Selection Mode"));
  });

  it("should restore everything and show that the trash is empty", async () => {
    await clickOn(buttonWithText("Restore All"));
    await clickOn(confirmButton("Restore All"));
    await waitVisible(EMPTY_TRASH);
    await waitGone(TRASHED_CARD);
  });

  it("should go back to the gallery with the restored project", async () => {
    await clickOn(buttonLabelled("Back to Gallery"));
    await waitGone(buttonLabelled("Back to Gallery"));
    await waitVisible(PROJECT_CARD);
  });
});
