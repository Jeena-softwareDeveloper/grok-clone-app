import { expect, test } from "@playwright/test";
import { captureScreenshot, completeOnboarding, signup } from "../helpers/helpers";

test("Activity can find a failure before the same chat's latest success", async ({
  page,
}, testInfo) => {
  await signup(page, `activity-status-${Date.now()}@rakazo.test`, "password12", "Activity");
  await completeOnboarding(page);
  const composer = page.getByPlaceholder("Message Chief");
  const send = page.getByRole("button", { name: "Send", exact: true });
  const earlier = "Which checks could fail this run?";
  const later = "Summarize the launch notes";
  await composer.fill(earlier);
  await send.click();
  await expect(page.getByTestId("composer-error")).toBeVisible();
  await page.getByTestId("composer-error-dismiss").click();
  await composer.fill(later);
  await send.click();

  const aside = page.locator("aside").first();
  await expect(aside.getByText("Recent", { exact: true })).toHaveCount(0);
  await expect(aside.getByRole("button", { name: "Activity", exact: true })).toHaveCount(0);
  await expect(aside.locator("[data-sidebar-group]").getByText("Chief").first()).toBeVisible();
  await expect(page.getByTestId("transcript").getByText(later, { exact: true })).toBeVisible();
  await captureScreenshot(page, testInfo, "61c-activity-older-failure");
});
