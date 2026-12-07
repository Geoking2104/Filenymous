/**
 * E2E Phase 2 (FR-01): optional async relay. Local p2p-signal relay with
 * ASYNC_RELAY_ENABLED=1 and a temp storage dir; UI flag turned on through the
 * dev-only window.__FILENYMOUS_FLAGS__ override.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 26789 + Math.floor(Math.random() * 1000);
const SIGNAL = `ws://127.0.0.1:${PORT}`;
const STORE = mkdtempSync(join(tmpdir(), "fn-async-e2e-"));
let relay: ChildProcess;
const sha = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");
const local = (link: string) => link.replace(/^https?:\/\/[^/]+/, "");
const shares = () => readdirSync(STORE).filter((n) => /^[A-Za-z0-9_-]{22}$/.test(n));

test.beforeAll(async () => {
  relay = spawn(process.execPath, [resolve(here, "../../p2p-signal/server.js")], {
    env: { ...process.env, PORT: String(PORT), STUN_URLS: "", REDIS_URL: "", ASYNC_RELAY_ENABLED: "1", ASYNC_STORAGE_DIR: STORE },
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

async function newPage(browser: Browser, asyncFlag = true): Promise<Page> {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await page.addInitScript(
    ([signal, on]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__FILENYMOUS_SIGNAL_URL__ = signal;
      if (on) w.__FILENYMOUS_FLAGS__ = { ASYNC_RELAY_ENABLED: true };
      delete w.showSaveFilePicker;
      delete w.showDirectoryPicker;
    },
    [SIGNAL, asyncFlag] as const,
  );
  return page;
}

async function asyncShare(sender: Page, file: { name: string; buffer: Buffer }, opts: { password?: string; downloads: 1 | 3 | 5 | 0 }) {
  await sender.goto("/");
  await sender.locator('input[type="file"]').first().setInputFiles({ name: file.name, mimeType: "application/octet-stream", buffer: file.buffer });
  await expect(sender.getByTestId("async-option")).toBeVisible();
  await sender.getByTestId("async-toggle").check();
  await sender.getByTestId(`async-dl-${opts.downloads}`).click();
  if (opts.password) await sender.getByTestId("send-password").fill(opts.password);
  await sender.getByTestId("start-send").click();
  await expect(sender.getByTestId("async-send-ready")).toBeVisible({ timeout: 30_000 });
  return { link: await sender.getByTestId("async-link").inputValue(), manage: await sender.getByTestId("async-manage-link").inputValue() };
}

test("upload, close the tab, download later with password + integrity + receipt, owner sees it, revoke deletes", async ({ browser }) => {
  test.setTimeout(120_000);
  const data = randomBytes(3 * 1024 * 1024 + 777);
  const sender = await newPage(browser);
  const { link, manage } = await asyncShare(sender, { name: "contrat-signé.pdf", buffer: data }, { password: "correct horse", downloads: 3 });
  expect(link).toMatch(/#async:[A-Za-z0-9_-]{22}\/[A-Za-z0-9_-]{22}$/);
  expect(manage).toMatch(/#async-manage:/);
  await expect(sender.getByTestId("async-badge").first()).toContainText("Disponible hors ligne");
  await expect(sender.getByTestId("async-expiry")).toBeVisible();
  await expect(sender.getByTestId("async-remaining")).toContainText("Téléchargements restants : 3");
  const id = link.match(/#async:([^/]+)\//)![1]!;
  // Only ciphertext on the relay disk: no file name, no plaintext.
  expect(shares()).toContain(id);
  const stored = readdirSync(join(STORE, id)).map((n) => readFileSync(join(STORE, id, n)));
  expect(Buffer.concat(stored).includes(Buffer.from("contrat"))).toBe(false);
  expect(Buffer.concat(stored).includes(data.subarray(0, 64))).toBe(false);
  await sender.context().close(); // the sender leaves

  const receiver = await newPage(browser);
  await receiver.goto(local(link));
  await expect(receiver.getByTestId("async-badge")).toContainText("Disponible hors ligne");
  await expect(receiver.getByTestId("async-receive-lead")).toContainText("données chiffrées");
  await expect(receiver.getByTestId("async-rx-expiry")).toBeVisible();
  await receiver.getByTestId("async-password").fill("faux");
  await receiver.getByTestId("async-open").click();
  await expect(receiver.getByTestId("async-rx-error")).toContainText("Essais restants : 4");
  await receiver.getByTestId("async-password").fill("correct horse");
  await receiver.getByTestId("async-open").click();
  await expect(receiver.getByTestId("async-rx-files")).toContainText("contrat-signé.pdf");
  const [dl] = await Promise.all([receiver.waitForEvent("download"), receiver.getByTestId("async-save").click()]);
  const got = readFileSync((await dl.path())!);
  expect(sha(got)).toBe(sha(data));
  expect(dl.suggestedFilename()).toBe("contrat-signé.pdf");
  await expect(receiver.getByTestId("async-integrity-ok")).toBeVisible();
  await expect(receiver.getByTestId("receipt-receiver")).toBeVisible();

  // Sender comes back later with the manage link: download count + verified receipt.
  const owner = await newPage(browser);
  await owner.goto(local(manage));
  await expect(owner.getByTestId("async-remaining")).toContainText("Téléchargements terminés : 1", { timeout: 10_000 });
  await expect(owner.getByTestId("receipt-sender")).toHaveAttribute("data-verified", "true");
  await owner.getByTestId("async-revoke").click();
  await owner.getByTestId("leave-confirm").click();
  await expect(owner.getByTestId("async-revoked")).toBeVisible();
  expect(existsSync(join(STORE, id))).toBe(false);

  const late = await newPage(browser);
  await late.goto(local(link));
  await expect(late.getByTestId("async-rx-error")).toContainText("n'existe plus");
});

test("one-download share is deleted from the relay right after the download", async ({ browser }) => {
  const data = randomBytes(200_000);
  const sender = await newPage(browser);
  const { link } = await asyncShare(sender, { name: "photo.bin", buffer: data }, { downloads: 1 });
  const id = link.match(/#async:([^/]+)\//)![1]!;
  await sender.context().close();
  const receiver = await newPage(browser);
  await receiver.goto(local(link));
  await receiver.getByTestId("async-open").click();
  const [dl] = await Promise.all([receiver.waitForEvent("download"), receiver.getByTestId("async-save").click()]);
  expect(sha(readFileSync((await dl.path())!))).toBe(sha(data));
  await expect(receiver.getByTestId("async-deleted-after")).toBeVisible();
  expect(existsSync(join(STORE, id))).toBe(false);
});

test("flag off: no async option, #async links are ignored, direct transfer unchanged", async ({ browser }) => {
  const page = await newPage(browser, false);
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await expect(page.getByTestId("review-step")).toBeVisible();
  await expect(page.getByTestId("async-option")).toHaveCount(0);
  await page.getByTestId("start-send").click();
  await expect(page.getByTestId("p2p-send-panel")).toBeVisible();
  await page.goto(`/#async:${"A".repeat(22)}/${"b".repeat(22)}`);
  await expect(page.getByTestId("async-receive-panel")).toHaveCount(0);
});
