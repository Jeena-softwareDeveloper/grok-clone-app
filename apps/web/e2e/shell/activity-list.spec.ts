import { expect, test } from "@playwright/test";
import { captureScreenshot, completeOnboarding, signup } from "../helpers/helpers";

test("sidebar shows the chats without a Recent filter", async ({ page }, testInfo) => {
  await signup(page, `activity-${Date.now()}@rakazo.test`, "password12", "Activity");
  await completeOnboarding(page);

  const aside = page.locator("aside").first();
  await expect(aside.getByTestId("sidebar-search-trigger")).toBeVisible();
  await expect(aside.getByTestId("create-menu-trigger")).toBeVisible();
  await expect(aside.getByRole("button", { name: "Activity", exact: true })).toHaveCount(0);
  await expect(aside.getByText("Recent", { exact: true })).toHaveCount(0);
  await expect(aside.locator("[data-sidebar-group]").getByText("Jeenu").first()).toBeVisible();
  await captureScreenshot(page, testInfo, "57-sidebar-chats");
});
