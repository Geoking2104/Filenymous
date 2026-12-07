/**
 * E2E: Safety UX (FR-05) — fingerprint on both sides, two-channel password,
 * copy warning, sensitive-file hint, one-time secret preview badge.
 * Local p2p-signal relay (in-memory store), no external network.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 22789 + Math.floor(Math.random() * 1000);
const SIGNAL = `ws://127.0.0.1:${PORT}`;
const API = `http://127.0.0.1:${PORT}`;
let relay: ChildProcess;

test.beforeAll(async () => {
  relay = spawn(process.execPath, [resolve(here, "../../p2p-signal/server.js")], {
    env: { ...process.env, PORT: String(PORT), STUN_URLS: "", REDIS_URL: "", VAULT_CREATE_PER_MIN: "1000", VAULT_READ_PER_MIN: "1000" },
    stdio: "pipe",
  });
  await new Promise<void>((ok, ko) => {
    const t = setTimeout(() => ko(new Error("relay did not start")), 10_000);
    relay.stdout!.on("data", (d) => {
      if (String(d).includes("listening")) {
        clearTimeout(t);
        ok();
      }
    });
  });
});

test.afterAll(() => relay?.kill());

async function newPage(browser: Browser, { downloads = false } = {}): Promise<Page> {
  const ctx = await browser.newContext({ acceptDownloads: downloads });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await ctx.newPage();
  await page.addInitScript(
    ([signal, api]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__FILENYMOUS_SIGNAL_URL__ = signal;
      w.__FILENYMOUS_VAULT_URL__ = api;
      delete w.showSaveFilePicker;
      delete w.showDirectoryPicker;
    },
    [SIGNAL, API] as const,
  );
  return page;
}

const local = (link: string) => link.replace(/^https?:\/\/[^/]+/, "");

test("sensitive name hint, two-channel password, copy warning, matching fingerprints", async ({ browser }) => {
  const sender = await newPage(browser);
  await sender.goto("/");
  await sender.locator('input[type="file"]').first().setInputFiles({ name: "passeport_scan.pdf", mimeType: "application/pdf", buffer: randomBytes(90 * 1024) });
  await expect(sender.getByTestId("sensitive-hint")).toContainText("Ce fichier semble sensible");
  await expect(sender.getByTestId("sensitive-hint")).toContainText("passeport_scan.pdf");
  await sender.getByTestId("send-password").fill("correct horse");
  await sender.getByRole("button", { name: /^(Démarrer|Start)$/ }).click();

  await expect(sender.getByTestId("p2p-send-status")).toHaveAttribute("data-status", "waiting", { timeout: 15_000 });
  // Two separate copy actions, no combined one, and the two-channel advice.
  await expect(sender.getByTestId("copy-link")).toHaveText("Copier le lien");
  await expect(sender.getByTestId("copy-password")).toContainText("Copier le mot de passe");
  await expect(sender.getByTestId("two-channel-hint")).toContainText("le mot de passe par un autre");
  await sender.getByTestId("copy-password").click();
  expect(await sender.evaluate(() => navigator.clipboard.readText())).toBe("correct horse");
  await sender.getByTestId("copy-link").click();
  await expect(sender.getByTestId("copy-warning")).toContainText("il contient la clé");
  const link = await sender.getByTestId("p2p-link").inputValue();
  expect(await sender.evaluate(() => navigator.clipboard.readText())).toBe(link);
  expect(link).not.toContain("correct");

  const senderWords = (await sender.getByTestId("fingerprint-words").textContent())!;
  const senderCode = (await sender.getByTestId("fingerprint-code").textContent())!;
  expect(senderWords.split(" · ")).toHaveLength(4);
  expect(senderCode).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/);

  const receiver = await newPage(browser);
  await receiver.goto(local(link));
  await expect(receiver.getByTestId("p2p-password-form")).toBeVisible({ timeout: 45_000 });
  // No fingerprint before the password: the manifest (and the secret) are not unlocked yet.
  await expect(receiver.getByTestId("fingerprint-receiver")).toHaveCount(0);
  await receiver.getByTestId("p2p-password").fill("correct horse");
  await receiver.getByTestId("p2p-password-submit").click();
  await expect(receiver.getByTestId("p2p-recv-status")).toHaveAttribute("data-status", "ready", { timeout: 30_000 });
  await expect(receiver.getByTestId("fingerprint-words")).toHaveText(senderWords);
  await expect(receiver.getByTestId("fingerprint-code")).toHaveText(senderCode);
});

test("a receiver who typed the short code sees the same fingerprint as the sender", async ({ browser }) => {
  const sender = await newPage(browser);
  await sender.goto("/");
  await sender.locator('input[type="file"]').first().setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: randomBytes(20 * 1024) });
  await expect(sender.getByTestId("sensitive-hint")).toHaveCount(0);
  await sender.getByRole("button", { name: /^(Démarrer|Start)$/ }).click();
  await expect(sender.getByTestId("copy-password")).toHaveCount(0);
  const code = (await sender.getByTestId("p2p-code").textContent())!.trim();
  const words = (await sender.getByTestId("fingerprint-words").textContent())!;

  const receiver = await newPage(browser);
  await receiver.goto("/");
  await receiver.locator(".v3-receive-row input").fill(code);
  await receiver.locator(".v3-receive-row button").click();
  await expect(receiver.getByTestId("p2p-recv-status")).toHaveAttribute("data-status", "ready", { timeout: 45_000 });
  await expect(receiver.getByTestId("fingerprint-words")).toHaveText(words);
});

test("one-time secret: preview badge, simulated link preview does not consume, separate password copy", async ({ browser, request }) => {
  const page = await newPage(browser);
  await page.goto("/");
  await page.getByTestId("vault-entry").click();
  await page.getByTestId("vault-text").fill("le code du coffre est 4242");
  await page.getByTestId("vault-password").fill("pw-second-channel");
  await page.getByRole("button", { name: /Générer le lien secret|Generate secret link/ }).click();
  const link = await page.getByTestId("vault-link").inputValue();
  await expect(page.getByTestId("copy-warning")).toBeVisible();
  await page.getByTestId("copy-password").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("pw-second-channel");

  // A link-preview bot fetches the URL: the fragment never reaches any server.
  const preview = await request.get(local(link).split("#")[0]!);
  expect(preview.ok()).toBe(true);
  const id = link.split("#s:")[1]!.split("/")[0]!;
  expect((await request.get(`${API}/api/v1/secrets/${id}/meta`)).status()).toBe(200);
  expect((await request.get(`${API}/api/v1/secrets/${id}/meta`)).status()).toBe(200);

  const reader = await newPage(browser);
  await reader.goto(local(link));
  await expect(reader.getByTestId("preview-safe-badge")).toContainText("Aperçu sans risque");
  await reader.getByTestId("vault-reveal-password").fill("pw-second-channel");
  await reader.getByTestId("vault-show").click();
  await expect(reader.getByTestId("vault-secret")).toHaveText("le code du coffre est 4242");
});
