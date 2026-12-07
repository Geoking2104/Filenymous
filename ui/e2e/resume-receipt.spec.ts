/**
 * E2E Phase 1 (FR-02): Direct Transfer resume after a cut, whole-file
 * integrity, corrupted-chunk retry, signed receipt (JSON/PDF + verifier) and
 * compatibility with a pre-Phase-1 sender. Local p2p-signal relay only.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 24789 + Math.floor(Math.random() * 1000);
const SIGNAL = `ws://127.0.0.1:${PORT}`;
let relay: ChildProcess;
const sha = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");

test.beforeAll(async () => {
  relay = spawn(process.execPath, [resolve(here, "../../p2p-signal/server.js")], {
    env: { ...process.env, PORT: String(PORT), STUN_URLS: "", REDIS_URL: "", RATE_LIMIT_MAX_MESSAGES: "5000" },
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

async function newPage(browser: Browser, hooks: Record<string, unknown> = {}): Promise<Page> {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await page.addInitScript(
    ([signal, h]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__FILENYMOUS_SIGNAL_URL__ = signal;
      Object.assign(w, h);
      delete w.showSaveFilePicker;
      delete w.showDirectoryPicker;
      // Track peer connections so the test can cut the link.
      const Orig = window.RTCPeerConnection;
      const pcs: RTCPeerConnection[] = [];
      w.__pcs = pcs;
      window.RTCPeerConnection = class extends Orig {
        constructor(cfg?: RTCConfiguration) {
          super(cfg);
          pcs.push(this);
        }
      } as typeof RTCPeerConnection;
    },
    [SIGNAL, hooks] as const,
  );
  return page;
}

const local = (link: string) => link.replace(/^https?:\/\/[^/]+/, "");

async function startShare(sender: Page, file: { name: string; buffer: Buffer }, password?: string) {
  await sender.goto("/");
  await sender.locator('input[type="file"]').first().setInputFiles({ name: file.name, mimeType: "application/octet-stream", buffer: file.buffer });
  if (password) await sender.getByTestId("send-password").fill(password);
  await sender.getByRole("button", { name: /^(Démarrer|Start)$/ }).click();
  await expect(sender.getByTestId("p2p-send-status")).toHaveAttribute("data-status", "waiting", { timeout: 15_000 });
  return sender.getByTestId("p2p-link").inputValue();
}

async function readDownload(page: Page, trigger: () => Promise<unknown>): Promise<Buffer> {
  const [dl] = await Promise.all([page.waitForEvent("download"), trigger()]);
  return readFileSync((await dl.path())!);
}

test("cut mid-transfer → resumes (password share), hash verified, signed receipt on both sides", async ({ browser }) => {
  test.setTimeout(120_000);
  const data = randomBytes(6 * 1024 * 1024 + 4321);
  const sender = await newPage(browser, { __FILENYMOUS_TEST_SEND_DELAY_MS__: 25 });
  const link = await startShare(sender, { name: "rapport-final.bin", buffer: data }, "correct horse");

  const receiver = await newPage(browser);
  await receiver.goto(local(link));
  await receiver.getByTestId("p2p-password").fill("correct horse");
  await receiver.getByTestId("p2p-password-submit").click();
  await expect(receiver.getByTestId("p2p-download")).toBeVisible({ timeout: 20_000 });
  await expect(receiver.getByTestId("p2p-legacy")).toHaveCount(0);
  const download = receiver.waitForEvent("download", { timeout: 90_000 });
  await receiver.getByTestId("p2p-download").click();
  await expect(receiver.getByTestId("p2p-recv-status")).toHaveAttribute("data-status", "receiving");

  // Let ~1/4 arrive, then cut the direct connection from the sender side.
  await expect
    .poll(async () => Number((await receiver.getByTestId("p2p-recv-status").textContent())?.match(/(\d+)\s?%/)?.[1] ?? 0), { timeout: 30_000 })
    .toBeGreaterThanOrEqual(20);
  await sender.evaluate(() => (window as unknown as { __pcs: RTCPeerConnection[] }).__pcs.forEach((pc) => pc.close()));
  await expect(receiver.getByTestId("p2p-recv-status")).toHaveAttribute("data-status", "resuming", { timeout: 15_000 });
  await expect(receiver.getByTestId("p2p-recv-status")).toContainText("reprendre");
  await expect(sender.getByTestId("p2p-send-resumed")).toBeVisible({ timeout: 30_000 });

  await expect(receiver.getByTestId("p2p-recv-status")).toHaveAttribute("data-status", "complete", { timeout: 90_000 });
  const got = readFileSync((await (await download).path())!);
  expect(got.length).toBe(data.length);
  expect(sha(got)).toBe(sha(data));
  await expect(receiver.getByTestId("p2p-resumed")).toContainText("repris après 1 coupure");
  await expect(receiver.getByTestId("p2p-integrity-ok")).toBeVisible();

  // Sender: one interrupted attempt, then the completed one; the receipt verified.
  await expect(sender.getByTestId("p2p-send-status")).toHaveAttribute("data-status", "complete", { timeout: 15_000 });
  await expect(sender.locator('[data-testid="p2p-send-log"] li[data-result="failed"]')).toHaveCount(1);
  await expect(sender.locator('[data-testid="p2p-send-log"] li[data-result="complete"]')).toHaveCount(1);
  await expect(sender.getByTestId("receipt-sender")).toHaveAttribute("data-verified", "true", { timeout: 10_000 });
  await expect(sender.getByTestId("receipt-status")).toContainText("Reçu vérifié");

  // Receiver exports: JSON (no file name) and PDF.
  await expect(receiver.getByTestId("receipt-receiver")).toBeVisible();
  const json = JSON.parse((await readDownload(receiver, () => receiver.getByTestId("receipt-json").click())).toString("utf8"));
  expect(json.type).toBe("filenymous-receipt");
  expect(json.resumed).toBe(1);
  expect(json.passwordProtected).toBe(true);
  expect(json.files).toHaveLength(1);
  expect(json.files[0].size).toBe(data.length);
  expect(JSON.stringify(json)).not.toContain("rapport-final");
  const pdf = await readDownload(receiver, () => receiver.getByTestId("receipt-pdf").click());
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");

  // Sender-side verifier: genuine, then tampered.
  await sender.getByTestId("receipt-verifier").locator("summary").click();
  const input = sender.getByTestId("receipt-verify-input");
  await input.setInputFiles({ name: "recu.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(json)) });
  await expect(sender.getByTestId("receipt-verify-result")).toHaveAttribute("data-ok", "true");
  await expect(sender.getByTestId("receipt-verify-result")).toContainText("Reçu authentique");
  await input.setInputFiles({ name: "faux.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...json, resumed: 0 })) });
  await expect(sender.getByTestId("receipt-verify-result")).toContainText("Signature invalide");
});

test("corrupted chunk is re-requested and the file still verifies", async ({ browser }) => {
  const data = randomBytes(700 * 1024 + 11);
  const sender = await newPage(browser, { __FILENYMOUS_TEST_CORRUPT_CHUNK__: { file: 0, chunk: 3, times: 2 } });
  const link = await startShare(sender, { name: "data.bin", buffer: data });
  const receiver = await newPage(browser);
  await receiver.goto(local(link));
  await expect(receiver.getByTestId("p2p-download")).toBeVisible({ timeout: 20_000 });
  const got = await readDownload(receiver, () => receiver.getByTestId("p2p-download").click());
  expect(sha(got)).toBe(sha(data));
  await expect(receiver.getByTestId("p2p-integrity-ok")).toBeVisible();
  await expect(sender.getByTestId("receipt-sender")).toHaveAttribute("data-verified", "true", { timeout: 10_000 });
});

test("a chunk that keeps arriving corrupted stops the transfer (fail closed)", async ({ browser }) => {
  const sender = await newPage(browser, { __FILENYMOUS_TEST_CORRUPT_CHUNK__: { file: 0, chunk: 1, times: 99 } });
  const link = await startShare(sender, { name: "data.bin", buffer: randomBytes(300 * 1024) });
  const receiver = await newPage(browser);
  await receiver.goto(local(link));
  await expect(receiver.getByTestId("p2p-download")).toBeVisible({ timeout: 20_000 });
  await receiver.getByTestId("p2p-download").click();
  await expect(receiver.getByTestId("p2p-recv-status")).toHaveAttribute("data-status", "error", { timeout: 20_000 });
  await expect(receiver.getByTestId("p2p-recv-status")).toContainText("corrompu plusieurs fois");
});

test("pre-Phase-1 sender: transfer works, receiver says no resume / no receipt", async ({ browser }) => {
  const data = randomBytes(200 * 1024 + 5);
  const sender = await newPage(browser, { __FILENYMOUS_TEST_LEGACY_SENDER__: true });
  const link = await startShare(sender, { name: "ancien.bin", buffer: data });
  const receiver = await newPage(browser);
  await receiver.goto(local(link));
  await expect(receiver.getByTestId("p2p-download")).toBeVisible({ timeout: 20_000 });
  await expect(receiver.getByTestId("p2p-legacy")).toContainText("pas de reprise");
  const got = await readDownload(receiver, () => receiver.getByTestId("p2p-download").click());
  expect(sha(got)).toBe(sha(data));
  await expect(receiver.getByTestId("p2p-recv-status")).toHaveAttribute("data-status", "complete");
  await expect(receiver.getByTestId("receipt-receiver")).toHaveCount(0);
  await expect(receiver.getByTestId("p2p-integrity-ok")).toHaveCount(0);
  await expect(sender.getByTestId("receipt-sender")).toHaveCount(0);
});
