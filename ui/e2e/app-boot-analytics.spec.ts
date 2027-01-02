/**
 * App boot must not wait on the Umami tracker. A deferred parser script for
 * www.opendpe.net/umami/script.js sits before the app module: if that request
 * hangs, deferred/module execution never starts, React never replaces the
 * prerendered home page, and Playwright's default waitUntil:"load" times out.
 */
import { expect, test } from "@playwright/test";

const UMAMI = "https://www.opendpe.net/umami/script.js";

test("Document tab mounts even if the Umami tracker request hangs", async ({ page }) => {
  await page.route(UMAMI, () => new Promise(() => {}));
  await page.goto("/#document", { timeout: 15_000 });
  await expect(page.getByTestId("doc-drop")).toBeVisible();
  await expect(page.locator('[data-prerender="home"]')).toHaveCount(0);
});

test("home app mounts even if the Umami tracker request hangs", async ({ page }) => {
  await page.route(UMAMI, () => new Promise(() => {}));
  await page.goto("/", { timeout: 15_000 });
  await expect(page.getByTestId("dropzone")).toBeVisible();
  await expect(page.locator('[data-prerender="home"]')).toHaveCount(0);
});
