import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { VerifyEmailCard } from "./verify-email-card";

const card = (spent: boolean) =>
  renderToStaticMarkup(
    <VerifyEmailCard email="sam@example.com" spent={spent}>
      <button type="button">Sign out</button>
    </VerifyEmailCard>
  );

test("an account that is not confirmed can always ask for a new link", () => {
  for (const html of [card(false), card(true)]) {
    expect(html).toContain("Send a new link</button>");
    expect(html).toContain("Sign out</button>");
  }
  expect(card(false)).toContain("Check your inbox first.");
  expect(card(true)).toContain("That link no longer works.");
});
