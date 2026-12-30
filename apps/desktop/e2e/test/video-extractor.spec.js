import { By } from "selenium-webdriver";
import {
  buttonLabelled,
  buttonWithText,
  cleanup,
  clickOn,
  initialize,
  menuEntry,
  waitGone,
  waitVisible,
} from "./setup.js";

const HEADING = By.xpath("//h2[normalize-space(.)='Extract Video Frames']");

describe("Video Extractor Dialog", function () {
  this.timeout(180_000);

  before(async () => {
    await initialize();
  });

  after(async () => {
    await cleanup();
  });

  it("should open from the Add menu and close again", async () => {
    await clickOn(buttonLabelled("Add"));
    await clickOn(menuEntry("Extract Video Frames"));
    await waitVisible(HEADING);

    await clickOn(buttonWithText("Cancel"));
    await waitGone(HEADING);
  });
});
